/**
 * The files a result is saved to ("save to file" of the workbench) and the first rows its views show: pure, no I/O.
 */
import { isInside, StoragePath } from './backups'

/** the rows the views of a result (tree, table, JSON, YAML) show of a larger one: the downloads have all of them */
export const FIRST_ROWS = 20

/** What the views of a result offer to show: its first rows (FIRST_ROWS to start), or all of them */
export const ROWS_TO_SHOW = [20, 50, 100, 500, 1000, 5000, Number.POSITIVE_INFINITY]

/** how the rows of a save are split in files: one file, or a new one every n rows, or every n bytes (before gzip) */
export type FileSplit = { by: 'none' } | { by: 'rows', rows: number } | { by: 'size', bytes: number }

/** what "save to file" does (the tab Options): gzip, whether in several files, and where */
export interface SaveOptions {
	/** to files of a storage, written by the gateway: they never come here. Kept though not `inStorage`, for the next time */
	storage?: StoragePath
	/** to the storage, not here */
	inStorage?: boolean
	gzip: boolean
	split: FileSplit
	/** asks for the file (or the folder) each time; else, straight to the downloads of the browser */
	ask?: boolean
}

/** the storage they go to; undefined: here */
export const storageOf = (save: SaveOptions): StoragePath | undefined => save.inStorage ? save.storage : undefined

/** what can be done as it is chosen */
export const validSave = (save: SaveOptions): boolean => validSplit(save.split) && (!save.inStorage || (!!save.storage?.storage && isInside(save.storage.folder ?? '')))

/** the name of several files as one: `Orders_1.jsonl`…`Orders_3.jsonl` → `Orders_[1-3].jsonl` */
export const namesAsOne = (names: string[]): string => names.length <= 1 ? names[0] ?? '' : names[0].replace(/_1(\.[^_]*)$/, `_[1-${names.length}]$1`)

/** a limit not valid yet (being typed) is 0 */
export const validSplit = (split: FileSplit): boolean => split.by === 'none' || (split.by === 'rows' ? split.rows : split.bytes) > 0

export const DEFAULT_SAVE: SaveOptions = { gzip: false, split: { by: 'none' } }
/** the rows per file the form proposes */
export const DEFAULT_PART_ROWS = 100000
/** the MB per file the form proposes */
export const DEFAULT_PART_MB = 100
export const MB = 1024 * 1024

/**
 * The entity a query starts from: its first identifier (`Orders.filter(…)` → `Orders`), past spaces and comments.
 * undefined when it starts with something else.
 */
export const rootEntityOf = (query: string): string | undefined => {
	const text = query.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').trimStart()
	return /^[A-Za-z_$][\w$]*/.exec(text)?.[0]
}

const two = (n: number) => String(n).padStart(2, '0')

/** a date as part of a file name, in the local time of who saves it: 20261213-093005 */
export const fileStamp = (at: Date): string =>
	`${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`

/** a name only with what every file system takes */
const safe = (name: string): string => name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')

/**
 * The name of a save without its extension: the entity the query starts from and the date, `Orders_20261213-093005`.
 * A query that starts with no entity: the schema's name instead (`northwind-v1`), else `result`.
 */
export const saveBaseName = (query: string, at: Date, schema?: string): string => {
	const entity = rootEntityOf(query)
	const name = (entity && safe(entity)) || (schema ? safe(schema.replace(/\//g, '-')) : '') || 'result'
	return `${name}_${fileStamp(at)}`
}

/** the extension of a save: JSON Lines, gzipped or not */
export const saveExtension = (gzip: boolean): string => gzip ? '.jsonl.gz' : '.jsonl'

/** the file of a part (1, 2…) of a save in several files, or of the only one (part undefined) */
export const partFileName = (base: string, gzip: boolean, part?: number): string =>
	`${base}${part !== undefined ? `_${part}` : ''}${saveExtension(gzip)}`

/** how the history and the result name a save in several files: `Orders_20261213-093005_[1-3].jsonl` */
export const partsFileName = (base: string, gzip: boolean, parts: number): string =>
	parts <= 1 ? partFileName(base, gzip, 1) : `${base}_[1-${parts}]${saveExtension(gzip)}`

/** what has been written to the part open: its rows and its bytes */
export interface PartFill { rows: number, bytes: number }

/**
 * The lines of a batch in the parts they go to: a part starts when the one open reached its rows, or when a line would
 * take it past its bytes (a part takes one line at least, however long). maxRows bounds every part too (a browser that
 * keeps each part in memory until it ends). fill: what the part open had; the answer, what it has after the batch.
 */
export const splitLines = (lines: string[], split: FileSplit, fill: PartFill, maxRows = Number.POSITIVE_INFINITY, sizeOf: (line: string) => number = byteLength):
	{ groups: { newPart: boolean, lines: string[] }[], fill: PartFill } => {
	const groups: { newPart: boolean, lines: string[] }[] = []
	let rows = fill.rows
	let bytes = fill.bytes
	const rowsLimit = Math.min(split.by === 'rows' ? Math.max(1, Math.floor(split.rows)) : Number.POSITIVE_INFINITY, maxRows)
	const bytesLimit = split.by === 'size' ? Math.max(1, split.bytes) : Number.POSITIVE_INFINITY
	let group: { newPart: boolean, lines: string[] } | undefined
	for (const line of lines) {
		// the line and its line break
		const size = sizeOf(line) + 1
		const full = rows > 0 && (rows >= rowsLimit || bytes + size > bytesLimit)
		if (full) {
			rows = 0
			bytes = 0
			group = { newPart: true, lines: [] }
			groups.push(group)
		} else if (!group) {
			group = { newPart: false, lines: [] }
			groups.push(group)
		}
		group.lines.push(line)
		rows++
		bytes += size
	}
	return { groups, fill: { rows, bytes } }
}

const encoder = new TextEncoder()
/** the bytes of a text in UTF-8 */
export const byteLength = (text: string): number => {
	// ASCII (most rows): its length
	// eslint-disable-next-line no-control-regex
	return /^[\x00-\x7f]*$/.test(text) ? text.length : encoder.encode(text).length
}

/** The first rows of a list to show (all of them when there are no more than limit); a value not a list as it is */
export const firstRows = <T>(value: T, limit = FIRST_ROWS): { shown: T, total?: number, cut: boolean } => {
	if (!Array.isArray(value)) return { shown: value, cut: false }
	if (value.length <= limit) return { shown: value, total: value.length, cut: false }
	return { shown: value.slice(0, Math.max(0, limit)) as T, total: value.length, cut: true }
}
