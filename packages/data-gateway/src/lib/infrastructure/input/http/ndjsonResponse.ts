import express from 'express'
import { Writable } from 'stream'
import zlib from 'zlib'
import { RowStream } from '../../../domain/runtime/rowStream'
import { CompressionConfig } from '../../../domain/config/dataGatewayConfig'
import { toHttpError } from './httpErrors'
import { chooseEncoding } from './compression'

/** what asks for a read in streaming: Accept: application/x-ndjson (docs/pending/PF9_STREAM_PLAN.md) */
export const NDJSON = 'application/x-ndjson'
export const wantsNdjson = (req: express.Request): boolean => String(req.headers.accept ?? '').toLowerCase().includes(NDJSON)

/** the last line of a stream that ended well: how many rows it had */
export const endLine = (rows: number): string => `{"@end":{"rows":${rows}}}\n`
/** the last line of a stream that failed after its first batch: the error, as a JSON answer would say it */
export const errorLine = (error: unknown): string => {
	const { status, body } = toHttpError(error)
	return JSON.stringify({ '@error': { ...body, status } }) + '\n'
}

/**
 * Sends a stream as NDJSON (PF9). The first batch is read before the headers, so an error before any row is the usual
 * answer (status and JSON); after it, the error is the last line ({"@error": …}), and a stream that ended well ends with
 * {"@end": {"rows": n}}. A batch is written when the client took the one before (the socket drained): with the pull
 * of the channel, neither the edge nor the worker keeps more. Compressed (br, gzip at their fastest level) when the
 * client accepts it, flushed after each batch so the rows arrive as they are read. The client leaving cancels it and
 * ends every wait at once: a compressor whose reader left never calls back its flush.
 */
export const sendNdjson = async (
	req: express.Request,
	res: express.Response,
	open: () => Promise<RowStream>,
	compression: CompressionConfig | undefined,
	onError: (error: unknown) => void
): Promise<void> => {
	let stream: RowStream
	let batch
	try {
		stream = await open()
		try {
			batch = await stream.next()
		} catch (error) {
			await stream.cancel().catch(() => undefined)
			throw error
		}
	} catch (error) {
		const httpError = toHttpError(error)
		if (httpError.status >= 500 && httpError.status !== 503) onError(error)
		if (httpError.status === 429) res.setHeader('Retry-After', '1')
		res.status(httpError.status).json(httpError.body)
		return
	}
	let finished = false
	let gone = false
	let zip: zlib.BrotliCompress | zlib.Gzip | undefined
	res.on('close', () => {
		if (finished) return
		gone = true
		stream.cancel().catch(() => undefined)
		zip?.destroy()
	})
	const encoding = compression?.enabled ? chooseEncoding(req.headers['accept-encoding']) : undefined
	res.status(200)
	res.setHeader('Content-Type', `${NDJSON}; charset=utf-8`)
	res.setHeader('Cache-Control', 'no-store')
	if (compression?.enabled) res.vary('Accept-Encoding')
	let out: Writable = res
	if (encoding) {
		zip = encoding === 'br'
			? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } })
			: zlib.createGzip({ level: 1 })
		res.setHeader('Content-Encoding', encoding)
		zip.pipe(res)
		out = zip
	}
	/** what start(done) waits for, or the client leaving: whichever comes first */
	const until = (start: (done: () => void) => void): Promise<void> => new Promise<void>(resolve => {
		if (gone) return resolve()
		let settled = false
		const done = () => {
			if (settled) return
			settled = true
			res.off('close', done)
			resolve()
		}
		res.on('close', done)
		start(done)
	})
	const write = async (chunk: Uint8Array | string): Promise<void> => {
		if (gone) return
		if (!out.write(chunk)) await until(done => out.once('drain', done))
		const compressor = zip
		if (compressor && !gone) await until(done => compressor.flush(() => done()))
	}
	let rows = 0
	try {
		while (batch && !gone) {
			rows += batch.rows
			await write(batch.json)
			if (gone) break
			batch = await stream.next()
		}
		await write(endLine(rows))
	} catch (error) {
		const httpError = toHttpError(error)
		if (httpError.status >= 500 && httpError.status !== 503) onError(error)
		await write(errorLine(error))
	}
	finished = true
	if (!gone) out.end()
}
