import { FileProperty, UploadRequest } from '../../files/files'
import { Approval } from '../../../domain/approval/approval'
import { DescribedEntities, DomainSearch } from '../../usecases/domainText'
import { NamedQueryInfo, NamedQueryRequest } from '../../usecases/namedQueryUseCases'
import {
	DomainSchema, Entity, EntityMapping, Enum, Mapping, Metadata, MetadataConstraint, MetadataModel, MetadataParameter,
	QueryOptions, QueryPlan, Schema, SchemaData, ScriptOptions, Stage
} from '@lambdaorm/base'
import { Principal } from '../../../domain/auth/principal'
import { RowStream } from '../../../domain/runtime/rowStream'

/** Who asks and through which transport: every operation is authorized and audited with it. */
export interface RequestContext {
	principal: Principal
	transport: string
	/** a write a person approved (docs/MUTATION_APPROVAL.md): who; it runs without waiting again */
	approvedBy?: string
	/**
	 * the transport only sends the result: the schema router may answer it as a SerializedJson, the bytes the worker
	 * serialized (PERFORMANCE.md PF2); the facade itself ignores it
	 */
	serialized?: boolean
}

export interface QueryRequest { query: string, options?: QueryOptions }
/** The scope of who calls in a schema: what it got without choosing, and what it may choose */
export interface ScopeInfo {
	/** its role of λORM in the schema it works with (view.role, a view, default.owner) */
	view: string
	/** every role of λORM it has in the schema, by name: what it may choose (options.view, its session) */
	views: string[]
	stage: string
	stages: string[]
	permissions: string[]
	/** by entity, what its role of λORM reads and writes ('*': every entity) */
	access: Record<string, { read: boolean, write: boolean }>
	/** its role in the schema, as it names it (<schema>.<view>.<role>) */
	roles: string[]
	maxRows?: number
}
export interface ExecuteRequest { query: string, data?: unknown, options?: QueryOptions }
/** a read in streaming (PF9): options.batchSize, the most rows of each batch (1 to BATCH_SIZE_MAX; λORM's 1 000) */
export interface StreamRequest { query: string, data?: unknown, options?: QueryOptions & { batchSize?: number } }
export interface ScriptRequest { script: string, data?: unknown, options?: ScriptOptions }
/** notify: the WebSocket connection that sends it gets queue.completed / queue.failed */
export interface QueuedRequest { topic: string, query: string, data?: unknown, chunk?: number, options?: QueryOptions, notify?: boolean }

/**
 * Everything the gateway does for one schema. Transports (REST, MCP, WebSocket) only talk to this port; whether the
 * schema runs in the same thread or in a worker is invisible to them.
 */
export interface DataGatewayPort {
	version (): Promise<{ version: string }>
	health (): Promise<{ message: string, time: string, uptime: number }>
	ping (): Promise<{ message: string, time: string }>

	plan (ctx: RequestContext, request: QueryRequest): Promise<QueryPlan>
	metadata (ctx: RequestContext, request: QueryRequest): Promise<Metadata>
	model (ctx: RequestContext, request: QueryRequest): Promise<MetadataModel[]>
	parameters (ctx: RequestContext, request: QueryRequest): Promise<MetadataParameter[]>
	constraints (ctx: RequestContext, request: QueryRequest): Promise<MetadataConstraint>
	execute (ctx: RequestContext, request: ExecuteRequest): Promise<any>
	/** a read in streaming (PERFORMANCE.md PF9): its batches as NDJSON, one at a time; a write is 422 */
	stream (ctx: RequestContext, request: StreamRequest): Promise<RowStream>
	executeScript (ctx: RequestContext, request: ScriptRequest): Promise<any>
	executeQueued (ctx: RequestContext, request: QueuedRequest): Promise<{ queueId: string }>
	/** the queries of the projects that who calls can use (docs/NAMED_QUERIES.md) */
	queries (ctx: RequestContext): Promise<NamedQueryInfo[]>
	/** one of them, by its name */
	query (ctx: RequestContext, name: string, request: NamedQueryRequest): Promise<unknown>
	/** a write that waits for a person (docs/MUTATION_APPROVAL.md): its state, for who asked or who approves */
	approval (ctx: RequestContext, id: string): Promise<Approval>
	/** where who calls works here (docs/DATA_GATEWAY_AUTHORIZATION.md): its view and stage, and what it may choose */
	scope (ctx: RequestContext): Promise<ScopeInfo>
	/** the properties that keep files (docs/FILES_AND_PANELS.md): which, in the view of who calls */
	files (ctx: RequestContext): Promise<FileProperty[]>
	/** a URL to upload the file of a property (write) */
	fileUpload (ctx: RequestContext, entity: string, property: string, request: UploadRequest): Promise<unknown>
	/** a URL to read the file a row keeps (read) */
	fileUrl (ctx: RequestContext, entity: string, property: string, key: string): Promise<{ url: string, expiresAt: string }>

	schema (ctx: RequestContext): Promise<Schema>
	schemaVersion (ctx: RequestContext): Promise<{ version: string }>
	domain (ctx: RequestContext): Promise<DomainSchema>
	sources (ctx: RequestContext): Promise<{ name: string, dialect: string }[]>
	source (ctx: RequestContext, name: string): Promise<{ name: string, dialect: string }>
	entities (ctx: RequestContext): Promise<Entity[]>
	entity (ctx: RequestContext, name: string): Promise<Entity>
	enums (ctx: RequestContext): Promise<Enum[]>
	enum (ctx: RequestContext, name: string): Promise<Enum>
	mappings (ctx: RequestContext): Promise<Mapping[]>
	mapping (ctx: RequestContext, name: string): Promise<Mapping>
	entityMapping (ctx: RequestContext, mapping: string, entity: string): Promise<EntityMapping>
	stages (ctx: RequestContext): Promise<Stage[]>
	stage (ctx: RequestContext, name: string): Promise<Stage>
	views (ctx: RequestContext): Promise<string[]>
	/** The domain as TypeScript declarations for an editor (docs/DATA_GATEWAY.md §10.3) */
	typings (ctx: RequestContext): Promise<string>
	/** Entities, properties and relations by part of their name, compact (L42) */
	search (ctx: RequestContext, text: string): Promise<DomainSearch>
	/** Some entities, two lines each (L42) */
	describe (ctx: RequestContext, entities: string[]): Promise<DescribedEntities>

	stageExists (ctx: RequestContext, stage: string): Promise<{ exists: boolean }>
	stageExport (ctx: RequestContext, stage: string): Promise<SchemaData>
	stageImport (ctx: RequestContext, stage: string, data: unknown): Promise<void>
}
