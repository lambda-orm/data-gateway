// Domain and application of the library without React: actions by permission, results, parameters, history, workbench.
import { describe, expect, test, vi } from 'vitest'
import { availability } from '../src/domain/operations'
import { columnsOf, formatDuration, fromYaml, isTable, measure, toTsv, toYaml } from '../src/domain/results'
import { addToHistory, applySuggestion, dataFromParameters, markerFromError, parseObject } from '../src/domain/workspace'
import { WorkbenchController } from '../src/application/workbench'
import { FileSink, FileSinkPort, HistoryPort } from '../src/application/ports'
import { BrowserFileSinks } from '../src/infrastructure/browserFileSinks'
import { RestQueryApi } from '../src/infrastructure/restQueryApi'
import { LocalStorageHistory } from '../src/infrastructure/localStorageHistory'
import { FakeApi, WHO_READS } from './fakes'
import { filterEntities } from '../src/domain/entityFilter'

describe('domain', () => {
	test('actions by permission and scripts enabled', () => {
		expect(availability('plan', WHO_READS)).toEqual({ enabled: true })
		expect(availability('executeScript', WHO_READS)).toEqual({ enabled: false, reason: 'scripts are disabled on this schema' })
		expect(availability('executeScript', { ...WHO_READS, scripts: true })).toEqual({ enabled: false, reason: '"agent" has no script permission' })
		expect(availability('executeQueued', WHO_READS).enabled).toBe(false)
		expect(availability('execute', undefined)).toEqual({ enabled: false, reason: 'no credential yet' })
	})

	test('results: table, columns, YAML both ways, size and rows', () => {
		const rows = [{ id: 1, name: 'a' }, { id: 2, extra: { x: 1 } }]
		expect(isTable(rows)).toBe(true)
		expect(isTable([1, 2])).toBe(false)
		expect(columnsOf(rows)).toEqual(['id', 'name', 'extra'])
		expect(fromYaml(toYaml(rows))).toEqual(rows)
		expect(toYaml({ when: new Date('2026-01-02T03:04:05Z') })).toBe("when: '2026-01-02T03:04:05.000Z'\n")
		expect(measure('execute', rows, 12)).toMatchObject({ ok: true, rows: 2, bytes: JSON.stringify(rows).length, durationMs: 12 })
	})

	test('parameters complete the data; history keeps every execution, newest first; markers', () => {
		expect(dataFromParameters([{ name: 'minPrice', type: 'decimal' }, { name: 'entity.name', type: 'string' }, { name: 'id', type: 'integer' }], { id: 7 }))
			.toEqual({ id: 7, minPrice: 0, entity: { name: '' } })
		expect(() => parseObject('[1]', 'data')).toThrow('data must be a JSON object')
		expect(() => parseObject('{x', 'data')).toThrow(/data is not valid JSON/)
		const a = { mode: 'query' as const, text: 'A', data: '{}', options: '{}', at: '1' }
		const b = { ...a, text: 'B', at: '2' }
		expect(addToHistory(addToHistory([a], b), { ...a, at: '3' }).map(e => e.text + e.at)).toEqual(['A3', 'B2', 'A1'])
		expect(addToHistory([], a, 1)).toHaveLength(1)
		expect(markerFromError('error at line 2, column 5', 'x\nOrders.nope')).toMatchObject({ startLineNumber: 2, startColumn: 5, endColumn: 12 })
		expect(markerFromError('no position', 'a\nbc')).toMatchObject({ startLineNumber: 1, endLineNumber: 2, endColumn: 3 })
	})
})

const memory = (): HistoryPort & { saved: Record<string, unknown> } => {
	const saved: Record<string, any> = {}
	return { saved, load: s => saved[s] ?? [], save: (s, e) => { saved[s] = e }, clear: s => { delete saved[s] } }
}

describe('workbench controller', () => {
	test('schemas: only the ready ones; a schema loads whoami and typings', async () => {
		const api = new FakeApi()
		const wb = new WorkbenchController(api, undefined)
		await wb.loadSchemas()
		expect(wb.getState().schemas.map(s => s.path)).toEqual(['northwind/v1'])
		await wb.selectSchema('northwind/v1')
		expect(wb.getState()).toMatchObject({ schema: 'northwind/v1', whoami: { name: 'backend' }, typings: expect.stringContaining('Products') })
	})

	test('each action with the text, data and options; the result measured; runs go to the history', async () => {
		const api = new FakeApi()
		const history = memory()
		const results: unknown[] = []
		let now = 0
		const wb = new WorkbenchController(api, history, {}, r => results.push(r), () => (now += 5))
		await wb.selectSchema('northwind/v1')
		wb.update({ query: 'Products.filter(p => p.price > minPrice)', data: '{"minPrice": 10}', options: '{"stage": "default"}' })
		expect(await wb.run('execute')).toMatchObject({ ok: true, rows: 3, durationMs: 5, operation: 'execute' })
		expect(api.calls.at(-1)).toEqual({ operation: 'execute', args: ['northwind/v1', 'Products.filter(p => p.price > minPrice)', { minPrice: 10 }, { stage: 'default' }] })
		expect(history.saved['northwind/v1']).toEqual([expect.objectContaining({
			mode: 'query', text: 'Products.filter(p => p.price > minPrice)',
			outcome: { operation: 'execute', ok: true, status: 200, durationMs: 5, rows: 3, bytes: expect.any(Number) }
		})])
		// never its rows
		expect(JSON.stringify(history.saved['northwind/v1'])).not.toContain('Chai')
		// plan: the plan and the whole metadata of the query, in its options
		const planned = (await wb.run('plan'))!
		expect(planned.ok).toBe(true)
		expect(planned.value).toMatchObject({ plan: { entity: 'Products' }, metadata: { source: { name: 'Northwind' } } })
		expect(api.calls.at(-1)).toEqual({ operation: 'metadata', args: ['northwind/v1', 'Products.filter(p => p.price > minPrice)', { stage: 'default' }] })
		expect(results).toHaveLength(2)
		wb.update({ topic: 'jobs', chunk: '50' })
		expect((await wb.run('executeQueued'))!.value).toBe('queue-1')
		expect(api.calls.at(-1)!.args[1]).toEqual({ topic: 'jobs', query: 'Products.filter(p => p.price > minPrice)', data: { minPrice: 10 }, chunk: 50, options: { stage: 'default' } })
		wb.update({ mode: 'script', script: 'orm.execute("Products")' })
		expect((await wb.run('executeScript'))!.value).toBe(7)
	})

	test('the previous result goes when a run starts; clearResults lets go of every result kept', async () => {
		const api = new FakeApi()
		const wb = new WorkbenchController(api, undefined)
		await wb.selectSchema('northwind/v1')
		wb.update({ query: 'Products' })
		await wb.run('execute')
		expect(wb.lastExecution()).toMatchObject({ ok: true })
		let during: unknown = 'not seen'
		const unsubscribe = wb.subscribe(() => { if (wb.getState().running === 'execute') during = wb.lastExecution() })
		await wb.run('execute')
		unsubscribe()
		expect(during).toBeUndefined()
		expect(wb.hasResults()).toBe(true)
		wb.clearResults()
		expect(wb.hasResults()).toBe(false)
		expect(wb.getState()).toMatchObject({ result: undefined, inspection: undefined, executions: {} })
	})

	test('errors are results: λORM errors, invalid data, no topic', async () => {
		const wb = new WorkbenchController(new FakeApi(), undefined)
		await wb.selectSchema('northwind/v1')
		wb.update({ query: 'Nope' })
		expect(await wb.run('execute')).toMatchObject({ ok: false, status: 400, error: { name: 'SchemaError', message: 'Entity Nope not found' } })
		wb.update({ query: 'Products', data: '{bad' })
		expect((await wb.run('execute'))!.error!.message).toMatch(/data is not valid JSON/)
		wb.update({ data: '{}' })
		expect((await wb.run('executeQueued'))!.error).toMatchObject({ name: 'QueueError', message: 'a topic is required' })
	})

	test('parameters fill the data; validation marks λORM errors; history restore and clear', async () => {
		const history = memory()
		const wb = new WorkbenchController(new FakeApi(), history)
		await wb.selectSchema('northwind/v1')
		wb.update({ query: 'Products.filter(p => p.price > minPrice)', data: '{"x": 1}' })
		await wb.fillParameters()
		expect(JSON.parse(wb.getState().data)).toEqual({ x: 1, minPrice: 0, entity: { name: '' } })
		wb.update({ query: 'Nope.filter(p => p)' })
		expect(await wb.validate()).toEqual([expect.objectContaining({ message: 'SchemaError: Entity Nope not found' })])
		wb.update({ query: 'Products' })
		expect(await wb.validate()).toEqual([])
		await wb.run('execute')
		wb.update({ query: 'other' })
		wb.restore(wb.getState().history[0])
		expect(wb.getState().query).toBe('Products')
		wb.clearHistory()
		expect(wb.getState().history).toEqual([])
		expect(history.saved['northwind/v1']).toBeUndefined()
	})

	test('plan without metadata.read: the plan alone, and why; the validation and the parameters need only read', async () => {
		const api = new FakeApi()
		api.who = WHO_READS
		const wb = new WorkbenchController(api, memory())
		await wb.selectSchema('northwind/v1')
		wb.update({ query: 'Products.filter(p => p.price > minPrice)' })
		const planned = (await wb.run('plan'))!
		expect(planned.ok).toBe(true)
		expect(planned.value).toMatchObject({ plan: { entity: 'Products' }, metadataError: { name: 'ForbiddenError', status: 403 } })
		expect((planned.value as any).metadata).toBeUndefined()
		const before = api.calls.filter(c => c.operation === 'metadata').length
		expect(await wb.validate()).toEqual([])
		await wb.fillParameters()
		expect(api.calls.filter(c => c.operation === 'metadata')).toHaveLength(before)
		expect(JSON.parse(wb.getState().data)).toEqual({ minPrice: 0, entity: { name: '' } })
		// a query λORM can't compile: the error of the plan
		wb.update({ query: 'Nope' })
		expect((await wb.run('plan'))!).toMatchObject({ ok: false, error: { name: 'SchemaError' } })
	})

	test('the schema at the root ("") is a schema', async () => {
		const api = new FakeApi()
		const wb = new WorkbenchController(api, undefined)
		await wb.selectSchema('')
		wb.update({ query: 'Products' })
		expect((await wb.run('execute'))!.ok).toBe(true)
		expect(api.calls.at(-1)!.args[0]).toBe('')
	})

	test('a credential the schema refuses: a notice', async () => {
		const api = new FakeApi()
		api.whoami = async () => { throw Object.assign(new Error('a valid credential is required'), { name: 'Unauthorized', status: 401 }) }
		const wb = new WorkbenchController(api, undefined)
		await wb.selectSchema('northwind/v1')
		expect(wb.getState().notice).toBe('the credential is not valid for this schema')
	})
})

describe('infrastructure', () => {
	test('RestQueryApi: routes of the schema, headers on every request, errors with status and code', async () => {
		const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
			if (url.endsWith('/typings')) return new Response('declare const X: 1', { status: 200 })
			if (url.endsWith('/execute')) return new Response(JSON.stringify({ error: 'Error', message: 'duplicate', code: '23505' }), { status: 409 })
			return new Response(JSON.stringify({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined }), { status: 200 })
		})
		const api = new RestQueryApi('http://gw/', () => ({ 'X-Api-Key': 'k' }), fetcher as any)
		expect(await api.plan('iot/v1', 'Q', { stage: 's' })).toEqual({ url: 'http://gw/iot/v1/plan', body: { query: 'Q', options: { stage: 's' } } })
		expect(await api.metadata('iot/v1', 'Q', { view: 'v' })).toEqual({ url: 'http://gw/iot/v1/metadata', body: { query: 'Q', options: { view: 'v' } } })
		expect(await api.metadata('iot/v1', 'Q')).toEqual({ url: 'http://gw/iot/v1/metadata', body: { query: 'Q' } })
		expect(await api.typings('iot/v1')).toBe('declare const X: 1')
		expect(await api.schemas()).toMatchObject({ url: 'http://gw/schemas' })
		expect((await api.whoami('') as any).url).toBe('http://gw/whoami')
		await expect(api.execute('iot/v1', 'Q')).rejects.toMatchObject({ status: 409, name: 'Error', message: 'duplicate', code: '23505' })
		expect(fetcher.mock.calls[0][1]!.headers).toEqual({ 'X-Api-Key': 'k', 'content-type': 'application/json' })
	})

	test('LocalStorageHistory: per schema; storage that fails keeps nothing', () => {
		const history = new LocalStorageHistory('t:')
		history.save('a', [{ mode: 'query', text: 'Q', data: '{}', options: '{}', at: 'x' }])
		expect(history.load('a')).toHaveLength(1)
		expect(history.load('b')).toEqual([])
		history.clear('a')
		expect(history.load('a')).toEqual([])
		const broken = new LocalStorageHistory('t:', () => { throw new Error('blocked') })
		expect(broken.load('a')).toEqual([])
		expect(() => broken.save('a', [])).not.toThrow()
	})
})

describe('toTsv', () => {
	test('a table, an object, a list of values and a value', () => {
		expect(toTsv([{ a: 1, b: { c: 2 } }, { a: null, d: 'x\ny' }])).toBe('a\tb\td\n1\t{"c":2}\t\n\t\tx y\n')
		expect(toTsv({ id: 7, name: 'n' })).toBe('id\tname\n7\tn\n')
		expect(toTsv([1, 'two'])).toBe('value\n1\ntwo\n')
		expect(toTsv(5)).toBe('5\n')
	})
})

describe('entity filter', () => {
	const entities: any[] = [
		{ name: 'Areas', properties: [{ name: 'code' }, { name: 'areaTypeId' }], relations: [{ name: 'areaType', entity: 'AreaTypes' }] },
		{ name: 'AreaTypes', properties: [{ name: 'code' }, { name: 'name' }], relations: [] },
		{ name: 'Devices', properties: [{ name: 'id' }, { name: 'areaId' }], relations: [{ name: 'area', entity: 'Areas' }] }
	]
	const names = (text: string) => filterEntities(entities, text).map(f => [f.entity.name, f.byName, f.properties, f.relations])
	test('empty: all of them, sorted', () => {
		expect(filterEntities(entities, '  ').map(f => f.entity.name)).toEqual(['Areas', 'AreaTypes', 'Devices'])
	})
	test('by name, or by the properties and relations that match', () => {
		expect(names('type')).toEqual([['Areas', false, ['areaTypeId'], ['areaType']], ['AreaTypes', true, [], []]])
		expect(names('AREA')).toEqual([['Areas', true, ['areaTypeId'], ['areaType']], ['AreaTypes', true, [], []], ['Devices', false, ['areaId'], ['area']]])
	})
	test('Entity.field: only in the entities named like it; Entity. alone keeps them whole', () => {
		expect(names('dev.area')).toEqual([['Devices', false, ['areaId'], ['area']]])
		expect(names('areatypes.')).toEqual([['AreaTypes', false, [], []]])
		expect(names('nope')).toEqual([])
	})
})

describe('apply a suggestion', () => {
	test('whole words, outside quoted text', () => {
		expect(applySuggestion("Area.filter(p => p.name == 'Area').map(p => p.areaName)", 'Area', 'Areas')).toBe("Areas.filter(p => p.name == 'Area').map(p => p.areaName)")
		expect(applySuggestion('Areas.map(p => [p.nme, p.nmes, p.nme])', 'nme', 'name')).toBe('Areas.map(p => [p.name, p.nmes, p.name])')
		expect(applySuggestion('A.map(p => `nme ${p.nme}`)', 'nme', 'name')).toBe('A.map(p => `nme ${p.nme}`)')
	})
})

describe('reads in streaming (gateway ≥ 8.2)', () => {
	/** an NDJSON answer in pieces cut anywhere */
	const ndjson = (text: string, pieces = 5) => {
		const bytes = new TextEncoder().encode(text)
		const size = Math.ceil(bytes.length / pieces)
		return new Response(new ReadableStream({ start (c) { for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size)); c.close() } }), { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
	}
	const rows = Array.from({ length: 25 }, (_, id) => ({ id, name: `ñ ${id}\n"x"` }))
	const lines = rows.map(r => JSON.stringify(r)).join('\n') + '\n'

	test('RestQueryApi.stream: its rows as they come, asked with Accept: application/x-ndjson', async () => {
		const fetcher = vi.fn(async () => ndjson(lines + '{"@end":{"rows":25}}\n'))
		const got: unknown[] = []
		const outcome = await new RestQueryApi('http://gw', () => ({}), fetcher as any).stream('s', 'Products', {}, undefined, batch => got.push(...batch))
		expect(got).toEqual(rows)
		expect(outcome).toMatchObject({ rows: 25 })
		expect((fetcher.mock.calls[0] as any)[1].headers.accept).toBe('application/x-ndjson')
	})

	test('RestQueryApi.stream: an error in the middle, after its rows; cut without its end; an older gateway, whole', async () => {
		const api = (answer: Response) => new RestQueryApi('http://gw', () => ({}), (async () => answer) as any)
		const got: unknown[] = []
		await expect(api(ndjson(lines + '{"@error":{"error":"TooManyRowsError","message":"more than 25","status":422}}\n')).stream('s', 'q', {}, undefined, b => got.push(...b)))
			.rejects.toMatchObject({ status: 422, name: 'TooManyRowsError' })
		expect(got).toHaveLength(25)
		await expect(api(ndjson(lines)).stream('s', 'q', {}, undefined, () => undefined)).rejects.toMatchObject({ name: 'StreamCutError' })
		const old = await api(new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })).stream('s', 'q', {}, undefined, () => undefined)
		expect(old.value).toEqual(rows)
	})

	/** a fake gateway whose stream gives n rows in batches of 10, waiting for a tick between them */
	const streaming = (n: number) => {
		const api = new FakeApi() as any
		api.stream = async (_s: string, _q: string, _d: unknown, _o: unknown, onRows: (rows: unknown[], bytes: number) => void, signal?: AbortSignal) => {
			for (let i = 0; i < n; i += 10) {
				if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
				onRows(Array.from({ length: Math.min(10, n - i) }, (_, j) => ({ id: i + j })), (i + 10) * 10)
				await new Promise(resolve => setTimeout(resolve, 1))
			}
			return { rows: n, bytes: n * 10 }
		}
		return api
	}

	test('the workbench reads execute as a stream: all its rows, up to the most it keeps', async () => {
		const wb = new WorkbenchController(streaming(95), undefined, { schema: 's', whoami: WHO_READS, query: 'Products' })
		const result = await wb.run('execute')
		expect(result).toMatchObject({ ok: true, rows: 95, bytes: 950 })
		expect(result!.streaming).toBeUndefined()
		const capped = new WorkbenchController(streaming(95), undefined, { schema: 's', whoami: WHO_READS, query: 'Products' })
		capped.maxStreamRows = 40
		expect(await capped.run('execute')).toMatchObject({ ok: true, rows: 40, stopped: 'cut' })
	})

	test('stop(): the rows read until then; a write runs as execute', async () => {
		const api = streaming(10000)
		const wb = new WorkbenchController(api, undefined, { schema: 's', whoami: WHO_READS, query: 'Products' })
		const running = wb.run('execute')
		await new Promise(resolve => setTimeout(resolve, 20))
		expect(wb.getState().streaming).toBe(true)
		wb.stop()
		const result = await running
		expect(result).toMatchObject({ ok: true, stopped: 'stopped' })
		expect(result!.rows).toBeLessThan(10000)
		expect(wb.getState().streaming).toBeUndefined()
		api.stream = async () => { throw Object.assign(new Error('a stream reads'), { name: 'StreamNotSupportedError', status: 422 }) }
		expect(await wb.run('execute')).toMatchObject({ ok: true, rows: 3 })
	})

	test('RestQueryApi.stream with lines: the text of each row as it came; the next piece waits for onRows', async () => {
		const api = new RestQueryApi('http://gw', () => ({}), (async () => ndjson(lines + '{"@end":{"rows":25}}\n')) as any)
		const got: unknown[] = []
		let pending = 0
		let overlapped = false
		await api.stream('s', 'q', {}, undefined, async batch => {
			if (pending++ > 0) overlapped = true
			await new Promise(resolve => setTimeout(resolve, 2))
			got.push(...batch)
			pending--
		}, undefined, true)
		expect(got).toEqual(rows.map(r => JSON.stringify(r)))
		expect(overlapped).toBe(false)
	})
})

describe('save to file (JSON Lines) and the history of executions', () => {
	/** a gateway whose stream gives n rows in batches of 10 (as text when lines), waiting for onRows */
	const gateway = (n: number, failAt?: number) => {
		const api = new FakeApi() as any
		api.stream = async (_s: string, _q: string, _d: unknown, _o: unknown, onRows: (rows: unknown[], bytes: number) => unknown, signal?: AbortSignal, asLines?: boolean) => {
			for (let i = 0; i < n; i += 10) {
				if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
				if (failAt !== undefined && i >= failAt) throw Object.assign(new Error('the database left'), { name: 'ConnectionError', status: 500 })
				const batch = Array.from({ length: Math.min(10, n - i) }, (_, j) => ({ id: i + j }))
				await onRows(asLines ? batch.map(row => JSON.stringify(row)) : batch, (i + 10) * 10)
				await new Promise(resolve => setTimeout(resolve, 1))
			}
			return { rows: n, bytes: n * 10 }
		}
		return api
	}
	/** files kept in memory: what was written to each, and whether it was closed or aborted */
	const disk = (direct = true, cancel = false) => {
		const files: { name: string, text: string, closed: boolean, aborted: boolean }[] = []
		const port: FileSinkPort = {
			direct,
			open: async (name: string) => {
				if (cancel) return undefined
				const file = { name, text: '', closed: false, aborted: false }
				files.push(file)
				const sink: FileSink = { name, write: async text => { file.text += text }, close: async () => { file.closed = true }, abort: async () => { file.aborted = true } }
				return sink
			}
		}
		return { port, files }
	}
	const workbench = (api: any, history = memory()) => {
		let now = 0
		const wb = new WorkbenchController(api, history, { schema: 'northwind/v1', whoami: WHO_READS, query: 'Products' }, undefined, () => (now += 5))
		return wb
	}

	test('every row to the file as a line, nothing kept; the times and the file go to the history', async () => {
		const history = memory()
		const wb = workbench(gateway(25), history)
		const { port, files } = disk()
		const result = await wb.saveToFile(port, true)
		expect(result).toMatchObject({ ok: true, rows: 25, saved: { file: expect.stringMatching(/^Products_\d{8}-\d{6}\.jsonl\.gz$/), gzip: true, complete: true } })
		expect(result!.value).toBeUndefined()
		expect(result!.firstRowsMs).toBeGreaterThan(0)
		expect(result!.durationMs).toBeGreaterThanOrEqual(result!.firstRowsMs!)
		expect(files[0].closed).toBe(true)
		expect(files[0].text.split('\n').filter(Boolean).map(line => JSON.parse(line).id)).toEqual(Array.from({ length: 25 }, (_, i) => i))
		expect(wb.getState()).toMatchObject({ running: undefined, streaming: undefined })
		expect(wb.getState().history[0]).toMatchObject({ text: 'Products', outcome: { ok: true, rows: 25, file: { name: files[0].name, complete: true } } })
		expect(wb.getState().history[0].outcome!.file!.path).toBeUndefined()
		expect(history.saved['northwind/v1']).toHaveLength(1)
	})

	test('without writing to the disk as it comes, it stops at the most the workbench keeps', async () => {
		const wb = workbench(gateway(95))
		wb.maxStreamRows = 40
		const { port, files } = disk(false)
		expect(await wb.saveToFile(port)).toMatchObject({ ok: true, rows: 40, stopped: 'cut', saved: { complete: false } })
		expect(files[0].text.split('\n').filter(Boolean)).toHaveLength(40)
		expect(files[0].closed).toBe(true)
	})

	test('an error halfway keeps the rows written (incomplete); one before any row discards the file', async () => {
		const wb = workbench(gateway(100, 30))
		const { port, files } = disk()
		const result = await wb.saveToFile(port)
		expect(result).toMatchObject({ ok: false, rows: 30, error: { name: 'ConnectionError' }, saved: { complete: false } })
		expect(files[0]).toMatchObject({ closed: true, aborted: false })
		expect(wb.getState().history[0].outcome).toMatchObject({ ok: false, rows: 30, error: 'ConnectionError: the database left', file: { complete: false } })
		const early = workbench(gateway(100, 0))
		const second = disk()
		expect(await early.saveToFile(second.port)).toMatchObject({ ok: false, error: { name: 'ConnectionError' } })
		expect(second.files[0]).toMatchObject({ closed: false, aborted: true })
	})

	test('stop(): the rows written until then; a cancelled dialog runs nothing', async () => {
		const wb = workbench(gateway(10000))
		const { port, files } = disk()
		const running = wb.saveToFile(port)
		await new Promise(resolve => setTimeout(resolve, 20))
		expect(wb.getState()).toMatchObject({ running: 'execute', streaming: true, result: { saved: { file: files[0].name } } })
		wb.stop()
		const result = await running
		expect(result).toMatchObject({ ok: true, stopped: 'stopped', saved: { complete: false } })
		expect(files[0].text.split('\n').filter(Boolean)).toHaveLength(result!.rows!)
		const cancelled = workbench(gateway(10))
		expect(await cancelled.saveToFile(disk(true, true).port)).toBeUndefined()
		expect(cancelled.getState().history).toEqual([])
	})

	/** files in a folder chosen once (or not: a dialog each), kept in memory */
	const folderDisk = (direct = true, cancelFolder = false) => {
		const files: { name: string, text: string, closed: boolean, aborted: boolean }[] = []
		let folders = 0
		const sink = (name: string): FileSink => {
			const file = { name, text: '', closed: false, aborted: false }
			files.push(file)
			return { name, write: async text => { file.text += text }, close: async () => { file.closed = true }, abort: async () => { file.aborted = true } }
		}
		const port: FileSinkPort = {
			direct,
			open: async (name: string) => sink(name),
			openFolder: async () => {
				folders++
				return cancelFolder ? undefined : { name: 'exports', path: '/home/me/exports', create: async (name: string) => sink(name) }
			}
		}
		return { port, files, folders: () => folders }
	}
	const lines = (text: string) => text.split('\n').filter(Boolean).map(line => JSON.parse(line).id)

	test('in several files by rows: a folder chosen once, the files named after the entity and the date with their number', async () => {
		const history = memory()
		const wb = workbench(gateway(25), history)
		wb.update({ query: '// the products\nProducts.filter(p => p.id > 0)' })
		const { port, files, folders } = folderDisk()
		const result = await wb.saveToFile(port, { gzip: false, split: { by: 'rows', rows: 10 } })
		expect(folders()).toBe(1)
		expect(files.map(f => f.name)).toEqual([1, 2, 3].map(n => expect.stringMatching(new RegExp(`^Products_\\d{8}-\\d{6}_${n}\\.jsonl$`))))
		expect(files.map(f => lines(f.text).length)).toEqual([10, 10, 5])
		expect(files.flatMap(f => lines(f.text))).toEqual(Array.from({ length: 25 }, (_, i) => i))
		expect(files.every(f => f.closed && !f.aborted)).toBe(true)
		expect(result).toMatchObject({ ok: true, rows: 25, saved: { file: expect.stringMatching(/^exports\/Products_\d{8}-\d{6}_\[1-3\]\.jsonl$/), path: expect.stringMatching(/^\/home\/me\/exports\/Products_.*_\[1-3\]\.jsonl$/), parts: 3, complete: true } })
		expect(wb.getState().history[0].outcome!.file).toMatchObject({ parts: 3, complete: true })
	})

	test('in several files by size (before gzip); a cancelled folder runs nothing; without folders, a dialog per file', async () => {
		// each row {"id":n} and its line break: 9 bytes (n < 10), 10 bytes (n < 100)
		const wb = workbench(gateway(25))
		const { port, files } = folderDisk()
		await wb.saveToFile(port, { gzip: true, split: { by: 'size', bytes: 100 } })
		expect(files.every(f => new TextEncoder().encode(f.text).length <= 100)).toBe(true)
		expect(files.flatMap(f => lines(f.text))).toHaveLength(25)
		expect(files[0].name).toMatch(/_1\.jsonl\.gz$/)
		expect(files.length).toBe(3)
		const cancelled = folderDisk(true, true)
		expect(await workbench(gateway(25)).saveToFile(cancelled.port, { gzip: false, split: { by: 'rows', rows: 10 } })).toBeUndefined()
		expect(cancelled.files).toHaveLength(0)
		// a port without folders: each file opened with open
		const opened: string[] = []
		const plain = disk()
		const port2: FileSinkPort = { direct: true, open: async (name, gzip) => { opened.push(name); return plain.port.open(name, gzip) } }
		await workbench(gateway(25)).saveToFile(port2, { gzip: false, split: { by: 'rows', rows: 20 } })
		expect(opened).toHaveLength(2)
		expect(plain.files.map(f => lines(f.text).length)).toEqual([20, 5])
	})

	test('several files kept in memory (downloads): no total limit, each one holds the most the workbench keeps', async () => {
		const wb = workbench(gateway(95))
		wb.maxStreamRows = 40
		const { port, files } = folderDisk(false)
		expect(await wb.saveToFile(port, { gzip: false, split: { by: 'rows', rows: 1000 } })).toMatchObject({ ok: true, rows: 95, saved: { complete: true, parts: 3 } })
		expect(files.map(f => lines(f.text).length)).toEqual([40, 40, 15])
	})

	test('a query that can\'t be streamed is saved from execute', async () => {
		const api = gateway(0)
		api.stream = async () => { throw Object.assign(new Error('a stream reads'), { name: 'StreamNotSupportedError', status: 422 }) }
		const { port, files } = disk()
		expect(await workbench(api).saveToFile(port)).toMatchObject({ ok: true, rows: 3, saved: { complete: true } })
		expect(files[0].text.split('\n').filter(Boolean)).toHaveLength(3)
	})

	test('BrowserFileSinks for several files: a folder chosen once; downloads without the API; none without folders', async () => {
		const texts: Record<string, string> = {}
		const handle = (name: string) => ({
			name,
			createWritable: async () => ({ write: async (t: string) => { texts[name] = (texts[name] ?? '') + t }, close: async () => undefined, abort: async () => undefined })
		})
		let picked = 0
		const sinks = new BrowserFileSinks({
			showSaveFilePicker: async () => { throw new Error('one dialog per file') },
			showDirectoryPicker: async () => { picked++; return { name: 'exports', getFileHandle: async (name: string) => handle(name) } }
		} as any)
		const folder = (await sinks.openFolder!(false))!
		expect(folder.name).toBe('exports')
		for (const name of ['a_1.jsonl', 'a_2.jsonl']) {
			const file = await folder.create(name, false)
			await file.write(`${name}\n`)
			await file.close()
		}
		expect(picked).toBe(1)
		expect(texts).toEqual({ 'a_1.jsonl': 'a_1.jsonl\n', 'a_2.jsonl': 'a_2.jsonl\n' })
		const cancelled = new BrowserFileSinks({ showSaveFilePicker: async () => undefined, showDirectoryPicker: async () => { await new Promise(resolve => setTimeout(resolve, 350)); throw Object.assign(new Error('no'), { name: 'AbortError' }) } } as any)
		expect(await cancelled.openFolder!(false)).toBeUndefined()
		expect(new BrowserFileSinks({ showSaveFilePicker: async () => undefined } as any).openFolder).toBeUndefined()
		const clicked: string[] = []
		const downloads = new BrowserFileSinks({
			document: { createElement: () => ({ click () { clicked.push((this as any).download) } }) } as any,
			URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined } as any
		})
		const each = (await downloads.openFolder!(false))!
		for (const name of ['b_1.jsonl', 'b_2.jsonl']) {
			const file = await each.create(name, false)
			await file.write('{}\n')
			await file.close()
		}
		expect(clicked).toEqual(['b_1.jsonl', 'b_2.jsonl'])
	})

	test('BrowserFileSinks to the downloads: written to the private disk of the page, without the limit; in memory without it', async () => {
		const disk: Record<string, string> = {}
		const clicked: string[] = []
		const folder = {
			getFileHandle: async (name: string) => ({
				name,
				createWritable: async () => ({ write: async (t: string) => { disk[name] = (disk[name] ?? '') + t }, close: async () => undefined, abort: async () => undefined }),
				getFile: async () => new Blob([disk[name]])
			}),
			removeEntry: async (name: string) => { delete disk[name] }
		}
		const browser = (getDirectory: () => Promise<unknown>) => ({
			showSaveFilePicker: async () => { throw new Error('not asked') },
			navigator: { storage: { getDirectory } },
			URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined },
			document: { createElement: () => { const link = { download: '', click: () => clicked.push(link.download) }; return link } }
		}) as any
		const sinks = new BrowserFileSinks(browser(async () => ({ getDirectoryHandle: async () => folder })), true)
		expect([sinks.asks, sinks.direct]).toEqual([false, true])
		const file = (await sinks.open('a.jsonl', false))!
		expect(file.inMemory).toBeUndefined()
		await file.write('1\n')
		expect(clicked).toEqual([])
		await file.close()
		expect(clicked).toEqual(['a.jsonl'])
		expect(Object.values(disk)).toEqual(['1\n'])
		// one discarded leaves nothing
		const discarded = (await sinks.open('b.jsonl', false))!
		await discarded.write('2\n')
		await discarded.abort()
		expect(Object.values(disk)).toEqual(['1\n'])
		// a private window that lends no disk
		expect((await new BrowserFileSinks(browser(async () => { throw new Error('no') }), true).open('c.jsonl', false))!.inMemory).toBe(true)
	})

	test('BrowserFileSinks: a dialog the browser did not open (it fails at once, or it is not allowed) is a download, with its limit', async () => {
		for (const name of ['AbortError', 'NotAllowedError', 'SecurityError']) {
			const clicked: string[] = []
			const refuse = async () => { throw Object.assign(new Error('no'), { name }) }
			const sinks = new BrowserFileSinks({
				showSaveFilePicker: refuse, showDirectoryPicker: refuse,
				document: { createElement: () => ({ click () { clicked.push((this as any).download) } }) } as any,
				URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined } as any
			} as any)
			expect(await workbench(gateway(25)).saveToFile(sinks)).toMatchObject({ ok: true, rows: 25, saved: { complete: true } })
			const limited = workbench(gateway(95))
			limited.maxStreamRows = 40
			expect(await limited.saveToFile(sinks)).toMatchObject({ ok: true, rows: 40, stopped: 'cut' })
			expect(await workbench(gateway(25)).saveToFile(sinks, { split: { by: 'rows', rows: 10 } })).toMatchObject({ ok: true, rows: 25, saved: { parts: 3 } })
			expect(clicked).toHaveLength(5)
		}
	})

	test('data or options that are not valid: said, and no file is asked for', async () => {
		const wb = workbench(gateway(5))
		const { port, files } = disk()
		wb.update({ data: '{ id: ' })
		expect(await wb.saveToFile(port)).toMatchObject({ ok: false, error: { message: expect.stringContaining('data is not valid JSON') } })
		wb.update({ data: '{}', options: '[' })
		expect(await wb.saveToFile(port, { split: { by: 'rows', rows: 2 } })).toMatchObject({ ok: false })
		expect(wb.getState().executions.query).toMatchObject({ ok: false })
		expect(files).toHaveLength(0)
	})

	test('a failed execution goes to the history too, with its error and its time', async () => {
		const api = new FakeApi() as any
		api.execute = async () => { throw Object.assign(new Error('Unknown entity Nope'), { name: 'SintaxisError', status: 400 }) }
		const wb = workbench(api)
		wb.update({ query: 'Nope' })
		await wb.run('execute')
		expect(wb.getState().history[0]).toMatchObject({ text: 'Nope', outcome: { ok: false, status: 400, error: 'SintaxisError: Unknown entity Nope', durationMs: 5 } })
	})

	test('formatDuration: ms, s, min', () => {
		expect([formatDuration(850.4), formatDuration(4620), formatDuration(45200), formatDuration(65000)]).toEqual(['850 ms', '4.62 s', '45.2 s', '1 min 05 s'])
	})

	test('BrowserFileSinks: written as it comes with the File System Access API (gzip too); cancelled; a download without it', async () => {
		const written: Uint8Array[] = []
		let closed = false
		const writable = () => new (class extends WritableStream<Uint8Array> {
			constructor () { super({ write: chunk => { written.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk) }, close: () => { closed = true } }) }
			async write (data: Uint8Array | string) { const w = this.getWriter(); await w.write(data as any); w.releaseLock() }
			async close () { await super.close() }
		})()
		let cancel = false
		const browser: any = {
			showSaveFilePicker: async (options: any) => {
				if (cancel) {
					// as long as someone takes to close it
					await new Promise(resolve => setTimeout(resolve, 350))
					throw Object.assign(new Error('cancelled'), { name: 'AbortError' })
				}
				return { name: options.suggestedName, createWritable: async () => writable() }
			}
		}
		const sinks = new BrowserFileSinks(browser)
		expect(sinks.direct).toBe(true)
		const plain = (await sinks.open('a.jsonl', false))!
		await plain.write('{"id":1}\n')
		await plain.close()
		expect(new TextDecoder().decode(written[0])).toBe('{"id":1}\n')
		expect(closed).toBe(true)
		written.length = 0
		const zipped = (await sinks.open('a.jsonl.gz', true))!
		await zipped.write('{"id":1}\n')
		await zipped.write('{"id":2}\n')
		await zipped.close()
		const all = new Uint8Array(written.reduce((n, c) => n + c.length, 0))
		written.reduce((at, c) => { all.set(c, at); return at + c.length }, 0)
		const unzipped = await new Response(new Response(all).body!.pipeThrough(new DecompressionStream('gzip'))).text()
		expect(unzipped).toBe('{"id":1}\n{"id":2}\n')
		cancel = true
		expect(await sinks.open('b.jsonl', false)).toBeUndefined()
		// without the API: kept until the end, then downloaded
		const clicked: string[] = []
		const fallback = new BrowserFileSinks({
			document: { createElement: () => ({ click () { clicked.push((this as any).download) } }) } as any,
			URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined } as any
		})
		expect(fallback.direct).toBe(false)
		const download = (await fallback.open('c.jsonl', false))!
		await download.write('{"id":1}\n')
		await download.close()
		expect(clicked).toEqual(['c.jsonl'])
	})
})
