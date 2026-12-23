import { DomainInfo, EntityInfo, PropertyInfo, RelationInfo } from './diagram'

/**
 * The query wizard: an entity to start from (the root), the tables added through its relations (each relation an
 * include of its own, to one or to many, nested as they are reached), and for each of them what it reads: its fields
 * (all of them at first), the label of each one in the result, columns of its own (a label and an expression), its
 * filter and its order; the page, only of the root. And the query of λORM that reads them. What is left empty is not
 * applied: no map while it reads every field with its own name. An entity can be in several parts of a query: each
 * time after the first, named relation/entity (customer/Customers).
 */
export interface WizardTable {
	/**
	 * Its name in the wizard (what is read of it, its box, the tables reached from it): its entity, or relation/entity
	 * when that entity is already in the query (an entity can be in several parts of a query: customer/Customers);
	 * undefined: its entity
	 */
	key?: string
	entity: string
	/** the table it is reached from (its name in the wizard), and the relation of that table */
	from: string
	relation: string
}

export interface WizardSort {
	/** a field of its table (its name: the label it has is the one sorted), or one of its columns (its label) */
	column: string
	desc: boolean
}

/** A column of a table of its own: label: expression, in its map (on the variable of that table) */
export interface WizardExtraColumn {
	label: string
	expression: string
}

/** What the wizard reads of a table (the root or an include) */
export interface WizardEntity {
	/** the fields it reads, in the order of the entity; undefined: every field (none left out) */
	fields?: string[]
	/** the label of a field in the result, when it isn't its name: field → label */
	labels?: Record<string, string>
	/** columns of its own, after its fields */
	columns?: WizardExtraColumn[]
	/** the body of its filter, on its variable (p the root, q what it includes, r…): p.price > 10 && p.category.name == name */
	filter?: string
	sort?: WizardSort[]
}

export interface WizardState {
	/** the entity the query starts from */
	root: string
	tables: WizardTable[]
	/** what is read of each table (the root and every include), by its name in the wizard; none: all of it */
	entities: Record<string, WizardEntity>
	/** only of the root */
	page: { number: string, size: string }
	/** where the boxes of the diagram were left */
	positions?: Record<string, { x: number, y: number }>
}

export const emptyWizard = (root: string): WizardState => ({ root, tables: [], entities: {}, page: { number: '', size: '' } })

const entityOf = (domain: DomainInfo, name: string): EntityInfo | undefined => domain.entities.find(e => e.name === name)
/** a relation to many: λORM names it manyToOne (the other entity has many rows for this one) */
export const toMany = (relation: Pick<RelationInfo, 'type'>): boolean => relation.type === 'manyToOne'

const NUMBERS = ['integer', 'decimal', 'number', 'float', 'double']

/**
 * An example of a filter on v for an entity, with its own fields: a number of it compared with a constant, and a text
 * of the entity of one of its relations (or of its own) compared with a value of the data (Products: p.price > 10 &&
 * p.category.name == name). Undefined when it has no properties.
 */
export const filterExample = (domain: DomainInfo, name: string, v = 'p'): string | undefined => {
	const entity = entityOf(domain, name)
	const properties = entity?.properties ?? []
	if (!entity || properties.length === 0) return undefined
	// not a key nor the field of a relation: id, customerId
	const plainOf = (e: EntityInfo | undefined) => (e?.properties ?? []).filter(p => !(e?.primaryKey ?? []).includes(p.name) && !p.autoIncrement && p.name !== 'id' && !p.name.endsWith('Id'))
	const plain = plainOf(entity)
	const number = plain.find(p => NUMBERS.includes(p.type ?? ''))
	const isText = (p: { type?: string, enum?: string }) => (p.type ?? 'string') === 'string' && !p.enum
	let text: string | undefined
	for (const relation of entity.relations ?? []) {
		if (toMany(relation)) continue
		const other = plainOf(entityOf(domain, relation.entity)).find(isText)
		if (other) { text = `${v}.${relation.name}.${other.name} == ${other.name}`; break }
	}
	const own = plain.find(isText)
	text ??= own ? `${v}.${own.name} == ${own.name}` : undefined
	const parts = [number ? `${v}.${number.name} > 10` : undefined, text].filter(Boolean)
	return parts.length ? parts.join(' && ') : `${v}.${properties[0].name} == ${properties[0].name}`
}

/** The name of a table in the wizard: its entity, or relation/entity */
export const keyOf = (table: WizardTable): string => table.key ?? table.entity
/** The names of the tables of the wizard: the root, then the ones it includes */
export const tableKeys = (state: WizardState): string[] => [state.root, ...state.tables.map(keyOf)]
const tableOf = (state: WizardState, key: string): WizardTable | undefined => state.tables.find(t => keyOf(t) === key)
/** The entity of a table of the wizard, by its name in it */
export const entityNameOf = (state: WizardState, key: string): string => key === state.root ? state.root : tableOf(state, key)?.entity ?? key

/** The tables of the wizard as a tree from the root: each one with its relation */
const childrenOf = (state: WizardState, key: string): WizardTable[] => state.tables.filter(t => t.from === key)

const relationOf = (domain: DomainInfo, state: WizardState, table: WizardTable): RelationInfo | undefined =>
	entityOf(domain, entityNameOf(state, table.from))?.relations?.find(r => r.name === table.relation)

/**
 * The name a table reached by a relation would have in the wizard: its entity, or relation/entity when that entity is
 * already in it (relation/entity (2) when that one is taken too)
 */
export const keyFor = (state: WizardState, relation: string, entity: string): string => {
	const taken = new Set(tableKeys(state))
	if (!taken.has(entity)) return entity
	const base = `${relation}/${entity}`
	let key = base
	for (let n = 2; taken.has(key); n++) key = `${base} (${n})`
	return key
}

/** relation/entity, relation/entity (2): the relation and the entity of the name */
const keyParts = (name: string): { relation?: string, entity: string } => {
	const m = /^([A-Za-z_$][\w$]*)\/([^/\s]+?)(?: \(\d+\))?$/.exec(name)
	return m ? { relation: m[1], entity: m[2] } : { entity: name }
}

/**
 * How a table could join the wizard: through a relation to it of the table whose + was used, else of the first table
 * of the wizard that has one (each relation is an include of its own: to one or to many, from any table). A relation
 * is included once from a table; an entity already in the query joins again by another relation, as relation/entity
 * (the name asked can say the relation: customer/Customers).
 */
export const joinOf = (domain: DomainInfo, state: WizardState, name: string, prefer?: string): WizardTable | undefined => {
	const { relation: wanted, entity } = keyParts(name)
	if (!entityOf(domain, entity)) return undefined
	const all = tableKeys(state)
	const present = prefer && all.includes(prefer) ? [prefer, ...all.filter(k => k !== prefer)] : all
	for (const from of present) {
		const relation = entityOf(domain, entityNameOf(state, from))?.relations?.find(r => r.entity === entity && (wanted === undefined || r.name === wanted) &&
			!state.tables.some(t => t.from === from && t.relation === r.name))
		if (!relation) continue
		const key = keyFor(state, relation.name, entity)
		return { ...(key !== entity ? { key } : {}), entity, from, relation: relation.name }
	}
	return undefined
}

/** A table and every table reached from it, taken out of the wizard (and what was read of them) */
export const withoutTable = (state: WizardState, key: string): WizardState => {
	if (key === state.root) return state
	const gone = new Set<string>([key])
	let grew = true
	while (grew) {
		grew = false
		for (const t of state.tables) if (gone.has(t.from) && !gone.has(keyOf(t))) { gone.add(keyOf(t)); grew = true }
	}
	const entities = Object.fromEntries(Object.entries(state.entities).filter(([name]) => !gone.has(name)))
	return { ...state, tables: state.tables.filter(t => !gone.has(keyOf(t))), entities }
}

/**
 * The domain the diagram of the wizard draws: each table of the wizard an entity named as it is in it (customer/Customers
 * a copy of Customers), its relations to the tables it includes; a relation not included yet to an entity already in
 * the query goes to relation/entity (what its + offers, out of the diagram). The entities out of the query, without
 * relations: a table joins by the relations of the tables in it.
 */
export const wizardDomainOf = (state: WizardState, domain: DomainInfo): DomainInfo => {
	const keys = tableKeys(state)
	const inQuery = new Set(keys.map(k => entityNameOf(state, k)))
	const offered = new Map<string, EntityInfo>()
	const tables: EntityInfo[] = []
	for (const key of keys) {
		const entity = entityOf(domain, entityNameOf(state, key))
		if (!entity) continue
		const relations = (entity.relations ?? []).map(r => {
			const joined = state.tables.find(t => t.from === key && t.relation === r.name)
			if (joined) return { ...r, entity: keyOf(joined) }
			if (!inQuery.has(r.entity)) return r
			const name = keyFor(state, r.name, r.entity)
			const target = entityOf(domain, r.entity)
			if (target && !offered.has(name)) offered.set(name, { ...target, name, relations: [] })
			return { ...r, entity: name }
		})
		tables.push({ ...entity, name: key, relations })
	}
	const named = new Set(keys)
	const rest = domain.entities.filter(e => !named.has(e.name)).map(e => ({ ...e, relations: [] }))
	return { ...domain, entities: [...tables, ...rest, ...offered.values()] }
}

const VARIABLES = ['p', 'q', 'r', 's', 't', 'u', 'v', 'w']
const variableAt = (depth: number) => VARIABLES[depth] ?? `x${depth}`

/** How many includes a table is from the root (0 the root); -1 when it isn't in the wizard */
const depthOf = (state: WizardState, key: string): number => {
	let depth = 0
	let at = key
	while (at !== state.root) {
		const table = tableOf(state, at)
		if (!table || depth > state.tables.length) return -1
		at = table.from
		depth++
	}
	return depth
}

/** The variable of a table in the query: p the root, q what it includes, r what those include… */
export const variableOf = (state: WizardState, key: string): string => variableAt(Math.max(0, depthOf(state, key)))

/** How the query reaches a table: Orders, p.details, q.product */
export const pathOf = (state: WizardState, key: string): string => {
	const table = tableOf(state, key)
	return key === state.root || !table ? key : `${variableOf(state, table.from)}.${table.relation}`
}

/** A name the result can have: a label of a field, of a column */
export const isLabel = (text: string): boolean => /^[A-Za-z_$][\w$]*$/.test(text)

/** What a table gives to the result: a field it reads (with its label), or a column of its own */
export interface WizardOutput {
	/** the field (its name), or the label of the column: what an order names */
	key: string
	label: string
	kind: 'field' | 'column'
	property?: PropertyInfo
	expression?: string
}

const specOf = (state: WizardState, entity: string): WizardEntity => state.entities[entity] ?? {}

/** Whether a field of a table is read: every one while none is left out */
export const isIncluded = (spec: WizardEntity, field: string): boolean => !spec.fields || spec.fields.includes(field)

/** The label of a field in the result: the one given (a name the result can have), else its own name */
export const labelOf = (spec: WizardEntity, field: string): string => {
	const label = spec.labels?.[field]?.trim()
	return label && isLabel(label) ? label : field
}

/** The columns of a table that can be written: a label and an expression, the label not taken by a field before it */
const columnsOk = (spec: WizardEntity, taken: Set<string>): WizardExtraColumn[] => {
	const ok: WizardExtraColumn[] = []
	for (const c of spec.columns ?? []) {
		const label = c.label.trim()
		if (!isLabel(label) || !c.expression.trim() || taken.has(label)) continue
		taken.add(label)
		ok.push({ label, expression: c.expression.trim() })
	}
	return ok
}

/** What a table gives to the result, in order: the fields it reads (in the order of the entity), then its columns */
export const outputsOf = (state: WizardState, domain: DomainInfo, key: string): WizardOutput[] => {
	const spec = specOf(state, key)
	const fields: WizardOutput[] = (entityOf(domain, entityNameOf(state, key))?.properties ?? []).filter(p => isIncluded(spec, p.name))
		.map(property => ({ key: property.name, label: labelOf(spec, property.name), kind: 'field', property }))
	const taken = new Set(fields.map(f => f.label))
	return [...fields, ...columnsOk(spec, taken).map(c => ({ key: c.label, label: c.label, kind: 'column' as const, expression: c.expression }))]
}

/** Whether a table needs a map: a field left out, one with another label, or a column of its own */
const mapped = (state: WizardState, domain: DomainInfo, key: string): boolean => {
	const spec = specOf(state, key)
	const outputs = outputsOf(state, domain, key)
	const all = entityOf(domain, entityNameOf(state, key))?.properties ?? []
	return outputs.some(o => o.kind === 'column' || o.label !== o.key) || all.some(p => !isIncluded(spec, p.name))
}

/** The map of a table: ({ label: v.field, …, label: expression }), or nothing when it reads every field as it is */
const mapOf = (state: WizardState, domain: DomainInfo, entity: string, v: string): string | undefined => {
	if (!mapped(state, domain, entity)) return undefined
	const outputs = outputsOf(state, domain, entity)
	return outputs.length ? `({ ${outputs.map(o => `${o.label}: ${o.kind === 'field' ? `${v}.${o.key}` : o.expression}`).join(', ')} })` : undefined
}

/** The order of a table, by what it gives to the result (its labels): v.label, desc(v.label) */
const sortOf = (state: WizardState, domain: DomainInfo, entity: string, v: string): string | undefined => {
	const outputs = new Map(outputsOf(state, domain, entity).map(o => [o.key, o]))
	const items = (specOf(state, entity).sort ?? []).filter(s => outputs.has(s.column))
		.map(s => s.desc ? `desc(${v}.${outputs.get(s.column)!.label})` : `${v}.${outputs.get(s.column)!.label}`)
	return items.length ? (items.length > 1 ? `[${items.join(', ')}]` : items[0]) : undefined
}

/** The calls of a table, as λORM reads them: its filter, its includes, its map, its order */
const callsOf = (domain: DomainInfo, state: WizardState, entity: string, depth: number): string[] => {
	const v = variableAt(depth)
	const calls: string[] = []
	const filter = specOf(state, entity).filter?.trim()
	if (filter) calls.push(`.filter(${v} => ${filter})`)
	const includes = includesOf(domain, state, entity, depth)
	if (includes.length) calls.push(`.include(${v} => ${includes.length > 1 ? `[${includes.join(', ')}]` : includes[0]})`)
	const map = mapOf(state, domain, entity, v)
	if (map) calls.push(`.map(${v} => ${map})`)
	const sort = sortOf(state, domain, entity, v)
	if (sort) calls.push(`.sort(${v} => ${sort})`)
	return calls
}

/** The includes of a table: one for each relation of the wizard from it, with its filter, includes, map and order */
const includesOf = (domain: DomainInfo, state: WizardState, entity: string, depth: number): string[] =>
	childrenOf(state, entity).filter(child => relationOf(domain, state, child))
		.map(child => `${variableAt(depth)}.${child.relation}${callsOf(domain, state, keyOf(child), depth + 1).join('')}`)

/** A whole number greater than 0 */
const count = (text: string): number | undefined => /^[1-9]\d*$/.test(text.trim()) ? Number(text.trim()) : undefined

/** The query of λORM of the wizard: the root on lines of its own, its includes in one */
export const queryOf = (state: WizardState, domain: DomainInfo): string => {
	const lines = [state.root, ...callsOf(domain, state, state.root, 0)]
	const size = count(state.page.size)
	if (size) lines.push(`.page(${count(state.page.number) ?? 1}, ${size})`)
	return lines.join('\n\t')
}

/** The orders of every table only by what it still gives to the result */
export const tidy = (state: WizardState, domain: DomainInfo): WizardState => {
	let changed = false
	const entities: Record<string, WizardEntity> = {}
	for (const [name, spec] of Object.entries(state.entities)) {
		const keys = new Set(outputsOf(state, domain, name).map(o => o.key))
		const sort = spec.sort?.filter(s => keys.has(s.column))
		if (sort && sort.length !== spec.sort!.length) { changed = true; entities[name] = { ...spec, sort } } else entities[name] = spec
	}
	return changed ? { ...state, entities } : state
}

/** What is read of a table, changed (the rest as it was) */
export const withEntity = (state: WizardState, entity: string, patch: Partial<WizardEntity>): WizardState =>
	({ ...state, entities: { ...state.entities, [entity]: { ...specOf(state, entity), ...patch } } })

/**
 * A field of a table read or left out. Every field read is no list (as at first); the last thing a table gives to the
 * result stays (a table without fields nor columns reads nothing).
 */
export const withField = (state: WizardState, domain: DomainInfo, entity: string, field: string, included: boolean): WizardState => {
	const spec = specOf(state, entity)
	const order = (entityOf(domain, entityNameOf(state, entity))?.properties ?? []).map(p => p.name)
	const now = order.filter(f => isIncluded(spec, f))
	const next = included ? order.filter(f => f === field || now.includes(f)) : now.filter(f => f !== field)
	if (!next.length && !(spec.columns ?? []).some(c => c.label.trim() && c.expression.trim())) return state
	return tidy(withEntity(state, entity, { fields: next.length === order.length ? undefined : next }), domain)
}

/** Every field of a table read, or only its primary key (its first field without one) */
export const withAllFields = (state: WizardState, domain: DomainInfo, entity: string, all: boolean): WizardState => {
	if (all) return withEntity(state, entity, { fields: undefined })
	const order = (entityOf(domain, entityNameOf(state, entity))?.properties ?? []).map(p => p.name)
	const keys = (entityOf(domain, entityNameOf(state, entity))?.primaryKey ?? []).filter(k => order.includes(k))
	const only = keys.length ? keys : order.slice(0, 1)
	if (!only.length || only.length === order.length) return state
	return tidy(withEntity(state, entity, { fields: only }), domain)
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((f): f is string => typeof f === 'string') : []
const sortsOf = (value: unknown): WizardSort[] =>
	Array.isArray(value) ? value.filter((s: any) => s && typeof s.column === 'string').map((s: any) => ({ column: s.column, desc: !!s.desc })) : []

/** What is read of a table as it was kept: only what it has */
const entitySpecOf = (raw: any): WizardEntity => {
	const spec: WizardEntity = {}
	if (Array.isArray(raw?.fields)) spec.fields = strings(raw.fields)
	if (raw?.labels && typeof raw.labels === 'object') {
		const labels = Object.fromEntries(Object.entries(raw.labels).filter(([, v]) => typeof v === 'string')) as Record<string, string>
		if (Object.keys(labels).length) spec.labels = labels
	}
	if (Array.isArray(raw?.columns)) {
		const columns = raw.columns.filter((c: any) => c && typeof c.label === 'string' && typeof c.expression === 'string').map((c: any) => ({ label: c.label, expression: c.expression }))
		if (columns.length) spec.columns = columns
	}
	if (typeof raw?.filter === 'string' && raw.filter) spec.filter = raw.filter
	const sort = sortsOf(raw?.sort)
	if (sort.length) spec.sort = sort
	return spec
}

/**
 * The wizard as kept with a query (its tab, the saved query): what can be read back of it. One kept before each table
 * had its own filter, order and labels (fields: the fields chosen of each table, none all of them; one filter and one
 * order, of the root) is read as the same query.
 */
export const wizardOf = (raw: unknown): WizardState | undefined => {
	if (!raw || typeof raw !== 'object') return undefined
	const o = raw as Record<string, any>
	if (typeof o.root !== 'string' || !o.root) return undefined
	let entities: Record<string, WizardEntity> = {}
	if (o.entities && typeof o.entities === 'object') {
		entities = Object.fromEntries(Object.entries(o.entities).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, entitySpecOf(v)]))
	} else {
		// the shape before: the fields chosen of each table, and the filter and the order of the root
		if (o.fields && typeof o.fields === 'object') {
			for (const [name, list] of Object.entries(o.fields)) {
				const fields = strings(list)
				if (fields.length) entities[name] = { fields }
			}
		}
		const filter = typeof o.filter === 'string' ? o.filter : ''
		const sort = sortsOf(o.sort)
		if (filter || sort.length) entities[o.root] = { ...entities[o.root], ...(filter ? { filter } : {}), ...(sort.length ? { sort } : {}) }
	}
	return {
		root: o.root,
		tables: Array.isArray(o.tables)
			? o.tables.filter((t: any) => t && typeof t.entity === 'string' && typeof t.from === 'string' && typeof t.relation === 'string')
				.map((t: any) => ({ ...(typeof t.key === 'string' && t.key && t.key !== t.entity ? { key: t.key } : {}), entity: t.entity, from: t.from, relation: t.relation }))
			: [],
		entities,
		page: { number: typeof o.page?.number === 'string' ? o.page.number : '', size: typeof o.page?.size === 'string' ? o.page.size : '' },
		...(o.positions && typeof o.positions === 'object' ? { positions: o.positions } : {})
	}
}

/** The wizard read from the text of a query: what it could represent, and the parts it couldn't (left out) */
export interface WizardReading {
	state: WizardState
	/** the parts of the query the wizard can't show (a groupBy, a page of an include, a map that isn't an object…) */
	unread: string[]
}

/** A call of the chain of a query: .name(args) */
interface Call { name: string, args: string }

/** Where the bracket opened at index closes (strings skipped); -1 when it doesn't */
const closing = (text: string, index: number): number => {
	let depth = 0
	for (let i = index; i < text.length; i++) {
		const c = text[i]
		if (c === '"' || c === '\'' || c === '`') {
			for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++
			continue
		}
		if (c === '(' || c === '[' || c === '{') depth++
		else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return i }
	}
	return -1
}

/** The head of a chain (a name, or v.name for a relation) and its calls; undefined when the text is not a chain */
const chainOf = (text: string): { head: string, calls: Call[] } | undefined => {
	const m = /^\s*([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*(?![\w$]|\s*\())?)/.exec(text)
	if (!m) return undefined
	let rest = text.slice(m[0].length)
	const head = m[1].replace(/\s+/g, '')
	const calls: Call[] = []
	while (rest.trim()) {
		const c = /^\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(rest)
		if (!c) return undefined
		const open = c[0].length - 1
		const close = closing(rest, open)
		if (close < 0) return undefined
		calls.push({ name: c[1], args: rest.slice(open + 1, close).trim() })
		rest = rest.slice(close + 1)
	}
	return { head, calls }
}

/** The items of a list at its top level: a, b(c, d), [e, f] → three */
const itemsOf = (text: string): string[] => {
	const items: string[] = []
	let start = 0
	for (let i = 0; i < text.length; i++) {
		const c = text[i]
		if (c === '"' || c === '\'' || c === '`' || c === '(' || c === '[' || c === '{') {
			const end = c === '(' || c === '[' || c === '{' ? closing(text, i) : (() => { let j = i + 1; for (; j < text.length && text[j] !== c; j++) if (text[j] === '\\') j++; return j })()
			if (end < 0) return [text.trim()]
			i = end
		} else if (c === ',') { items.push(text.slice(start, i).trim()); start = i + 1 }
	}
	const last = text.slice(start).trim()
	if (last) items.push(last)
	return items
}

/** A lambda: v => body, or (v) => body */
const lambdaOf = (text: string): { v: string, body: string } | undefined => {
	const m = /^\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?\s*=>\s*([\s\S]*)$/.exec(text)
	return m ? { v: m[1], body: m[2].trim() } : undefined
}

/** The body of a lambda as a list: [a, b] → a, b; a → a */
const listOf = (body: string): string[] => {
	const t = body.trim()
	return t.startsWith('[') && closing(t, 0) === t.length - 1 ? itemsOf(t.slice(1, -1)) : [t]
}


/** The variable of a lambda renamed (not after a dot: a property with that name stays) */
const renamed = (body: string, from: string, to: string): string => from === to ? body : body.replace(new RegExp(`(?<![\\w$.])${from.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'), to)

/**
 * The wizard of a query written by hand, as far as it can show it: the entity it starts from, the includes of its
 * relations (nested), and of each table its filter, the fields of its map (with their labels), its columns of its own
 * (label: expression) and its order; the page of the root. Its expressions are written again on the variable of their
 * table (p, q, r…). What it can't show (a groupBy, a page of an include, a map that isn't an object…) goes in unread.
 * Undefined when the query doesn't start from an entity of the domain.
 */
export const wizardFromQuery = (query: string, domain: DomainInfo): WizardReading | undefined => {
	const chain = chainOf(query.trim())
	if (!chain || !entityOf(domain, chain.head)) return undefined
	const state = emptyWizard(chain.head)
	const unread: string[] = []
	const short = (text: string) => text.replace(/\s+/g, ' ').trim()
	const spec = (entity: string): WizardEntity => (state.entities[entity] ??= {})

	/** the map of a table: its fields (and their labels), its columns; what isn't label: expression, told */
	const readMap = (entity: string, lv: string, body: string, v: string, at: string, args: string) => {
		let t = body.trim()
		if (t.startsWith('(') && closing(t, 0) === t.length - 1) t = t.slice(1, -1).trim()
		if (!t.startsWith('{') || closing(t, 0) !== t.length - 1) { unread.push(`${at}.map(${short(args)})`); return }
		const order = (entityOf(domain, entityNameOf(state, entity))?.properties ?? []).map(p => p.name)
		const fields: string[] = []
		const labels: Record<string, string> = {}
		const columns: WizardExtraColumn[] = []
		for (const item of itemsOf(t.slice(1, -1))) {
			const m = /^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/.exec(item.trim())
			if (!m) { unread.push(`${at}.map(${lv} => ({ ${short(item)} }))`); continue }
			const [, label, expression] = m
			const field = new RegExp(`^${lv.replace(/\$/g, '\\$')}\\s*\\.\\s*([A-Za-z_$][\\w$]*)$`).exec(expression.trim())?.[1]
			if (field && order.includes(field) && !fields.includes(field)) {
				fields.push(field)
				if (label !== field) labels[field] = label
			} else columns.push({ label, expression: renamed(short(expression), lv, v) })
		}
		const s = spec(entity)
		const read = order.filter(f => fields.includes(f))
		if (read.length !== order.length) s.fields = read
		if (Object.keys(labels).length) s.labels = labels
		if (columns.length) s.columns = columns
	}

	/** the calls of a table: its filter, includes, map, order (and the page of the root); at: how they are told */
	const read = (entity: string, calls: Call[], depth: number, at: string) => {
		const v = variableAt(depth)
		const sorts: Call[] = []
		let map = false
		for (const call of calls) {
			const lambda = lambdaOf(call.args)
			if (call.name === 'filter' && lambda && !spec(entity).filter) spec(entity).filter = renamed(lambda.body, lambda.v, v)
			else if (call.name === 'include') include(entity, call.args, depth, at)
			else if (call.name === 'map' && lambda && !map) { map = true; readMap(entity, lambda.v, lambda.body, v, at, call.args) } else if (call.name === 'sort' && lambda) sorts.push(call)
			else if (call.name === 'page' && depth === 0 && /^\s*\d+\s*,\s*\d+\s*$/.test(call.args)) {
				const [number, size] = call.args.split(',').map(s => s.trim())
				state.page = { number, size }
			} else unread.push(`${at}.${call.name}(${short(call.args)})`)
		}
		// the order, by what the table gives to the result (known once its map is read): its labels
		const byLabel = new Map(outputsOf(state, domain, entity).map(o => [o.label, o.key]))
		for (const call of sorts) {
			const { v: lv, body } = lambdaOf(call.args)!
			for (const item of listOf(body)) {
				const m = new RegExp(`^(?:(asc|desc)\\s*\\(\\s*${lv}\\.([\\w$]+)\\s*\\)|${lv}\\.([\\w$]+)(?:\\s*\\.\\s*(asc|desc)\\s*\\(\\s*\\))?)$`).exec(item.trim())
				const column = byLabel.get(m?.[2] ?? m?.[3] ?? '')
				const sort = spec(entity).sort ?? []
				if (column && !sort.some(s => s.column === column)) spec(entity).sort = [...sort, { column, desc: (m?.[1] ?? m?.[4]) === 'desc' }]
				else unread.push(`${at}.sort(${lv} => ${short(item)})`)
			}
		}
	}

	/** the includes of a table: each one a relation of it, with its own calls */
	const include = (entity: string, args: string, depth: number, at: string) => {
		const lambda = lambdaOf(args)
		if (!lambda) { unread.push(`${at}.include(${short(args)})`); return }
		for (const item of listOf(lambda.body)) {
			const rel = chainOf(item)
			const [v, name] = rel?.head.split('.') ?? []
			const relation = v === lambda.v && name ? entityOf(domain, entityNameOf(state, entity))?.relations?.find(r => r.name === name) : undefined
			// a relation included once from a table; an entity already in the query, again as relation/entity
			if (!rel || !relation || state.tables.some(t => t.from === entity && t.relation === relation.name)) { unread.push(short(item)); continue }
			const key = keyFor(state, relation.name, relation.entity)
			state.tables.push({ ...(key !== relation.entity ? { key } : {}), entity: relation.entity, from: entity, relation: relation.name })
			read(key, rel.calls, depth + 1, `${v}.${name}`)
		}
	}

	read(state.root, chain.calls, 0, '')
	for (const [name, s] of Object.entries(state.entities)) if (!Object.keys(s).length) delete state.entities[name]
	return { state, unread }
}

/** A text cut to what fits in a row of a box */
const cut = (text: string, max = 40): string => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }

/**
 * What each box of the diagram of the wizard shows: only the fields its table reads (a label that isn't its name, with
 * it: when ← date), its columns (label = expression), and a row for its filter and its order when it has them; the
 * page in the box of the root. The rows that aren't a field have a name no field has (·filter, =label).
 */
export const wizardBoxesOf = (state: WizardState, domain: DomainInfo): Record<string, PropertyInfo[]> => {
	const boxes: Record<string, PropertyInfo[]> = {}
	for (const entity of tableKeys(state)) {
		if (!entityOf(domain, entityNameOf(state, entity))) continue
		const v = variableOf(state, entity)
		const spec = specOf(state, entity)
		const outputs = outputsOf(state, domain, entity)
		const rows: PropertyInfo[] = outputs.map(o => o.kind === 'field'
			? { ...o.property!, ...(o.label !== o.key ? { label: `${o.label} ← ${o.key}` } : {}) }
			: { name: `=${o.label}`, label: cut(`${o.label} = ${o.expression}`), type: 'expression' })
		const filter = spec.filter?.trim()
		if (filter) rows.push({ name: '·filter', label: cut(`filter(${v} => ${filter})`), note: '' })
		const labels = new Map(outputs.map(o => [o.key, o.label]))
		const sort = (spec.sort ?? []).filter(s => labels.has(s.column)).map(s => s.desc ? `desc(${labels.get(s.column)})` : labels.get(s.column)!)
		if (sort.length) rows.push({ name: '·sort', label: cut(`sort(${sort.join(', ')})`), note: '' })
		const size = count(state.page.size)
		if (entity === state.root && size) rows.push({ name: '·page', label: `page(${count(state.page.number) ?? 1}, ${size})`, note: '' })
		boxes[entity] = rows
	}
	return boxes
}

/** What the wizard opens with on a query */
export interface WizardStart { reading?: WizardReading, initial?: WizardState, current?: string, start?: string }

/**
 * The wizard on the text of a query: as it was left when it wrote that text; else (written by hand, or edited since) read
 * as far as it can show it, its boxes where they were
 */
export const wizardStartOf = (text: string, domain: DomainInfo, wizard?: WizardState): WizardStart => {
	const edited = !wizard || text.trim() !== queryOf(wizard, domain).trim()
	const read = edited ? wizardFromQuery(text, domain) : undefined
	return {
		reading: read && wizard?.positions ? { ...read, state: { ...read.state, positions: wizard.positions } } : read,
		initial: wizard,
		current: wizard ? text : undefined,
		start: /^\s*([\w.]+)/.exec(text)?.[1]?.replace(/\.(filter|map|include|sort|page|first|having|groupBy|distinct)$/, '')
	}
}
