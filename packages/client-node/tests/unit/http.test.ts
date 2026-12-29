// The calls over a connection of HTTP, with a gateway of this test
import http from 'node:http'
import { AddressInfo } from 'node:net'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { connect, GatewayError } from '../../src/lib'
import { plain } from '../../src/lib/transports/http'

type Handler = (request: http.IncomingMessage, response: http.ServerResponse, body: string) => void
let server: http.Server
let connections: number

const listen = async (handler: Handler): Promise<string> => {
	connections = 0
	server = http.createServer((request, response) => {
		let body = ''
		request.setEncoding('utf8').on('data', piece => { body += piece }).on('end', () => handler(request, response, body))
	})
	server.on('connection', () => connections++)
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}/northwind`
}
afterEach(() => new Promise(resolve => {
	jest.restoreAllMocks()
	server.close(resolve)
	server.closeAllConnections()
}))

const json = (response: http.ServerResponse, value: unknown, status = 200) =>
	response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
const failure = async (promise: Promise<unknown>): Promise<GatewayError> => {
	try { await promise } catch (e) { return e as GatewayError }
	throw new Error('it did not fail')
}

test('the data arrives as it is, without what is undefined, and the connection is used again', async () => {
	const bodies: any[] = []
	const gw = await connect(await listen((_, response, body) => { bodies.push(JSON.parse(body)); json(response, [{ name: 'ñandú €' }]) }), { apiKey: 'k' })
	const at = new Date('2022-07-30T10:15:54.000Z')
	for (let i = 0; i < 5; i++) expect(await gw.execute('Q', { name: 'ñ', at, no: undefined })).toEqual([{ name: 'ñandú €' }])
	expect(bodies[4]).toEqual({ query: 'Q', data: { name: 'ñ', at: at.toISOString() } })
	expect(connections).toBe(1)
	await gw.close()
})

test.each([['gzip', zlib.gzipSync], ['br', zlib.brotliCompressSync]])('an answer compressed with %s', async (name, compress) => {
	const rows = Array.from({ length: 5000 }, (_, id) => ({ id, name: `é${id}` }))
	const gw = await connect(await listen((request, response) => {
		expect(request.headers['accept-encoding']).toContain(name)
		response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': name }).end(compress(Buffer.from(JSON.stringify(rows))))
	}))
	expect(await gw.execute('Q')).toEqual(rows)
})

test('an error of the gateway, one that is not JSON, and a 204', async () => {
	const url = await listen((_, response, body) => {
		if (body.includes('unique')) json(response, { error: 'ExecutionError', code: '23505', message: 'duplicate' }, 409)
		else if (body.includes('html')) response.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>')
		else response.writeHead(204).end()
	})
	const gw = await connect(url)
	expect(await failure(gw.execute('unique'))).toMatchObject({ code: 'unique', status: 409, message: 'duplicate' })
	expect(await failure(gw.execute('html'))).toMatchObject({ code: 'transport' })
	expect(await gw.execute('none')).toBeNull()
})

test.each(['before its headers', 'between its rows'])('the timeout, %s', async when => {
	const gw = await connect(await listen((_, response) => {
		if (when !== 'before its headers') response.writeHead(200, { 'Content-Type': 'application/json' }).write('[{"id":1},')
	}), { timeout: 100 })
	expect(await failure(gw.execute('Q'))).toMatchObject({ code: 'timeout', operation: 'execute' })
})

test('an answer cut, and a refused connection', async () => {
	const url = await listen((_, response) => {
		response.writeHead(200, { 'Content-Length': '100' }).write('[{"id":1},')
		setTimeout(() => response.destroy(), 20)
	})
	expect(await failure((await connect(url)).execute('Q'))).toMatchObject({ code: 'transport' })
	const closed = await connect('http://127.0.0.1:1/northwind')
	expect(await failure(closed.execute('Q'))).toMatchObject({ code: 'transport', message: expect.stringContaining('ECONNREFUSED') })
})

test('a redirection is followed, as fetch does', async () => {
	const gw = await connect(await listen((request, response, body) => {
		if (request.url === '/northwind/execute') response.writeHead(307, { Location: '/other/execute' }).end()
		else json(response, { url: request.url, query: JSON.parse(body).query })
	}))
	expect(await gw.execute('Q')).toEqual({ url: '/other/execute', query: 'Q' })
})

test('a fetch of the program is the one that sends', async () => {
	const gw = await connect(await listen((_, response) => json(response, 'the server')))
	jest.spyOn(global, 'fetch').mockResolvedValue(new Response('"mine"', { headers: { 'content-type': 'application/json' } }))
	expect(await gw.execute('Q')).toBe('mine')
	jest.restoreAllMocks()
	expect(await gw.execute('Q')).toBe('the server')
})

test('a dispatcher of the program is the one that sends', async () => {
	const gw = await connect(await listen((_, response) => json(response, 'ok')))
	const symbol = Symbol.for('undici.globalDispatcher.1')
	const before = Object.getOwnPropertyDescriptor(globalThis, symbol)
	const fetched = jest.spyOn(http, 'request')
	Object.defineProperty(globalThis, symbol, { value: {}, configurable: true, writable: true })
	try {
		expect(await gw.execute('Q')).toBe('ok')
		expect(fetched).not.toHaveBeenCalled()
	} finally {
		if (before) Object.defineProperty(globalThis, symbol, before)
		else delete (globalThis as any)[symbol]
	}
	expect(await gw.execute('Q')).toBe('ok')
	expect(fetched).toHaveBeenCalledTimes(1)
})

test('the dispatcher of Node is known from one of the program', () => {
	// the one of the process: jest has another globalThis
	const own = vm.runInThisContext("new Headers(); globalThis[Symbol.for('undici.globalDispatcher.1')]")
	const Agent = own.constructor
	expect(plain(undefined)).toBe(true)
	expect(plain(own)).toBe(true)
	expect(plain(new Agent())).toBe(true)
	expect(plain(new Agent({ connect: { rejectUnauthorized: false } }))).toBe(false)
	expect(plain(new Agent({ headersTimeout: 1 }))).toBe(false)
	expect(plain(new Agent({ factory: () => own }))).toBe(false)
	expect(plain(own.compose((dispatch: any) => dispatch))).toBe(false)
	expect(plain(new (class ProxyAgent extends Agent {})())).toBe(false)
	expect(plain({})).toBe(false)
})
