// Domain and application of the library without React: actions by permission, results, parameters, history, workbench.
import { describe, expect, test, vi } from 'vitest'
import { availability } from '../src/domain/operations'
import { columnsOf, fromYaml, isTable, measure, toTsv, toYaml } from '../src/domain/results'
import { addToHistory, applySuggestion, dataFromParameters, markerFromError, parseObject } from '../src/domain/workspace'
import { WorkbenchController } from '../src/application/workbench'
import { HistoryPort } from '../src/application/ports'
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

	test('parameters complete the data; history keeps the newest once; markers', () => {
		expect(dataFromParameters([{ name: 'minPrice', type: 'decimal' }, { name: 'entity.name', type: 'string' }, { name: 'id', type: 'integer' }], { id: 7 }))
			.toEqual({ id: 7, minPrice: 0, entity: { name: '' } })
		expect(() => parseObject('[1]', 'data')).toThrow('data must be a JSON object')
		expect(() => parseObject('{x', 'data')).toThrow(/data is not valid JSON/)
		const a = { mode: 'query' as const, text: 'A', data: '{}', options: '{}', at: '1' }
		const b = { ...a, text: 'B', at: '2' }
		expect(addToHistory(addToHistory([a], b), { ...a, at: '3' }).map(e => e.text + e.at)).toEqual(['A3', 'B2'])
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
		expect(history.saved['northwind/v1']).toEqual([expect.objectContaining({ mode: 'query', text: 'Products.filter(p => p.price > minPrice)' })])
		for (const op of ['plan', 'metadata', 'model', 'constraints'] as const) expect((await wb.run(op))!.ok).toBe(true)
		expect(results).toHaveLength(5)
		wb.update({ topic: 'jobs', chunk: '50' })
		expect((await wb.run('executeQueued'))!.value).toBe('queue-1')
		expect(api.calls.at(-1)!.args[1]).toEqual({ topic: 'jobs', query: 'Products.filter(p => p.price > minPrice)', data: { minPrice: 10 }, chunk: 50, options: { stage: 'default' } })
		wb.update({ mode: 'script', script: 'orm.execute("Products")' })
		expect((await wb.run('executeScript'))!.value).toBe(7)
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
})
