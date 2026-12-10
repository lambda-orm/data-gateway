// Where the batches of a stream go, the same for every source (λORM or pg): the lab writes the JSONL and the gzip,
// not λORM (executeStream gives batches), so the comparison is of the read.
//   count                       only count the rows (the read alone)
//   jsonl                       one JSON per line to /dev/null (the read + JSON.stringify + a stream)
//   gzip:<level>                JSONL through zlib (level 1–9) to out/<name>.jsonl.gz
//   throttle:<bytes/s>          JSONL to a slow consumer, with backpressure (pipeline: the next batch is read when it drains)
//   nobackpressure:<bytes/s>    the control of the previous one: the same slow consumer, written without waiting for drain
// The times: readMs is the time waiting for a batch (the query, the FETCH, the includes and λORM), serializeMs that of
// JSON.stringify; the rest of the total is waiting for the consumer (gzip, disk, the slow one).
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { Readable, Writable } from 'stream'
import { pipeline } from 'stream/promises'
import { Telemetry } from './telemetry'

export interface SinkResult {
	rows: number
	firstRowsMs: number | null
	totalMs: number
	readMs: number
	serializeMs: number
	/** the bytes of JSONL (uncompressed) */
	jsonBytes: number
	/** the bytes written (the .jsonl.gz, or the JSONL) */
	outputBytes: number
}

/** A consumer of bytesPerSecond: each chunk is accepted after the time it would take */
class SlowWritable extends Writable {
	constructor (private readonly bytesPerSecond: number) { super({ highWaterMark: 64 * 1024 }) }
	_write (chunk: Buffer, _encoding: string, callback: (error?: Error | null) => void): void {
		setTimeout(callback, chunk.length / this.bytesPerSecond * 1000)
	}
}

export async function consume (batches: AsyncIterable<any[]>, sink: string, telemetry: Telemetry, outFile: string): Promise<SinkResult> {
	const start = performance.now()
	const result: SinkResult = { rows: 0, firstRowsMs: null, totalMs: 0, readMs: 0, serializeMs: 0, jsonBytes: 0, outputBytes: 0 }

	async function * timed (): AsyncGenerator<any[]> {
		const iterator = batches[Symbol.asyncIterator]()
		try {
			while (true) {
				const t0 = performance.now()
				const next = await iterator.next()
				result.readMs += performance.now() - t0
				if (next.done) return
				if (result.firstRowsMs === null) result.firstRowsMs = Math.round(performance.now() - start)
				result.rows += next.value.length
				telemetry.rows += next.value.length
				yield next.value
			}
		} finally {
			// stopped before the end (an error downstream): the cursor is closed
			await iterator.return?.(undefined)
		}
	}
	async function * serialized (): AsyncGenerator<Buffer> {
		for await (const rows of timed()) {
			const t0 = performance.now()
			let text = ''
			for (const row of rows) text += JSON.stringify(row) + '\n'
			const buffer = Buffer.from(text)
			result.serializeMs += performance.now() - t0
			result.jsonBytes += buffer.length
			yield buffer
		}
	}
	// one batch at a time between the read and the consumer: the memory is of a batch, as in the gateway
	const source = (): Readable => Readable.from(serialized(), { objectMode: true, highWaterMark: 1 })
	const [kind, arg] = sink.split(':')

	if (kind === 'count') {
		for await (const rows of timed()) void rows
	} else if (kind === 'jsonl') {
		await pipeline(source(), fs.createWriteStream('/dev/null'))
	} else if (kind === 'gzip') {
		fs.mkdirSync(path.dirname(outFile), { recursive: true })
		await pipeline(source(), zlib.createGzip({ level: Number(arg ?? 6) }), fs.createWriteStream(outFile))
		result.outputBytes = fs.statSync(outFile).size
		fs.rmSync(outFile, { force: true })
	} else if (kind === 'throttle') {
		await pipeline(source(), new SlowWritable(Number(arg)))
	} else if (kind === 'nobackpressure') {
		const slow = new SlowWritable(Number(arg))
		const finished = new Promise<void>((resolve, reject) => { slow.on('finish', resolve); slow.on('error', reject) })
		// write() returns false when its buffer is full: ignored, as a producer that doesn't know about backpressure
		for await (const buffer of serialized()) slow.write(buffer)
		slow.end()
		await finished
	} else {
		throw new Error(`unknown sink ${sink}`)
	}
	if (result.outputBytes === 0 && kind !== 'count') result.outputBytes = result.jsonBytes
	result.totalMs = Math.round(performance.now() - start)
	result.readMs = Math.round(result.readMs)
	result.serializeMs = Math.round(result.serializeMs)
	return result
}
