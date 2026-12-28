import type { BackupCompression, BackupProtection, BackupStatus, RestoreRequest, ResumeRequest, SourceBackups, StageBackupStatus, StorageChoice } from '../domain/backups'
import type { TraceEvent } from '../domain/trace'
import { WhoAmI } from '../domain/operations'
import { DomainInfo } from '../domain/diagram'
import { SavedItem } from '../domain/savedItems'
import type { PerfPlan, PerfProgress, PerfReport, StoredReport } from '../domain/performanceTest'
import { HistoryEntry, QueryParameter } from '../domain/workspace'

/** A schema the gateway serves (GET /schemas) */
export interface SchemaInfo {
	path: string
	status: string
	reason?: string
	/** When the version served now started: another value, the schema was reloaded (its lambdaORM.yaml changed) */
	since?: string
	/** A new version of its workspace that didn't start: the previous one is serving */
	pending?: string
}

export type Options = Record<string, unknown>

/**
 * What the workbench needs from a data-gateway. RestQueryApi does it over the REST API; another adapter can go through
 * a backend of its own (a Portal). A failure throws an Error with name, message and, when there is one, status / code.
 */
/** The backups of the sources (docs/BACKUP.md): they run in the gateway; starting one answers at once, with how it goes */
export interface BackupsApiPort {
	list (schema: string, source: string): Promise<SourceBackups>
	status (schema: string, source: string, kind: BackupStatus['kind'], id: string): Promise<BackupStatus>
	start (schema: string, source: string, request?: { objects?: string[], encrypt?: boolean, compression?: BackupCompression }): Promise<BackupStatus>
	/** it keeps what is done, to resume it */
	stop (schema: string, source: string, id: string): Promise<BackupStatus>
	/** `identity`: an encrypted one needs it when another process started it */
	resume (schema: string, source: string, id: string, request?: ResumeRequest): Promise<BackupStatus>
	/** it stops, and what a backup wrote is deleted */
	cancel (schema: string, source: string, kind: BackupStatus['kind'], id: string): Promise<BackupStatus>
	restore (schema: string, source: string, id: string, request?: RestoreRequest): Promise<BackupStatus>
	delete (schema: string, source: string, id: string): Promise<void>
}

/** The backups of a stage: all its sources at once, with the same id. A source is restored with BackupsApiPort */
export interface StageBackupsApiPort {
	list (schema: string, stage: string): Promise<{ stage: string, encryption?: BackupProtection | null, compression?: BackupCompression | null, backups: StageBackupStatus[] }>
	status (schema: string, stage: string, id: string): Promise<StageBackupStatus>
	/** they all start or none does */
	start (schema: string, stage: string, request?: { encrypt?: boolean, compression?: BackupCompression }): Promise<StageBackupStatus>
	stop (schema: string, stage: string, id: string): Promise<StageBackupStatus>
	resume (schema: string, stage: string, id: string, request?: ResumeRequest): Promise<StageBackupStatus>
	/** nothing is kept, neither of the sources that had finished */
	cancel (schema: string, stage: string, id: string): Promise<StageBackupStatus>
	delete (schema: string, stage: string, id: string): Promise<void>
}

/** A query whose rows go to files of a storage: the gateway writes them */
export interface ExportRequest {
	query: string
	data?: unknown
	options?: Options
	to: { storage: string, path?: string, folder?: string }
	/** of the files, without extension */
	name: string
	split?: { rows?: number, bytes?: number }
	/** without them, as the storage says */
	compression?: BackupCompression
	encrypt?: boolean
}

/** What a query left in a storage */
export interface ExportDone { place: string, files: string[], rows: number, bytes: number, stopped: boolean, compression: BackupCompression, encrypted: boolean, elapsedMs: number }

export interface ExportsApiPort {
	/** the storages its files can go to */
	storages (schema: string): Promise<StorageChoice[]>
	/** ends when it ends; an error halfway has `saved`: what there is of it. onStart: its id, to stop it */
	run (schema: string, request: ExportRequest, on: { start: (id: string) => void, progress: (rows: number, files: number) => void }, signal?: AbortSignal): Promise<ExportDone>
	/** it ends keeping the rows written */
	stop (schema: string, id: string): Promise<unknown>
}

export interface QueryApiPort {
	/** absent: a gateway of another adapter, without them */
	readonly backups?: BackupsApiPort
	readonly stageBackups?: StageBackupsApiPort
	/** the rows of a query to files of a storage (gateway ≥ 9.48) */
	readonly exports?: ExportsApiPort
	schemas (): Promise<SchemaInfo[]>
	whoami (schema: string): Promise<WhoAmI>
	/** The domain as TypeScript declarations (GET /{schema}/typings) */
	typings (schema: string): Promise<string>
	/** The entities, their properties and relations (GET /{schema}/domain), for the diagram; optional for other adapters */
	domain? (schema: string): Promise<DomainInfo>
	/** The names of the stages and of the views of a schema (GET /{schema}/stages, /views): the choices of the options */
	stages? (schema: string): Promise<string[]>
	views? (schema: string): Promise<string[]>
	/** a mapping as λORM completes it (GET /{schema}/mappings/{name}): by entity its table, by property its column */
	mapping? (schema: string, name: string): Promise<MappingInfo>
	plan (schema: string, query: string, options?: Options): Promise<unknown>
	/** the whole metadata of a query (gateway ≥ 9.11 with metadata.read; docs/METADATA.md), in its options (stage, view) */
	metadata (schema: string, query: string, options?: Options): Promise<unknown>
	model (schema: string, query: string): Promise<unknown>
	parameters (schema: string, query: string): Promise<QueryParameter[]>
	constraints (schema: string, query: string): Promise<unknown>
	execute (schema: string, query: string, data?: unknown, options?: Options): Promise<unknown>
	/**
	 * A read in streaming (gateway ≥ 8.2, POST /execute with Accept: application/x-ndjson): its rows to onRows as they
	 * come, with the bytes they took; signal stops it. A gateway that answers it whole (older) gives it in value. When
	 * onRows gives a promise, the next batch is read after it (what writes them to a file holds the read). lines: the
	 * rows as the JSON text of their line, not parsed (to write them as they came). onTrace: the events of its trace as
	 * they come (options.trace, gateway ≥ 9.15; docs/TRACE.md), never among the rows
	 */
	stream? (schema: string, query: string, data: unknown, options: Options | undefined, onRows: (rows: unknown[], bytes: number) => unknown, signal?: AbortSignal, lines?: boolean, onTrace?: (event: TraceEvent) => void): Promise<StreamOutcome>
	executeQueued (schema: string, request: { topic: string, query: string, data?: unknown, chunk?: number, options?: Options }): Promise<unknown>
	executeScript (schema: string, script: string, data?: unknown, options?: Options): Promise<unknown>
	/** the queries of the projects (GET /{schema}/queries): with their signature and the entity of their rows */
	queries? (schema: string): Promise<{ name: string, signature?: string, entity?: string, description?: string, writes?: boolean }[]>
	/** a query of a project by the name its signature says (POST /{schema}/queries/{name}, docs/NAMED_QUERIES.md) */
	query? (schema: string, name: string, data?: unknown, options?: Options): Promise<unknown>
	/** the properties that keep files, in the view of the credential (GET /{schema}/files, docs/FILES_AND_PANELS.md) */
	files? (schema: string): Promise<FileProperty[]>
	/** a URL to upload the file of a property: PUT the bytes to it with its headers, then keep its key in the row */
	fileUpload? (schema: string, entity: string, property: string, file: { name: string, type: string, size: number }): Promise<SignedUpload>
	/** a URL to read the file a row keeps */
	fileUrl? (schema: string, entity: string, property: string, key: string): Promise<{ url: string, expiresAt: string }>
}

/** A mapping as λORM completes it: by entity its table (mapping) and by property its column (mapping) and its type there */
export interface MappingInfo {
	name: string
	entities: {
		name: string
		mapping?: string
		abstract?: boolean
		primaryKey?: string[]
		properties?: { name: string, mapping?: string, type?: string, dbType?: string, length?: number, precision?: number, scale?: number, required?: boolean, autoIncrement?: boolean }[]
		relations?: { name: string, type?: string, from: string, entity: string, to: string }[]
	}[]
}

/** A property whose value is the key of an object of a storage (S3, Azure Blob) */
export interface FileProperty { entity: string, property: string, storage: string, maxBytes: number, types?: string[] }

/** Where to PUT a file: the storage, never the gateway */
export interface SignedUpload { key: string, url: string, method: 'PUT', headers: Record<string, string>, expiresAt: string }

/** Where the history of each schema is kept */
export interface HistoryPort {
	load (schema: string): HistoryEntry[]
	save (schema: string, entries: HistoryEntry[]): void
	clear (schema: string): void
}

/**
 * Where the saved folders, queries and diagrams are kept: IndexedDB in the browser (IndexedDbWorkspaceStore), memory
 * (MemoryWorkspaceStore), or a backend of your own.
 */
export interface WorkspaceStore {
	all (): Promise<SavedItem[]>
	put (items: SavedItem[]): Promise<void>
	remove (ids: string[]): Promise<void>
	clear (): Promise<void>
	/** Whether what is put survives closing the page (false when the browser doesn't allow storing) */
	durable (): Promise<boolean>
}

/** Runs a performance test, out of the page (a browser sends only a few requests at once); signal stops it, with its report */
export type PerformanceRunner = (plan: PerfPlan, onProgress: (progress: PerfProgress) => void, signal: AbortSignal) => Promise<PerfReport | undefined>

/** Where the reports of the performance tests are kept */
export interface PerformanceReports {
	/** only in this browser, so it is said where they are; false: with the rest of the workbench */
	readonly inBrowser?: boolean
	/** those of a test, the last one first */
	of (test: string): Promise<StoredReport[]>
	put (report: StoredReport): Promise<void>
	remove (ids: string[]): Promise<void>
	/** all of these tests (they were removed) */
	removeOf (tests: string[]): Promise<void>
}

/** What a credential may do in the administration of the workspaces (GET /admin) */
/**
 * What the credential may do in the administration (GET /admin): the sections of the schemas, to read and to write (a
 * write gives its read), create and remove schemas, and its workbench
 */
export interface AdminCapabilities {
	/** some section of a schema to read: the administration of the schemas is shown */
	schemaRead: boolean
	schemaAdmin: boolean
	workbenchRead: boolean
	workbenchWrite: boolean
	/** the whole lambdaorm.yaml, its history and what the schema is */
	configRead?: boolean
	configWrite?: boolean
	/** its entities, abstracts and enums */
	domainRead?: boolean
	domainWrite?: boolean
	/** its mappings, sources, stages, views and their roles, the variables of its connections */
	infrastructureRead?: boolean
	infrastructureWrite?: boolean
	applicationRead?: boolean
	applicationWrite?: boolean
	/** data/ */
	stateRead?: boolean
	/** src/, and generating the code of the domain (write) */
	sourceCodeRead?: boolean
	sourceCodeWrite?: boolean
}

export type SchemaSection = 'config' | 'domain' | 'infrastructure' | 'application'

/** the section of the schema of an element of its forms: an entity is of the domain, a source of the infrastructure */
export const sectionOfElement = (section: string): SchemaSection =>
	['entities', 'abstracts', 'enums'].includes(section) ? 'domain'
		: ['sources', 'mappings', 'stages', 'views', 'roles', 'variables'].includes(section) ? 'infrastructure'
			: section === 'application' ? 'application' : 'config'

/** may it read / write a section of the schemas */
export const canSection = (can: AdminCapabilities | undefined, section: SchemaSection, access: 'read' | 'write'): boolean =>
	!!can?.[`${section}${access === 'read' ? 'Read' : 'Write'}` as keyof AdminCapabilities]

/** A file of workbench/ that is not an item (not valid YAML): nothing saved from here replaces it */
export interface WorkbenchProblem {
	schema: string
	file: string
	message: string
}

export interface SchemaIssue {
	severity: 'error' | 'warning'
	message: string
	line?: number
	column?: number
}

/**
 * The administration of the workspaces of a gateway with admin.enabled (docs/DATA_GATEWAY.md §11). A failure throws
 * an Error with status: 412 (another changed it: details has what there is now), 422 (invalid: details.issues).
 */
/** A function or an operator of the expressions of λORM (3xpr) */
export interface ExpressionSign {
	name: string
	params: { name: string, type?: string, multiple?: boolean }[]
	returnType: string
	description?: string
}

/** The language of the expressions and the variables of each kind of expression (stageSource: a condition of a stage) */
export interface ExpressionLanguage {
	functions: ExpressionSign[]
	operators: ExpressionSign[]
	constants: string[]
	contexts: Record<string, { name: string, type: string, description: string }[]>
}

/** An expression checked: it parses, and uses only the variables of its context */
/** the tests of a function on a dialect (3xpr: an expression function, or the base of a dialect one), as λORM ran them */
/** an element saved in a project: where; of a function, the results of its tests */
export interface ProjectElementSaved { project: string, file: string, version: string, tests?: FunctionTestReport[] }

export interface FunctionTestReport {
	function: string
	dialect: string
	passed: boolean
	/** ISO date */
	date: string
	error?: string
	tests: { name: string, passed: boolean, result?: unknown, error?: string }[]
}

export interface ExpressionCheck {
	valid: boolean
	error?: string
	variables: string[]
	unknown: string[]
}

/** Where the entities of a stage go: each source in its order, its condition and the entities that live in it */
export interface StageRouting {
	stage: string
	sources: {
		name: string
		dialect?: string
		mapping?: string
		/** none: it takes what reaches it */
		condition?: string
		/** the condition doesn't evaluate (it is taken as false) */
		error?: string
		/** its table by the mapping of the source; read, write: the source its reads or writes go to, when another one */
		entities: { entity: string, table: string, view?: boolean, read?: string, write?: string }[]
	}[]
	/** the entities no source takes */
	unrouted: string[]
}

/** What the build of the code generates: the model, the repositories (both by default) */
export interface CodeParts { model?: boolean, repositories?: boolean }

/** Who made a change or a request, as the gateway knows it (never an email) */
export interface ChangeActor {
	credential?: string
	session?: string
	/** the program: data-gateway-ide 2.1.0, lambdaorm-cli 1.7.0 */
	client?: string
	ip?: string
	user?: string
}

/** One operation of a JSON Patch (RFC 6902) */
export interface JsonPatchOperation {
	op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test'
	path: string
	value?: unknown
	from?: string
}

/** A change of a schema (schema.change): of the IDE, the CLI or the gateway (docs/OBSERVABILITY.md §5.2 of core) */
export interface SchemaChange {
	id: string
	time: string
	schema: string
	stage?: string
	/** schema.patch, schema.write, schema.file, stage.push, stage.pull, code.build, env.set… */
	kind: string
	/** domain/entities/Customers */
	target?: string
	op?: 'add' | 'set' | 'remove' | 'rename'
	/** as written in the file (variables unsolved) */
	before?: unknown
	after?: unknown
	diff?: JsonPatchOperation[]
	ddl?: { source: string, file: string, sentences: number }[]
	version?: { before?: string, after?: string }
	actor?: ChangeActor
	result?: 'ok' | 'error'
	error?: string
}

/**
 * What the gateway says changed (workspace.changed, schema.statusChanged); a change of the administration says who and
 * what (change), and the session it came from (to tell one's own from another's)
 */
export interface WorkspaceChangeEvent {
	path?: string
	kind?: string
	change?: { id: string, kind: string, target?: string, actor?: ChangeActor, time: string }
}

export interface SchemaHistoryQuery {
	since?: string
	target?: string
	kind?: string
	limit?: number
	cursor?: string
}

/**
 * What the credential works with in a schema (its whoami, docs/DATA_GATEWAY_AUTHORIZATION.md §4): its role of λORM
 * (view.role) and its stage, and every role and stage it may choose
 */
export interface SchemaScope {
	view?: string
	views?: string[]
	stage?: string
	stages?: string[]
}

export interface AdminApiPort {
	/** undefined when the gateway has no administration (admin off) */
	capabilities (): Promise<AdminCapabilities | undefined>
	/** what it works with in a schema (a gateway with roles of λORM by schema) */
	scope? (schema: string): Promise<SchemaScope>
	/** its session works with this role of λORM (view.role) and this stage in a schema; {} forgets the choice */
	choose? (schema: string, choice: { view?: string, stage?: string }): Promise<void>
	/**
	 * the lambdaORM.yaml as it is written. complete: with its views as they are in their files, to read or patch the model
	 * (never to write the text back); a gateway without files of views answers it as it is written
	 */
	readSchema (schema: string, complete?: boolean): Promise<{ text: string, version: string }>
	/** the history of a schema, the newest first (a gateway that keeps it: 4.1.0) */
	history? (schema: string, query?: SchemaHistoryQuery): Promise<{ items: SchemaChange[], nextCursor?: string }>
	/**
	 * one change of one element (a form): 412 when that element changed since it was read (details.current, and
	 * details.changedBy: who changed it, when the gateway keeps the history)
	 */
	patchSchema (schema: string, patch: SchemaPatch): Promise<{ version: string, references: string[], added: number, removed: number }>
	/** several changes in order and one write: all of them, or none (a gateway before 9.38 doesn't have it) */
	patchSchemaAll? (schema: string, patches: SchemaPatch[]): Promise<{ version: string, references: string[], added: number, removed: number }>
	/** the variables of the connections (.env): which are defined and where they are used, never their value */
	variables (schema: string): Promise<SchemaVariables>
	setVariables (schema: string, change: { set?: Record<string, string>, remove?: string[] }): Promise<SchemaVariables>
	/** the storages of the gateway, to choose where the backups go (a gateway before 9.47 doesn't have them) */
	storages? (): Promise<StorageChoice[]>
	/** the code of the domain written in src/ of the workspace */
	/** parts: only the model, or only the repositories (as -m and -r of the CLI); by default both */
	build (schema: string, language: 'node', parts?: CodeParts): Promise<{ language: string, files: { path: string, written?: string, bytes: number }[] }>
	/** the same code as a zip, without writing anything */
	buildZip (schema: string, language: 'node', parts?: CodeParts): Promise<Blob>
	/** a folder of data/ or src/ as a zip, as it is in the workspace (a gateway before 4.1.0 doesn't have it) */
	folderZip? (schema: string, dir: string): Promise<Blob>
	/** a folder of the source code taken out (the code of a language, under src/) */
	removeCode? (schema: string, dir: string): Promise<{ removed: string }>
	/** the files of data/ or src/ of a workspace (recursive), and where its data, code and model folders are */
	files (schema: string, dir?: string): Promise<{ roots: { data: string, src: string, model: string }, files: { path: string, dir: boolean, modified: string }[] }>
	/** the text of a file of data/ or src/ */
	fileContent (schema: string, path: string): Promise<{ path: string, text: string, version: string }>
	/** who uses an element (to warn before removing it) */
	references (schema: string, at: string[]): Promise<{ references: string[] }>
	/** what is only of a source, to choose what goes with it (a gateway before 9.40 doesn't have it: 404 or 501) */
	sourceRelated? (schema: string, source: string): Promise<SourceRelated>
	/** a source removed with what was chosen of it, all in one write; 412 when the schema changed since `version` */
	removeSource? (schema: string, source: string, chosen: SourceRemoval): Promise<{ version: string }>
	writeSchema (schema: string, text: string, version: string): Promise<{ version: string, issues: SchemaIssue[] }>
	/** the file of a project of the application (λORM ≥ 6, application.projects[].file; a gateway before 8.0 doesn't have it) */
	projectFile? (schema: string, file: string): Promise<{ path: string, project: string, text: string, version: string }>
	/** writes the file of a project if it is still the version read (412 with the current text when not) */
	writeProjectFile? (schema: string, file: string, text: string, version: string): Promise<{ path: string, version: string }>
	/** the file of a view with its roles (infrastructure.views[].file, λORM ≥ 0.1.23) */
	viewFile? (schema: string, file: string): Promise<{ path: string, view: string, text: string, version: string }>
	/** writes the file of a view if it is still the version read (412 with the current text when not) */
	writeViewFile? (schema: string, file: string, text: string, version: string): Promise<{ path: string, version: string }>
	/** a new project of the application in its own file (projects/<name>.yaml by default) and its reference */
	createProject? (schema: string, project: { name: string, file?: string, description?: string, content?: Record<string, unknown>[] }): Promise<{ name: string, file: string, version: string }>
	/**
	 * adds an element to a project, or to a folder of it (folders: their names from the project down). A function is saved
	 * only if its tests pass (data-gateway ≥ 8.0; a script too): tests are their results; 422 FunctionTestsError with details.tests when not
	 */
	addProjectElement? (schema: string, request: { project: string, folders?: string[], element: Record<string, unknown> }): Promise<ProjectElementSaved>
	/** replaces an element of a project if it is still the one read (expected; 412 with the current one when not); a function as addProjectElement */
	updateProjectElement? (schema: string, request: { project: string, folders?: string[], element: Record<string, unknown>, expected?: unknown }): Promise<ProjectElementSaved>
	/**
	 * renames an element of a project (data-gateway ≥ 8.0): the name of its signature too, and the calls of its tests; put
	 * back (422) when the schema doesn't start with it or, of a function or a script, when its tests fail
	 */
	renameProjectElement? (schema: string, request: { project: string, folders?: string[], name: string, to: string, expected?: unknown }): Promise<ProjectElementSaved & { element: string, called?: string }>
	/** removes an element of a project (a folder with what it has; data-gateway ≥ 8.0): put back (422) when the schema doesn't start without it */
	removeProjectElement? (schema: string, request: { project: string, folders?: string[], name: string, expected?: unknown }): Promise<ProjectElementSaved>
	/**
	 * runs the tests of the functions and the scripts of the projects (a gateway before 8.0 doesn't have it): by their
	 * name ([namespace.]name, as their signature says it: geo.distance), their namespace (geo) or their project (Crm), all
	 * when none; the dialect functions on the sources of the stage (the first one), a script in a transaction rolled back
	 */
	functionTests? (schema: string, request: { functions?: string[], stage?: string }): Promise<FunctionTestReport[]>
	/** the projects of the application (λORM ≥ 6), each in its file or written in the lambdaORM.yaml (inline) */
	projects? (schema: string): Promise<{ projects: { name: string, file?: string, inline: boolean }[] }>
	/** the text of the file of a project, with its version */
	projectContent? (schema: string, name: string): Promise<{ name: string, file: string, text: string, version: string }>
	/** the file of a project, if it is still the version read; 422 with its issues when it isn't a valid project */
	writeProject? (schema: string, name: string, text: string, version: string): Promise<{ version: string }>
	validate (text: string): Promise<{ valid: boolean, issues: SchemaIssue[] }>
	/** the language of the expressions (a gateway before 3.3.0 doesn't have it: a plain input then) */
	expressionLanguage? (): Promise<ExpressionLanguage>
	checkExpression? (expression: string, context?: string): Promise<ExpressionCheck>
	/** where the entities of a stage go (a gateway before 4.1.0 doesn't have it) */
	stageRouting? (schema: string, stage: string): Promise<StageRouting>
	/** a new schema; its name and description go on top of its lambdaORM.yaml */
	createWorkspace (path: string, copyOf?: string, about?: { name?: string, description?: string }): Promise<{ path: string, version: string }>
	/** the schemas of known products λORM has (docs/LAMBDAORM_SCHEMAS.md; data-gateway ≥ 9.38) */
	knownSchemas? (): Promise<KnownSchemaInfo[]>
	/** one of them: the databases it is known on, the main one first */
	knownSchema? (name: string, version?: string): Promise<KnownSchemaDetail>
	/** makes its sample data, a SQLite in the workspace, for the source the wizard writes (data-gateway ≥ 9.39) */
	createMock? (schema: string, known: { name: string, version: string }): Promise<{ connection: unknown, created: boolean }>
	/** its project on what was chosen: each of its queries planned (`ok`), nothing is written */
	knownProject? (request: WizardTarget & PullSelection & { entities: string[], stage?: string }): Promise<KnownProjectPlan>
	/** the tables of a connection that is not saved yet, or of a source of a schema (docs/SOURCE.md §11; data-gateway ≥ 9.38) */
	wizardStructure? (request: WizardTarget): Promise<SourceStructure>
	/** the lambdaORM.yaml with the tables and columns chosen; nothing is written (data-gateway ≥ 9.38) */
	wizardPreview? (request: WizardPreviewRequest): Promise<WizardPreview>
	removeWorkspace (path: string): Promise<{ trash: string }>
	/** what is saved in every workspace; undefined when it didn't change since that version */
	workbench (version?: string): Promise<{ version: string, items: (SavedItem & { version?: string })[], problems?: WorkbenchProblem[], kinds?: string[] } | undefined>
	/** The reports of the performance tests, in the workbench (gateway 9.41.0): of a test, the last one first */
	reports? (schema: string, test: string): Promise<StoredReport[]>
	putReport? (report: StoredReport): Promise<void>
	/** these of a test; without ids, all */
	removeReports? (schema: string, test: string, ids?: string[]): Promise<void>
	putItems (items: (SavedItem & { version?: string })[]): Promise<{ items: { id: string, version: string }[] }>
	removeItems (ids: string[]): Promise<{ removed: string[] }>
	/** the commands of a workspace (§4): the stages and what may be run */
	commands (schema: string): Promise<CommandsSummary>
	/** source, entities: only that source of the stage and those entities (fetch, push, drop, pull, introspect, incorporate) */
	previewCommand (schema: string, command: CommandName, body: { stage?: string, data?: unknown, name?: string, version?: string } & CommandScope & PullSelection): Promise<CommandPreview>
	runCommand (schema: string, command: CommandName, body: { stage?: string, previewId?: string, force?: boolean, save?: boolean, allowDestructive?: boolean, functions?: string[] } & CommandScope): Promise<Job | Record<string, unknown>>
	/** the database of a source as it is, read in a stage (docs/SOURCE.md §8.1; a gateway before 6.1.0 doesn't have it) */
	sourceStructure? (schema: string, source: string, stage?: string): Promise<SourceStructure>
	/**
	 * opens a connection of the sources of the schema with the pools it serves with: all those with a connection, those
	 * of a stage, or the ones given (data-gateway ≥ 9.7: POST …/sources/check, infrastructure.read)
	 */
	checkSources? (schema: string, request?: { stage?: string, sources?: string[], timeout?: number }): Promise<{ checks: ConnectionCheck[] }>
	/**
	 * opens once a connection that is not saved (the form of a source): its ${VARIABLES} solved by the gateway as λORM
	 * solves those of the schema (data-gateway ≥ 9.7: POST …/sources/test, infrastructure.write)
	 */
	testConnection? (schema: string, request: { dialect: string, connection: unknown, name?: string, timeout?: number }): Promise<ConnectionTest>
	jobs (schema: string): Promise<Job[]>
	job (schema: string, id: string): Promise<Job>
}

/** A schema of a known product, in one of its versions */
export interface KnownSchemaInfo {
	name: string
	version: string
	category: string
	description: string
	/** its site, its source code and its logo (an SVG), of the products that have them */
	website?: string
	repository?: string
	/** of its code in that version: SPDX, or its name */
	license?: string
	icon?: string
	/** the one suggested for the names of its entities, next to those of other sources */
	prefix?: string
	/** what it can be queried on; `Mock`, it has sample data (data-gateway ≥ 9.39) */
	dialects?: string[]
	/** a database, an API or an MCP server anyone can use: its connection is known, and it has its own data (data-gateway ≥ 9.43) */
	public?: boolean
}

/** One of them: the databases it is known on, with the connection of a public one; mock: its sample data, when it has them */
export interface KnownSchemaDetail extends Omit<KnownSchemaInfo, 'dialects'> {
	dialects: { dialect: string, entities: number, connection?: unknown }[]
	mock?: { entities: number }
}

/** An element of the project of a known schema: a folder with its content, or a query and whether it can be planned */
export interface KnownElement {
	name: string
	type: string
	description?: string
	signature?: string
	body?: string
	content?: KnownElement[]
	ok?: boolean
	/** why it can't: what it uses is not chosen */
	error?: string
}

export interface KnownProjectPlan {
	name: string
	description?: string
	content: KnownElement[]
}

/** What the wizard works on: a source of a schema, or a new one */
export interface WizardTarget {
	schema: string
	/** a connection: a new source; without it, one of the schema */
	source: { name: string, dialect?: string, connection?: unknown }
	/** its entities are taken from a known schema, not from a database: the source is new, and may have no connection yet */
	known?: { name: string, version?: string, dialect?: string }
	/** its entities are taken from the OpenAPI document (or Swagger 2.0) of an API: its URL, or the text of its file */
	openapi?: { url?: string, text?: string }
	/** what the name of every entity of a new source starts with: those of another may be called the same */
	entityPrefix?: string
	/** variables that are not in the .env yet: the connection may name them */
	variables?: Record<string, string>
}

/** What is taken of a source; onlySource: nothing, an engine without tables to read (data-gateway ≥ 9.42) */
export type WizardPreviewRequest = WizardTarget & PullSelection & { stage?: string } & ({ entities: string[], onlySource?: undefined } | { entities?: undefined, onlySource: true })

/** The lambdaORM.yaml the wizard would leave */
export interface WizardPreview {
	text: string
	/** the version of the schema it was made from */
	version?: string
	stage: string
	source: string
	mapping: string
	/** the entities it adds (new) or changes */
	entities: { name: string, new: boolean, properties: number }[]
	warnings: string[]
	diff: NonNullable<CommandPreview['diff']>
}

/** A source of the stage and some of its entities: a command only on them (docs/SOURCE.md §7) */
export interface CommandScope {
	source?: string
	entities?: string[]
}

/** What the preview of pull takes of the database, by its names (λORM's columns, names and tablePrefix, docs/SOURCE.md §6) */
export interface PullSelection {
	/** by table, the columns to take (one gone from the table: its property taken out); the others are neither added nor removed */
	columns?: Record<string, string[]>
	/** the name of a new entity (by its table) or property (by table.column) */
	names?: Record<string, string>
	/** left out of the name of a new entity */
	tablePrefix?: string
}

/** A column of the database as λORM reads it: dbType is its native type (varchar, int4…) */
export interface SourceColumn {
	name: string
	mapping: string
	type?: string
	dbType?: string
	length?: number
	required?: boolean
	primaryKey?: boolean
	autoIncrement?: boolean
}

/** A table or view of the database of a source, as λORM reads it (its entity, by λORM's names) */
export interface SourceTable {
	name: string
	mapping: string
	view?: boolean
	properties?: SourceColumn[]
	primaryKey?: string[]
	uniqueKey?: string[]
	indexes?: { name: string, fields: string[], unique?: boolean }[]
	relations?: { name: string, from: string, entity: string, to: string }[]
}

/** The database of a source as it is (stage.read on it) */
/** A source of a schema checked: whether a connection of its pool opened, in how long, and why not */
export interface ConnectionCheck {
	source: string
	ok: boolean
	ms: number
	error?: string
}

/** A connection tested: whether it opened and answered, in how long, why not; note: what is worth knowing when ok */
export interface ConnectionTest {
	ok: boolean
	ms: number
	dialect?: string
	error?: string
	note?: string
}

export interface SourceStructure {
	source: string
	dialect: string
	mapping: string
	/** the schema of the database it read: the one of the connection of the source; none on SQLite */
	dbSchema?: string
	stage: string
	readAt: string
	entities: SourceTable[]
	/** of the OpenAPI document of an API: its title, where the API is, and what to know of it */
	title?: string
	version?: string
	url?: string
	warnings?: string[]
}

export type CommandName = 'version' | 'fetch' | 'export' | 'push' | 'drop' | 'import' | 'pull' | 'introspect' | 'incorporate' | 'migrations' | 'migrate' | 'seed' | 'test'

/** A migration of the history of a stage (infrastructure.migrations): what a push did on a source */
export interface Migration {
	version: string
	source: string
	status: 'applied' | 'undone'
	time: string
	file?: string
	actor?: { credential?: string }
}

export interface Job {
	id: string
	schema: string
	command: CommandName
	stage?: string
	/** the source and entities it ran on (docs/SOURCE.md §7) */
	source?: string
	entities?: string[]
	status: 'running' | 'done' | 'failed'
	credential: string
	startedAt: string
	finishedAt?: string
	result?: unknown
	error?: { name: string, message: string, status?: number }
	file?: string
}

export interface CommandsSummary {
	stages: string[]
	can: Record<CommandName, boolean>
	running?: Job
}

/** What a command that changes the databases would do, and the id to run exactly that */
export interface CommandPreview {
	previewId: string
	command: CommandName
	stage: string
	/** the source and entities it runs on */
	source?: string
	entities?: string[]
	expiresAt: string
	/** push, introspect: by source (with the entity of each sentence); migrate: by source and migration; drop: the sentences */
	sentences?: unknown[]
	/** push, migrate: the sentences that can lose data, and why (they run only with allowDestructive) */
	destructive?: { source: string, sentence: string, reason: string }[]
	/** migrate: the version it goes back to */
	version?: string
	/** seed: its files, in order */
	files?: string[]
	/** import, introspect, incorporate: the rows of each entity */
	rows?: Record<string, number>
	/** pull, introspect, incorporate: what changes in the lambdaORM.yaml */
	diff?: { added: number, removed: number, hunks: { oldStart: number, newStart: number, lines: { op: ' ' | '+' | '-', text: string }[] }[] }
}

/** What is only of a source: what another source, view or project also uses is not in it */
export interface SourceRelated {
	source: string
	version: string
	/** the stages with a rule of the source: the rule always goes */
	stages: string[]
	entities: string[]
	/** the relations of the entities that stay to those that go (Orders.account): they go with the entities */
	relations: string[]
	mapping?: string | null
	/** the sources (or the mappings that extend it) that also use its mapping: it stays */
	mappingUsedBy: string[]
	/** whole: the view; else those entities and roles of it */
	views: { name: string, whole: boolean, entities: string[], roles: string[] }[]
	projects: { name: string, file?: string | null }[]
	/** the projects that also work with entities that stay: they stay */
	sharedProjects: string[]
}

export interface SourceRemoval { views: boolean, projects: boolean, entities: boolean, mapping: boolean, version?: string }

/** One change of one element of a schema, named by names (['domain', 'entities', 'Products']) */
export interface SchemaPatch {
	op: 'set' | 'add' | 'remove' | 'rename'
	at: string[]
	value?: unknown
	to?: string
	/** the element as it was read */
	expected?: unknown
}

/** The variables of a workspace */
export interface SchemaVariables { variables: SchemaVariable[] }

/** A variable of the connections of a workspace: never its value */
export interface SchemaVariable {
	name: string
	/** the .env of the workspace defines it (it may also come from the gateway's configuration or environment) */
	defined: boolean
	/** the sources whose connection names it */
	usedBy: string[]
	/** the lambdaORM.yaml names it */
	used: boolean
	/** its value is in a file of the deployment, that wins: it isn't changed here (a gateway before 9.47 doesn't say it) */
	given?: boolean
}

/** Where the workspace of a person was (domain/session.ts): kept by the gateway for its credential, or in the browser */
export interface SessionStorePort {
	load (): Promise<unknown>
	/** keepalive: the page is being left (the request outlives it) */
	save (session: unknown, options?: { keepalive?: boolean }): Promise<void>
}

/** A file being written as a result is read ("save to file"): its text in order, then close (or abort, to discard it) */
export interface FileSink {
	/** the name of the file, as the user chose it */
	readonly name: string
	/** its whole path, where the platform tells it (the desktop IDE); a browser gives only the name */
	readonly path?: string
	/** kept in memory until its end, though its port writes to the disk (its dialog couldn't be opened): with the limit */
	readonly inMemory?: boolean
	write (text: string): Promise<void>
	close (): Promise<void>
	abort (): Promise<void>
}

/** Where a result is saved as it is read: a file the user chooses */
export interface FileSinkPort {
	/**
	 * true: the file is written to the disk as the rows come, so it has no limit (the File System Access API: Chrome, Edge,
	 * the desktop IDE); false: it is kept in memory until its end and then downloaded, so with the workbench's limit
	 */
	readonly direct: boolean
	/** asks the user where (a dialog); undefined when they cancel it. gzip: compressed as it is written */
	open (suggestedName: string, gzip: boolean): Promise<FileSink | undefined>
	/**
	 * A save in several files: asks the user once where (a folder); undefined when they cancel it. Without it, each file
	 * is opened with open (a dialog each)
	 */
	openFolder? (gzip: boolean): Promise<FileFolder | undefined>
}

/** A folder the user chose for the files of a save in several parts */
export interface FileFolder {
	/** its name, where the platform tells it (a browser that downloads them: none) */
	readonly name?: string
	/** its whole path, where the platform tells it (the desktop IDE) */
	readonly path?: string
	/** a file in it, made empty */
	create (name: string, gzip: boolean): Promise<FileSink>
}

/** How a read in streaming ended: its rows and bytes; value when the gateway answered it whole (not NDJSON) */
export interface StreamOutcome {
	rows: number
	bytes: number
	value?: unknown
}
