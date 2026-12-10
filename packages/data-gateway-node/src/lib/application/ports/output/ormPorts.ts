import {
	Actor,
	DomainSchema, Entity, EntityMapping, Enum, Mapping, Metadata, MetadataConstraint, MetadataModel, MetadataParameter,
	QueryOptions, QueryPlan, SchemaData, ScriptOptions, Stage
} from '@lambdaorm/base'

/**
 * A query of a project of the application (λORM ≥ 6, its docs/info/APPLICATION.md): name is its full name,
 * [<namespace>.]<query> (Crm.byName); query, its body
 */
export interface NamedQuery {
	name: string
	query: string
	description?: string
	/** [namespace.]name(param:type, …)[:Entity]: with it, another query or a script calls it by its name (λORM ≥ 7.1) */
	signature?: string
}

/** Queries of one schema: what λORM answers about a query, and its execution. */
export interface OrmQueryPort {
	execute (query: string, data?: unknown, options?: QueryOptions): Promise<any>
	/** a read in batches of at most options.batchSize rows, with a cursor of the database (λORM ≥ 7.1, PF9) */
	executeStream (query: string, data?: unknown, options?: QueryOptions & { batchSize?: number }): AsyncIterable<any[]>
	plan (query: string, options?: QueryOptions): Promise<QueryPlan>
	/** with options.view, the query in the domain of that view (docs/VIEWS_BY_IDENTITY.md) */
	metadata (query: string, options?: QueryOptions): Promise<Metadata>
	model (query: string, options?: QueryOptions): Promise<MetadataModel[]>
	parameters (query: string, options?: QueryOptions): Promise<MetadataParameter[]>
	constraints (query: string, options?: QueryOptions): Promise<MetadataConstraint>
	/** the queries of the projects of the application, by their full name (Crm.byName), compiled when the schema loaded */
	namedQueries (): NamedQuery[]
}

/** Several queries in one transaction: a 3xpr script calling orm.execute. */
export interface OrmScriptPort {
	executeScript (script: string, data?: unknown, options?: ScriptOptions): Promise<any>
}

/** The schema as λORM loaded it. */
export interface OrmSchemaPort {
	/** Throws when the schema is not usable (not loaded, no stages, no sources) */
	check (): void
	version (): { version: string }
	/** with a view, the domain of that view (its entities and properties, the new ones, without the excluded) */
	domain (view?: string): DomainSchema
	sources (): { name: string, dialect: string }[]
	source (name: string): { name: string, dialect: string } | undefined
	entities (view?: string): Entity[]
	entity (name: string, view?: string): Entity | undefined
	enums (): Enum[]
	enum (name: string): Enum | undefined
	mappings (): Mapping[]
	mapping (name: string): Mapping | undefined
	entityMapping (mapping: string, entity: string): EntityMapping | undefined
	stages (): Stage[]
	stage (name: string): Stage | undefined
	views (): string[]
	/**
	 * the views of the schema with their roles of λORM (λORM ≥ 5: getSchemaViewRoles): each role by its full name
	 * (view.role; a view without roles by its name), the view default always with default.owner
	 */
	viewRoles (): { view: string, roles: string[] }[]
}

/** Stages: whether a stage exists, and export / import of its data. */
export interface OrmStagePort {
	exists (stage: string): Promise<boolean>
	export (stage: string): Promise<SchemaData>
	import (stage: string, data: unknown, actor?: Actor): Promise<void>
}

/** Sentences of a source (and of a migration, for migrate); destructive, the ones that can lose data and why */
export interface SourceSentences {
	source: string
	version?: string
	sentences: string[]
	/** the entity of each sentence, in the same order (push, introspect): to choose some of them (docs/SOURCE.md §5.2) */
	entities?: string[]
	destructive?: { sentence: string, reason: string }[]
}

/**
 * Some sources or entities of a stage (λORM's QueryOptions.sources and entities): what is out of it is not read nor
 * changed, and keeps its state (orm_state)
 */
export interface StageScope {
	sources?: string[]
	entities?: string[]
	/** pull: only these columns of a table, by the database's names (one gone: its property out; the others are neither added nor removed) */
	columns?: Record<string, string[]>
	/** pull: the name of a new entity (by its table) or of a new property (by table.column) */
	names?: Record<string, string>
	/** pull: left out of the name of a new entity (cmn_regions → Regions) */
	tablePrefix?: string
}

/** The database of a source as it is (λORM's stage.read): its tables and views with their native types */
export interface SourceStructure {
	source: string
	dialect: string
	/** the mapping of the source in the schema */
	mapping: string
	/** the schema of the database it read: the one of the connection of the source (P21); none on SQLite */
	dbSchema?: string
	/** what the database has: each table or view with its columns (dbType, length), keys, indexes and relations */
	entities: unknown[]
}

/** The commands of λORM over the databases of a stage (the CLI's push, drop, fetch, migrate, seed) */
/** the tests of a function on a dialect (3xpr for an expression function or the base of a dialect one), as λORM ran them */
export interface FunctionTestReport {
	function: string
	dialect: string
	passed: boolean
	/** ISO date */
	date: string
	error?: string
	tests: { name: string, passed: boolean, result?: unknown, error?: string }[]
}

export interface OrmCommandPort {
	/**
	 * runs the tests of functions of the projects (full names, Crm.fullName, or projects, Crm; all when none) and keeps
	 * their results: a function is blocked until they pass. The dialect functions, on a source of each dialect of the stage
	 */
	functionTests (stage: string, functions?: string[]): Promise<FunctionTestReport[]>
	stageNames (): string[]
	/** the sources of a stage, in the order of its rules */
	stageSources (stage: string): string[]
	/** per mapping, the entities whose tables differ from the model, each with its differences; none when they are in step */
	fetch (stage: string, scope?: StageScope): Promise<unknown[]>
	/** per source, the sentences push would run; destructive, the ones that can lose data and why */
	pushSentences (stage: string, scope?: StageScope): Promise<SourceSentences[]>
	/** allowDestructive: also the changes that can lose data (without it λORM refuses them: DestructiveChangeError) */
	push (stage: string, force: boolean, actor?: Actor, allowDestructive?: boolean, scope?: StageScope): Promise<unknown[]>
	/** the history of the migrations of the stage (infrastructure.migrations), the newest first */
	migrations (stage: string): Promise<unknown[]>
	/** per migration after the version, the newest first, the sentences of its undo: what migrate to it would run */
	migrateSentences (stage: string, version: string): Promise<SourceSentences[]>
	/** goes back to a version: the undo of the applied migrations after it */
	migrate (stage: string, version: string, actor?: Actor, allowDestructive?: boolean): Promise<unknown[]>
	/** the files of the seed of the stage (stages[].seed), in order */
	seedFiles (stage: string): string[]
	/** of each file of the seed, the rows whose key is not in the database yet */
	seed (stage: string, actor?: Actor): Promise<unknown[]>
	/**
	 * the tests of the functions of the projects (functions: full names or projects; all of them without it) on the
	 * sources of the stage and in 3xpr: a function is blocked until they pass (λORM's docs/info/APPLICATION.md §5)
	 */
	tests (stage: string, functions?: string[]): Promise<unknown[]>
	dropSentences (stage: string, scope?: StageScope): Promise<unknown[]>
	drop (stage: string, force: boolean, actor?: Actor, scope?: StageScope): Promise<unknown[]>
	export (stage: string): Promise<unknown>
	import (stage: string, data: unknown, actor?: Actor): Promise<void>
	/** the database of a source of the stage as it is, without writing anything */
	sourceStructure (stage: string, source: string): Promise<SourceStructure>
	/** the schema pull would write, with the structure of the databases of the stage (or of the scope), written nowhere */
	pullSchema (stage: string, scope?: StageScope): Promise<unknown>
	/** pull: the state of the stage updated; the schema it gives is written by the caller (λORM doesn't write it) */
	pull (stage: string, actor?: Actor, scope?: StageScope): Promise<unknown>
	/**
	 * what introspect would do, written nowhere: the schema with the entities of some data, the data as an export of the
	 * stage, the entities it creates or changes and the sentences of their push
	 */
	introspectSchema (stage: string, data: unknown, name: string, scope?: StageScope): Promise<{ schema: unknown, data: unknown, entities: string[], sentences: SourceSentences[] }>
}
