/** What the gateway answers when a request fails, on every transport: a status a client can map, the name and the code. */
export interface HttpError {
	status: number
	/** suggestions: names of the query that don't exist and the closest ones, for a client to offer (L41) */
	body: { error: string, code?: string, message: string, suggestions?: { name: string, didYouMean: string[] }[], details?: unknown }
}

/**
 * Database error codes (Postgres SQLSTATE, MySQL errno) → HTTP status, so a client can tell "already exists" or
 * "references something missing" (409) and "invalid value" (400) from a failure of the gateway (500).
 */
const DB_CODES: { [code: string]: number } = {
	23505: 409, // Postgres unique_violation
	23503: 409, // Postgres foreign_key_violation
	23502: 400, // Postgres not_null_violation
	23514: 400, // Postgres check_violation
	ER_DUP_ENTRY: 409, // MySQL
	ER_NO_REFERENCED_ROW_2: 409, // MySQL
	ER_ROW_IS_REFERENCED_2: 409, // MySQL
	ER_BAD_NULL_ERROR: 400 // MySQL
}

/** λORM errors caused by the request (a query, a model or values the gateway can't use) */
const CLIENT_ERRORS = ['ValidationError', 'SchemaError', 'SintaxisError', 'LanguageError']

/**
 * λORM errors with a status of their own (λORM ≥ 3.10), and what of them a client can use (details): ContextError, a
 * value of the context that a filter needs and the request doesn't bring; ViewError, an entity the view excludes or a
 * write out of the filter of its view; AuthorizationError (λORM ≥ 4.0), what the role of the view can't do (an action
 * on an entity, a property, a row out of its filter: its message never says the filter); CrossSourceError, a query
 * across sources too big (or not supported) in memory; DestructiveChangeError, a push that can lose data and is not
 * allowed; TooManyRowsError (λORM ≥ 7.1, PF8), a read that gives more rows than its options.maxRows (the maxRows of the
 * role of who calls): the database brought one more, nothing was cut in silence.
 */
const LAMBDAORM_ERRORS: { [name: string]: { status: number, details: string[] } } = {
	ContextError: { status: 400, details: ['variable', 'where'] },
	ViewError: { status: 403, details: ['view', 'entity'] },
	AuthorizationError: { status: 403, details: ['view', 'role', 'entity', 'action', 'property'] },
	CrossSourceError: { status: 422, details: [] },
	DestructiveChangeError: { status: 409, details: ['changes'] },
	TooManyRowsError: { status: 422, details: ['entity', 'maxRows'] }
}

export const toHttpError = (error: any): HttpError => {
	// a script can choose the answer: throw { status: 404, message: "quote not found" } (3xpr keeps it in error.value)
	const thrown = error && error.value && typeof error.value === 'object' ? error.value : undefined
	const name = (error && error.name) || 'Error'
	const message = (thrown && thrown.message) || (error && error.message) || String(error)
	const rawCode = thrown && thrown.code !== undefined ? thrown.code : error && error.code
	const code = rawCode !== undefined && rawCode !== null ? String(rawCode) : undefined
	let status = 500
	const explicit = (thrown && thrown.status) ?? (error && (error.status ?? error.statusCode))
	if (Number.isInteger(explicit) && explicit >= 400 && explicit <= 599) {
		status = explicit
	} else if (code !== undefined && DB_CODES[code] !== undefined) {
		status = DB_CODES[code]
	} else if (code !== undefined && /^22[0-9A-Z]{3}$/.test(code)) {
		status = 400 // Postgres data_exception class (invalid text, value too long, …)
	} else if (CLIENT_ERRORS.includes(name)) {
		status = 400
	} else if (LAMBDAORM_ERRORS[name]) {
		status = LAMBDAORM_ERRORS[name].status
	}
	// a source the gateway can't reach or whose connection is not set (λORM L43): the service is unavailable, not the
	// request wrong
	if (status === 500 && name === 'ConnectionError') status = 503
	const body: HttpError['body'] = { error: name, code, message }
	if (Array.isArray(error?.suggestions) && error.suggestions.length > 0) body.suggestions = error.suggestions
	// what the caller needs to go on: the issues of an invalid schema, what there is now after a conflict (admin)
	// (a λORM error that crossed the channel of a schema worker brings them already as details)
	if (error?.details !== undefined && (Number.isInteger(error?.status) || LAMBDAORM_ERRORS[name] !== undefined)) body.details = error.details
	const known = LAMBDAORM_ERRORS[name]?.details.filter(key => error?.[key] !== undefined)
	if (known?.length && body.details === undefined) body.details = Object.fromEntries(known.map(key => [key, error[key]]))
	return { status, body }
}
