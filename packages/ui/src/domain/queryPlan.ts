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

/** A field a sentence reads or writes, with the property, the column and the expressions of it (docs/METADATA.md) */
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

/** whether the metadata is the whole one (gateway with docs/METADATA.md): it says the source of each sentence */
export const isWholeMetadata = (metadata: MetadataNode | undefined): boolean => !!metadata?.source

/** a line of the form of a box: a label and its value; code: a text to show in an editor, in its language */
export interface DetailRow {
	label: string
	value: string
	code?: 'sql' | 'json' | '3xpr'
}

/** a row of a table: a property of the map (or a value written), or a column of the mapping */
export interface PlanRow {
	id: string
	name: string
	/** its expression, its type… */
	text?: string
	/** what is done to it beyond what the query says: readExp, mask, writeExp… */
	marks?: string[]
	/** the row of the mapping it is read from (its column) */
	column?: string
	detail: DetailRow[]
}

/** a part of a table below its rows: filter, groupBy, having, sort, page… */
export interface PlanSection {
	id: string
	name: string
	text: string
	/** added: a filter λORM adds (of the view or the mapping); resolved: written one way, run another */
	marks?: string[]
	detail: DetailRow[]
}

export type PlanTableKind = 'query' | 'mapping' | 'dialect' | 'source' | 'memory'

/** a table of the diagram: a sentence of the query (the root and each include), its mapping, a source, a step in memory */
export interface PlanTable {
	id: string
	kind: PlanTableKind
	title: string
	subtitle?: string
	rows: PlanRow[]
	sections: PlanSection[]
	/** the sentence of a dialect, in lines to read */
	lines?: string[]
	detail: DetailRow[]
	/** a sentence: how deep its include is (the root, 0) */
	depth: number
}

/** a line: a property to its column, an include to its parent, a mapping to its source, a step after another */
export interface PlanLink {
	from: string
	to: string
	kind: 'column' | 'include' | 'sentence' | 'source' | 'memory'
	label?: string
}

export interface PlanTables {
	/** the sentences in their order (the root, then its includes, each after its parent) */
	tables: PlanTable[]
	links: PlanLink[]
	/** with the whole metadata (fields, clauses, mappings); false: only what the plan says */
	complete: boolean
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

/** an expression of a clause without its parameter (o => o.id == id: o.id == id) */
const body = (expression: string | undefined): string => {
	if (!expression) return ''
	const arrow = /^\s*[A-Za-z_]\w*\s*=>\s*/.exec(expression)
	return arrow ? expression.slice(arrow[0].length) : expression
}

/** the most lines of a sentence the diagram shows (the whole one is in its detail) */
const SENTENCE_LINES = 14
const SENTENCE_WIDTH = 58

/**
 * A sentence in lines to read: SQL broken before its clauses (FROM, WHERE, JOIN, ORDER BY…) and at its commas when a
 * line is long; a pipeline of MongoDB as indented JSON. At most SENTENCE_LINES, the last one says there is more.
 */
export const sentenceLines = (text: string | undefined, dialect?: string): string[] => {
	if (!text) return []
	let lines: string[]
	if (!isSql(dialect)) {
		try { lines = JSON.stringify(JSON.parse(text), null, 1).split('\n') } catch { lines = [text] }
	} else {
		const broken = text.replace(/\s+/g, ' ').trim()
			.replace(/\s+(FROM|WHERE|INNER JOIN|LEFT JOIN|RIGHT JOIN|JOIN|GROUP BY|HAVING|ORDER BY|LIMIT|OFFSET|SET|VALUES|RETURNING|UNION)\b/gi, '\n$1')
		lines = broken.split('\n').flatMap(line => {
			if (line.length <= SENTENCE_WIDTH) return [line]
			// a long line, at its commas, then at its width
			const out: string[] = []
			let current = ''
			for (const part of line.split(/(?<=,)\s*/)) {
				if (current && (current + ' ' + part).length > SENTENCE_WIDTH) { out.push(current); current = '  ' + part } else current = current ? `${current} ${part}` : part
			}
			if (current) out.push(current)
			return out.flatMap(l => l.length <= SENTENCE_WIDTH ? [l] : l.match(new RegExp(`.{1,${SENTENCE_WIDTH}}`, 'g')) ?? [l])
		})
	}
	return lines.length > SENTENCE_LINES ? [...lines.slice(0, SENTENCE_LINES - 1), `… ${lines.length - SENTENCE_LINES + 1} more`] : lines
}

/** the clauses shown as a section of their table (the map and the writes are its rows) */
const SECTIONS = ['filter', 'groupBy', 'having', 'sort', 'page', 'lock']

/**
 * The tables of the diagram of a query, as the wizard draws a query: a table by sentence (the root and each include,
 * each joined to its parent by its relation) with the properties of its map as rows and its filter (and the ones λORM
 * adds), its sort and its page below; next to it the table of its mapping, each property joined to its column; its
 * source; what runs in memory. With the plan alone (no metadata.read, an older gateway): the sentences and their
 * sources.
 */
export const planTables = (value: QueryPlanValue): PlanTables => {
	const tables: PlanTable[] = []
	const links: PlanLink[] = []
	const metadata = value.metadata
	const complete = isWholeMetadata(metadata)
	const sources = new Map<string, PlanTable>()
	const source = (name: string, dialect: string | undefined, mapping?: string): string => {
		const id = `source:${name}`
		if (!sources.has(id)) {
			const table: PlanTable = { id, kind: 'source', title: name, subtitle: dialect, rows: [], sections: [], detail: rows([['source', name], ['dialect', dialect], ['mapping', mapping]]), depth: 0 }
			sources.set(id, table)
		}
		return id
	}
	const sentence = (m: MetadataNode | undefined, p: PlanNode | undefined, path: string, depth: number, parent?: string) => {
		const entity = m?.entity ?? p?.entity ?? ''
		const dialect = m?.source?.dialect ?? p?.dialect
		const text = m?.sentence ?? p?.sentence
		const sourceName = m?.source?.name ?? p?.source
		const id = `query:${path}`
		const mappingId = m?.mapping ? `mapping:${path}` : undefined
		// the properties of its map (or the values it writes), each joined to its column
		const fields = m?.fields ?? []
		const queryRows: PlanRow[] = fields.map(field => {
			const marks = fieldMarks(field)
			const column = mappingId && field.column !== undefined ? `${mappingId}:${field.name}` : undefined
			return {
				id: `${id}:${field.name}`,
				name: field.name,
				text: short(field.resolved ?? field.expression, 40),
				...(marks.length ? { marks } : {}),
				...(column ? { column } : {}),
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
			}
		})
		// below: its filter, groupBy, having, sort, page; the filters λORM adds of the view
		const sections: PlanSection[] = []
		for (const clause of (m?.clauses ?? []).filter(c => SECTIONS.includes(c.name))) {
			const marks = clause.resolved === undefined ? undefined : [clause.expression === undefined ? 'added' : 'resolved']
			sections.push({
				id: `${id}:${clause.name}`,
				name: clause.name,
				text: short(body(clause.expression ?? clause.resolved), 60) ?? '',
				...(marks ? { marks } : {}),
				detail: rows([['clause', clause.name], ['expression', clause.expression, '3xpr'], ['resolved', clause.resolved, '3xpr']])
			})
		}
		const viewFilters = (m?.filters ?? []).filter(f => !f.origin.startsWith('mapping'))
		viewFilters.forEach((filter, i) => sections.push({
			id: `${id}:filter:${i}`,
			name: filter.origin,
			text: short(filter.expression, 60) ?? '',
			marks: ['added'],
			detail: rows([['origin', filter.origin], ['entity', filter.entity], ['expression', filter.expression, '3xpr']])
		}))
		tables.push({
			id,
			kind: 'query',
			title: entity,
			subtitle: [m?.clause, m?.alias, m?.relation && `${m.relation.name}: ${list(m.relation.from)} → ${list(m.relation.to)}`].filter(Boolean).join(' · ') || undefined,
			rows: queryRows,
			sections,
			detail: rows([
				['entity', entity],
				['alias', m?.alias],
				['action', m?.clause],
				['relation', m?.relation && `${m.relation.name} (${m.relation.type ?? ''}): ${list(m.relation.from)} → ${m.relation.entity}.${list(m.relation.to)}`],
				['source', sourceName],
				['dialect', dialect],
				['parameters', (m?.parameters ?? []).map(q => `${q.name}: ${q.type ?? 'any'}`).join(', ')],
				['constraints', (m?.constraints ?? []).map(c => `${c.message}: ${c.condition}`).join('\n')],
				['context', (m?.context?.required ?? []).map(([name, place]) => `${name} (${place})`).join('\n')],
				['check', m?.context?.check && `${m.context.check.condition} (view ${m.context.check.view})`]
			]),
			depth
		})
		if (parent) links.push({ from: parent, to: id, kind: 'include', label: m?.relation?.name })
		// its mapping: the columns of its properties, and the filters of the mapping
		if (m?.mapping && mappingId) {
			tables.push({
				id: mappingId,
				kind: 'mapping',
				title: m.mapping.table ?? m.mapping.entity,
				subtitle: `mapping ${m.mapping.name}${m.mapping.dbSchema ? ` · ${m.mapping.dbSchema}` : ''}`,
				rows: fields.filter(f => f.column !== undefined).map(field => ({
					id: `${mappingId}:${field.name}`,
					name: field.column!,
					text: field.dbType ?? (field.readMappingExp ? short(field.readMappingExp, 30) : undefined),
					...(field.readMappingExp ? { marks: ['readMappingExp'] } : {}),
					detail: rows([['column', field.column], ['dbType', field.dbType], ['property', field.property], ['readMappingExp', field.readMappingExp, '3xpr']])
				})),
				sections: (m.filters ?? []).filter(f => f.origin.startsWith('mapping')).map((filter, i) => ({
					id: `${mappingId}:filter:${i}`,
					name: filter.origin,
					text: short(filter.expression, 60) ?? '',
					marks: ['added'],
					detail: rows([['origin', filter.origin], ['entity', filter.entity], ['expression', filter.expression, '3xpr']])
				})),
				detail: rows([['mapping', m.mapping.name], ['entity', m.mapping.entity], ['table', m.mapping.table], ['dbSchema', m.mapping.dbSchema]]),
				depth
			})
			for (const row of queryRows) if (row.column) links.push({ from: row.id, to: row.column, kind: 'column' })
		}
		// what runs in the source: the sentence of λORM for its dialect
		const dialectId = `dialect:${path}`
		if (text) {
			tables.push({
				id: dialectId,
				kind: 'dialect',
				title: dialect ?? '',
				subtitle: entity,
				rows: [],
				sections: [],
				lines: sentenceLines(text, dialect),
				detail: rows([['sentence', text, isSql(dialect) ? 'sql' : 'json'], ['dialect', dialect], ['source', sourceName]]),
				depth
			})
			links.push({ from: mappingId ?? id, to: dialectId, kind: 'sentence' })
		}
		if (sourceName) links.push({ from: text ? dialectId : mappingId ?? id, to: source(sourceName, dialect, m?.source?.mapping), kind: 'source' })
		const children = m?.children ?? p?.children ?? []
		children.forEach((_, i) => sentence(m?.children?.[i], p?.children?.[i], `${path}.${i}`, depth + 1, id))
	}
	const root = metadata ?? value.plan
	if (!root) return { tables, links, complete }
	sentence(metadata, value.plan, '0', 0)
	tables.push(...sources.values())
	// what runs in memory after the rows come, in its order
	let previous = 'query:0'
	;(metadata?.inMemory ?? value.plan?.inMemory ?? []).forEach((step, i) => {
		const id = `memory:${i}`
		tables.push({ id, kind: 'memory', title: 'in memory', subtitle: short(step, 48), rows: [], sections: [], detail: rows([['in memory', step, '3xpr']]), depth: 0 })
		links.push({ from: previous, to: id, kind: 'memory' })
		previous = id
	})
	return { tables, links, complete }
}

/** where a table goes and its size; head: the height of its title (its rows start below) */
export interface PlanBox { x: number, y: number, width: number, height: number, head: number }

/** a swimlane: domain (the query), mapping, dialect (what runs), source, in memory */
export interface PlanLane { kind: PlanTableKind, name: string, x: number, width: number }

export interface PlanLayout {
	boxes: Map<string, PlanBox>
	/** the y of the middle of each row and each section, by its id */
	rowY: Map<string, number>
	/** the lanes with tables, left to right */
	lanes: PlanLane[]
	width: number
	height: number
}

export const PLAN_ROW = 20
export const PLAN_LINE = 15
const TITLE = 24
const SUBTITLE = 16
const GAP = 28
const INDENT = 28
const CHAR = 6.8
const LANE_GAP = 90
const LANE_PAD = 16

/** the lanes in their order and their names, as λORM says them */
export const LANE_NAMES: Record<PlanTableKind, string> = { query: 'domain', mapping: 'mapping', dialect: 'dialect', source: 'source', memory: 'in memory' }
const LANE_ORDER: PlanTableKind[] = ['query', 'mapping', 'dialect', 'source', 'memory']

const widthOf = (t: PlanTable): number => {
	const lengths = [
		t.title.length + t.kind.length + 2,
		(t.subtitle ?? '').length,
		...t.rows.map(r => r.name.length + (r.text ?? '').length + 3),
		...t.sections.map(s => s.name.length + s.text.length + 3)
	]
	const lines = (t.lines ?? []).map(l => l.length * 6.6 + 20)
	return Math.round(Math.min(420, Math.max(170, Math.max(...lengths) * CHAR + 24, ...lines)))
}

const headOf = (t: PlanTable) => TITLE + (t.subtitle ? SUBTITLE : 0)

const sizeOf = (t: PlanTable) => {
	const head = headOf(t)
	const body = (t.rows.length + t.sections.length) * PLAN_ROW + (t.rows.length && t.sections.length ? 6 : 0) + (t.lines?.length ?? 0) * PLAN_LINE
	return { width: widthOf(t), head, height: head + body + 6 }
}

/**
 * Where each table goes, in swimlanes left to right: domain (the table of each sentence of the query, an include
 * indented under its parent), mapping, dialect (the sentence that runs) and source, each sentence on a band of its own
 * with its mapping and its sentence at its height; the sources at the height of what they run; what runs in memory last
 */
export const planLayout = (plan: PlanTables): PlanLayout => {
	const boxes = new Map<string, PlanBox>()
	const rowY = new Map<string, number>()
	const of = (kind: PlanTableKind) => plan.tables.filter(t => t.kind === kind)
	const widest = (kind: PlanTableKind) => Math.max(0, ...of(kind).map(t => sizeOf(t).width + (kind === 'query' ? t.depth * INDENT : 0)))
	// the x of each lane with tables
	const lanes: PlanLane[] = []
	let x = 0
	for (const kind of LANE_ORDER) {
		if (!of(kind).length) continue
		const width = widest(kind)
		lanes.push({ kind, name: LANE_NAMES[kind], x: x - LANE_PAD, width: width + 2 * LANE_PAD })
		x += width + LANE_GAP
	}
	const laneX = (kind: PlanTableKind) => (lanes.find(l => l.kind === kind)?.x ?? 0) + LANE_PAD
	// each sentence on its band: its table, its mapping and its sentence side by side
	const byPath = (kind: PlanTableKind, query: PlanTable) => plan.tables.find(t => t.kind === kind && t.id === `${kind}:${query.id.slice('query:'.length)}`)
	let y = 0
	for (const query of of('query')) {
		let height = 0
		for (const table of [query, byPath('mapping', query), byPath('dialect', query)]) {
			if (!table) continue
			const size = sizeOf(table)
			boxes.set(table.id, { x: laneX(table.kind) + (table.kind === 'query' ? table.depth * INDENT : 0), y, ...size })
			height = Math.max(height, size.height)
		}
		y += height + GAP
	}
	// each source at the middle of what runs on it, without two on top of each other
	const placed = of('source').map(source => {
		const served = plan.links.filter(l => l.kind === 'source' && l.to === source.id).map(l => boxes.get(l.from)).filter((b): b is PlanBox => !!b)
		const wanted = served.length ? served.reduce((sum, b) => sum + b.y + b.head / 2, 0) / served.length - TITLE / 2 : 0
		return { source, wanted }
	}).sort((a, b) => a.wanted - b.wanted)
	let floor = 0
	for (const { source, wanted } of placed) {
		const size = sizeOf(source)
		const top = Math.max(wanted, floor)
		boxes.set(source.id, { x: laneX('source'), y: top, ...size })
		floor = top + size.height + GAP
	}
	let memoryY = 0
	for (const step of of('memory')) {
		const size = sizeOf(step)
		boxes.set(step.id, { x: laneX('memory'), y: memoryY, ...size })
		memoryY += size.height + GAP
	}
	for (const table of plan.tables) {
		const box = boxes.get(table.id)
		if (!box) continue
		table.rows.forEach((row, i) => rowY.set(row.id, box.y + box.head + i * PLAN_ROW + PLAN_ROW / 2 + 3))
		const sectionsTop = box.y + box.head + table.rows.length * PLAN_ROW + (table.rows.length ? 6 : 0) + 3
		table.sections.forEach((section, i) => rowY.set(section.id, sectionsTop + i * PLAN_ROW + PLAN_ROW / 2))
	}
	const all = [...boxes.values()]
	return {
		boxes,
		rowY,
		lanes,
		width: Math.max(0, ...lanes.map(l => l.x + l.width)),
		height: Math.max(0, ...all.map(b => b.y + b.height))
	}
}
