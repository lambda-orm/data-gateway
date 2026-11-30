/**
 * What an entity inherits from the entities it extends (`extends`: one, or several since λORM 5; a chain:
 * LocatedCatalog → Located → Audited), as λORM resolves it: each base is resolved first, the entity's own properties and
 * relations win by name (an own one with the name of an inherited one redefines it, taking from it what it doesn't say)
 * and the inherited ones go first (λORM ≥ 5, L51). Read from the completed domain (`/domain`: λORM ≥ 5 keeps `extends`,
 * says `inheritedFrom` and has `domain.abstracts`, sourceOfDomain) or, for an older λORM, from the lambdaORM.yaml; a
 * cycle or a base that doesn't exist ends the chain.
 */
import { basesOf } from './diagram'

type Json = any

/** A property or relation of an entity and where it comes from */
export interface InheritedItem {
	row: Json
	/** the entity that declares it */
	from: string
	/** an own one that redefines one of a base: that base */
	redefines?: string
}

export interface Inheritance {
	/** the entities it extends, the nearest first */
	bases: string[]
	properties: InheritedItem[]
	relations: InheritedItem[]
}

const NONE: Inheritance = { bases: [], properties: [], relations: [] }

const listOf = (value: unknown): Json[] => Array.isArray(value) ? value.filter(r => r && typeof r === 'object' && typeof r.name === 'string') : []

/** The inheritance of `name` among `entities` (as written in the lambdaORM.yaml) */
export const inheritanceOf = (entities: Json[] | undefined, name: string | undefined): Inheritance => {
	const all = listOf(entities)
	const resolve = (entityName: string, seen: Set<string>): Inheritance => {
		const entity = all.find(e => e.name === entityName)
		if (!entity || seen.has(entityName)) return NONE
		seen.add(entityName)
		// each base, in its order (an entity of several: what each one gives, the first one first)
		const names = basesOf(entity.extends).filter(b => all.some(e => e.name === b) && !seen.has(b))
		const bases = names.map(b => resolve(b, new Set(seen)))
		const merge = (key: 'properties' | 'relations'): InheritedItem[] => {
			const inherited: InheritedItem[] = []
			for (const base of bases) for (const item of base[key]) if (!inherited.some(i => i.row.name === item.row.name)) inherited.push(item)
			const own = listOf(entity[key]).map(row => {
				const of = inherited.find(i => i.row.name === row.name)
				return of ? { row: { ...of.row, ...row }, from: entityName, redefines: of.from } : { row, from: entityName }
			})
			// the inherited ones first, as λORM orders them (L51)
			return [...inherited.filter(i => !own.some(o => o.row.name === i.row.name)), ...own]
		}
		return { bases: names.flatMap((b, i) => [b, ...bases[i].bases]).filter((b, i, list) => list.indexOf(b) === i), properties: merge('properties'), relations: merge('relations') }
	}
	return name ? resolve(name, new Set()) : NONE
}

/** The inherited ones (not its own), by the base that declares them, in the order of the chain */
export const inheritedByBase = (inheritance: Inheritance, key: 'properties' | 'relations'): [string, Json[]][] =>
	inheritance.bases
		.map(base => [base, inheritance[key].filter(i => i.from === base).map(i => i.row)] as [string, Json[]])
		.filter(([, rows]) => rows.length > 0)

/**
 * The entities as written, from the completed domain of λORM ≥ 5 (`/domain`, without schemaRead): each one with its
 * `extends` and only its own properties and relations (those without `inheritedFrom`), the abstract ones of
 * domain.abstracts as abstract. Undefined for an older λORM (the completed domain says nothing of its inheritance):
 * then the lambdaORM.yaml says it (sourceEntitiesOf).
 */
export const sourceOfDomain = (domain: { entities?: Json[], abstracts?: Json[] } | undefined): Json[] | undefined => {
	if (!domain) return undefined
	const all = [...listOf(domain.abstracts).map(e => ({ ...e, abstract: true })), ...listOf(domain.entities)]
	const knows = Array.isArray(domain.abstracts) || all.some(e => e.extends !== undefined ||
		[...listOf(e.properties), ...listOf(e.relations)].some(p => typeof p.inheritedFrom === 'string'))
	if (!knows) return undefined
	const own = (list: unknown) => listOf(list).filter(p => typeof p.inheritedFrom !== 'string' || p.inheritedFrom === '')
	return all.map(e => ({ ...e, properties: own(e.properties), relations: own(e.relations) }))
}

/** The entities of a lambdaORM.yaml: those of domain.abstracts (once λORM has it, L52) as abstract, and domain.entities */
export const sourceEntitiesOf = (doc: any): Json[] => [
	...listOf(doc?.domain?.abstracts).map(e => ({ ...e, abstract: true })),
	...listOf(doc?.domain?.entities)
]

/**
 * An abstract entity as the view of an entity shows it (the completed domain has none): with what it inherits, and
 * the defaults λORM gives what doesn't say them (a property is a string, a relation one to many). Undefined if it isn't
 * an abstract one of `entities` (as sourceEntitiesOf gives them).
 */
export const abstractEntityOf = (entities: Json[] | undefined, name: string): Json | undefined => {
	const entity = listOf(entities).find(e => e.name === name && e.abstract === true)
	if (!entity) return undefined
	const inheritance = inheritanceOf(entities, name)
	return {
		...entity,
		properties: inheritance.properties.map(i => ({ ...i.row, type: i.row.type ?? 'string' })),
		relations: inheritance.relations.map(i => ({ ...i.row, type: i.row.type ?? 'oneToMany' }))
	}
}
