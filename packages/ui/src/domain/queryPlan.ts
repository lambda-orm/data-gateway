import type { ResultError } from './results'

/**
 * The plan of a query as the gateway gives it (POST /{schema}/plan): the sentence each source runs, the includes in
 * children, what runs in memory
 */
export interface PlanNode {
	entity: string
	dialect?: string
	source?: string
	sentence?: string
	children?: PlanNode[]
	inMemory?: string[]
}

/** A field a sentence reads or writes, with the property, the column and the expressions of it (docs/pending/METADATA.md) */
export interface MetadataField {
	name: string
	type?: string
	required?: boolean
	enum?: string
	property?: string
	inheritedFrom?: string
	column?: string
	dbType?: string
	pii?: string
	expression?: string
	readMappingExp?: string
	readExp?: string
	viewReadExp?: string
	writeExp?: string
	default?: string
	readValue?: string
	writeValue?: string
	resolved?: string
}

export interface MetadataClause { name: string, expression?: string, resolved?: string, pos?: { ln: number, col: number } }
export interface MetadataFilter { origin: string, entity: string, expression: string }

/**
 * The metadata of a query (POST /{schema}/metadata): what λORM knows of each sentence. A gateway older than the whole
 * metadata gives only entity, clause, alias, columns, parameters, constraints and children.
 */
export interface MetadataNode {
	name?: string
	type?: string
	entity: string
	alias?: string
	clause?: string
	columns?: { name: string, type?: string }[]
	parameters?: { name: string, type?: string }[]
	constraints?: { message: string, condition: string }[]
	values?: { property: string, expression: string }[]
	defaults?: { property: string, expression: string }[]
	children?: MetadataNode[]
	stage?: string
	view?: string
	source?: { name: string, dialect?: string, mapping: string }
	mapping?: { name: string, entity: string, table?: string, dbSchema?: string }
	sentence?: string
	relation?: { name: string, type?: string, from?: string | string[], to?: string | string[], entity?: string, target?: string }
	clauses?: MetadataClause[]
	filters?: MetadataFilter[]
	fields?: MetadataField[]
	context?: { required?: [string, string][], check?: { view: string, entity: string, condition: string, role?: string } }
	inMemory?: string[]
}

/** What the view Plan of the workbench shows: the plan, and the metadata when the credential may read it */
export interface QueryPlanValue {
	plan?: PlanNode
	metadata?: MetadataNode
	/** why there is no metadata: no metadata.read (403), or the gateway failed it */
	metadataError?: ResultError
}

/** whether a value is the one of the view Plan (a result of plan of an older workbench is the plan alone) */
export const isQueryPlanValue = (value: unknown): value is QueryPlanValue =>
	!!value && typeof value === 'object' && ('plan' in value || 'metadata' in value || 'metadataError' in value)

/** what the YAML shows: the metadata (which has the sentences of the plan), else the plan */
export const planDocument = (value: QueryPlanValue): unknown => {
	if (!value.metadata) return value.plan
	// the plan of a query with transformations or of several sources says what runs in memory: the metadata says it too
	return value.plan?.inMemory && !value.metadata.inMemory ? { ...value.metadata, inMemory: value.plan.inMemory } : value.metadata
}

/** whether the metadata is the whole one (gateway with docs/pending/METADATA.md): it says the source of each sentence */
export const isWholeMetadata = (metadata: MetadataNode | undefined): boolean => !!metadata?.source

export type DiagramNodeKind = 'query' | 'sentence' | 'clause' | 'filter' | 'field' | 'mapping' | 'source' | 'memory'

/** a line of the form of a node: a label and its value; code: a text to show in an editor, in its language */
export interface DetailRow {
	label: string
	value: string
	code?: 'sql' | 'json' | '3xpr'
}

export interface PlanDiagramNode {
	id: string
	kind: DiagramNodeKind
	title: string
	/** the second line of the box */
	subtitle?: string
	/** what the box marks: readExp, mask, writeExp, resolved… */
	marks?: string[]
	detail: DetailRow[]
}

export interface PlanDiagramEdge {
	id: string
	source: string
	target: string
	label?: string
}

export interface PlanDiagram {
	nodes: PlanDiagramNode[]
	edges: PlanDiagramEdge[]
	/** with the whole metadata (clauses, fields, filters, mappings); false: only what the plan says */
	complete: boolean
}

export interface PlanDiagramOptions {
	/** the fields as boxes (default yes) */
	fields?: boolean
}

const short = (text: string | undefined, max = 48): string | undefined => {
	if (text === undefined) return undefined
	const one = text.replace(/\s+/g, ' ').trim()
	return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

const list = (value: string | string[] | undefined) => Array.isArray(value) ? value.join(', ') : value

const rows = (pairs: [string, string | number | boolean | undefined, DetailRow['code']?][]): DetailRow[] =>
	pairs.filter(([, value]) => value !== undefined && value !== '').map(([label, value, code]) => ({ label, value: String(value), ...(code ? { code } : {}) }))

const isSql = (dialect: string | undefined) => !!dialect && !/mongo/i.test(dialect)

/** the marks of a field: how it is read or written beyond what the query says */
export const fieldMarks = (field: MetadataField): string[] => {
	const marks: string[] = []
	if (field.readMappingExp) marks.push('readMappingExp')
	if (field.readExp) marks.push('readExp')
	if (field.viewReadExp) marks.push('mask')
	if (field.writeExp) marks.push('writeExp')
	if (field.default) marks.push('default')
	if (field.pii) marks.push(`pii: ${field.pii}`)
	return marks
}

/**
 * The boxes and lines of the diagram of a query: the query, each sentence (the root and its includes) with its clauses,
 * the filters λORM adds, its fields, its mapping and its source, and what runs in memory. With the plan alone (no
 * metadata.read, an older gateway), the sentences, their sources and what runs in memory.
 */
export const planDiagram = (value: QueryPlanValue, options: PlanDiagramOptions = {}): PlanDiagram => {
	const showFields = options.fields ?? true
	const nodes: PlanDiagramNode[] = []
	const edges: PlanDiagramEdge[] = []
	const ids = new Set<string>()
	const node = (n: PlanDiagramNode) => { if (!ids.has(n.id)) { ids.add(n.id); nodes.push(n) } return n.id }
	const edge = (source: string, target: string, label?: string) => {
		const id = `${source}->${target}`
		if (!edges.some(e => e.id === id)) edges.push({ id, source, target, ...(label ? { label } : {}) })
	}
	const metadata = value.metadata
	const complete = isWholeMetadata(metadata)
	const root = metadata ?? value.plan
	if (!root) return { nodes, edges, complete }
	const inMemory = metadata?.inMemory ?? value.plan?.inMemory
	const query = node({
		id: 'query',
		kind: 'query',
		title: root.entity,
		subtitle: [metadata?.clause, metadata?.view && `view ${metadata.view}`, metadata?.stage && `stage ${metadata.stage}`].filter(Boolean).join(' · ') || undefined,
		detail: rows([
			['entity', root.entity],
			['action', metadata?.clause],
			['view', metadata?.view],
			['stage', metadata?.stage],
			['type', metadata?.type],
			['parameters', (metadata?.parameters ?? []).map(p => `${p.name}: ${p.type ?? 'any'}`).join(', ')]
		])
	})
	const source = (name: string, dialect: string | undefined, mapping?: string) => node({
		id: `source:${name}`,
		kind: 'source',
		title: name,
		subtitle: dialect,
		detail: rows([['source', name], ['dialect', dialect], ['mapping', mapping]])
	})
	// a sentence with the metadata (and its plan, for the sentence of an older gateway)
	const sentence = (m: MetadataNode | undefined, p: PlanNode | undefined, path: string, parent: string, label?: string) => {
		const entity = m?.entity ?? p?.entity ?? ''
		const dialect = m?.source?.dialect ?? p?.dialect
		const text = m?.sentence ?? p?.sentence
		const id = node({
			id: `sentence:${path}`,
			kind: 'sentence',
			title: entity,
			subtitle: [m?.clause, m?.alias].filter(Boolean).join(' ') || undefined,
			detail: rows([
				['entity', entity],
				['alias', m?.alias],
				['action', m?.clause],
				['relation', m?.relation && `${m.relation.name} (${m.relation.type ?? ''}): ${list(m.relation.from)} → ${m.relation.entity}.${list(m.relation.to)}`],
				['source', m?.source?.name ?? p?.source],
				['dialect', dialect],
				['mapping', m?.mapping && `${m.mapping.name}: ${m.mapping.table ?? m.mapping.entity}`],
				['sentence', text, isSql(dialect) ? 'sql' : 'json'],
				['parameters', (m?.parameters ?? []).map(q => `${q.name}: ${q.type ?? 'any'}`).join(', ')],
				['constraints', (m?.constraints ?? []).map(c => `${c.message}: ${c.condition}`).join('\n')],
				['values', (m?.values ?? []).map(v => `${v.property} = ${v.expression}`).join('\n')],
				['defaults', (m?.defaults ?? []).map(v => `${v.property} = ${v.expression}`).join('\n')],
				['context', (m?.context?.required ?? []).map(([name, place]) => `${name} (${place})`).join('\n')],
				['check', m?.context?.check && `${m.context.check.condition} (view ${m.context.check.view})`]
			])
		})
		edge(parent, id, label)
		const sourceName = m?.source?.name ?? p?.source
		if (m?.mapping) {
			const mapping = node({
				id: `mapping:${m.mapping.name}:${m.mapping.entity}`,
				kind: 'mapping',
				title: m.mapping.table ?? m.mapping.entity,
				subtitle: `mapping ${m.mapping.name}`,
				detail: rows([['mapping', m.mapping.name], ['entity', m.mapping.entity], ['table', m.mapping.table], ['dbSchema', m.mapping.dbSchema]])
			})
			edge(id, mapping)
			if (sourceName) edge(mapping, source(sourceName, dialect, m.source?.mapping))
		} else if (sourceName) {
			edge(id, source(sourceName, dialect))
		}
		// the clauses in their order, each after the previous one
		let previous = id
		const clauseIds = new Map<string, string>()
		for (const clause of m?.clauses ?? []) {
			const changed = clause.resolved !== undefined
			const clauseId = node({
				id: `${id}:clause:${clause.name}`,
				kind: 'clause',
				title: clause.name,
				subtitle: short(clause.resolved ?? clause.expression),
				marks: changed ? [clause.expression === undefined ? 'added' : 'resolved'] : undefined,
				detail: rows([['clause', clause.name], ['expression', clause.expression, '3xpr'], ['resolved', clause.resolved, '3xpr']])
			})
			clauseIds.set(clause.name, clauseId)
			edge(previous, clauseId)
			previous = clauseId
		}
		const into = (name: string) => clauseIds.get(name)
		;(m?.filters ?? []).forEach((filter, i) => {
			const filterId = node({
				id: `${id}:filter:${i}`,
				kind: 'filter',
				title: filter.origin,
				subtitle: short(filter.expression),
				detail: rows([['origin', filter.origin], ['entity', filter.entity], ['expression', filter.expression, '3xpr']])
			})
			edge(filterId, into('filter') ?? id)
		})
		if (showFields) {
			const target = into('map') ?? into('insert') ?? into('update') ?? into('bulkInsert') ?? id
			for (const field of m?.fields ?? []) {
				const marks = fieldMarks(field)
				const fieldId = node({
					id: `${id}:field:${field.name}`,
					kind: 'field',
					title: field.name,
					subtitle: [field.column && field.column !== field.name ? `← ${field.column}` : undefined, field.type].filter(Boolean).join(' · ') || undefined,
					marks: marks.length ? marks : undefined,
					detail: rows([
						['field', field.name],
						['type', field.type],
						['required', field.required],
						['enum', field.enum],
						['property', field.property],
						['inheritedFrom', field.inheritedFrom],
						['column', field.column],
						['dbType', field.dbType],
						['pii', field.pii],
						['expression', field.expression, '3xpr'],
						['readMappingExp', field.readMappingExp, '3xpr'],
						['readExp', field.readExp, '3xpr'],
						['viewReadExp', field.viewReadExp, '3xpr'],
						['writeExp', field.writeExp, '3xpr'],
						['default', field.default, '3xpr'],
						['readValue', field.readValue, '3xpr'],
						['writeValue', field.writeValue, '3xpr'],
						['resolved', field.resolved, '3xpr']
					])
				})
				edge(fieldId, target)
			}
		}
		// the includes: by their order, the metadata and the plan give them alike
		const children = m?.children ?? p?.children ?? []
		children.forEach((_, i) => {
			const childMeta = m?.children?.[i]
			const childPlan = p?.children?.[i]
			sentence(childMeta, childPlan, `${path}.${i}`, id, childMeta?.relation?.name)
		})
	}
	sentence(metadata, value.plan, '0', query)
	// what runs in memory after the rows come, in its order
	let previous = 'sentence:0'
	;(inMemory ?? []).forEach((step, i) => {
		const id = node({ id: `memory:${i}`, kind: 'memory', title: 'in memory', subtitle: short(step), detail: rows([['in memory', step, '3xpr']]) })
		edge(previous, id)
		previous = id
	})
	return { nodes, edges, complete }
}
