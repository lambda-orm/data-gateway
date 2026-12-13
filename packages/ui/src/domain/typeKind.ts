/** What kind of value a property holds, for the icon of its type (a diagram shows the icon, its whole type on hover) */
/** expression: a column of the query wizard, an expression of its own (not a property) */
export type TypeKind = 'string' | 'number' | 'boolean' | 'date' | 'json' | 'enum' | 'key' | 'expression'

export const TYPE_KINDS: TypeKind[] = ['string', 'number', 'boolean', 'date', 'json', 'enum', 'key']

const NUMBER = /^(int|integer|smallint|bigint|tinyint|number|decimal|numeric|float|double|real|money|serial|bigserial)$/
const DATE = /^(date|datetime|time|timestamp|timestamptz|datetimeoffset|interval)$/
const STRUCTURED = /^(json|jsonb|object|array|any|list)$/

/**
 * The kind of a type of λORM (string, integer, decimal, boolean, date, dateTime, time, json…; text(80) and the like by
 * their name, an array of any type as json). An enum (its name in the property) and a key (the primary key) are their
 * own kinds when they are said; an unknown type is a string.
 */
export const typeKind = (type: string | undefined, of: { enum?: string | boolean, key?: boolean } = {}): TypeKind => {
	if (of.key) return 'key'
	if (of.enum) return 'enum'
	const raw = (type ?? 'string').trim().toLowerCase()
	if (raw === 'expression') return 'expression'
	if (raw.endsWith('[]')) return 'json'
	const name = raw.replace(/\(.*$/, '').trim()
	if (name === 'boolean' || name === 'bool' || name === 'bit') return 'boolean'
	if (NUMBER.test(name)) return 'number'
	if (DATE.test(name)) return 'date'
	if (STRUCTURED.test(name)) return 'json'
	if (name === 'enum') return 'enum'
	return 'string'
}
