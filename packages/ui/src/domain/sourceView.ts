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

/** the size of a native type: a text's length; a number's precision and scale, a time's digits of a second (λORM ≥ 5.3) */
const sizeOf = (p: { length?: number, precision?: number, scale?: number }) =>
	p.length ? `(${p.length})` : p.precision !== undefined ? `(${p.precision}${p.scale ? `,${p.scale}` : ''})` : ''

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
		notes[name] = Object.fromEntries((entity?.properties ?? []).map(p => [p.name, p.dbType ? `${p.dbType}${sizeOf(p)}` : typeOf(p)]))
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

/** A difference between the model and the database, as λORM's fetch answers it in `diff` (StageDifference, lib ≥ 5.2) */
export interface SourceDifference {
	kind: 'entity' | 'column' | 'primaryKey' | 'uniqueKey' | 'index' | 'foreignKey' | 'field'
	/** the table, the column, the index… as the database names it (or the model, when it is missing there) */
	name: string
	/** the property of the model, when there is one */
	property?: string
	state: 'missing in the model' | 'missing in the database' | 'differs'
	database?: string
	model?: string
	text: string
}

/** The mark of a property: its column is missing in the database, or differs (both values) */
export interface FieldMark {
	mark: SourceMark
	text: string
	database?: string
	model?: string
}

/** The comparison of a source with its database: λORM's fetch on it, as marks */
export interface SourceComparison {
	/** when it was compared */
	at: string
	/** the entities of the source that differ: missing in the database, or with differences */
	marks: Record<string, {
		mark: SourceMark
		table: string
		differences: string[]
		diff: SourceDifference[]
		/** by property: its column missing in the database, or differs */
		fields: Record<string, FieldMark>
		/** the columns of its table the model doesn't have */
		extraColumns: string[]
	}>
	/** the tables of its database the model doesn't have */
	onlyInDatabase: { name: string, table: string, differences: string[], diff: SourceDifference[] }[]
	counts: { missing: number, extra: number, differs: number }
	inStep: boolean
}

const MISSING_IN_DATABASE = 'missing in the database'
const MISSING_IN_MODEL = 'missing in the model'

/** each difference of an entity as data: λORM's diff (lib ≥ 5.2); the texts alone, as an entity's own difference */
const diffOf = (entity: { name: string, mapping?: string, differences?: string[], diff?: SourceDifference[] }): SourceDifference[] =>
	Array.isArray(entity.diff)
		? entity.diff
		: (entity.differences ?? []).map(text => ({
				kind: 'entity' as const,
				name: entity.mapping ?? entity.name,
				state: text === MISSING_IN_DATABASE ? 'missing in the database' as const : text === MISSING_IN_MODEL ? 'missing in the model' as const : 'differs' as const,
				text
			}))

/**
 * λORM's fetch of a source (per mapping, the entities that differ, each with its diff) as marks: an entity only in the
 * model is missing; one only in the database is a table to pull; any other difference, differs, and each column marks
 * its property (missing in the database, or differs with both values).
 */
export const comparisonOf = (fetched: unknown, entities: string[], at: string): SourceComparison => {
	const read: { name: string, mapping?: string, differences?: string[], diff?: SourceDifference[] }[] = (Array.isArray(fetched) ? fetched : []).flatMap((m: any) => Array.isArray(m?.entities) ? m.entities : [])
	const ours = new Set(entities)
	const marks: SourceComparison['marks'] = {}
	const onlyInDatabase: SourceComparison['onlyInDatabase'] = []
	for (const e of read) {
		const diff = diffOf(e)
		if (!diff.length) continue
		const differences = diff.map(d => d.text)
		const whole = diff.length === 1 && diff[0].kind === 'entity' ? diff[0].state : undefined
		if (whole === MISSING_IN_MODEL && !ours.has(e.name)) {
			onlyInDatabase.push({ name: e.name, table: e.mapping ?? e.name, differences, diff })
		} else if (ours.has(e.name)) {
			const fields: Record<string, FieldMark> = {}
			for (const d of diff.filter(d => d.kind === 'column' && d.property && d.state !== MISSING_IN_MODEL)) {
				const before = fields[d.property!]
				fields[d.property!] = {
					mark: d.state === MISSING_IN_DATABASE ? 'missing' : 'differs',
					text: before ? `${before.text}\n${d.text}` : d.text,
					...(d.database !== undefined ? { database: d.database } : {}),
					...(d.model !== undefined ? { model: d.model } : {})
				}
			}
			const extraColumns = diff.filter(d => d.kind === 'column' && d.state === MISSING_IN_MODEL).map(d => d.name)
			marks[e.name] = { mark: whole === MISSING_IN_DATABASE ? 'missing' : 'differs', table: e.mapping ?? e.name, differences, diff, fields, extraColumns }
		}
	}
	const values = Object.values(marks)
	const counts = { missing: values.filter(v => v.mark === 'missing').length, extra: onlyInDatabase.length, differs: values.filter(v => v.mark === 'differs').length }
	return { at, marks, onlyInDatabase, counts, inStep: counts.missing + counts.extra + counts.differs === 0 }
}

/** The state of an entity in the steps of pull (docs/SOURCE.md §6) */
export type PullStatus = 'new' | 'differs' | 'onlyInSchema' | 'equal'

/** The entities of a source for pull: the tables only in the database first, then the entities of the source */
export const entitiesByStatus = (comparison: SourceComparison, entities: string[]): { name: string, table?: string, status: PullStatus, differences: string[], diff: SourceDifference[] }[] => [
	...comparison.onlyInDatabase.map(e => ({ name: e.name, table: e.table, status: 'new' as const, differences: e.differences, diff: e.diff })),
	...entities.map(name => {
		const marked = comparison.marks[name]
		if (!marked) return { name, status: 'equal' as const, differences: [], diff: [] }
		return { name, table: marked.table, status: marked.mark === 'missing' ? 'onlyInSchema' as const : 'differs' as const, differences: marked.differences, diff: marked.diff }
	})
]

/** A sentence of a preview: its text (the gateway on Node), or with its entity and what it can lose (the one in Rust) */
export type PreviewSentence = string | { entity?: string, action?: string, sentence: string, destructive?: string | null }

export const sentenceText = (sentence: PreviewSentence): string => typeof sentence === 'string' ? sentence : sentence?.sentence ?? JSON.stringify(sentence)

/** The sentences of a preview of push by entity (the gateway gives the entity of each one), the destructive ones marked */
export const pushByEntity = (preview: Pick<CommandPreview, 'sentences' | 'destructive'>): { entity: string, sentences: { sentence: string, destructive?: string }[] }[] => {
	const groups = new Map<string, { sentence: string, destructive?: string }[]>()
	const destructive = new Map((preview.destructive ?? []).map(d => [`${d.source}\n${d.sentence}`, d.reason]))
	for (const group of (preview.sentences ?? []) as { source: string, sentences: PreviewSentence[], entities?: string[] }[]) {
		group.sentences.forEach((given, i) => {
			const sentence = sentenceText(given)
			const own = typeof given === 'string' ? undefined : given
			const entity = own?.entity ?? group.entities?.[i] ?? group.source
			const reason = own?.destructive ?? destructive.get(`${group.source}\n${sentence}`)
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

/** A column of an entity chosen for pull, in its properties step (docs/SOURCE.md §6.2) */
export interface PullColumn {
	/** as the database names it */
	column: string
	/** new: not in the model (a new entity's columns are all new); differs; gone: its property's column is not there */
	status: 'new' | 'differs' | 'gone'
	property?: string
	text?: string
}

/**
 * The columns of an entity for the properties step of pull: of one that differs, those of its diff; of a new one, the
 * columns of its table (the structure of the source, λORM's read)
 */
export const pullColumnsOf = (row: { status: PullStatus, table?: string, diff: SourceDifference[] }, structure?: { entities: unknown[] }): PullColumn[] => {
	if (row.status === 'new') {
		const table: any = (structure?.entities ?? []).find((e: any) => (e?.mapping ?? e?.name) === row.table)
		return (table?.properties ?? []).map((p: any) => ({ column: p.mapping ?? p.name, status: 'new' as const }))
	}
	if (row.status !== 'differs') return []
	return row.diff.filter(d => d.kind === 'column').map(d => ({
		column: d.name,
		status: d.state === 'missing in the model' ? 'new' as const : d.state === 'missing in the database' ? 'gone' as const : 'differs' as const,
		...(d.property ? { property: d.property } : {}),
		text: d.text
	}))
}

/** What the properties step chose: by entity, its columns (none said: all of them); the names given; the prefix */
export interface PullChoice {
	columns: Record<string, string[]>
	names: Record<string, string>
	tablePrefix: string
}

/**
 * The request of pull for what was chosen (λORM's entities, columns, names, tablePrefix: by the database's names). An
 * entity with some of its columns left out takes only the chosen ones: a new or changed column, chosen, is brought; a
 * column gone from the database, chosen, takes its property out of the model; one left out keeps its property (λORM ≥ 5.4).
 */
export const pullRequestOf = (rows: { name: string, status: PullStatus, table?: string, diff: SourceDifference[] }[], chosen: string[], choice: PullChoice, structure?: { entities: unknown[] }): { entities: string[], columns?: Record<string, string[]>, names?: Record<string, string>, tablePrefix?: string } => {
	const columns: Record<string, string[]> = {}
	for (const row of rows.filter(r => chosen.includes(r.name) && r.table)) {
		const choosable = pullColumnsOf(row, structure).map(c => c.column)
		const picked = choice.columns[row.name]
		if (picked && choosable.some(c => !picked.includes(c))) columns[row.table!] = choosable.filter(c => picked.includes(c))
	}
	const names = Object.fromEntries(Object.entries(choice.names).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))
	const prefix = choice.tablePrefix.trim()
	return {
		entities: chosen,
		...(Object.keys(columns).length ? { columns } : {}),
		...(Object.keys(names).length ? { names } : {}),
		...(prefix ? { tablePrefix: prefix } : {})
	}
}
