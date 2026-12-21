// The context of the trace (W3C traceparent) of each request: in the header over HTTP, in params._meta over a WebSocket.
import { createServer, IncomingHttpHeaders, Server } from 'node:http'
import { AddressInfo } from 'node:net'
import { context, trace, TraceFlags } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { activeTraceparent, parseConnection } from '../../src/lib'
import { RestTransport } from '../../src/lib/transports/rest'
import { McpHttpTransport, McpWebSocketTransport } from '../../src/lib/transports/mcp'
import { WebSocketTransport } from '../../src/lib/transports/webSocket'

const TRACE = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
const OTHER = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01'

describe('REST: the header traceparent (a local HTTP server)', () => {
	let server: Server
	let seen: IncomingHttpHeaders[]
	let base: string

	beforeAll(async () => {
		server = createServer((request, response) => {
			seen.push(request.headers)
			request.resume()
			request.on('end', () => { response.writeHead(200, { 'content-type': 'application/json' }); response.end('[]') })
		})
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/northwind`
	})
	afterAll(async () => { await new Promise(resolve => server.close(resolve)) })
	beforeEach(() => { seen = [] })

	test('asked on every request: the one of the moment', async () => {
		const traces = [TRACE, OTHER]
		const rest = new RestTransport(parseConnection(base, { apiKey: 'k', traceparent: () => traces.shift() }, {}))
		await rest.call('execute', { query: 'Products' })
		await rest.call('execute', { query: 'Products' })
		expect(seen.map(h => h.traceparent)).toEqual([TRACE, OTHER])
		expect(seen[0]['x-api-key']).toBe('k')
	})

	test('without a function, the active span of OpenTelemetry', async () => {
		const manager = new AsyncLocalStorageContextManager().enable()
		context.setGlobalContextManager(manager)
		try {
			const span = trace.wrapSpanContext({ traceId: '4bf92f3577b34da6a3ce929d0e0e4736', spanId: '00f067aa0ba902b7', traceFlags: TraceFlags.SAMPLED })
			const rest = new RestTransport(parseConnection(base, {}, {}))
			await context.with(trace.setSpan(context.active(), span), () => rest.call('execute', { query: 'Products' }))
			await rest.call('execute', { query: 'Products' })
			expect(seen.map(h => h.traceparent)).toEqual([TRACE, undefined])
			expect(activeTraceparent()).toBeUndefined()
		} finally {
			context.disable()
		}
	})

	test('none, empty or a function that throws: no header, and the request goes on', async () => {
		for (const traceparent of [undefined, () => null, () => '', () => { throw new Error('no span') }]) {
			const rest = new RestTransport(parseConnection(base, { traceparent }, {}))
			expect(await rest.call('execute', { query: 'Products' })).toEqual([])
		}
		expect(seen.map(h => h.traceparent)).toEqual([undefined, undefined, undefined, undefined])
	})

	test('with a token given by a function', async () => {
		const rest = new RestTransport(parseConnection(base, { token: async () => 'jwt', traceparent: () => TRACE }, {}))
		await rest.call('execute', { query: 'Products' })
		expect(seen[0]).toMatchObject({ authorization: 'Bearer jwt', traceparent: TRACE })
	})
})

describe('MCP over HTTP: the header traceparent', () => {
	afterEach(() => jest.restoreAllMocks())

	test('in the POST of each message, not in its body', async () => {
		const requests: RequestInit[] = []
		jest.spyOn(global, 'fetch').mockImplementation(async (_url: any, init: any) => {
			requests.push(init)
			return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '7' }] } }), { status: 200, headers: { 'content-type': 'application/json' } })
		})
		const mcp = new McpHttpTransport(parseConnection('mcp+http://gw/northwind', { traceparent: () => TRACE }, {}))
		expect(await mcp.call('execute', { query: 'x' })).toBe(7)
		expect((requests[0].headers as Record<string, string>).traceparent).toBe(TRACE)
		expect(JSON.parse(String(requests[0].body)).params._meta).toBeUndefined()
	})
})

describe('WebSocket: params._meta.traceparent of each message', () => {
	/** a WebSocket that opens at once, records what is sent and answers each request with its params */
	class FakeSocket {
		static last: FakeSocket
		readyState = 0
		sent: any[] = []
		onopen?: () => void
		onmessage?: (event: { data: string }) => void
		onerror?: () => void
		onclose?: () => void
		constructor (public url: string, public options: { headers: Record<string, string> }) {
			FakeSocket.last = this
			setTimeout(() => { this.readyState = 1; this.onopen?.() })
		}

		send (text: string) {
			const message = JSON.parse(text)
			this.sent.push(message)
			if (message.id !== undefined) setTimeout(() => this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', id: message.id, result: message.params ?? null }) }))
		}

		close () { this.readyState = 3; this.onclose?.() }
	}
	const original = (global as any).WebSocket
	beforeAll(() => { (global as any).WebSocket = FakeSocket })
	afterAll(() => { (global as any).WebSocket = original })

	test('JSON-RPC: in the handshake and in the _meta of each request, the caller\'s params untouched', async () => {
		const traces = [TRACE, OTHER, undefined]
		const ws = new WebSocketTransport(parseConnection('ws://gw/northwind', { traceparent: () => traces.shift() }, {}))
		await ws.open()
		const socket = FakeSocket.last
		expect(socket.options.headers.traceparent).toBe(TRACE)
		const data = { a: 1 }
		await ws.call('execute', { query: 'Products', data })
		await ws.call('execute', { query: 'Products', data })
		expect(socket.sent[0].params._meta).toEqual({ traceparent: OTHER })
		expect(socket.sent[0].params.data).toEqual({ a: 1 })
		// no traceparent at the moment: no _meta
		expect(socket.sent[1].params._meta).toBeUndefined()
		expect(data).toEqual({ a: 1 })
		await ws.close()
	})

	test('MCP over a WebSocket: in the _meta of its requests', async () => {
		const mcp = new McpWebSocketTransport(parseConnection('mcp+ws://gw/northwind', { traceparent: () => TRACE }, {}))
		await mcp.open()
		const socket = FakeSocket.last
		const initialize = socket.sent.find(m => m.method === 'initialize')
		expect(initialize.params._meta).toEqual({ traceparent: TRACE })
		expect(initialize.params.protocolVersion).toBeDefined()
		await mcp.close()
	})
})
