import { normalizeSchemaPath } from '../runtime/schemaPath'

/**
 * The names of the roles of the schemas (docs/DATA_GATEWAY_AUTHORIZATION.md §3.1): <schema>.<view>.<role>, or
 * <schema>.<view> for a view without roles, where <view>.<role> is a role of λORM (crm.company) and <schema> the path
 * of a schema of the gateway: the longest one that is a prefix (v1 and v1.2: v1.2). The schema at the root is '/'
 * (/.crm.company). A name without a dot is a role of the administration.
 */
export interface QualifiedName {
	/** the path of the schema ('' the root) */
	schema: string
	/** the role of λORM: view.role, or a view (without roles, or default) */
	name: string
}

/** A part of the name of a role of λORM (a view, a role): letters, digits and _ - (λORM allows no dots in them) */
const PART = '[A-Za-z_][A-Za-z0-9_-]{0,199}'
export const LOCAL_NAME = new RegExp(`^${PART}$`)

/** A role of λORM: view.role, or a view */
export const VIEW_ROLE = new RegExp(`^${PART}(\\.${PART})?$`)

/**
 * A role of a user that names several (docs/DATA_GATEWAY_AUTHORIZATION.md §3.4): <view>.* every role of a view, * every
 * view and every role of the schema (default.owner too); they are known in the schema, by its lambdaORM.yaml
 */
export const WILDCARD_ROLE = new RegExp(`^(\\*|${PART}\\.\\*)$`)
export const isWildcard = (name: string): boolean => WILDCARD_ROLE.test(name)
/** a role of λORM (view.role, or a view) that a wildcard (crm.*, *) names */
export const wildcardMatches = (wildcard: string, role: string): boolean =>
	wildcard === '*' || (wildcard.endsWith('.*') && (role === wildcard.slice(0, -2) || role.startsWith(wildcard.slice(0, -1))))

/** The role that has everything in every schema: default.owner of λORM (default says the same) */
export const OWNER_VIEW = 'default'
export const OWNER = 'default.owner'

/** default and default.owner are the same role */
export const isOwner = (name: string): boolean => name === OWNER_VIEW || name === OWNER

/** the prefix of the names of a schema */
const prefixOf = (schema: string): string => `${schema === '' ? '/' : schema}.`

export const qualify = (schema: string, name: string): string => `${prefixOf(schema)}${name}`

/**
 * <schema>.<view>[.<role>]: the schema the longest of the known paths that is a prefix, the rest a role of λORM;
 * undefined when it has no dot (a role of the administration), no known schema is its prefix or the rest is not a role
 * of λORM
 */
export const splitRole = (qualified: string, schemas: readonly string[]): QualifiedName | undefined => {
	let found: QualifiedName | undefined
	for (const path of new Set(['', ...schemas.map(s => normalizeSchemaPath(s))])) {
		const prefix = prefixOf(path)
		if (!qualified.startsWith(prefix)) continue
		const name = qualified.slice(prefix.length)
		if (!VIEW_ROLE.test(name) && !isWildcard(name)) continue
		if (!found || path.length > found.schema.length) found = { schema: path, name }
	}
	return found
}

/** A name of a schema, when its schema is known: its role of λORM; undefined, the name is of another schema */
export const roleIn = (qualified: string, schema: string, schemas: readonly string[]): string | undefined => {
	const q = splitRole(qualified, [...schemas, schema])
	return q && q.schema === normalizeSchemaPath(schema) ? q.name : undefined
}

/** The roles of λORM of a list that are of a schema */
export const namesIn = (list: readonly string[] | undefined, schema: string, schemas: readonly string[]): string[] =>
	(list ?? []).map(n => roleIn(n, schema, schemas)).filter((n): n is string => n !== undefined)

/** a name of a role of the administration: without dots */
export const isAdminRole = (name: string): boolean => !name.includes('.')
