// PERFORMANCE.md PF2, PF3, PF7 and §5: results kept as JSON bytes between the schema worker and the edge, and the frames of the
// channel in process mode joined once.
import { createHash } from 'crypto'
import zlib from 'zlib'
import { chooseEncoding, compress, encodingFor } from '../../src/lib/infrastructure/input/http/compression'
import { ResultCache } from '../../src/lib/application/cache/resultCache'
import { ChannelDispatcher } from '../../src/lib/application/runtime/channelDispatcher'
import { SerializedJson, valueOf } from '../../src/lib/domain/runtime/serializedJson'
import { encodeFrame, FrameDecoder } from '../../src/lib/infrastructure/shared/framing'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { PendingChannel, PooledChannel } from '../../src/lib/infrastructure/output/channel/channelClients'
import { WorkerGroup } from '../../src/lib/infrastructure/output/runtime/workerRuntimes'
import { ChannelEvent, ChannelRequest } from '../../src/lib/domain/runtime/channelProtocol'
import { WorkerEvents } from '../../src/lib/application/ports/output/runtimePorts'

const logger = new ConsoleLogger('error')
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

describe('SerializedJson', () => {
	test('the value parsed once, when asked; JSON.stringify of what contains it gives the same JSON', () => {
		const serialized = new SerializedJson(bytes([{ id: 1, name: 'ñ' }]))
		expect(serialized.byteLength).toBe(bytes([{ id: 1, name: 'ñ' }]).byteLength)
		expect(serialized.value).toBe(serialized.value)
		expect(JSON.stringify({ result: serialized })).toBe('{"result":[{"id":1,"name":"ñ"}]}')
		expect(valueOf(serialized)).toEqual([{ id: 1, name: 'ñ' }])
		expect(valueOf(7)).toBe(7)
	})
})

describe('channel dispatcher: serialized results', () => {
	const request = (extra: Record<string, unknown> = {}) =>
		({ type: 'request' as const, id: 1, target: 'gateway' as const, op: 'execute', args: [{ query: 'x' }], principal: { name: 'a', permissions: ['read' as const] }, transport: 'http', deadline: Date.now() + 1000, ...extra })
	const dispatcher = (result: unknown, seen: any[] = []) => new ChannelDispatcher({ execute: async (ctx: unknown) => { seen.push(ctx); return result } } as any, {} as any, 0, logger)

	test('asked serialized: the response says so and the worker sees the flag in the context', async () => {
		const seen: any[] = []
		const response = await dispatcher([{ id: 1 }], seen).dispatch(request({ serialized: true }))
		expect(response).toMatchObject({ serialized: true })
		expect(seen[0]).toMatchObject({ serialized: true, transport: 'http' })
		expect((await dispatcher([{ id: 1 }]).dispatch(request()))!.serialized).toBeUndefined()
	})

	test('a write waiting for a person is never serialized (the edge answers it 202)', async () => {
		const pending = { approval: 'ap1', status: 'pending', expiresAt: '2026-12-06T00:00:00Z', message: 'waits' }
		expect((await dispatcher(pending).dispatch(request({ serialized: true })))!.serialized).toBeUndefined()
	})

	test('a result that is already JSON (a hit of the cache) goes as its bytes, still under maxResponseBytes', async () => {
		const json = bytes([{ id: 1 }])
		const response = await dispatcher(new SerializedJson(json)).dispatch(request({ serialized: true }))
		expect(response!.json).toBe(json)
		const large = await new ChannelDispatcher({ execute: async () => new SerializedJson(bytes(Array.from({ length: 50 }, (_, id) => ({ id })))) } as any, {} as any, 100, logger)
			.dispatch(request({ serialized: true }))
		expect(large!.error).toMatchObject({ status: 413 })
	})
})

describe('result cache: a hit as JSON', () => {
	test('its own bytes each time (they may be transferred), counted as a hit; expired, a miss', () => {
		let now = 0
		const cache = new ResultCache({ ttlMs: 1000, maxEntries: 3, maxBytes: 1000, entities: {} }, t => createHash('sha256').update(t).digest('base64url'), () => now)
		cache.set('a', [{ id: 1 }], ['Products'])
		const first = cache.getSerialized('a')!.value
		const second = cache.getSerialized('a')!.value
		expect(first).toBeInstanceOf(SerializedJson)
		expect(first.bytes).not.toBe(second.bytes)
		expect(first.value).toEqual([{ id: 1 }])
		now = 2000
		expect(cache.getSerialized('a')).toBeUndefined()
		expect(cache.getSerialized('b')).toBeUndefined()
		expect(cache.snapshot).toMatchObject({ hits: 2, misses: 2, entries: 0 })
	})
})

describe('frames of the channel (process mode)', () => {
	const messages = [
		{ type: 'response', id: 1, json: bytes([{ id: 1, name: 'x'.repeat(5000) }]) },
		{ type: 'event', event: 'queue', outcome: { queueId: 'q', ok: true } },
		{ type: 'response', id: 2 }
	]
	const stream = Buffer.concat(messages.map(m => encodeFrame(m)))
	const decoded = (chunks: Buffer[]) => {
		const out: any[] = []
		const decoder = new FrameDecoder(m => out.push(m))
		for (const chunk of chunks) decoder.push(chunk)
		return out.map(m => m.json ? { ...m, json: JSON.parse(Buffer.from(m.json).toString()) } : m)
	}
	const expected = messages.map(m => m.json ? { ...m, json: JSON.parse(Buffer.from(m.json).toString()) } : m)

	test('all in one chunk, byte by byte, and in chunks of every size', () => {
		expect(decoded([stream])).toEqual(expected)
		expect(decoded([...stream].map(b => Buffer.from([b])))).toEqual(expected)
		for (const size of [2, 3, 7, 64, 1000, 4097]) {
			const chunks: Buffer[] = []
			for (let i = 0; i < stream.length; i += size) chunks.push(stream.subarray(i, i + size))
			expect(decoded(chunks)).toEqual(expected)
		}
	})

	test('a large body in many chunks is joined once, not once per chunk', () => {
		const big = encodeFrame({ type: 'response', id: 9, json: bytes(Array.from({ length: 20000 }, (_, id) => ({ id }))) })
		const concat = jest.spyOn(Buffer, 'concat')
		const out: any[] = []
		const decoder = new FrameDecoder(m => out.push(m))
		for (let i = 0; i < big.length; i += 1024) decoder.push(big.subarray(i, i + 1024))
		expect(out).toHaveLength(1)
		expect(concat.mock.calls.length).toBeLessThanOrEqual(3)
		concat.mockRestore()
	})
})

describe('compression of the answers (PF7)', () => {
	test('br before gzip, never with q=0; * accepts both; without the header, none', () => {
		expect(chooseEncoding('gzip, deflate, br')).toBe('br')
		expect(chooseEncoding('gzip;q=1.0, br;q=0')).toBe('gzip')
		expect(chooseEncoding(['deflate', 'gzip'])).toBe('gzip')
		expect(chooseEncoding('*')).toBe('br')
		expect(chooseEncoding('*;q=0, gzip')).toBe('gzip')
		expect(chooseEncoding('identity')).toBeUndefined()
		expect(chooseEncoding(undefined)).toBeUndefined()
	})

	test('only enabled and from the threshold', () => {
		expect(encodingFor({ enabled: true, threshold: 100 }, 'br', 100)).toBe('br')
		expect(encodingFor({ enabled: true, threshold: 100 }, 'br', 99)).toBeUndefined()
		expect(encodingFor({ enabled: false, threshold: 0 }, 'br', 1000)).toBeUndefined()
		expect(encodingFor(undefined, 'br', 1000)).toBeUndefined()
	})

	test('what is compressed comes back the same', async () => {
		const body = Buffer.from(JSON.stringify(Array.from({ length: 2000 }, (_, id) => ({ id, name: 'Georgi Facello' }))))
		const br = await compress(body, 'br')
		const gz = await compress(body, 'gzip')
		expect(br.length).toBeLessThan(body.length / 5)
		expect(zlib.brotliDecompressSync(br).equals(body)).toBe(true)
		expect(zlib.gunzipSync(gz).equals(body)).toBe(true)
	})
})

describe('PF3: the workers of one schema', () => {
	class TestChannel extends PendingChannel {
		public readonly sent: ChannelRequest[] = []
		protected send (request: ChannelRequest): void { this.sent.push(request) }
		protected dispose (): void { /* nothing */ }
		public answer (id: number, value: unknown): void { this.receive({ type: 'response', id, json: bytes(value) }) }
		public event (event: ChannelEvent): void { this.receive(event) }
	}
	const ask = (op = 'execute', target: ChannelRequest['target'] = 'gateway') => ({ target, op, args: [], transport: 'http', deadline: Date.now() + 1000 })

	test('each request to the worker with fewer in flight; a closed one is skipped', async () => {
		const [a, b] = [new TestChannel(), new TestChannel()]
		const pool = new PooledChannel([a, b])
		const first = pool.request(ask())
		const second = pool.request(ask())
		const third = pool.request(ask())
		expect([a.sent.length, b.sent.length]).toEqual([2, 1])
		a.answer(a.sent[0].id, 1)
		b.answer(b.sent[0].id, 2)
		a.answer(a.sent[1].id, 3)
		expect(await Promise.all([first, second, third])).toEqual([1, 2, 3])
		a.close()
		pool.request(ask()).catch(() => undefined)
		pool.request(ask()).catch(() => undefined)
		expect(b.sent).toHaveLength(3)
	})

	test('a write of one worker: to the edge once, to the other workers as changes; the metrics of all', async () => {
		const [a, b, c] = [new TestChannel(), new TestChannel(), new TestChannel()]
		const pool = new PooledChannel([a, b, c])
		const events: ChannelEvent[] = []
		pool.onEvent(event => events.push(event))
		const changes = [{ entity: 'Products', action: 'update' }]
		b.event({ type: 'event', event: 'data', changes })
		expect(events).toEqual([{ type: 'event', event: 'data', changes }])
		expect([a, c].map(ch => ch.sent.map(r => [r.target, r.op, r.args]))).toEqual([[['runtime', 'changes', [changes]]], [['runtime', 'changes', [changes]]]])
		expect(b.sent).toEqual([])
		a.event({ type: 'event', event: 'queue', outcome: { queueId: 'q', ok: true } })
		expect(events).toHaveLength(2)
		expect(b.sent).toEqual([])
		const metrics = pool.request(ask('metrics', 'runtime'))
		for (const ch of [a, b, c]) ch.answer(ch.sent.at(-1)!.id, [{ name: ch === a ? 'x' : 'y' }])
		expect(await metrics).toEqual([{ name: 'x' }, { name: 'y' }, { name: 'y' }])
	})

	const member = () => {
		const handle: any = { pings: 0, stopped: false, terminated: false, events: undefined as WorkerEvents | undefined }
		handle.ping = () => { handle.pings++ }
		handle.stop = async () => { handle.stopped = true }
		handle.terminate = async () => { handle.terminated = true }
		return handle
	}

	test('a group: ready when all are, with the info of the first; alive while all answer; one that falls ends all', () => {
		const told: string[] = []
		const members: any[] = []
		const group = new WorkerGroup(3, (index, events) => { const m = member(); m.events = events; m.index = index; members.push(m); return m }, {
			ready: info => told.push(`ready ${(info as any)?.name}`),
			failed: reason => told.push(`failed ${reason}`),
			exited: reason => told.push(`exited ${reason}`),
			pong: () => told.push('pong')
		})
		members[1].events.ready({ name: 'second' })
		members[0].events.ready({ name: 'first' })
		expect(told).toEqual([])
		members[2].events.ready({ name: 'third' })
		expect(told).toEqual(['ready first'])
		group.ping()
		expect(members.map(m => m.pings)).toEqual([1, 1, 1])
		members[0].events.pong()
		members[1].events.pong()
		expect(told).toEqual(['ready first'])
		members[2].events.pong()
		expect(told).toEqual(['ready first', 'pong'])
		members[1].events.exited('out of memory')
		members[0].events.exited('terminated')
		expect(told).toEqual(['ready first', 'pong', 'exited worker 1: out of memory'])
		expect(members.map(m => m.terminated)).toEqual([true, true, true])
	})
})

describe('PF8: limits before the whole result', () => {
	const { serializeWithin } = require('../../src/lib/application/runtime/channelDispatcher')
	const { withMaxRows } = require('../../src/lib/application/usecases/requestOptions')
	const { toolError } = require('../../src/lib/application/mcp/resultSerializer')
	const { toHttpError } = require('../../src/lib/domain/errors/errorStatus')
	const text = (json: Uint8Array) => new TextDecoder().decode(json)

	test('the rows serialized one by one give the bytes of JSON.stringify, in memory of their own', () => {
		const rows = [{ id: 1, name: 'ñandú', at: new Date(0) }, undefined, () => 1, null, 'x'.repeat(70000), { deep: [{ a: [1, 2] }] }]
		for (const value of [rows, [], [1], { not: 'rows' }, 'text', 7, null]) {
			const json = serializeWithin(value, 10_000_000)
			expect(text(json)).toBe(JSON.stringify(value))
			expect(json.byteOffset).toBe(0)
			expect(json.buffer.byteLength).toBe(json.byteLength)
		}
		expect(text(serializeWithin(rows, 0))).toBe(JSON.stringify(rows))
	})

	test('past maxResponseBytes: 413 where it goes past, without serializing the rest', () => {
		let serialized = 0
		const rows = Array.from({ length: 10000 }, (_, id) => ({ id, pad: 'x'.repeat(100), toJSON () { serialized++; return { id, pad: this.pad } } }))
		expect(() => serializeWithin(rows, 200_000)).toThrow(expect.objectContaining({ status: 413, name: 'ResponseTooLargeError' }))
		expect(serialized).toBeLessThan(3000)
		expect(() => serializeWithin({ big: 'x'.repeat(300) }, 100)).toThrow(expect.objectContaining({ status: 413 }))
	})

	test('withMaxRows: the limit, or fewer if the caller asks', () => {
		expect(withMaxRows(undefined, 100)).toEqual({ maxRows: 100 })
		expect(withMaxRows({ stage: 's', maxRows: 10 }, 100)).toEqual({ stage: 's', maxRows: 10 })
		expect(withMaxRows({ maxRows: 1000 }, 100)).toEqual({ maxRows: 100 })
		expect(withMaxRows('{"maxRows":"x"}', 100)).toEqual({ maxRows: 100 })
		const options = { maxRows: 5 }
		expect(withMaxRows(options, undefined)).toBe(options)
		expect(withMaxRows(options, 0)).toBe(options)
	})

	test("λORM's TooManyRowsError crosses the channel with its details, and MCP tells the model how to ask for less", async () => {
		const tooMany = Object.assign(new Error('Employees gives more than 100 rows (maxRows): filter it or ask for a page'), { name: 'TooManyRowsError', entity: 'Employees', maxRows: 100 })
		const response = await new ChannelDispatcher({ execute: async () => { throw tooMany } } as any, {} as any, 0, logger)
			.dispatch({ type: 'request', id: 1, target: 'gateway', op: 'execute', args: [{ query: 'x' }], principal: { name: 'a', permissions: ['read'] }, transport: 'http', deadline: Date.now() + 1000 })
		expect(response!.error).toMatchObject({ name: 'TooManyRowsError', details: { entity: 'Employees', maxRows: 100 } })
		// as the edge rebuilds it
		const edge = Object.assign(new Error(response!.error!.message), { name: response!.error!.name, details: response!.error!.details })
		expect(toHttpError(edge)).toMatchObject({ status: 422, body: { details: { entity: 'Employees', maxRows: 100 } } })
		const tool = toolError(tooMany)
		expect(tool).toMatchObject({ isError: true, structuredContent: { error: 'TooManyRowsError', status: 422, details: { maxRows: 100 } } })
		expect(tool.content[0].text).toMatch(/\.page\(1, 100\)/)
	})
})

describe('PF9: reads in streaming', () => {
	const { MessageChannel } = require('worker_threads')
	const { ndjsonOf, arrayOfNdjson, rowStreamOf } = require('../../src/lib/domain/runtime/rowStream')
	const { receiveOnPort } = require('../../src/lib/infrastructure/input/channel/channelReceivers')
	const { MessagePortChannel } = require('../../src/lib/infrastructure/output/channel/channelClients')
	const text = (json: Uint8Array) => new TextDecoder().decode(json)

	test('a batch as NDJSON, and as a JSON array (WebSocket), whatever its rows hold', () => {
		const rows = [{ id: 1, note: 'a\nb "c"' }, null, undefined, 'x', [1, 2]]
		const json = ndjsonOf(rows)
		expect(text(json).split('\n').filter(Boolean).map(l => JSON.parse(l))).toEqual(JSON.parse(JSON.stringify(rows)))
		expect(JSON.parse(text(arrayOfNdjson(json)))).toEqual(JSON.parse(JSON.stringify(rows)))
		expect(text(arrayOfNdjson(ndjsonOf([])))).toBe('[]')
	})

	/** a worker and an edge joined by a MessageChannel, the facade's stream counting what it read */
	const joined = (batches: number, size = 10) => {
		const read = { batches: 0, closed: false }
		async function * source () {
			try {
				for (let i = 0; i < batches; i++) {
					read.batches++
					yield Array.from({ length: size }, (_, j) => ({ id: i * size + j }))
				}
			} finally { read.closed = true }
		}
		const gateway = { stream: async () => rowStreamOf(source()) }
		const { port1, port2 } = new MessageChannel()
		receiveOnPort(port2, new ChannelDispatcher(gateway as any, {} as any, 0, logger))
		const channel = new MessagePortChannel(port1)
		const stream = channel.stream({ target: 'gateway', op: 'stream', args: [{ query: 'x' }], principal: { name: 'a', permissions: ['read'] }, transport: 'http', deadline: Date.now() + 5000 })
		return { read, stream, close: () => { channel.close(); port2.close() } }
	}

	test('the worker reads at most one batch ahead of what the client took', async () => {
		const { read, stream, close } = joined(20)
		const first = await stream.next()
		expect(first.rows).toBe(10)
		await sleep(100)
		// the one sent and the one read ahead, nothing more while the client doesn't take it
		expect(read.batches).toBeLessThanOrEqual(2)
		let rows = first.rows
		for (let batch = await stream.next(); batch; batch = await stream.next()) rows += batch.rows
		expect(rows).toBe(200)
		expect(read.closed).toBe(true)
		close()
	})

	test('cancel: the worker stops reading and λORM closes its cursor', async () => {
		const { read, stream, close } = joined(1000)
		await stream.next()
		await stream.cancel()
		await sleep(100)
		expect(read.closed).toBe(true)
		expect(read.batches).toBeLessThanOrEqual(2)
		expect(await stream.next()).toBeUndefined()
		close()
	})

	test('the edge goes away: the worker stops its streams', async () => {
		const { read, stream, close } = joined(1000)
		await stream.next()
		close()
		await sleep(100)
		expect(read.closed).toBe(true)
	})

	test('an error in the middle: the stream fails with it, after its rows', async () => {
		async function * failing () { yield [{ id: 1 }]; throw Object.assign(new Error('Items gives more than 1 rows (maxRows)'), { name: 'TooManyRowsError', maxRows: 1 }) }
		const { port1, port2 } = new MessageChannel()
		receiveOnPort(port2, new ChannelDispatcher({ stream: async () => rowStreamOf(failing()) } as any, {} as any, 0, logger))
		const channel = new MessagePortChannel(port1)
		const stream = channel.stream({ target: 'gateway', op: 'stream', args: [{ query: 'x' }], principal: { name: 'a', permissions: ['read'] }, transport: 'http', deadline: Date.now() + 5000 })
		expect((await stream.next()).rows).toBe(1)
		await expect(stream.next()).rejects.toMatchObject({ name: 'TooManyRowsError', details: { maxRows: 1 } })
		channel.close()
		port2.close()
	})
})
