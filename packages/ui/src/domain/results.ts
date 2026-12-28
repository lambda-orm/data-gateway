import YAML from 'js-yaml'
import { Operation } from './operations'
import type { ExecutionOutcome } from './workspace'

/** An error as the gateway answers it */
export interface ResultError {
	name: string
	message: string
	status?: number
	code?: string
	/** names of the query that don't exist, with the closest ones (gateway 3.1.0) */
	suggestions?: { name: string, didYouMean: string[] }[]
	/** a refusal of a role (403): the view, the role, the action, the entity and the property it couldn't (λORM's AuthorizationError) */
	details?: { view?: string, role?: string, action?: string, entity?: string, property?: string }
}

/** a refusal by the role or the permissions of who calls (403): ForbiddenError, AuthorizationError, ViewError */
export const isForbidden = (error: { status?: number } | undefined): boolean => error?.status === 403

/** The outcome of one action, with what the result viewer shows about it */
export interface QueryResult {
	operation: Operation
	ok: boolean
	status?: number
	durationMs: number
	value?: unknown
	error?: ResultError
	/** Size of the JSON of the value */
	bytes: number
	/** Rows, when the value is a list */
	rows?: number
	/** a read in streaming still coming (its rows so far) */
	streaming?: boolean
	/** it stopped before its end: by who ran it (stopped), or at the most rows the workbench keeps (cut) */
	stopped?: 'stopped' | 'cut'
	/** a read in streaming: the time until its first rows, in ms (durationMs is until its end) */
	firstRowsMs?: number
	/**
	 * saved to a file instead of kept (value is undefined): its name, and whether it has every row; saved in several files
	 * (parts): their names as one (Orders_20261213-093005_[1-3].jsonl)
	 */
	saved?: { file: string, path?: string, gzip: boolean, complete: boolean, parts?: number, /** in a storage of the gateway: its path is the whole place in it */ storage?: boolean }
}

/** A time for people: 850 ms, 4.62 s, 1 min 05 s */
export const formatDuration = (ms: number): string => {
	if (ms < 1000) return `${Math.round(ms)} ms`
	if (ms < 60000) return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`
	const seconds = Math.round(ms / 1000)
	return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`
}

/** what the history keeps of a result: never its rows */
export const outcomeOf = (result: QueryResult): ExecutionOutcome => ({
	operation: result.operation,
	ok: result.ok,
	...(result.status !== undefined ? { status: result.status } : {}),
	durationMs: Math.round(result.durationMs),
	...(result.firstRowsMs !== undefined ? { firstRowsMs: Math.round(result.firstRowsMs) } : {}),
	...(result.rows !== undefined ? { rows: result.rows } : {}),
	...(result.ok || result.bytes > 0 ? { bytes: result.bytes } : {}),
	...(result.error ? { error: `${result.error.name}: ${result.error.message}`.slice(0, 300) } : {}),
	...(result.stopped ? { stopped: result.stopped } : {}),
	...(result.saved ? { file: { name: result.saved.file, ...(result.saved.path ? { path: result.saved.path } : {}), gzip: result.saved.gzip, complete: result.saved.complete, ...(result.saved.parts ? { parts: result.saved.parts } : {}) } } : {})
})

export const toJson = (value: unknown): string => JSON.stringify(value === undefined ? null : value, null, 2)

/** YAML of a result: dates as ISO text, no references between repeated objects */
export const toYaml = (value: unknown): string =>
	YAML.dump(value === undefined ? null : JSON.parse(JSON.stringify(value ?? null)), { noRefs: true, lineWidth: 120, sortKeys: false })

export const fromYaml = (text: string): unknown => YAML.load(text)

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A list of objects can be shown as a table */
export const isTable = (value: unknown): value is Record<string, unknown>[] => Array.isArray(value) && value.length > 0 && value.every(isRecord)

/** The columns of a table: every key, in the order they first appear */
export const columnsOf = (rows: Record<string, unknown>[]): string[] => {
	const columns: string[] = []
	for (const row of rows) for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key)
	return columns
}

/** A cell: primitives as they are, objects and lists as compact JSON */
export const cellText = (value: unknown): string => {
	if (value === null || value === undefined) return ''
	if (typeof value === 'object') return JSON.stringify(value)
	return String(value)
}

/** A cell of a tab-separated text: its tabs and line breaks as spaces */
const tsvCell = (value: unknown): string => cellText(value).replace(/[\t\r\n]+/g, ' ')

/**
 * A result as tab-separated text (spreadsheets open it): a table with its columns as the first line, an object as a
 * table of one row, a list of values as one column "value", a value as itself.
 */
export const toTsv = (value: unknown): string => {
	const rows = isTable(value) ? value : isRecord(value) ? [value] : undefined
	if (rows) {
		const columns = columnsOf(rows)
		return [columns.map(tsvCell).join('\t'), ...rows.map(row => columns.map(c => tsvCell(row[c])).join('\t'))].join('\n') + '\n'
	}
	if (Array.isArray(value)) return ['value', ...value.map(tsvCell)].join('\n') + '\n'
	return tsvCell(value) + '\n'
}

export const measure = (operation: Operation, value: unknown, durationMs: number, status = 200): QueryResult => {
	const json = value === undefined ? '' : JSON.stringify(value)
	return {
		operation,
		ok: true,
		status,
		durationMs,
		value,
		bytes: new TextEncoder().encode(json).length,
		rows: Array.isArray(value) ? value.length : undefined
	}
}

export const failure = (operation: Operation, error: ResultError, durationMs: number): QueryResult =>
	({ operation, ok: false, status: error.status, durationMs, error, bytes: 0 })

export const formatBytes = (bytes: number): string =>
	bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`
