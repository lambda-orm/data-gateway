import { inheritanceOf } from './inheritance'

type Json = any

/** A property of a table of a mapping: its column, and what the mapping says of it (row) when it lists it */
export interface MappedProperty {
	name: string
	/** its column: its mapping, else its name */
	column: string
	/** what the mapping (or the mappings it extends) writes of it; none: its column is its name */
	row?: Json
	/** it is a property of the entity in the domain */
	domain: boolean
	type?: string
}

/** A table of a mapping: an entity of the domain, its table, and its properties in the order of their columns */
export interface MappedEntity {
	name: string
	/** its table: its mapping, else its name */
	table: string
	/** what the mapping writes of it; none: its table is its name */
	row?: Json
	primaryKey: string[]
	properties: MappedProperty[]
	relations: Json[]
}

/** the mapping properties a property can have (λORM's Property, the part of the mapping) */
export const MAPPING_KEYS = ['mapping', 'dbType', 'length', 'precision', 'scale', 'readMappingExp'] as const

const listOf = (value: unknown): Json[] => Array.isArray(value) ? value.filter(r => r && typeof r === 'object' && typeof r.name === 'string') : []
const basesOf = (value: unknown): string[] => typeof value === 'string' ? value.split(',').map(s => s.trim()).filter(Boolean) : Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : []

/** a list by name with what a base has and it lacks: its own first, in its order, then the rest of the base (λORM's extends_list) */
const extendsList = (own: Json[], base: Json[], deep: (a: Json, b: Json) => Json): Json[] => [
	...own.map(item => { const from = base.find(b => b.name === item.name); return from ? deep(item, from) : item }),
	...base.filter(b => !own.some(item => item.name === b.name))
]
const extendEntity = (own: Json, base: Json): Json => ({ ...base, ...own, properties: extendsList(listOf(own.properties), listOf(base.properties), (a, b) => ({ ...b, ...a })) })

/** the entities a mapping writes, with those of the mappings it extends (in order: its own win) */
const writtenOf = (mapping: Json, mappings: Json[], seen = new Set<string>()): Json[] => {
	if (!mapping || seen.has(mapping.name)) return []
	seen.add(mapping.name)
	let entities = listOf(mapping.entities)
	for (const base of basesOf(mapping.extends)) {
		const found = mappings.find(m => m?.name === base)
		if (found) entities = extendsList(entities, writtenOf(found, mappings, new Set(seen)), extendEntity)
	}
	return entities
}

/**
 * The tables of a mapping as λORM completes it: the entities it writes first (with those of the mappings it extends),
 * then the rest of the domain (not the abstract ones); of each, the properties it writes first, in their order, then the
 * rest of the entity in the domain. That order is the order of the columns of its table.
 */
export const mappedEntities = (mapping: Json, mappings: Json[], domain: Json[]): MappedEntity[] => {
	const all = listOf(domain)
	const abstract = new Set(all.filter(e => e.abstract === true).map(e => e.name))
	const written = writtenOf(mapping, mappings).filter(e => !abstract.has(e.name))
	const names = [...written.map(e => e.name), ...all.filter(e => !abstract.has(e.name) && !written.some(w => w.name === e.name)).map(e => e.name)]
	return names.map(name => {
		const row = written.find(e => e.name === name)
		const own = listAt(listOf(mapping?.entities), name)
		const entity = all.find(e => e.name === name)
		const inheritance = inheritanceOf(all, name)
		const domainProperties = entity ? inheritance.properties.map(i => i.row) : []
		const rows = listOf(row?.properties)
		const ordered = [...rows.map(r => r.name), ...domainProperties.map((p: Json) => p.name).filter((n: string) => !rows.some(r => r.name === n))]
		return {
			name,
			table: row?.mapping || name,
			...(own ? { row: own } : {}),
			primaryKey: Array.isArray(entity?.primaryKey) ? entity.primaryKey : [],
			properties: ordered.map(n => {
				const r = rows.find(x => x.name === n)
				const d = domainProperties.find((p: Json) => p.name === n)
				return { name: n, column: r?.mapping || n, ...(r ? { row: r } : {}), domain: !!d, ...((d?.type ?? r?.type) ? { type: d?.type ?? r?.type } : {}) }
			}),
			relations: entity ? inheritance.relations.map(i => i.row) : []
		}
	})
}

const listAt = (list: Json[], name: string): Json | undefined => list.find(e => e.name === name)

/** without the keys that say nothing (undefined, an empty text) */
const tidy = (row: Json): Json => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== ''))

/** the mapping with an entity of its own changed: one it doesn't write is added; one that says nothing more than its name goes */
const withEntity = (mapping: Json, name: string, change: (row: Json) => Json): Json => {
	const entities = listOf(mapping?.entities)
	const current = listAt(entities, name) ?? { name }
	const next = tidy(change(current))
	if (Array.isArray(next.properties) && next.properties.length === 0) delete next.properties
	const empty = Object.keys(next).length === 1
	const list = entities.some(e => e.name === name)
		? entities.flatMap(e => e.name === name ? (empty ? [] : [next]) : [e])
		: empty ? entities : [...entities, next]
	return { ...mapping, entities: list }
}

/** the table of an entity (its name, or nothing: the name of the entity) */
export const withTable = (mapping: Json, entity: string, table: string): Json =>
	withEntity(mapping, entity, row => ({ ...row, mapping: table.trim() && table.trim() !== entity ? table.trim() : undefined }))

/**
 * The properties an entity of the mapping writes, so that the order of the columns stays as it is: the ones it writes,
 * and the ones of the domain before `upTo` (all of them without it), each one as it was or by its name
 */
const materialized = (table: MappedEntity, upTo?: string): Json[] => {
	const last = upTo === undefined ? table.properties.length - 1 : table.properties.findIndex(p => p.name === upTo)
	return table.properties.filter((p, i) => i <= last || p.row).map(p => p.row ? { ...p.row } : { name: p.name })
}

/** a property of an entity mapped as `change` says (its column, its dbType…), its column kept where it is */
export const withProperty = (mapping: Json, table: MappedEntity, property: string, change: (row: Json) => Json): Json =>
	withEntity(mapping, table.name, row => {
		// what the mapping itself writes of each one, kept (what the mappings it extends write, they still give it)
		const own = listOf(row.properties)
		const list = materialized(table, property).map(p => own.find(o => o.name === p.name) ?? { name: p.name })
		return { ...row, properties: list.map(p => p.name === property ? { ...tidy(change(p)), name: property } : p) }
	})

/** a property without a mapping of its own: its column, its name (it stays in its place) */
export const withoutPropertyMapping = (mapping: Json, table: MappedEntity, property: string): Json =>
	withProperty(mapping, table, property, () => ({ name: property }))

/** a property in another place of its table (0, the first): every property of the entity is written, in the new order */
export const withPropertyAt = (mapping: Json, table: MappedEntity, property: string, index: number): Json => {
	const list = materialized(table)
	const from = list.findIndex(p => p.name === property)
	if (from < 0 || index < 0 || index >= list.length || index === from) return mapping
	const next = [...list]
	const [item] = next.splice(from, 1)
	next.splice(index, 0, item)
	const own = listOf(listAt(listOf(mapping?.entities), table.name)?.properties)
	return withEntity(mapping, table.name, row => ({ ...row, properties: next.map(p => own.find(o => o.name === p.name) ?? { name: p.name }) }))
}

/** the mapping itself (not the ones it extends) says something of a property: its column, its type… */
export const isMapped = (mapping: Json, entity: string, property: string): boolean => {
	const row = listAt(listOf(listAt(listOf(mapping?.entities), entity)?.properties), property)
	return !!row && Object.keys(tidy(row)).length > 1
}

/** the columns that two properties of a table have */
export const columnsUsedTwice = (table: MappedEntity): Set<string> => {
	const seen = new Set<string>()
	return new Set(table.properties.map(p => p.column).filter(c => { const again = seen.has(c); seen.add(c); return again }))
}
