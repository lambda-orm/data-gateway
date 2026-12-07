// A read in streaming sent as NDJSON (PF9) whose client leaves halfway: the answer ends at once, compressed or not.
// Before, a compressed answer waited for the flush of its compressor, which never comes once the client is gone: the
// request hung, and with it the stop of the gateway (server.timeout of grace, 120 s by default).
import crypto from 'crypto'
import express from 'express'
import http from 'http'
import { AddressInfo } from 'net'
import { sendNdjson } from '../../src/lib/infrastructure/input/http/ndjsonResponse'
import { RowStream } from '../../src/lib/domain/runtime/rowStream'

/** rows that don't compress (random): small batches (each one written whole, then flushed), endless until cancelled */
const endless = () => {
	let cancelled = false
	let batches = 0
	const stream: RowStream = {
		next: async () => {
			if (cancelled) return undefined
			batches++
			const line = JSON.stringify({ data: crypto.randomBytes(3000).toString('base64') }) + '\n'
			return { json: new TextEncoder().encode(line), rows: 1 }
		},
		cancel: async () => { cancelled = true }
	}
	return { stream, cancelled: () => cancelled, batches: () => batches }
}

const serve = async (compression: boolean) => {
	const rows = endless()
	let ended: Promise<void> | undefined
	const app = express()
	app.post('/execute', (req, res) => {
		ended = sendNdjson(req, res, async () => rows.stream, { enabled: compression, threshold: 0 }, () => undefined)
	})
	const server = http.createServer(app)
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
	const port = (server.address() as AddressInfo).port
	return { rows, port, ended: () => ended, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()) }) }
}

/** a client that reads a little, stops reading (the server fills its buffers) and then leaves */
const leave = (port: number, encoding: string) => new Promise<void>((resolve, reject) => {
	const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/execute', headers: { 'content-type': 'application/json', accept: 'application/x-ndjson', 'accept-encoding': encoding } }, res => {
		res.once('data', () => {
			res.pause()
			setTimeout(() => { req.destroy(); resolve() }, 300)
		})
	})
	req.on('error', error => { if ((error as any).code !== 'ECONNRESET') reject(error) })
	req.end('{}')
})

const within = <T>(promise: Promise<T>, ms: number): Promise<T | 'timeout'> =>
	Promise.race([promise, new Promise<'timeout'>(resolve => setTimeout(() => resolve('timeout'), ms))])

describe('NDJSON: a client that leaves halfway', () => {
	for (const [name, compression, encoding] of [['gzip', true, 'gzip'], ['br', true, 'br'], ['not compressed', false, 'identity']] as const) {
		test(`${name}: the answer ends at once and the read is cancelled`, async () => {
			const server = await serve(compression)
			try {
				await leave(server.port, encoding)
				expect(await within(server.ended()!, 3000)).not.toBe('timeout')
				expect(server.rows.cancelled()).toBe(true)
				const read = server.rows.batches()
				await new Promise(resolve => setTimeout(resolve, 100))
				expect(server.rows.batches()).toBe(read)
			} finally {
				await server.close()
			}
		}, 15000)
	}
})
