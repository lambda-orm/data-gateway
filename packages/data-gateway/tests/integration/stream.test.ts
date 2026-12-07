// A read in streaming (PERFORMANCE.md PF9, docs/pending/PF9_STREAM_PLAN.md) with real schema workers (a thread and a
// process) and λORM on SQLjs: NDJSON over HTTP (with its end, its errors before and after the first row, compressed),
// query.rows over WebSocket and its cancel, and MCP cutting at mcp.maxRows without reading the rest.
import fs from 'fs'
import os from 'os'
import path from 'path'
import zlib from 'zlib'
import WebSocket from 'ws'
import { Orm } from '@lambdaorm/lib'
import { startSupervisor } from '../../src/lib/infrastructure/build/main'
import { Supervisor } from '../../src/lib/application/runtime/supervisor'
import { YamlFileConfigSource } from '../../src/lib/infrastructure/output/config/yamlFileConfigSource'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { call, freePort } from '../helpers/net'
import { connect } from '../../../client-node/src/lib'

const ROWS = 2500
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const model = (file: string) => `domain:
  entities:
    - name: Items
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: name, type: string, length: 40 }
        - { name: note, type: string, length: 200 }
infrastructure:
  mappings:
    - name: default
  sources:
    - { name: main, dialect: SQLjs, mapping: default, connection: '${file}' }
  stages:
    - name: default
      sources: [{ name: main }]
`

let supervisor: Supervisor
let http: number
let ws: number
let mcp: number

beforeAll(async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-gateway-stream-'))
	for (const schema of ['threads', 'processes']) {
		const workspace = path.join(root, schema)
		fs.mkdirSync(workspace)
		fs.writeFileSync(path.join(workspace, 'lambdaORM.yaml'), model(path.join(workspace, 'items.sqlite')))
		const orm = new Orm()
		await orm.init(path.join(workspace, 'lambdaORM.yaml'))
		await orm.stage.push({ stage: 'default' }).execute()
		await orm.execute('Items.bulkInsert()', Array.from({ length: ROWS }, (_, i) => ({ id: i + 1, name: `item ${i + 1}`, note: 'ñ "quoted"\nline' })), { stage: 'default' })
		await orm.end()
	}
	;[http, ws, mcp] = [await freePort(), await freePort(), await freePort()]
	const file = path.join(root, 'data-gateway.config.yaml')
	fs.writeFileSync(file, `
orm:
  workspacePath: ${root}
  watch: false
  schemas:
    - path: threads
    - path: processes
      runtime: { mode: process }
logger: { level: error }
audit: { enabled: false }
rateLimit: { max: 0 }
# the grace of the stop (10 s, below the 30 s of afterAll): a worker that doesn't stop is terminated and says so
server: { timeout: 10000 }
mcp: { maxRows: 50 }
runtime: { checkConnections: false }
transports:
  http: { port: ${http}, host: 127.0.0.1 }
  webSocket: { port: ${ws}, host: 127.0.0.1 }
  mcpHttp: { port: ${mcp}, host: 127.0.0.1 }
`)
	supervisor = await startSupervisor({ source: new YamlFileConfigSource(file, process.env), env: process.env, bootLogger: new ConsoleLogger('error') })
	const end = Date.now() + 60000
	for (;;) {
		const schemas = await call(`http://127.0.0.1:${http}`, '/schemas').then(r => r.body).catch(() => [])
		if (Array.isArray(schemas) && schemas.length === 2 && schemas.every((s: any) => s.status === 'ready')) break
		if (Date.now() > end) throw new Error(`not ready: ${JSON.stringify(schemas)}`)
		await sleep(100)
	}
}, 90000)

afterAll(() => supervisor?.stop(), 30000)

const ndjson = async (schema: string, body: object, headers: Record<string, string> = {}) => {
	const res = await fetch(`http://127.0.0.1:${http}/${schema}/execute`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson', ...headers }, body: JSON.stringify(body) })
	return { res, text: await res.text() }
}
const lines = (text: string) => text.split('\n').filter(Boolean).map(line => JSON.parse(line))

describe.each(['threads', 'processes'])('a read in streaming, schema in %s', schema => {
	test('HTTP: one row per line, as execute gives them, and the end with how many', async () => {
		const { res, text } = await ndjson(schema, { query: 'Items.map(p => [p.id, p.name, p.note]).sort(p => p.id)', options: { batchSize: 300 } })
		expect(res.status).toBe(200)
		expect(res.headers.get('content-type')).toMatch(/application\/x-ndjson/)
		const all = lines(text)
		expect(all.at(-1)).toEqual({ '@end': { rows: ROWS } })
		const rows = all.slice(0, -1)
		expect(rows).toHaveLength(ROWS)
		expect(rows[0]).toEqual({ id: 1, name: 'item 1', note: 'ñ "quoted"\nline' })
		const executed = await call(`http://127.0.0.1:${http}/${schema}`, '/execute', { body: { query: 'Items.map(p => [p.id, p.name, p.note]).sort(p => p.id)' } })
		expect(rows).toEqual(executed.body)
	})

	test('HTTP: an error before the first row is the usual answer; a write, 422', async () => {
		// as execute answers it, before any row: an entity that doesn't exist
		const wrong = { query: 'Nope.map(p => p.id)' }
		const executed = await call(`http://127.0.0.1:${http}/${schema}`, '/execute', { body: wrong })
		const streamed = await ndjson(schema, wrong)
		expect(executed.status).toBeGreaterThanOrEqual(400)
		expect(streamed.res.status).toBe(executed.status)
		expect(JSON.parse(streamed.text)).toEqual(executed.body)
		const write = await ndjson(schema, { query: 'Items.delete().filter(p => p.id == 0)' })
		expect(write.res.status).toBe(422)
		expect(JSON.parse(write.text)).toMatchObject({ error: 'StreamNotSupportedError' })
		const size = await ndjson(schema, { query: 'Items', options: { batchSize: 0 } })
		expect(size.res.status).toBe(400)
	})

	test('HTTP: maxRows past the first batch is the last line, @error', async () => {
		const { res, text } = await ndjson(schema, { query: 'Items.sort(p => p.id)', options: { batchSize: 100, maxRows: 1000 } })
		// SQLjs has no cursor: λORM reads it whole and the limit is known before the first batch (Postgres, MySQL and
		// MongoDB find it while they read)
		if (res.status === 200) {
			expect(lines(text).at(-1)).toMatchObject({ '@error': { error: 'TooManyRowsError', status: 422 } })
		} else {
			expect(res.status).toBe(422)
		}
	})

	test('HTTP: compressed, as it comes', async () => {
		const res = await fetch(`http://127.0.0.1:${http}/${schema}/execute`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson', 'accept-encoding': 'gzip' }, body: JSON.stringify({ query: 'Items.sort(p => p.id)' }) })
		expect(res.headers.get('content-encoding')).toBe('gzip')
		// fetch decompresses it
		expect(lines(await res.text()).at(-1)).toEqual({ '@end': { rows: ROWS } })
	})

	test('WebSocket: query.rows in batches, then the answer; query.cancel stops it', async () => {
		const socket = new WebSocket(`ws://127.0.0.1:${ws}/${schema}`)
		await new Promise(resolve => socket.once('open', resolve))
		const messages: any[] = []
		socket.on('message', data => messages.push(JSON.parse(String(data))))
		socket.send(JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'query.stream', params: { query: 'Items.sort(p => p.id)', options: { batchSize: 1000 } } }))
		const end = Date.now() + 10000
		while (!messages.some(m => m.id === 'a') && Date.now() < end) await sleep(20)
		const batches = messages.filter(m => m.method === 'query.rows')
		expect(batches.map(m => m.params.rows.length)).toEqual([1000, 1000, 500])
		expect(batches[0].params).toMatchObject({ id: 'a', rows: expect.arrayContaining([expect.objectContaining({ id: 1 })]) })
		expect(messages.find(m => m.id === 'a').result).toEqual({ rows: ROWS })
		// cancel after the first batch: no more rows, the answer says it
		messages.length = 0
		socket.send(JSON.stringify({ jsonrpc: '2.0', id: 'b', method: 'query.stream', params: { query: 'Items.sort(p => p.id)', options: { batchSize: 1 } } }))
		while (!messages.some(m => m.method === 'query.rows') && Date.now() < end + 10000) await sleep(5)
		socket.send(JSON.stringify({ jsonrpc: '2.0', id: 'c', method: 'query.cancel', params: { id: 'b' } }))
		while (!messages.some(m => m.id === 'b') && Date.now() < end + 10000) await sleep(20)
		expect(messages.find(m => m.id === 'b').result).toMatchObject({ cancelled: true })
		expect(messages.filter(m => m.method === 'query.rows').length).toBeLessThan(ROWS)
		socket.close()
	})

	test('a client that leaves: its stream stops, and the schema goes on answering', async () => {
		const controller = new AbortController()
		const res = await fetch(`http://127.0.0.1:${http}/${schema}/execute`, { method: 'POST', signal: controller.signal, headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' }, body: JSON.stringify({ query: 'Items', options: { batchSize: 1 } }) })
		const reader = res.body!.getReader()
		await reader.read()
		controller.abort()
		await sleep(200)
		expect((await call(`http://127.0.0.1:${http}/${schema}`, '/execute', { body: { query: 'Items.filter(p => p.id == 1).map(p => p.name)' } })).body).toEqual([{ name: 'item 1' }])
	})

	test('MCP: orm_execute cuts at mcp.maxRows (50) reading at most 51 rows', async () => {
		const res = await fetch(`http://127.0.0.1:${mcp}/${schema}/mcp`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'orm_execute', arguments: { query: 'Items.sort(p => p.id)' } } })
		})
		const text = await res.text()
		const json = JSON.parse(text.startsWith('{') ? text : text.split('\n').find(l => l.startsWith('data:'))!.slice(5))
		const value = JSON.parse(json.result.content[0].text)
		expect(value).toMatchObject({ truncated: true, returned: 50, total: 51, atLeast: true })
		expect(value.rows).toHaveLength(50)
		expect(value.rows[49]).toMatchObject({ id: 50 })
	})
})

test('the NDJSON is the same compressed or not (br)', async () => {
	const plain = await ndjson('threads', { query: 'Items.sort(p => p.id)' })
	const res = await fetch(`http://127.0.0.1:${http}/threads/execute`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson', 'accept-encoding': 'br' }, body: JSON.stringify({ query: 'Items.sort(p => p.id)' }) })
	expect(res.headers.get('content-encoding')).toBe('br')
	expect(await res.text()).toBe(plain.text)
	expect(zlib).toBeDefined()
})

test.each(['http', 'ws'])('the Node client: stream() over %s, and breaking the loop stops it', async scheme => {
	const client = await connect(`${scheme}://127.0.0.1:${scheme === 'http' ? http : ws}/threads`)
	try {
		let n = 0
		for await (const row of client.stream('Items.sort(p => p.id)', {}, { batchSize: 500 })) {
			n++
			if (n === 1) expect(row).toMatchObject({ id: 1, name: 'item 1' })
		}
		expect(n).toBe(ROWS)
		let taken = 0
		for await (const _row of client.stream('Items', {}, { batchSize: 1 })) if (++taken === 3) break
		expect(taken).toBe(3)
		await expect((async () => { for await (const _row of client.stream('Items.delete().filter(p => p.id == 0)')) { /* none */ } })()).rejects.toMatchObject({ status: 422, errorName: 'StreamNotSupportedError' })
		expect(await client.execute('Items.filter(p => p.id == 2).map(p => p.name)')).toEqual([{ name: 'item 2' }])
	} finally {
		await client.close()
	}
})
