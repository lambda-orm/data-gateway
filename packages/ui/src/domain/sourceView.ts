import { CommandPreview, MappingInfo, StageRouting } from '../application/ports'

/** The state of an entity of a source after comparing it with its database (λORM's fetch) */
export type SourceMark = 'missing' | 'differs'

/** What the diagram of a source draws: its entities, their tables and columns, and the type of each column */
export interface SourceDiagram {
	entities: string[]
	/** a rule of the stage takes them; false: the source is in no stage (or the stage doesn't take it), all of its mapping */
	routed: boolean
	/** the physical names: the table of each entity, the column of each property */
	labels: { entities: Record<string, string>, fields: Record<string, Record<string, string>> }
	/** the type of each column: the native one (dbType) when the mapping has it, else λORM's */
	notes: Record<string, Record<string, string>>
	/** λORM's type of each property, for the logical view */
	types: Record<string, Record<string, string>>
}

const typeOf = (p: { type?: string, length?: number }) => `${p.type ?? 'string'}${p.length ? `(${p.length})` : ''}`

/**
 * The entities of a source in a stage (docs/SOURCE.md §3): the ones the rules of the stage take to it (stageRouting);
 * without the stage, every entity of its mapping. Their tables and columns come from the mapping as λORM completes it
 * (sparse, extends): nothing to resolve here.
 */
export const sourceDiagramOf = (source: string, mapping: MappingInfo, routing: StageRouting | undefined): SourceDiagram => {
	const routed = routing?.sources.find(s => s.name === source)
	const concrete = mapping.entities.filter(e => !e.abstract)
	const entities = routed ? routed.entities.map(e => e.entity) : concrete.map(e => e.name)
	const byName = new Map(concrete.map(e => [e.name, e]))
	const labels: SourceDiagram['labels'] = { entities: {}, fields: {} }
	const notes: SourceDiagram['notes'] = {}
	const types: SourceDiagram['types'] = {}
	for (const name of entities) {
		const entity = byName.get(name)
		labels.entities[name] = routed?.entities.find(e => e.entity === name)?.table ?? entity?.mapping ?? name
		labels.fields[name] = Object.fromEntries((entity?.properties ?? []).map(p => [p.name, p.mapping || p.name]))
		notes[name] = Object.fromEntries((entity?.properties ?? []).map(p => [p.name, p.dbType ? `${p.dbType}${p.length ? `(${p.length})` : ''}` : typeOf(p)]))
		types[name] = Object.fromEntries((entity?.properties ?? []).map(p => [p.name, typeOf(p)]))
	}
	return { entities, routed: !!routed, labels, notes, types }
}

/** The stages where a source is: its condition there and how many entities it takes */
export const stagesOfSource = (source: string, routings: StageRouting[]): { stage: string, condition?: string, entities: number }[] =>
	routings.flatMap(r => {
		const found = r.sources.find(s => s.name === source)
		return found ? [{ stage: r.stage, ...(found.condition ? { condition: found.condition } : {}), entities: found.entities.length }] : []
	})

/** The comparison of a source with its database: λORM's fetch on it, as marks */
export interface SourceComparison {
	/** when it was compared */
	at: string
	/** the entities of the source that differ: missing in the database, or with differences (λORM's text) */
	marks: Record<string, { mark: SourceMark, table: string, differences: string[] }>
	/** the tables of its database the model doesn't have */
	onlyInDatabase: { name: string, table: string, differences: string[] }[]
	counts: { missing: number, extra: number, differs: number }
	inStep: boolean
}

const MISSING_IN_DATABASE = 'missing in the database'
const MISSING_IN_MODEL = 'missing in the model'

/**
 * λORM's fetch of a source (per mapping, the entities that differ, each with its differences) as marks on its entities:
 * an entity only in the model is missing; one only in the database is a table to pull; any other difference, differs.
 * λORM says each difference as text: the marks are by entity (docs/SOURCE_PLAN.md, C4: by property when it says them as data).
 */
export const comparisonOf = (fetched: unknown, entities: string[], at: string): SourceComparison => {
	const read: { name: string, mapping?: string, differences?: string[] }[] = (Array.isArray(fetched) ? fetched : []).flatMap((m: any) => Array.isArray(m?.entities) ? m.entities : [])
	const ours = new Set(entities)
	const marks: SourceComparison['marks'] = {}
	const onlyInDatabase: SourceComparison['onlyInDatabase'] = []
	for (const e of read) {
		const differences = e.differences ?? []
		if (!differences.length) continue
		if (differences.length === 1 && differences[0] === MISSING_IN_MODEL && !ours.has(e.name)) {
			onlyInDatabase.push({ name: e.name, table: e.mapping ?? e.name, differences })
		} else if (ours.has(e.name)) {
			marks[e.name] = { mark: differences.length === 1 && differences[0] === MISSING_IN_DATABASE ? 'missing' : 'differs', table: e.mapping ?? e.name, differences }
		}
	}
	const values = Object.values(marks)
	const counts = { missing: values.filter(v => v.mark === 'missing').length, extra: onlyInDatabase.length, differs: values.filter(v => v.mark === 'differs').length }
	return { at, marks, onlyInDatabase, counts, inStep: counts.missing + counts.extra + counts.differs === 0 }
}

/** The state of an entity in the steps of pull (docs/SOURCE.md §6) */
export type PullStatus = 'new' | 'differs' | 'onlyInSchema' | 'equal'

/** The entities of a source for pull: the tables only in the database first, then the entities of the source */
export const entitiesByStatus = (comparison: SourceComparison, entities: string[]): { name: string, table?: string, status: PullStatus, differences: string[] }[] => [
	...comparison.onlyInDatabase.map(e => ({ name: e.name, table: e.table, status: 'new' as const, differences: e.differences })),
	...entities.map(name => {
		const marked = comparison.marks[name]
		if (!marked) return { name, status: 'equal' as const, differences: [] }
		return { name, table: marked.table, status: marked.mark === 'missing' ? 'onlyInSchema' as const : 'differs' as const, differences: marked.differences }
	})
]

/** The sentences of a preview of push by entity (the gateway gives the entity of each one), the destructive ones marked */
export const pushByEntity = (preview: Pick<CommandPreview, 'sentences' | 'destructive'>): { entity: string, sentences: { sentence: string, destructive?: string }[] }[] => {
	const groups = new Map<string, { sentence: string, destructive?: string }[]>()
	const destructive = new Map((preview.destructive ?? []).map(d => [`${d.source}\n${d.sentence}`, d.reason]))
	for (const group of (preview.sentences ?? []) as { source: string, sentences: string[], entities?: string[] }[]) {
		group.sentences.forEach((sentence, i) => {
			const entity = group.entities?.[i] ?? group.source
			const reason = destructive.get(`${group.source}\n${sentence}`)
			const list = groups.get(entity) ?? groups.set(entity, []).get(entity)!
			list.push({ sentence, ...(reason ? { destructive: reason } : {}) })
		})
	}
	return [...groups.entries()].map(([entity, sentences]) => ({ entity, sentences }))
}

/**
 * The condition of a rule of a stage that also takes some entities (docs/SOURCE.md §6.1, P6): an entity.in([...]) gets
 * them; a rule without a condition already takes everything; another form can't be changed here (it is said)
 */
export const ruleWith = (condition: string | undefined, entities: string[]): { condition?: string, takesAll?: true, other?: true } => {
	if (!condition?.trim()) return { takesAll: true }
	const found = /^\s*entity\.in\(\s*\[(.*)\]\s*\)\s*$/s.exec(condition)
	if (!found) return { other: true }
	const items = [...found[1].matchAll(/(["'])(.*?)\1/g)].map(x => ({ quote: x[1], name: x[2] }))
	const quote = items[0]?.quote ?? '"'
	const names = [...items.map(i => i.name), ...entities.filter(e => !items.some(i => i.name === e))]
	return { condition: `entity.in([${names.map(n => `${quote}${n}${quote}`).join(',')}])` }
}
