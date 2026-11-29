import { normalizeSchemaPath } from '../runtime/schemaPath'

/**
 * The name of a role or a view of a schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.1): <schema>.<name>, cut at the last
 * dot (ilusor.auditor, iot/v1.auditor, v1.2.auditor); the schema at the root is '/' (/.auditor). A name without a dot is
 * a role of the administration.
 */
export interface QualifiedName {
	/** the path of the schema ('' the root) */
	schema: string
	name: string
}

/** A name of a role or a view of a schema: letters, digits and _ - (no dots: the last dot cuts the schema) */
export const LOCAL_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,199}$/

export const qualify = (schema: string, name: string): string => `${schema === '' ? '/' : schema}.${name}`

/** <schema>.<name>; undefined when it has no dot (a role of the administration) or a part is empty */
export const splitName = (qualified: string): QualifiedName | undefined => {
	const dot = qualified.lastIndexOf('.')
	if (dot <= 0 || dot === qualified.length - 1) return undefined
	const schema = qualified.slice(0, dot)
	return { schema: schema === '/' ? '' : normalizeSchemaPath(schema), name: qualified.slice(dot + 1) }
}

/** The names of a list that are of a schema (its own part) */
export const namesIn = (list: readonly string[] | undefined, schema: string): string[] =>
	(list ?? []).map(splitName).filter((q): q is QualifiedName => q !== undefined && q.schema === schema).map(q => q.name)
