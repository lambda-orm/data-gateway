import { TransportName } from '../../../domain/config/dataGatewayConfig'
import { SchemaState } from '../../../domain/runtime/policies'
import { WorkspaceChange } from '../../../domain/runtime/workspaces'
import { AuthenticatorPort, QueueOutcome } from '../output/supportPorts'
import { DataGatewayPort, RequestContext } from './dataGatewayPort'
import { CommandOperation, DataChangeSummary } from '../../../domain/runtime/channelProtocol'
import { McpServerPort } from './mcpServerPort'

/** One schema as a transport sees it: its route, its ports and who may call it there */
export interface ServedSchema {
	path: string
	/** The folder of its workspace (the administration reads and writes its files) */
	workspace?: string
	/** The commands of its workspace, run by its worker (admin); timeoutMs replaces server.timeout (they take long) */
	commands?: (ctx: RequestContext, op: CommandOperation, args: unknown[], timeoutMs?: number) => Promise<unknown>
	gateway: DataGatewayPort
	mcp: McpServerPort
	/** Whether this transport exposes it (schemas[].transports) */
	exposedOn (transport: TransportName): boolean
	/** Its effective authentication on a transport: schema → transport → global */
	authenticator (transport: TransportName): AuthenticatorPort
	/** What a client (the UI) should offer: scripts.enabled of the schema */
	features: { scripts: boolean }
	/** The ends of its background executions (executeQueued) */
	onQueueOutcome (listener: (outcome: QueueOutcome) => void): () => void
	/** Its writes through λORM, a commit at a time (docs/SUBSCRIPTIONS.md) */
	onDataChange (listener: (changes: DataChangeSummary[]) => void): () => void
}

export interface GatewayHealth {
	/** OK when every schema is ready; DEGRADED otherwise (the gateway itself is up) */
	message: 'OK' | 'DEGRADED'
	time: string
	uptime: number
	schemas: SchemaState[]
}

/**
 * The schemas a transport serves and the state of each one. The set changes when a workspace appears or goes
 * (orm.watch): a transport reads schemas() again on onSchemasChange.
 */
export interface SchemaDirectoryPort {
	schemas (): ServedSchema[]
	states (): SchemaState[]
	health (): Promise<GatewayHealth>
	version (): { version: string }
	/** A schema changed its state (WebSocket: schema.statusChanged) */
	onStateChange (listener: (state: SchemaState) => void): () => void
	/** A schema was added or removed: schemas() answers another set */
	onSchemasChange (listener: () => void): () => void
	/** Something changed in a workspace (WebSocket: workspace.changed) */
	onWorkspaceChange (listener: (change: WorkspaceChange) => void): () => void
	/**
	 * A version of a schema is served from now on (its worker connected: at start and on each reload that started).
	 * Absent where the schemas never reload (inline): the ones ready at start are all there is
	 */
	onServed? (listener: (path: string) => void): () => void
	/** announces a change of a workspace (the administration, with who and what) */
	workspaceChanged? (change: WorkspaceChange): void
}
