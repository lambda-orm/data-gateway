/**
 * A read in streaming (PERFORMANCE.md PF9, docs/pending/PF9_STREAM_PLAN.md): the rows of λORM's executeStream, a batch
 * at a time, already as NDJSON (one row per line, each line ending in \n). Memory of one batch, never of the whole
 * result; cancel() stops it and λORM closes its cursor.
 */
export interface RowBatch {
	json: Uint8Array
	rows: number
}

export interface RowStream {
	/** the next batch, or undefined at the end */
	next (): Promise<RowBatch | undefined>
	/** stops it (who asked left): nothing more is read */
	cancel (): Promise<void>
}

/** the most rows of a batch a client may ask for (options.batchSize); λORM's default is 1 000 */
export const BATCH_SIZE_MAX = 10000

const encoder = new TextEncoder()
const NEWLINE = 0x0a

/** the rows of a batch as NDJSON: what has no JSON (undefined, a function) is null, as in an array */
export const ndjsonOf = (rows: unknown[]): Uint8Array => {
	let text = ''
	for (const row of rows) text += (JSON.stringify(row) ?? 'null') + '\n'
	return encoder.encode(text)
}

/**
 * The NDJSON of a batch as a JSON array (WebSocket): a line of JSON never has a raw newline (JSON.stringify escapes it),
 * so each newline is a comma and the last one the end of the array.
 */
export const arrayOfNdjson = (ndjson: Uint8Array): Uint8Array => {
	if (ndjson.byteLength === 0) return encoder.encode('[]')
	const array = new Uint8Array(ndjson.byteLength + 1)
	array[0] = 0x5b // [
	array.set(ndjson, 1)
	for (let i = 1; i < array.byteLength; i++) if (array[i] === NEWLINE) array[i] = 0x2c // ,
	array[array.byteLength - 1] = 0x5d // ]
	return array
}

/** The batches of λORM (rows) as a RowStream (NDJSON) */
export const rowStreamOf = (batches: AsyncIterable<unknown[]>): RowStream => {
	const iterator = batches[Symbol.asyncIterator]()
	let ended = false
	return {
		next: async () => {
			if (ended) return undefined
			try {
				const next = await iterator.next()
				if (next.done) {
					ended = true
					return undefined
				}
				return { json: ndjsonOf(next.value), rows: next.value.length }
			} catch (error) {
				ended = true
				throw error
			}
		},
		cancel: async () => {
			if (ended) return
			ended = true
			await iterator.return?.()
		}
	}
}
