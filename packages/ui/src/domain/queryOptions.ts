/**
 * The options of a query or script (QueryOptions and ScriptOptions of λORM) as the fields of a form, and back to their
 * JSON text: the text stays what a query keeps (saved, in its history), the form only shows it. An empty field is no
 * option; an option the form doesn't know is kept as it is. The view: one of those the roles of the credential give
 * (data-gateway 4.4, docs/ROLE_SCOPES.md); the gateway refuses another one. Those the gateway gives itself (context,
 * actor) and those of the commands of a stage (sources, entities, allowDestructive) are not fields: kept, if written.
 */
export interface OptionsFields {
	stage: string
	view: string
	chunkSize: string
	/** the children of includes of one a read keeps so as not to read them again (λORM 0.1.4); 0, none */
	includeCacheSize: string
	/** a read gives at most these rows (one more is an error) */
	maxRows: string
	/** '' (the default), 'true' or 'false' */
	tryAllCan: Flag
	/** λORM ≥ 5: a read keeps the properties null (includeNull) or "" / [] (includeEmpty) */
	includeNull: Flag
	includeEmpty: Flag
	/** in a transaction or not; empty, λORM decides (a write of an aggregate and a script, yes; a read, no) */
	transactional: Flag
	/** the connections a run takes at once: of all its sources, and of each one */
	maxConnections: string
	maxConnectionsPerSource: string
	/** queries only: execute gives its trace too (docs/TRACE.md); the check next to run is this same option */
	trace: Flag
	/** name and value of each header */
	headers: [string, string][]
	/** scripts only */
	timeout: string
	maxIterations: string
	/** what the script did is undone when it gives its value (the test of a script) */
	rollback: Flag
}

export type Flag = '' | 'true' | 'false'

export const EMPTY_OPTIONS: OptionsFields = {
	stage: '', view: '', chunkSize: '', includeCacheSize: '', maxRows: '', tryAllCan: '', includeNull: '', includeEmpty: '', transactional: '',
	maxConnections: '', maxConnectionsPerSource: '', trace: '', headers: [], timeout: '', maxIterations: '', rollback: ''
}

/** whole numbers greater than 0 */
const COUNTS = ['chunkSize', 'maxRows', 'maxConnections', 'maxConnectionsPerSource', 'timeout', 'maxIterations'] as const
/** whole numbers, 0 too */
const SIZES = ['includeCacheSize'] as const
const FLAGS = ['tryAllCan', 'includeNull', 'includeEmpty', 'transactional', 'trace', 'rollback'] as const
const KNOWN: string[] = ['stage', 'view', 'headers', ...COUNTS, ...SIZES, ...FLAGS]

export type CountKey = typeof COUNTS[number] | typeof SIZES[number]
export type FlagKey = typeof FLAGS[number]

/** A whole number greater than 0, written as such (an empty field is valid: no option) */
export const validCount = (text: string): boolean => text.trim() === '' || /^[1-9]\d*$/.test(text.trim())

/** A whole number, 0 too (an empty field is valid: no option) */
export const validSize = (text: string): boolean => text.trim() === '' || /^(0|[1-9]\d*)$/.test(text.trim())

/** Whether the text of a number field is valid */
export const validNumber = (key: CountKey, text: string): boolean => (SIZES as readonly string[]).includes(key) ? validSize(text) : validCount(text)

const textOf = (value: unknown): string => typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value)

const flagOf = (value: unknown): Flag => value === true ? 'true' : value === false ? 'false' : ''

/** The fields of a JSON text of options, and the options the form doesn't know (kept); or why it can't be read */
export const optionsFieldsOf = (text: string): { fields: OptionsFields, extra: Record<string, unknown>, error?: 'invalid' } => {
	let raw: unknown
	try { raw = JSON.parse(text.trim() === '' ? '{}' : text) } catch { return { fields: { ...EMPTY_OPTIONS }, extra: {}, error: 'invalid' } }
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { fields: { ...EMPTY_OPTIONS }, extra: {}, error: 'invalid' }
	const o = raw as Record<string, unknown>
	const extra = Object.fromEntries(Object.entries(o).filter(([key]) => !KNOWN.includes(key)))
	const headers = Array.isArray(o.headers)
		? o.headers.filter(h => Array.isArray(h) && h.length >= 1).map(h => [textOf(h[0]), textOf(h[1])] as [string, string])
		: o.headers && typeof o.headers === 'object' ? Object.entries(o.headers as Record<string, unknown>).map(([k, v]) => [k, textOf(v)] as [string, string]) : []
	const fields: OptionsFields = { ...EMPTY_OPTIONS, stage: textOf(o.stage), view: textOf(o.view), headers }
	for (const key of [...COUNTS, ...SIZES]) fields[key] = textOf(o[key])
	for (const key of FLAGS) fields[key] = flagOf(o[key])
	return { fields, extra }
}

/**
 * The JSON text of the fields (only those with a value; a number only when it is a valid one) and the kept options. The
 * options of a script (timeout, maxIterations, rollback) are kept in query mode too, and trace in script mode: the form
 * shows each only where it applies.
 */
export const optionsTextOf = (fields: OptionsFields, extra: Record<string, unknown> = {}): string => {
	const options: Record<string, unknown> = { ...extra }
	if (fields.stage.trim()) options.stage = fields.stage.trim()
	if (fields.view.trim()) options.view = fields.view.trim()
	for (const key of [...COUNTS, ...SIZES]) {
		const value = fields[key].trim()
		if (value && validNumber(key, value)) options[key] = Number(value)
	}
	for (const key of FLAGS) {
		if (fields[key]) options[key] = fields[key] === 'true'
	}
	const headers = fields.headers.filter(([name]) => name.trim()).map(([name, value]) => [name.trim(), value])
	if (headers.length) options.headers = headers
	return Object.keys(options).length ? JSON.stringify(options, null, 2) : '{}'
}

/** A view as the gateway names it (view.role, λORM ≥ 4): the view and the role in it. default alone is its owner */
export const viewRoleOf = (name: string): { view: string, role: string } => {
	const dot = name.indexOf('.')
	return dot < 0 ? { view: name, role: name === 'default' ? 'owner' : '' } : { view: name.slice(0, dot), role: name.slice(dot + 1) }
}

/** Whether the options (JSON text) ask for the trace; an invalid text doesn't */
export const tracedIn = (text: string): boolean => {
	const read = optionsFieldsOf(text)
	return !read.error && read.fields.trace === 'true'
}

/**
 * The options with trace asked or not (the check next to run): true writes `"trace": true`, false takes it away. An
 * invalid text stays as it is.
 */
export const withTrace = (text: string, trace: boolean): string => {
	let raw: unknown
	try { raw = JSON.parse(text.trim() === '' ? '{}' : text) } catch { return text }
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return text
	const rest = Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([key]) => key !== 'trace'))
	const options = trace ? { ...rest, trace: true } : rest
	return Object.keys(options).length ? JSON.stringify(options, null, 2) : '{}'
}
