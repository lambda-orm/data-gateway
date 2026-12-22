import { PullSelection, SourceStructure, SourceTable } from '../application/ports'

/** What the wizard of a schema chose of a database (docs/SOURCE.md §11), by the names of the database */
export interface WizardChoice {
	/** the tables, in the order they were chosen */
	tables: string[]
	/** by table, its columns (none said: all of them) */
	columns: Record<string, string[]>
	/** the name of a new entity (by its table) or property (by table.column) */
	names: Record<string, string>
	tablePrefix: string
}

export const emptyChoice = (): WizardChoice => ({ tables: [], columns: {}, names: {}, tablePrefix: '' })

/** What the schema has already of a table: its entity, and the property of each column */
export interface KnownTable {
	entity: string
	columns: Record<string, string>
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** An API: it has no tables to read */
export const isApiDialect = (dialect: string | undefined): boolean => ['Http', 'Grpc', 'Mcp'].includes(dialect ?? '')

/** The sources of a schema whose tables can be read: an API has none */
export const sourcesOf = (doc: any): { name: string, dialect: string }[] =>
	(doc?.infrastructure?.sources ?? []).filter((s: any) => s?.name && s.dialect && !isApiDialect(s.dialect)).map((s: any) => ({ name: s.name, dialect: s.dialect }))

export const stagesOf = (doc: any): string[] => (doc?.infrastructure?.stages ?? []).map((s: any) => s?.name).filter(Boolean)

/** The tables a source of the schema has already: the entities of its mapping, with their columns */
export const knownTables = (doc: any, source: string): Record<string, KnownTable> => {
	const mappingName = (doc?.infrastructure?.sources ?? []).find((s: any) => s?.name === source)?.mapping ?? source
	const mapping = (doc?.infrastructure?.mappings ?? []).find((m: any) => m?.name === mappingName)
	const domain: any[] = doc?.domain?.entities ?? []
	return Object.fromEntries((mapping?.entities ?? []).filter((e: any) => e?.name && !e.abstract).map((e: any) => {
		const properties: any[] = domain.find(d => d?.name === e.name)?.properties ?? []
		const columns = properties.map(p => [(e.properties ?? []).find((m: any) => m?.name === p.name)?.mapping ?? p.mapping ?? p.name, p.name])
		return [e.mapping ?? e.name, { entity: e.name, columns: Object.fromEntries(columns) }]
	}))
}

export const knownTable = (known: Record<string, KnownTable>, table: string): KnownTable | undefined =>
	known[table] ?? Object.entries(known).find(([name]) => same(name, table))?.[1]

const columnOf = (known: KnownTable | undefined, column: string) => known && Object.keys(known.columns).some(c => same(c, column))

/** The columns of a table that can be chosen: those the schema doesn't have */
export const newColumns = (table: SourceTable, known?: KnownTable): string[] =>
	(table.properties ?? []).map(p => p.mapping).filter(c => !columnOf(known, c))

/** The columns that go in whatever is chosen: the primary key of a new entity */
export const keyColumns = (table: SourceTable, known?: KnownTable): string[] =>
	known ? [] : (table.properties ?? []).filter(p => p.primaryKey).map(p => p.mapping)

/** The columns chosen of a table */
export const chosenColumns = (choice: WizardChoice, table: SourceTable, known?: KnownTable): string[] =>
	choice.columns[table.mapping] ?? newColumns(table, known)

/** A table chosen, or left out */
export const flipTable = (choice: WizardChoice, table: string): WizardChoice => ({
	...choice,
	tables: choice.tables.includes(table) ? choice.tables.filter(t => t !== table) : [...choice.tables, table]
})

/** The columns of a table: only new ones, always with its primary key, in the order of the table */
export const withColumns = (choice: WizardChoice, table: SourceTable, columns: string[], known?: KnownTable): WizardChoice => {
	const key = keyColumns(table, known)
	return { ...choice, columns: { ...choice.columns, [table.mapping]: newColumns(table, known).filter(c => columns.includes(c) || key.includes(c)) } }
}

/** The tables the chosen ones relate to that are neither chosen nor in the schema: their relations would be left out */
export const relatedTables = (structure: SourceStructure, choice: WizardChoice, known: Record<string, KnownTable>): string[] => {
	const byEntity = new Map(structure.entities.map(e => [e.name, e.mapping]))
	const related = structure.entities.filter(e => choice.tables.includes(e.mapping))
		.flatMap(e => (e.relations ?? []).map(r => byEntity.get(r.entity))).filter((t): t is string => !!t)
	return [...new Set(related)].filter(t => !choice.tables.includes(t) && !knownTable(known, t))
}

/** The request of the preview: the names given to what is chosen, and the columns of a table only when some are left out */
export const selectionOf = (structure: SourceStructure, choice: WizardChoice, known: Record<string, KnownTable>): PullSelection & { entities: string[] } => {
	const columns: Record<string, string[]> = {}
	const names: Record<string, string> = {}
	for (const table of structure.entities.filter(e => choice.tables.includes(e.mapping))) {
		const has = knownTable(known, table.mapping)
		const picked = chosenColumns(choice, table, has)
		// of an entity of the schema, only the new ones: what it has stays as it is
		if (has || picked.length < (table.properties ?? []).length) columns[table.mapping] = picked
		for (const key of [table.mapping, ...picked.map(c => `${table.mapping}.${c}`)]) {
			const name = choice.names[key]?.trim()
			if (name && !(has && key === table.mapping)) names[key] = name
		}
	}
	const tablePrefix = choice.tablePrefix.trim()
	return {
		entities: choice.tables,
		...(Object.keys(columns).length ? { columns } : {}),
		...(Object.keys(names).length ? { names } : {}),
		...(tablePrefix ? { tablePrefix } : {})
	}
}

/** The type of a column: the native one, with its length */
export const columnType = (p: { type?: string, dbType?: string, length?: number }): string => `${p.dbType ?? p.type ?? 'string'}${p.length ? `(${p.length})` : ''}`

/** The new entities that would be called as one the schema has (of another source), with their prefix */
export const collisions = (structure: SourceStructure, choice: WizardChoice, prefix: string, entities: string[]): string[] => {
	const taken = new Set(entities.map(e => e.toLowerCase()))
	return structure.entities.filter(e => choice.tables.includes(e.mapping)).map(e => prefix + (choice.names[e.mapping]?.trim() || e.name)).filter(name => taken.has(name.toLowerCase()))
}
