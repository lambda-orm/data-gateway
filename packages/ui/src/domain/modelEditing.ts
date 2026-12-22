import { DomainInfo } from './diagram'
import type { SchemaPatch } from '../application/ports'

type Json = any

/** A property added to an entity: its column, when it is not its name, goes to the mapping of the source */
export interface AddedProperty {
	name: string
	type: string
	length?: number
	required?: boolean
	column?: string
}

/** What was changed in the diagram of a source and is not saved yet */
export interface ModelEdits {
	/** the entities taken out of the schema */
	entities: string[]
	/** by entity, the properties taken out and the added ones */
	removed: Record<string, string[]>
	added: Record<string, AddedProperty[]>
}

export const NO_EDITS: ModelEdits = { entities: [], removed: {}, added: {} }

/** Why something can't be taken out: name is what it is, of (where it says so) */
export interface Blocked {
	why: 'key' | 'inherited' | 'extended' | 'onlyInView' | 'onlyInRole'
	name: string
	of: string
}

/** The changes of the lambdaORM.yaml, what goes along with them (paths of names), and what can't be done */
export interface ModelPlan {
	patches: SchemaPatch[]
	effects: string[]
	blocked: Blocked[]
}

const listOf = (value: unknown): Json[] => Array.isArray(value) ? value.filter(x => x && typeof x === 'object') : []
const fieldsOf = (value: unknown): string[] => typeof value === 'string' ? value.split(',').map(s => s.trim()) : Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : []
const without = (all: Record<string, any[]>, key: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key))

export const hasEdits = (edits: ModelEdits): boolean =>
	edits.entities.length > 0 || Object.values(edits.removed).some(l => l.length > 0) || Object.values(edits.added).some(l => l.length > 0)

/** an entity out: what was changed in it no longer matters */
export const withoutEntity = (edits: ModelEdits, entity: string): ModelEdits =>
	({ entities: [...edits.entities.filter(e => e !== entity), entity], removed: without(edits.removed, entity), added: without(edits.added, entity) })

/** a property out; one just added is only forgotten */
export const withoutProperty = (edits: ModelEdits, entity: string, property: string): ModelEdits => {
	const added = edits.added[entity] ?? []
	if (added.some(p => p.name === property)) return { ...edits, added: { ...edits.added, [entity]: added.filter(p => p.name !== property) } }
	return { ...edits, removed: { ...edits.removed, [entity]: [...(edits.removed[entity] ?? []).filter(p => p !== property), property] } }
}

export const withAddedProperty = (edits: ModelEdits, entity: string, property: AddedProperty): ModelEdits =>
	({ ...edits, added: { ...edits.added, [entity]: [...(edits.added[entity] ?? []), property] } })

/** a property taken out, back */
export const withPropertyBack = (edits: ModelEdits, entity: string, property: string): ModelEdits =>
	({ ...edits, removed: { ...edits.removed, [entity]: (edits.removed[entity] ?? []).filter(p => p !== property) } })
export const withEntityBack = (edits: ModelEdits, entity: string): ModelEdits => ({ ...edits, entities: edits.entities.filter(e => e !== entity) })

/** the property of the domain: its column is of the mapping */
const propertyOf = (added: AddedProperty): Omit<AddedProperty, 'column'> => {
	const property = { ...added }
	delete property.column
	return property
}

/** a relation stops being possible: its entity, or a field of either side, is out */
const broken = (edits: ModelEdits, owner: string, r: Json): boolean =>
	edits.entities.includes(r?.entity) ||
	fieldsOf(r?.from).some(f => edits.removed[owner]?.includes(f)) ||
	fieldsOf(r?.to).some(f => edits.removed[r?.entity]?.includes(f))

/** The domain as it will be: what the diagram draws while it is edited */
export const editedDomain = (domain: DomainInfo, edits: ModelEdits): DomainInfo => !hasEdits(edits)
	? domain
	: {
			...domain,
			entities: domain.entities.filter(e => !edits.entities.includes(e.name)).map(e => ({
				...e,
				properties: [
					...(e.properties ?? []).filter(p => !edits.removed[e.name]?.includes(p.name)),
					...(edits.added[e.name] ?? []).map(propertyOf)
				],
				...(e.relations ? { relations: e.relations.filter(r => !broken(edits, e.name, r)) } : {})
			}))
		}

/** The entities of the lambdaORM.yaml (as written) as they will be: what the list of a source shows while it is edited */
export const editedEntities = (entities: Json[], edits: ModelEdits): Json[] =>
	listOf(entities).filter(e => !edits.entities.includes(e.name)).map(e => edits.removed[e.name]?.length || edits.added[e.name]?.length
		? { ...e, properties: [...listOf(e.properties).filter(p => !edits.removed[e.name]?.includes(p.name)), ...(edits.added[e.name] ?? []).map(propertyOf)] }
		: e)

/** The mapping with the columns of the added properties, and without the rows of what is out: what the list shows */
export const editedMapping = (mapping: Json, edits: ModelEdits): Json => {
	const entities = listOf(mapping?.entities).filter(e => !edits.entities.includes(e.name))
	const columns = (entity: string, written: Json[]) => (edits.added[entity] ?? []).filter(p => p.column && p.column !== p.name && !written.some(w => w.name === p.name)).map(p => ({ name: p.name, mapping: p.column }))
	const next = entities.map(e => {
		const written = listOf(e.properties)
		const properties = [...written.filter(p => !edits.removed[e.name]?.includes(p.name)), ...columns(e.name, written)]
		return properties.length || written.length ? { ...e, properties } : e
	})
	for (const entity of Object.keys(edits.added)) {
		const properties = columns(entity, [])
		if (properties.length && !next.some(e => e.name === entity)) next.push({ name: entity, properties })
	}
	return { ...mapping, entities: next }
}

/**
 * The mapping edited in the list, with what the list doesn't show put back in its place: what is written of the entities
 * and properties that are out, so that undoing one brings its mapping too
 */
export const withHiddenRows = (was: Json, next: Json, edits: ModelEdits): Json => {
	const back = (before: Json[], now: Json[], hidden: (name: string) => boolean): Json[] => {
		const all = [...now]
		before.forEach((row, i) => { if (hidden(row.name) && !all.some(x => x.name === row.name)) all.splice(i, 0, row) })
		return all
	}
	const entities = listOf(next?.entities).map(e => {
		const properties = back(listOf(listOf(was?.entities).find(x => x.name === e.name)?.properties), listOf(e.properties), p => !!edits.removed[e.name]?.includes(p))
		return properties.length ? { ...e, properties } : e
	})
	return { ...next, entities: back(listOf(was?.entities), entities, name => edits.entities.includes(name)) }
}

/** The mapping without what it writes of a property (one added and taken out again) */
export const withoutMappedProperty = (mapping: Json, entity: string, property: string): Json => ({
	...mapping, entities: listOf(mapping?.entities).map(e => e.name === entity && listOf(e.properties).some(p => p.name === property) ? { ...e, properties: listOf(e.properties).filter(p => p.name !== property) } : e)
})

/**
 * The changes of a mapping edited in the list of a source, and then the ones of the model over it: applied in order.
 * `mapping`: as it was edited; the same one as in the doc, nothing of it is written
 */
export const sourcePlan = (doc: Json, name: string | undefined, mapping: Json, edits: ModelEdits): ModelPlan => {
	const before = listOf(doc?.infrastructure?.mappings).find(x => x.name === name)
	if (!name || !mapping || JSON.stringify(mapping) === JSON.stringify(before ?? { name })) return modelPlan(doc, name, edits)
	const at = ['infrastructure', 'mappings']
	const all = listOf(doc?.infrastructure?.mappings)
	const edited = { ...doc, infrastructure: { ...doc?.infrastructure, mappings: before ? all.map(x => x === before ? mapping : x) : [...all, mapping] } }
	const plan = modelPlan(edited, name, edits)
	return { ...plan, patches: [before ? { op: 'set', at: [...at, name], value: mapping, expected: before } : { op: 'add', at, value: mapping }, ...plan.patches] }
}

/**
 * The changes of a lambdaORM.yaml (parsed) for what was edited in the diagram of a source. What names an entity or a
 * property that goes, goes with it: the relations, indexes and unique keys that use it, its rows in the mappings, the
 * views and their roles. What would change what a view or a role lets see (its last row: without rows a view is every
 * entity, a role without properties every property) is not done: it is said.
 */
export const modelPlan = (doc: Json, mapping: string | undefined, edits: ModelEdits): ModelPlan => {
	const patches: SchemaPatch[] = []
	const effects: string[] = []
	const blocked: Blocked[] = []
	const gone = new Set(edits.entities)
	const goneOf = (entity: string) => edits.removed[entity] ?? []
	const set = (at: string[], before: Json, after: Json) => patches.push({ op: 'set', at, value: after, expected: before })

	for (const kind of ['entities', 'abstracts']) {
		for (const entity of listOf(doc?.domain?.[kind])) {
			const at = ['domain', kind, entity.name]
			if (kind === 'entities' && gone.has(entity.name)) { patches.push({ op: 'remove', at, expected: entity }); continue }
			for (const base of fieldsOf(entity.extends)) if (gone.has(base)) blocked.push({ why: 'extended', name: base, of: entity.name })
			const next: Json = { ...entity }
			const removed = goneOf(entity.name)
			for (const p of removed) {
				if (fieldsOf(entity.primaryKey).includes(p)) blocked.push({ why: 'key', name: p, of: entity.name })
				else if (!listOf(entity.properties).some(x => x.name === p)) blocked.push({ why: 'inherited', name: p, of: entity.name })
			}
			const added = edits.added[entity.name] ?? []
			if (removed.length || added.length) {
				next.properties = [...listOf(entity.properties).filter(p => !removed.includes(p.name)), ...added.map(propertyOf)]
			}
			const relations = listOf(entity.relations)
			const kept = relations.filter(r => !broken(edits, entity.name, r))
			if (kept.length < relations.length) {
				for (const r of relations) if (!kept.includes(r)) effects.push(`${entity.name}.${r.name}`)
				if (kept.length) next.relations = kept
				else delete next.relations
			}
			const indexes = listOf(entity.indexes)
			const keptIndexes = indexes.filter(i => !fieldsOf(i.fields).some(f => removed.includes(f)))
			if (keptIndexes.length < indexes.length) {
				for (const i of indexes) if (!keptIndexes.includes(i)) effects.push(`${entity.name}/indexes/${i.name}`)
				if (keptIndexes.length) next.indexes = keptIndexes
				else delete next.indexes
			}
			if (fieldsOf(entity.uniqueKey).some(f => removed.includes(f))) { effects.push(`${entity.name}/uniqueKey`); delete next.uniqueKey }
			if (Array.isArray(entity.required) && entity.required.some((f: string) => removed.includes(f))) next.required = entity.required.filter((f: string) => !removed.includes(f))
			if (JSON.stringify(next) !== JSON.stringify(entity)) set(at, entity, next)
		}
	}

	// the rows of the entities in a list (a mapping, a view, a role of it), and what they write of the properties
	const rows = (at: string[], list: Json[], columns = false) => {
		for (const row of list) {
			if (gone.has(row.name)) { patches.push({ op: 'remove', at: [...at, row.name], expected: row }); effects.push([...at.slice(1), row.name].join('/')); continue }
			const removed = goneOf(row.name)
			const added = columns ? (edits.added[row.name] ?? []).filter(p => p.column && p.column !== p.name && !listOf(row.properties).some(w => w.name === p.name)) : []
			const before = listOf(row.properties)
			const properties = [...before.filter(p => !removed.includes(p.name)), ...added.map(p => ({ name: p.name, mapping: p.column }))]
			if (!added.length && properties.length === before.length) continue
			const next: Json = { ...row, properties }
			if (!properties.length) delete next.properties
			set([...at, row.name], row, next)
		}
	}
	for (const m of listOf(doc?.infrastructure?.mappings)) {
		const at = ['infrastructure', 'mappings', m.name, 'entities']
		const own = m.name === mapping
		rows(at, listOf(m.entities), own)
		if (!own) continue
		// an entity the mapping doesn't write yet: with the columns of its new properties
		for (const [entity, added] of Object.entries(edits.added)) {
			const properties = added.filter(p => p.column && p.column !== p.name).map(p => ({ name: p.name, mapping: p.column }))
			if (properties.length && !listOf(m.entities).some(e => e.name === entity)) patches.push({ op: 'add', at, value: { name: entity, properties } })
		}
	}
	for (const view of listOf(doc?.infrastructure?.views)) {
		const last = (list: Json[], why: Blocked['why'], of: string) => {
			if (list.length && list.every(e => gone.has(e.name))) blocked.push({ why, name: list[0].name, of })
		}
		last(listOf(view.entities), 'onlyInView', view.name)
		rows(['infrastructure', 'views', view.name, 'entities'], listOf(view.entities))
		for (const role of listOf(view.roles)) {
			const of = `${view.name}.${role.name}`
			last(listOf(role.entities), 'onlyInRole', of)
			for (const e of listOf(role.entities)) {
				const properties = listOf(e.properties)
				if (!gone.has(e.name) && properties.length && properties.every(p => goneOf(e.name).includes(p.name))) blocked.push({ why: 'onlyInRole', name: `${e.name}.${properties[0].name}`, of })
			}
			rows(['infrastructure', 'views', view.name, 'roles', role.name, 'entities'], listOf(role.entities))
		}
	}
	return { patches, effects: [...new Set(effects)], blocked }
}
