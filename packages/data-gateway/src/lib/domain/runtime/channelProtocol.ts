import { Actor } from '@lambdaorm/base'
import { Permission } from '../auth/permission'
import { Principal } from '../auth/principal'
import { RoleGrant } from '../auth/roles'
import { AccessMap } from '../auth/access'

/** Who asks, as it crosses the channel (a Set doesn't) */
export interface WirePrincipal {
	name: string
	permissions: Permission[]
	actor?: Actor
	/** the context of λORM of who calls (from its identity: the claims of its token) */
	context?: Record<string, unknown>
	/** the role of λORM of who calls in the schema (view.role) */
	view?: string
	via?: Principal['via']
	key?: string
	access?: AccessMap
	/** its writes wait for a person (docs/MUTATION_APPROVAL.md) */
	approval?: 'writes'
	/** what it chose in the schema it calls (a session): its role of λORM and its stage */
	choice?: { view?: string, stage?: string }
	/** its roles, and how its roles apply in the schema it calls */
	roles?: string[]
	grants?: RoleGrant[]
}

/** A principal as it crosses the channel */
export const toWire = (p: Principal): WirePrincipal => ({
	name: p.name,
	permissions: [...p.permissions],
	...(p.actor ? { actor: p.actor } : {}),
	...(p.context ? { context: p.context } : {}),
	...(p.view ? { view: p.view } : {}),
	...(p.via ? { via: p.via } : {}),
	...(p.key ? { key: p.key } : {}),
	...(p.access ? { access: p.access } : {}),
	...(p.approval ? { approval: p.approval } : {}),
	...(p.choice ? { choice: { ...p.choice } } : {}),
	...(p.roles ? { roles: [...p.roles] } : {}),
	...(p.grants ? { grants: p.grants.map(g => ({ ...g })) } : {})
})

/** A principal from the channel */
export const fromWire = (w: WirePrincipal): Principal => ({
	name: w.name,
	permissions: new Set(w.permissions),
	...(w.actor ? { actor: w.actor } : {}),
	...(w.context ? { context: w.context } : {}),
	...(w.view ? { view: w.view } : {}),
	...(w.via ? { via: w.via } : {}),
	...(w.key ? { key: w.key } : {}),
	...(w.access ? { access: w.access } : {}),
	...(w.approval ? { approval: w.approval } : {}),
	...(w.choice ? { choice: w.choice } : {}),
	...(w.roles ? { roles: w.roles } : {}),
	...(w.grants ? { grants: w.grants } : {})
})

/** edge → schema worker: one operation of DataGatewayPort ('gateway') or McpServerPort ('mcp') */
export interface ChannelRequest {
	type: 'request'
	id: number
	/** runtime: the worker itself (its metrics); commands: the commands of the workspace (admin) */
	target: 'gateway' | 'mcp' | 'runtime' | 'commands'
	op: string
	args: unknown[]
	principal?: WirePrincipal
	transport: string
	/** epoch ms after which the edge stopped waiting: the worker may skip it */
	deadline: number
	/** W3C Trace Context of the request in the edge (traceparent, tracestate): the spans of the worker are its children */
	trace?: Record<string, string>
	/** the transport sends the result as it comes: the edge may keep it in bytes (a SerializedJson, PERFORMANCE.md PF2) */
	serialized?: boolean
	/**
	 * a read in streaming (op stream, PF9): the worker answers its batches as chunks, one more each time the edge pulls,
	 * and at the end the response ({ rows })
	 */
	stream?: boolean
}

/** schema worker → edge: a batch of a stream (NDJSON bytes), sent when the edge pulled (the first one, at once) */
export interface ChannelChunk {
	type: 'chunk'
	id: number
	json: Uint8Array
	rows: number
}

/** edge → schema worker: the next batch of a stream (pull), or no more (cancel: who asked left) */
export interface ChannelControl {
	type: 'pull' | 'cancel'
	id: number
}

/**
 * An error as it crosses the channel, with what the transports map it by: status only when the error carries one,
 * the database code (23505, ER_DUP_ENTRY…) and what a script threw ({ status, message, code }).
 */
export interface WireError {
	name: string
	message: string
	status?: number
	code?: string
	value?: { status?: number, message?: string, code?: string }
	/** names of the query that don't exist, with the closest ones (λORM L41) */
	suggestions?: { name: string, didYouMean: string[] }[]
	/** what a client can use of it (toHttpError's details: λORM's view, role, entity, maxRows…), as the edge answers it */
	details?: unknown
}

/**
 * schema worker → edge. `json` is the result already serialized (JSON text as bytes, transferred without a copy
 * between threads); undefined results have neither json nor error.
 */
export interface ChannelResponse {
	type: 'response'
	id: number
	json?: Uint8Array
	/** the request asked for it (serialized) and `json` can be sent as is: the edge doesn't parse it */
	serialized?: boolean
	error?: WireError
}

/** schema worker → edge, unasked: a background execution ended (the edge forwards it to the connection that asked) */
/** A write of λORM after its commit, as it travels to the edge (docs/SUBSCRIPTIONS.md): never the data written */
export interface DataChangeSummary {
	entity: string
	action: string
	/** the primary keys of the rows, when they are known */
	keys?: Record<string, unknown>[]
	count?: number
}

export type ChannelEvent =
	| { type: 'event', event: 'queue', outcome: { queueId: string, ok: boolean, rows?: number, error?: string } }
	/** the writes of one commit of the schema (a DataChange of λORM each), for the subscriptions of the edge */
	| { type: 'event', event: 'data', changes: DataChangeSummary[] }

export type ChannelMessage = ChannelRequest | ChannelResponse | ChannelEvent | ChannelChunk | ChannelControl

/** Operations a schema worker answers: anything else is refused (the channel is not an eval) */
export const GATEWAY_OPERATIONS = [
	'version', 'health', 'ping', 'plan', 'metadata', 'model', 'parameters', 'constraints', 'execute', 'stream', 'executeScript',
	'executeQueued', 'queries', 'query', 'approval', 'scope', 'files', 'fileUpload', 'fileUrl', 'schema', 'schemaVersion', 'domain', 'sources', 'source', 'entities', 'entity', 'enums', 'enum',
	'mappings', 'mapping', 'entityMapping', 'stages', 'stage', 'views', 'typings', 'search', 'describe', 'stageExists', 'stageExport', 'stageImport'
] as const

/** Operations without a RequestContext (the first argument of the others) */
export const CONTEXT_FREE_OPERATIONS = ['version', 'health', 'ping']

/** info() is synchronous on the port: the worker sends it once, with `ready` */
export const MCP_OPERATIONS = ['listTools', 'callTool', 'listResources', 'listResourceTemplates', 'readResource'] as const

/**
 * The commands of a workspace that run in its schema worker, with its λORM and its connections
 * (docs/DATA_GATEWAY_ADMIN_PLAN.md §4): the ones that read (fetch, export) and the ones that change the databases, each
 * with the sentences it would run first (push, drop).
 */
export const COMMAND_OPERATIONS = [
	'stages', 'fetch', 'pushSentences', 'push', 'dropSentences', 'drop', 'export', 'import', 'sourceStructure', 'pullSchema', 'pull', 'introspectSchema',
	'migrations', 'migrateSentences', 'migrate', 'seedFiles', 'seed',
	// the tests of the functions of the projects (λORM's orm.executeTests)
	'test',
	'outboxList', 'outboxRetry',
	// the tests of the functions of the projects (λORM ≥ 6, orm.executeTests)
	'functionTests',
	// the writes that wait for a person (docs/MUTATION_APPROVAL.md §4): authorized by approve in the worker
	'approvalsList', 'approve', 'reject'
] as const
export type CommandOperation = typeof COMMAND_OPERATIONS[number]
