// The rows in binary (docs/ROWS_FORMAT.md), written here byte by byte
import http from 'node:http'
import { AddressInfo } from 'node:net'
import zlib from 'node:zlib'
import { connect, GatewayError } from '../../src/lib'
import { readRows, RowsError } from '../../src/lib/transports/rows'

const START = [0x4c, 0x52, 1]
const KIND = 'application/vnd.lambdaorm.rows'
const varint = (n: bigint | number): number[] => {
	const bytes: number[] = []
	for (let left = BigInt(n); ; left >>= 7n) {
		if (left < 128n) return [...bytes, Number(left)]
		bytes.push(Number(left & 127n) | 128)
	}
}
const zigzag = (n: bigint | number) => varint(BigInt.asUintN(64, (BigInt(n) << 1n) ^ (BigInt(n) >> 63n)))
const utf8 = (text: string) => [...Buffer.from(text)]
const text = (value: string) => {
	const bytes = utf8(value)
	return bytes.some(b => b > 127) ? [5, ...varint(bytes.length), ...bytes] : bytes.length < 64 ? [0x40 | bytes.length, ...bytes] : [6, ...varint(bytes.length), ...bytes]
}
const shape = (number: number, names: string[]) => [0x0c, number, names.length, ...names.flatMap(n => [...varint(utf8(n).length), ...utf8(n)])]
const double = (n: number) => { const b = Buffer.alloc(9, 4); b.writeDoubleLE(n, 1); return [...b] }
const answer = (...values: number[][]) => Buffer.from([...START, ...values.flat()])

/** Two batches; in the first, two orders have the same customer */
const ORDERS = answer([0x0a, 0x11],
	shape(0, ['id', 'total', 'at', 'day', 'customer', 'tags', 'paid']),
	[0x0d, 0, 0x81], double(1.5), [7, ...zigzag(Date.parse('2022-07-30T10:15:54.007Z'))], [8, ...zigzag(-1)],
	[0x0e, 0], shape(1, ['id', 'name']), [0x0d, 1, 0x87], text('ña'), [9, 2], text('a'), text('b'), [2],
	[0x0d, 0, 3, ...zigzag(300), 3, ...zigzag(-2), 0, 0, 0x0f, 0, 9, 0, 1],
	[0x11], shape(0, ['id']), [0x0d, 0, 0x85], [0x0b])
const ORDERS_JSON = [
	{ id: 1, total: 1.5, at: '2022-07-30T10:15:54.007Z', day: '1969-12-31', customer: { id: 7, name: 'ña' }, tags: ['a', 'b'], paid: true },
	{ id: 300, total: -2, at: null, day: null, customer: { id: 7, name: 'ña' }, tags: [], paid: false },
	{ id: 5 }
]

test('the values are the ones of the JSON, in its order, and an object of several rows is another one in each', () => {
	const rows = readRows(ORDERS)
	expect(JSON.stringify(rows)).toBe(JSON.stringify(ORDERS_JSON))
	expect(rows[0].customer).not.toBe(rows[1].customer)
})

test.each([0, 127, 128, -1, -128, 2 ** 31, -(2 ** 31) - 1, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 2n ** 63n - 1n, -(2n ** 63n), 2n ** 53n + 3n])('the integer %s', n => {
	expect(readRows(answer([3, ...zigzag(n)]))).toBe(Number(n))
})

test.each(['1970-01-01T00:00:00.000Z', '1969-12-31T23:59:59.999Z', '2024-02-29T00:00:00.000Z', '0001-01-01T00:00:00.000Z', '9999-12-31T23:59:59.999Z', '2022-07-30T01:02:03.004Z'])('the instant %s', at => {
	for (let i = 0; i < 2; i++) expect(readRows(answer([7, ...zigzag(Date.parse(at))]))).toBe(at)
	expect(readRows(answer([8, ...zigzag(Math.floor(Date.parse(at) / 86400000))]))).toBe(at.slice(0, 10))
})

test('many texts, short and long, ASCII and not', () => {
	const values = Array.from({ length: 6000 }, (_, i) => i === 3000 ? 'x'.repeat(100000) : (i % 7 ? 'abc ' : 'ñ€😀 ').repeat(i % 23) + i)
	expect(readRows(answer([9, ...varint(values.length)], values.flatMap(text)))).toEqual(values)
})

test.each(['with code from texts', 'without it'])('names that are not usual, %s', how => {
	const names = ['__proto__', 'a"b', "it's", '\u2028', 'constructor', '1', `${how} \${value()} \\`]
	const real = globalThis.Function
	if (how === 'without it') globalThis.Function = function () { throw new EvalError('forbidden') } as any
	try {
		const row = readRows(answer(shape(0, names), [0x0d, 0], names.map((_, i) => 0x80 + i)))
		expect(JSON.stringify(row)).toBe(JSON.stringify(JSON.parse(`{${names.map((n, i) => `${JSON.stringify(n)}:${i}`).join(',')}}`)))
		expect(Object.getPrototypeOf(row)).toBe(Object.prototype)
	} finally { globalThis.Function = real }
})

test('an answer cut anywhere is an error, and the next one is read well', () => {
	for (let length = 0; length < ORDERS.length; length++) expect(() => readRows(ORDERS.subarray(0, length))).toThrow()
	expect(readRows(ORDERS)).toEqual(ORDERS_JSON)
})

test('what is not the format', () => {
	expect(() => readRows(Buffer.from('[{"id":1}]'))).toThrow('not rows in binary')
	expect(() => readRows(Buffer.from([0x4c, 0x52, 2, 0]))).toThrow('another version')
	for (const bytes of [[0x20], [0x0d, 3], [0x0f, 3], [3, ...Array(12).fill(0xff)]]) expect(() => readRows(answer(bytes, Array(20).fill(0)))).toThrow('not rows in binary')
	expect(() => readRows(answer([0x0a, 0x81, 0x10], text('{"message":"m"}')))).toThrow(RowsError)
})

describe('over HTTP', () => {
	let server: http.Server
	const accepts: (string | undefined)[] = []
	const listen = async (handler: (response: http.ServerResponse, url: string) => void): Promise<string> => {
		accepts.length = 0
		server = http.createServer((request, response) => { accepts.push(request.headers.accept); request.resume().on('end', () => handler(response, request.url!)) })
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
		return `http://127.0.0.1:${(server.address() as AddressInfo).port}/northwind`
	}
	const fetched = globalThis.fetch
	afterEach(() => { globalThis.fetch = fetched; server.close(); server.closeAllConnections() })
	const failure = async (promise: Promise<unknown>): Promise<GatewayError> => {
		try { await promise } catch (e) { return e as GatewayError }
		throw new Error('it did not fail')
	}

	test.each(['node:http', 'fetch'])('the queries ask for them, and the other operations do not; by %s', async by => {
		if (by === 'fetch') globalThis.fetch = (input: any, init: any) => fetched(input, init)
		const gw = await connect(await listen((response, url) => {
			if (url.endsWith('/plan')) { response.writeHead(200, { 'Content-Type': 'application/json' }).end('[]'); return }
			response.writeHead(200, { 'Content-Type': KIND })
			for (let i = 0; i < ORDERS.length; i += 7) response.write(ORDERS.subarray(i, i + 7))
			response.end()
		}))
		expect(await gw.execute('Orders')).toEqual(ORDERS_JSON)
		expect(await gw.query('orders')).toEqual(ORDERS_JSON)
		await gw.plan('Orders')
		expect(accepts.map(a => a?.includes(KIND))).toEqual([true, true, false])
		expect(accepts[0]).toContain('application/json')
	})

	test('compressed, and an older gateway that answers JSON', async () => {
		let old = false
		const gw = await connect(await listen(response => old
			? response.writeHead(200, { 'Content-Type': 'application/json' }).end('[{"id":1}]')
			: response.writeHead(200, { 'Content-Type': KIND, 'Content-Encoding': 'gzip' }).end(zlib.gzipSync(ORDERS))))
		expect(await gw.execute('Orders')).toEqual(ORDERS_JSON)
		old = true
		expect(await gw.execute('Orders')).toEqual([{ id: 1 }])
	})

	test('the error after some rows is the one of the gateway, and an answer cut is of the transport', async () => {
		const fault = { status: 409, error: 'ExecutionError', code: '23505', message: 'duplicate', entity: 'Orders' }
		let body = answer([0x0a, 0x81, 0x10], text(JSON.stringify(fault)))
		const gw = await connect(await listen(response => response.writeHead(200, { 'Content-Type': KIND }).end(body)))
		expect(await failure(gw.execute('Orders'))).toMatchObject({ code: 'unique', status: 409, message: 'duplicate', entity: 'Orders', transport: 'http' })
		body = ORDERS.subarray(0, 60)
		expect(await failure(gw.execute('Orders'))).toMatchObject({ code: 'transport' })
	})
})
