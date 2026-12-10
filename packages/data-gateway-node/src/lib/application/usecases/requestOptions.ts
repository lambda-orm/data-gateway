import { RequestContext } from '../ports/input/dataGatewayPort'

/**
 * The options of λORM that the gateway decides, never the client: the view (what of the domain it sees and how it is
 * masked) and the context (what the row filters of the views, the defaults and the conditions read). A client that
 * chose them could skip what a view hides or read the rows of another tenant, so they are dropped from what it sends: the
 * context comes from the identity (its user, or the claims of its token) and the keys its schema lets it choose, already
 * checked (ClientContext, docs/DATA_GATEWAY_AUTHORIZATION.md §3.6); the view is its role of λORM in this schema.
 * The stage the client asked for was chosen among those of its roles before (docs/DATA_GATEWAY_AUTHORIZATION.md §4),
 * and allowDestructive is the permission destructive, never an option.
 */
export const GATEWAY_OPTIONS = ['view', 'context', 'stage', 'allowDestructive'] as const

/**
 * The options of a λORM operation as the gateway passes them: without the view and the context of the client
 * (GATEWAY_OPTIONS); with the context of the identity (the claims of its token, docs/JWT.md) and the actor of the
 * request, that λORM puts in enduser.id, in the variable user of its trace rules and in its schema.change. Both are
 * always the gateway's: what the client sends is replaced, so nobody can pass for another nor read another's rows.
 */
export const requestOptions = <T extends object> (options: T | string | undefined, ctx: RequestContext, view?: string): T & { actor?: unknown } => {
	const parsed = typeof options === 'string' ? JSON.parse(options) : { ...(options ?? {}) }
	// a principal not scoped (a use case called by a test) keeps the stage it asked for
	const stage = ctx.principal.stage ?? parsed.stage
	for (const name of GATEWAY_OPTIONS) delete parsed[name]
	// the most rows: the client may ask for fewer than its roles allow, never more
	const limit = ctx.principal.maxRows
	if (limit !== undefined) {
		const asked = Number(parsed.maxRows)
		parsed.maxRows = Number.isFinite(asked) && asked > 0 ? Math.min(asked, limit) : limit
	}
	// the view: the role of λORM the gateway chose for who calls (ViewResolver, docs/DATA_GATEWAY_AUTHORIZATION.md §4)
	const result = { ...parsed, actor: ctx.principal.actor, context: ctx.principal.context, view, stage }
	for (const name of ['actor', 'context', 'view', 'stage']) if (result[name] === undefined) delete result[name]
	return result
}

/**
 * The options of a read with the most rows it may bring (λORM's options.maxRows): what the caller asked for if it is
 * fewer, never more. The database brings at most maxRows + 1 rows and one more is TooManyRowsError: nothing big is read
 * to be cut afterwards.
 */
export const withMaxRows = (options: unknown, maxRows: number | undefined): unknown => {
	if (maxRows === undefined || maxRows <= 0) return options
	const parsed = typeof options === 'string' ? JSON.parse(options) : { ...(options as object ?? {}) }
	const asked = Number(parsed.maxRows)
	parsed.maxRows = Number.isFinite(asked) && asked > 0 ? Math.min(asked, maxRows) : maxRows
	return parsed
}
