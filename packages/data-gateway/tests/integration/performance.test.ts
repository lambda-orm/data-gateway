// PERFORMANCE.md (core) PF2, PF7, PF12. PF2: a result the transport only sends travels as the bytes the schema worker serialized, through a
// real channel (a MessageChannel, as in thread mode), the schema router and the HTTP and WebSocket transports.
import { createHash } from 'crypto'
import httpClient from 'http'
import zlib from 'zlib'
import { MessageChannel } from 'worker_threads'
import WebSocket from 'ws'
import { ChannelDispatcher } from '../../src/lib/application/runtime/channelDispatcher'
import { SchemaRouter } from '../../src/lib/application/runtime/schemaRouter'
import { InlineSchemaDirectory } from '../../src/lib/application/runtime/inlineSchemaDirectory'
import { DataGatewayMcpServer } from '../../src/lib/application/mcp/dataGatewayMcpServer'
import { gatewayTools } from '../../src/lib/application/mcp/gatewayTools'
import { ToolCatalog } from '../../src/lib/application/mcp/toolCatalog'
import { SerializedJson } from '../../src/lib/domain/runtime/serializedJson'
import { receiveOnPort } from '../../src/lib/infrastructure/input/channel/channelReceivers'
import { HttpTransport } from '../../src/lib/infrastructure/input/http/httpTransport'
import { WebSocketTransport } from '../../src/lib/infrastructure/input/websocket/webSocketTransport'
import { BearerAuthenticator } from '../../src/lib/infrastructure/output/auth/authenticators'
import { MessagePortChannel } from '../../src/lib/infrastructure/output/channel/channelClients'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { NoMetrics } from '../../src/lib/infrastructure/output/metrics/promClientMetrics'
import { fakeGateway, FixedClock, GatewayFixture } from '../helpers/fakes'
import { call } from '../helpers/net'
import { ownRoles, withGrants } from '../helpers/roles'

const { users, roles } = ownRoles([
	{ name: 'agent', value: 'agent-token', permissions: ['read'] },
	{ name: 'backend', value: 'backend-token', permissions: ['read', 'write', 'script', 'queue'] }
], [''])
const agent = { Authorization: 'Bearer agent-token' }
const logger = new ConsoleLogger('error')

describe('results the transports only send, as the bytes of the schema worker (PF2)', () => {
	let fixture: GatewayFixture
	let router: SchemaRouter
	let http: HttpTransport
	let ws: WebSocketTransport
	let base: string
	const seen: { serialized?: boolean }[] = []

	beforeAll(async () => {
		fixture = fakeGateway({ scoped: true })
		const mcp = new DataGatewayMcpServer(new ToolCatalog(gatewayTools(fixture.gateway)), fixture.orm, { name: 'x', version: '1', pageSize: 50, maxRows: 500 })
		const { port1, port2 } = new MessageChannel()
		receiveOnPort(port2, new ChannelDispatcher(fixture.gateway, mcp, 0, logger))
		const channel = new MessagePortChannel(port1)
		const request = channel.request.bind(channel)
		channel.request = async (r) => {
			const result = await request(r)
			seen.push({ serialized: result instanceof SerializedJson })
			return result
		}
		router = withGrants(new SchemaRouter([{
			path: '', transports: ['http', 'webSocket'], maxConcurrent: 0, timeout: 2000,
			authenticators: { http: new BearerAuthenticator(users), webSocket: new BearerAuthenticator(users) }
		}], new FixedClock(), '9.9.9'), roles)
		router.connect('', channel, { name: 'n', version: '1', instructions: '' })
		router.setState({ path: '', status: 'ready', since: 'now', restarts: 0 })
		http = new HttpTransport({ port: 0, host: '127.0.0.1', basePath: '', requestBodySize: '1mb', rateLimit: { windowMs: 1000, max: 0 }, swaggerEnabled: false, compression: { enabled: true, threshold: 1024 } },
			{ directory: router, metrics: new NoMetrics(), logger })
		await http.start()
		base = `http://127.0.0.1:${http.address!.port}`
		ws = new WebSocketTransport({ port: 0, host: '127.0.0.1', basePath: '', maxConnections: 5, maxPayload: 1024 * 1024, asyncapiEnabled: false },
			{ directory: router, logger, rootAuthenticator: new BearerAuthenticator(users) })
		await ws.start()
	})
	afterAll(async () => {
		router.closeAll()
		await http.stop()
		await ws.stop()
	})
	beforeEach(() => { seen.length = 0 })

	test('HTTP execute: the bytes as JSON, its ETag the hash of the same JSON as before, 304', async () => {
		fixture.orm.executeResult = [{ id: 1, name: 'ñandú' }, { id: 2 }]
		const first = await call(base, '/execute', { body: { query: 'Products' }, headers: agent })
		expect(first.status).toBe(200)
		expect(first.body).toEqual([{ id: 1, name: 'ñandú' }, { id: 2 }])
		expect(first.headers.get('content-type')).toMatch(/^application\/json/)
		expect(seen).toEqual([{ serialized: true }])
		const etag = `W/"${createHash('sha1').update(JSON.stringify(first.body)).digest('base64url')}"`
		expect(first.headers.get('etag')).toBe(etag)
		const again = await call(base, '/execute', { body: { query: 'Products' }, headers: { ...agent, 'If-None-Match': etag } })
		expect(again.status).toBe(304)
		fixture.orm.executeResult = [{ id: 1 }]
	})

	test('HTTP: a result the edge reads (execute-queued, the schema) is not serialized', async () => {
		const queued = await call(base, '/execute-queued', { body: { topic: 't', query: 'Products' }, headers: { Authorization: 'Bearer backend-token' } })
		expect(queued.status).toBe(200)
		expect(typeof queued.body).toBe('string')
		expect((await call(base, '/entities', { headers: agent })).status).toBe(200)
		expect(seen.every(s => !s.serialized)).toBe(true)
	})

	test('WebSocket query.execute: the bytes inside the JSON-RPC answer, a text frame', async () => {
		const socket = new WebSocket(`ws://127.0.0.1:${ws.address!.port}/`, { headers: agent })
		await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
		const answer = await new Promise<{ text: string, binary: boolean }>(resolve => {
			socket.once('message', (data, binary) => resolve({ text: data.toString(), binary }))
			socket.send(JSON.stringify({ jsonrpc: '2.0', id: 'a"1', method: 'query.execute', params: { query: 'Products' } }))
		})
		socket.close()
		expect(answer.binary).toBe(false)
		expect(JSON.parse(answer.text)).toEqual({ jsonrpc: '2.0', id: 'a"1', result: [{ id: 1 }] })
		expect(seen).toEqual([{ serialized: true }])
	})

	// PF7: the bytes of the worker, compressed as the client accepts
	const post = (path: string, body: unknown, headers: Record<string, string>) => new Promise<{ status: number, headers: httpClient.IncomingHttpHeaders, body: Buffer }>((resolve, reject) => {
		const req = httpClient.request(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...agent, ...headers } }, res => {
			const chunks: Buffer[] = []
			res.on('data', c => chunks.push(c))
			res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }))
		})
		req.on('error', reject)
		req.end(JSON.stringify(body))
	})

	test('HTTP: a large answer compressed (br, gzip) as accepted, with the same ETag; small or not accepted, as it is', async () => {
		const rows = Array.from({ length: 500 }, (_, id) => ({ id, name: 'Georgi Facello' }))
		fixture.orm.executeResult = rows
		const plain = await post('/execute', { query: 'Products' }, {})
		expect(plain.headers['content-encoding']).toBeUndefined()
		expect(plain.headers.vary).toMatch(/Accept-Encoding/)
		expect(JSON.parse(plain.body.toString())).toEqual(rows)
		const br = await post('/execute', { query: 'Products' }, { 'accept-encoding': 'gzip, br' })
		expect(br.headers['content-encoding']).toBe('br')
		expect(br.body.length).toBeLessThan(plain.body.length / 5)
		expect(JSON.parse(zlib.brotliDecompressSync(br.body).toString())).toEqual(rows)
		expect(br.headers.etag).toBe(plain.headers.etag)
		const gz = await post('/execute', { query: 'Products' }, { 'accept-encoding': 'gzip' })
		expect(gz.headers['content-encoding']).toBe('gzip')
		expect(JSON.parse(zlib.gunzipSync(gz.body).toString())).toEqual(rows)
		fixture.orm.executeResult = [{ id: 1 }]
		const small = await post('/execute', { query: 'Products' }, { 'accept-encoding': 'br' })
		expect(small.headers['content-encoding']).toBeUndefined()
		expect(JSON.parse(small.body.toString())).toEqual([{ id: 1 }])
	})
})

describe('PF12: keep-alive and the rate limit by the client behind a proxy', () => {
	test('the address X-Forwarded-For says, only from a trusted proxy; the keep-alive of the configuration', async () => {
		const fixture = fakeGateway({ scoped: true })
		const start = async (trustedProxies: string[]) => {
			const transport = new HttpTransport({
				port: 0, host: '127.0.0.1', basePath: '', requestBodySize: '1mb', rateLimit: { windowMs: 60000, max: 2 }, swaggerEnabled: false,
				server: { keepAliveTimeoutMs: 65000, headersTimeoutMs: 66000 }, trustedProxies
			}, {
				directory: withGrants(new InlineSchemaDirectory([{ path: '', gateway: fixture.gateway, mcp: undefined as any, transports: ['http'], authenticators: { http: new BearerAuthenticator(users) } }], new FixedClock(), '9.9.9'), roles),
				metrics: new NoMetrics(),
				logger
			})
			await transport.start()
			return transport
		}
		const behind = await start(['127.0.0.1'])
		const direct = await start([])
		try {
			expect((behind as any).server.keepAliveTimeout).toBe(65000)
			expect((behind as any).server.headersTimeout).toBe(66000)
			const ping = (transport: HttpTransport, client: string) => call(`http://127.0.0.1:${transport.address!.port}`, '/version', { headers: { ...agent, 'X-Forwarded-For': client } })
			expect((await ping(behind, '1.1.1.1')).status).toBe(200)
			expect((await ping(behind, '1.1.1.1')).status).toBe(200)
			expect((await ping(behind, '1.1.1.1')).status).toBe(429)
			// another client behind the same proxy has its own limit
			expect((await ping(behind, '2.2.2.2')).status).toBe(200)
			// without trusted proxies the header is not believed: every request is of 127.0.0.1
			expect((await ping(direct, '1.1.1.1')).status).toBe(200)
			expect((await ping(direct, '2.2.2.2')).status).toBe(200)
			expect((await ping(direct, '3.3.3.3')).status).toBe(429)
		} finally {
			await behind.stop()
			await direct.stop()
		}
	})
})
