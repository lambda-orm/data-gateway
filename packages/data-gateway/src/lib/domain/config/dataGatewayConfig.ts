import { ObservabilityConfig } from '@lambdaorm/base'
import { Permission } from '../auth/permission'

/**
 * What the gateway adds to a role of λORM of a schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.2), by its name in λORM
 * (crm.company, or a view: crm, for each role of it without an entry of its own): where it works (its stages, the
 * first the one of who doesn't choose; '*' every stage of the schema) and the actions of the schema (script, queue, ddl,
 * approve, domain.write…). What it reads and writes is of the role of λORM (infrastructure.views[].roles). A user has it
 * as <schema>.<view>.<role>.
 */
export interface RoleConfig {
	/** none: the stage of the schema */
	stages?: string[]
	actions: Permission[]
	/** the most rows (options.maxRows) a request of it may ask for */
	maxRows?: number
	approval?: 'writes'
}

/** A role of the administration: the actions of the gateway (roles, observability, persist, schema.admin, session.admin) */
export interface AdminRoleConfig {
	actions: Permission[]
}

/**
 * A key of the context of λORM the client chooses in each request (options.context, docs/DATA_GATEWAY_AUTHORIZATION.md
 * §3.6): the query that says whether its value is of who calls (value, and the context of its identity), run as
 * default.owner; ttl, the seconds its answer is kept (0, not kept)
 */
export interface ContextKeyConfig {
	query: string
	ttl: number
}

/** What the gateway adds to the roles of λORM of a schema, and the keys of the context its clients choose (orm.schemas[].authorization) */
export interface SchemaAuthorizationConfig {
	roles: Record<string, RoleConfig>
	context: Record<string, ContextKeyConfig>
}

/** An API key of a user: its name (what the audit says) and its value (or, kept in the state, its hash) */
export interface UserKeyConfig {
	name: string
	value?: string
	/** sha256 of the value, base64url (the keys kept in the state) */
	hash?: string
}

/**
 * A user (docs/DATA_GATEWAY_AUTHORIZATION.md §3.4): its roles (one by schema, a role of λORM: <schema>.<view>.<role>; and
 * those of the administration), its context, and its secrets: a password and its API keys.
 */
export interface UserConfig {
	roles: string[]
	/** the context of λORM of its requests (variable → value): what the row filters of the views read */
	context?: Record<string, string | number | boolean>
	/** the password as it is (from a variable), or its hash (scrypt$…) */
	password?: string
	keys?: UserKeyConfig[]
}

/** authorization (docs/DATA_GATEWAY_AUTHORIZATION.md): the roles of the administration and the users */
export interface AuthorizationConfig {
	roles: Record<string, AdminRoleConfig>
	users: Record<string, UserConfig>
}

/** The dialects the state of the gateway may live in (docs/GATEWAY_STATE.md §2) */
export const STATE_DIALECTS = ['SQLite', 'PostgreSQL', 'MySQL', 'MariaDB', 'SqlServer', 'Oracle'] as const
export type StateDialect = typeof STATE_DIALECTS[number]

/** state (docs/GATEWAY_STATE.md): where the gateway keeps what is its own (sessions, approvals, roles) */
export interface StateConfig {
	source?: {
		dialect: StateDialect
		/** SQLite: the file (or { file }); the others, the connection of λORM (a URL or its object) */
		connection: unknown
	}
	/** without a Valkey, how often a replica looks whether the state changed */
	refreshMs: number
	/** without the source the gateway doesn't start (else it starts with the YAML alone) */
	required: boolean
	/** the tables and columns of the system schema in a database through λORM, by entity (else dg_ and its names) */
	mapping?: StateMapping
	/** state.source and mapping come from the administration (.data-gateway/persist.yaml), not from the YAML */
	persisted?: boolean
	/** with persisted: the state of the YAML (to go back to it) */
	yaml?: Omit<StateConfig, 'yaml'>
}

/** By entity of the system schema: its table and, by property, its column (docs/GATEWAY_STATE.md §3) */
export type StateMapping = Record<string, { table?: string, columns?: Record<string, string> }>

export type AuthenticationType = 'bearer' | 'apikey' | 'basic'

/** adapter: jwt — the tokens of an identity provider (docs/JWT.md) */
export interface JwtConfig {
	/** iss of the tokens; with it the jwksUri is discovered (OIDC) when not given */
	issuer: string
	/** aud: the token must have one of them; none, not checked */
	audience: string[]
	jwksUri?: string
	/** a shared secret (HS256): for development and tests, from a variable */
	secret?: string
	algorithms: string[]
	clockToleranceSec: number
	principal: {
		/** the claim of the user (a path with dots); default sub */
		name: string
		/** the claim of the roles (<schema>.<view>.<role>, one by schema, and those of authorization.roles): a list, or a text separated by spaces (as scope) */
		roles: string
	}
	/** variable of the context of λORM → the claim it takes (a path with dots) */
	context: Record<string, string>
}

export interface AuthenticationConfig {
	/** methods: several, in order; the first that recognizes the credential decides */
	adapter: 'none' | 'local' | 'jwt' | 'methods'
	type?: AuthenticationType
	/** Header of an API key (lower case); default x-api-key */
	header?: string
	jwt?: JwtConfig
	methods?: AuthenticationConfig[]
}

export type RuntimeMode = 'thread' | 'process'

/** What a schema may override (docs/DATA_GATEWAY.md §2.2): schema → transport → global, the most specific replaces */
export interface SchemaOverrides {
	/** Transports that expose it (default: all exposed) */
	transports?: TransportName[]
	authentication?: AuthenticationConfig
	/** the role of λORM (view.role) of a caller without roles (adapter none); none, default (the domain) */
	view?: string
	/** the stage of λORM of a caller without one; none, the first of the schema */
	stage?: string
	/** what the gateway adds to its roles of λORM, and the keys of the context its clients choose (docs/DATA_GATEWAY_AUTHORIZATION.md §3) */
	authorization?: SchemaAuthorizationConfig
	/** Variables its worker receives on top of its .env and the base variables */
	env?: Record<string, string>
	scripts?: Partial<ScriptsConfig>
	mcp?: { maxRows?: number, tools?: { include: string[], exclude: string[] }, freeQueries?: boolean, approval?: ApprovalMode, approvalExpiresMs?: number }
	/** its outbox dispatcher: replaces the global one */
	outbox?: OutboxConfig
	files?: FilesConfig
	/** its cache: replaces the global one */
	cache?: CacheConfig
	/** the limits of its named queries, by name */
	queries?: Record<string, NamedQueryLimitsConfig>
	server?: { timeout?: number, maxConcurrent?: number, maxStreams?: number, maxResponseBytes?: number }
	runtime?: { mode?: RuntimeMode, maxMemoryMb?: number, checkConnections?: boolean, workers?: number }
}

export interface SchemaConfig extends SchemaOverrides {
	/** Route of the schema ('' = served at the root) */
	path: string
	/** Folder with lambdaORM.yaml (or the file itself); without it the entry adjusts a discovered schema */
	workspace?: string
}

export interface RuntimeConfig {
	/** shared: every transport in one edge worker */
	transports: 'shared'
	schemas: RuntimeMode
	maxMemoryMb: number
	/**
	 * Workers of each schema (PERFORMANCE.md PF3): a heavy request doesn't stop the others and a schema uses more than
	 * one core. The memory (maxMemoryMb) and the pools of the sources are per worker. 1 = one worker, as always.
	 */
	workers: number
	/** Open a connection of each source when a schema starts: a database down leaves it in error (and retried) */
	checkConnections: boolean
	/** UV_THREADPOOL_SIZE; undefined = auto */
	threadpoolSize?: number
	heartbeat: { intervalMs: number, timeoutMs: number }
	restart: { initialDelayMs: number, maxDelayMs: number }
	env: { isolate: boolean, passthrough: string[] }
}

/**
 * orm.watch: the workspaces are watched while the gateway runs: a folder with a lambdaORM.yaml that appears is a new
 * schema, one that goes is removed, a lambdaORM.yaml or .env that changes reloads its schema (docs/DATA_GATEWAY_ADMIN_PLAN.md
 * §2.1). The file events are the fast path; a scan every intervalMs catches what they miss (some mounted volumes).
 */
export interface WatchConfig {
	enabled: boolean
	/** the scan of the workspaces, in ms (0: only the file events) */
	intervalMs: number
	/** how long the changes are gathered before they are applied (an editor writes a file in several steps) */
	debounceMs: number
}

export interface OrmConfig {
	workspacePath?: string
	schemas: SchemaConfig[]
	watch: WatchConfig
}

export interface ServerConfig {
	timeout: number
	requestBodySize: string
	/** Operations in flight per schema; over it 429. 0 = no limit */
	maxConcurrent: number
	/**
	 * Reads in streaming at once per λORM of a schema (each worker); over it 429. Each one holds a connection of the pool
	 * while it lasts (its cursor, and more for its includes): below the pool's max, the ones over it are refused at once
	 * instead of waiting for a connection and failing at its connect timeout. 0 = no limit
	 */
	maxStreams: number
	/** Bytes of a serialized result; over it 413. 0 = no limit */
	maxResponseBytes: number
	/** The answers of http and management, compressed (br or gzip, as the client accepts) from `threshold` bytes */
	compression: CompressionConfig
	/** ms an idle connection of a client stays open (longer than the balancer's) */
	keepAliveTimeout: number
	/** ms the headers of a request may take; more than keepAliveTimeout */
	headersTimeout: number
}

export interface CompressionConfig {
	enabled: boolean
	threshold: number
}

export interface ScriptsConfig {
	enabled: boolean
	maxLength: number
	timeoutMs: number
	maxIterations: number
}

export interface RateLimitConfig {
	windowMs: number
	/** 0 = no rate limit */
	max: number
}

export interface LoggerConfig {
	adapter: 'console' | 'winston'
	level: 'error' | 'warn' | 'info' | 'debug'
}

export interface MetricsConfig {
	enabled: boolean
}

export interface AuditConfig {
	enabled: boolean
	includeData: boolean
}

export interface TransportConfig {
	port: number
	host: string
	basePath: string
	/** Replaces the global authentication for this transport */
	authentication?: AuthenticationConfig
}

export interface HttpTransportConfig extends TransportConfig {
	swagger: { enabled: boolean }
	/** addresses or CIDR networks whose X-Forwarded-For is read (a balancer, an ingress): the rate limit by the client */
	trustedProxies: string[]
}

export interface McpHttpTransportConfig extends TransportConfig {
	/** HTTP+SSE (deprecated by the specification) besides Streamable HTTP */
	legacySse: boolean
	/** Streamable HTTP with sessions; false = every POST stands alone (any replica answers it) */
	stateful: boolean
	/** Open SSE streams / stateful sessions */
	maxConnections: number
	/** addresses or CIDR networks whose X-Forwarded-For is read: the rate limit by the client */
	trustedProxies: string[]
}

export interface McpWebSocketTransportConfig extends TransportConfig {
	maxConnections: number
	asyncapi: { enabled: boolean }
}

export interface WebSocketTransportConfig extends TransportConfig {
	maxConnections: number
	asyncapi: { enabled: boolean }
}

export interface TransportsConfig {
	http?: HttpTransportConfig
	mcpHttp?: McpHttpTransportConfig
	mcpWebSocket?: McpWebSocketTransportConfig
	webSocket?: WebSocketTransportConfig
	/**
	 * The API of the data-gateway-ide (the routes of http for every schema, plus the administration at /admin), on its
	 * own port so a deployment can leave it out (docs/DATA_GATEWAY.md §12)
	 */
	management?: ManagementTransportConfig
}

/** The sessions of management (docs/DATA_GATEWAY_SESSIONS_PLAN.md §5) */
export interface SessionsConfig {
	idleTimeoutMs: number
	maxLifetimeMs: number
	/** 0 = no limit */
	maxPerCredential: number
	/** auto: the SQLite of <orm.workspacePath>/.data-gateway (memory without it); memory: this replica only */
	store: 'auto' | 'memory'
}

export interface ManagementTransportConfig extends TransportConfig {
	sessions: SessionsConfig
	/** addresses or CIDR networks whose X-Forwarded-For is read (the backend of the IDE) */
	trustedProxies: string[]
}

/** none: writes run at once; writes: they wait for a person to approve them (docs/MUTATION_APPROVAL.md) */
export type ApprovalMode = 'none' | 'writes'

export interface McpConfig {
	/** Name the MCP server gives in initialize */
	name: string
	tools: { include: string[], exclude: string[] }
	/** Page size of tools/list and resources/list */
	pageSize: number
	/** Rows of orm_execute / orm_execute_script; 0 = no limit */
	maxRows: number
	/**
	 * false: an agent has only the queries of the projects (query_[<namespace>__]<query>) and the tools of the schema, without
	 * orm_execute, orm_execute_script, orm_execute_queued nor orm_plan (docs/NAMED_QUERIES.md §3)
	 */
	freeQueries: boolean
	/** writes: every write by MCP waits for a person to approve it (docs/MUTATION_APPROVAL.md) */
	approval: ApprovalMode
	/** how long a write waits before it expires */
	approvalExpiresMs: number
}

/** The cache of the results of the reads (docs/RESULT_CACHE.md) */
export interface CacheConfig {
	enabled: boolean
	ttlMs: number
	maxEntries: number
	/** a result larger than this (its JSON) is not kept */
	maxBytes: number
	entities: Record<string, { enabled?: boolean, ttlMs?: number }>
}

/** Where the events of the outbox go (docs/OUTBOX_DISPATCHER.md §2); entities: only theirs */
export type OutboxDestinationConfig =
	| { type: 'webhook', url: string, secret?: string, timeoutMs: number, entities?: string[] }
	| { type: 'kafka', topic: string, entities?: string[] }

/** The dispatcher of the outbox of a schema (docs/OUTBOX_DISPATCHER.md) */
export interface OutboxConfig {
	/** this replica dispatches (one per outbox: λORM doesn't lock its rows); DATA_GATEWAY_OUTBOX_DISPATCH=false turns it off */
	dispatch: boolean
	intervalMs: number
	batch: number
	destinations: OutboxDestinationConfig[]
}

/** Where the files of a property live (docs/FILES_AND_PANELS.md §1): an S3 or an Azure Blob, and what it takes */
export type FileStorageConfig = ({
	type: 's3'
	bucket: string
	region: string
	/** another S3 (MinIO, R2, versitygw…): its URL, the bucket in the path */
	endpoint?: string
	accessKeyId: string
	secretAccessKey: string
} | {
	type: 'azureBlob'
	account: string
	container: string
	accountKey: string
	/** another Blob service (Azurite) */
	endpoint?: string
}) & {
	/** the keys it creates go under this */
	prefix: string
	maxBytes: number
	/** the types it takes (image/png); none, any */
	types?: string[]
	/** the life of a URL it signs */
	expiresMs: number
}

/** The storages, and the properties whose value is the key of an object of one (Entity.property: storage) */
export interface FilesConfig {
	storages: Record<string, FileStorageConfig>
	properties: Record<string, string>
}

/** A Valkey (or Redis) shared by the replicas (docs/REPLICAS.md): the changes of the data and the lock of the outbox */
export interface ValkeyConfig {
	/** valkey://, valkeys:// (TLS), redis:// or rediss:// */
	url: string
	/** what its channels and keys start with: to share a Valkey with other things */
	prefix: string
}

/** The replicas of a gateway together (docs/REPLICAS.md) */
export interface ClusterConfig {
	valkey?: ValkeyConfig
}

/** The limits of a query of the projects, by its full name [<namespace>.]<query> (docs/NAMED_QUERIES.md §4) */
export interface NamedQueryLimitsConfig {
	maxRows?: number
	timeoutMs?: number
}

export type TransportName = keyof TransportsConfig

/**
 * admin: the administration of the workspaces from the gateway (docs/DATA_GATEWAY_ADMIN_PLAN.md): create, edit and
 * remove schemas, what is saved in them. Off by default; on, it is still only for credentials with its permissions.
 */
export interface AdminConfig {
	/** transports.management is exposed (since 4.0.0 there is no admin.enabled: the transport decides) */
	enabled: boolean
	/** with authentication none, anyone may administer (local development only) */
	allowAnonymous: boolean
	/** the largest file that can be written (a lambdaORM.yaml, a saved query) */
	maxFileBytes: number
	/** how long a command may take (push, export of a whole stage) */
	commandTimeoutMs: number
	/**
	 * the model.ts of each workspace (src/node/domain, as `lambdaorm build`) in step with its domain, written by the
	 * gateway when a version of the schema starts: update (default) rewrites the one there, create also writes it when it
	 * isn't there, off never
	 */
	model: 'off' | 'update' | 'create'
}

/**
 * Where a person sees the traces of this gateway (docs/OBSERVABILITY.md §explore): its Grafana and the datasource of
 * Tempo there. Of the installation, not of each IDE: the IDE shows a link to the traces of an entity when it is given.
 */
export interface ExploreConfig {
	/** the URL of Grafana, as the person opens it (http or https) */
	grafana: string
	/** the uid of the datasource of Tempo in that Grafana (tempo when it isn't given) */
	tempo: string
	/** the uid of the datasource of Prometheus, where the metrics are (prometheus when it isn't given) */
	prometheus: string
	/** the uid of the datasource of Loki, where the logs are (loki when it isn't given) */
	loki: string
	/** the organization of Grafana (1 when it isn't given) */
	orgId: number
}

export interface DataGatewayConfig {
	orm: OrmConfig
	admin: AdminConfig
	server: ServerConfig
	logger: LoggerConfig
	metrics: MetricsConfig
	/**
	 * The OpenTelemetry of the gateway (docs/OBSERVABILITY.md): the same shape as infrastructure.observability of a
	 * lambdaORM.yaml; the OTEL_* variables override it. Its SDK is the one of λORM too.
	 */
	observability?: ObservabilityConfig
	/** where the traces of this gateway are seen (observability.explore): told to the IDE at GET /observability of management */
	explore?: ExploreConfig
	audit: AuditConfig
	authentication: AuthenticationConfig
	rateLimit: RateLimitConfig
	scripts: ScriptsConfig
	mcp: McpConfig
	cache: CacheConfig
	outbox: OutboxConfig
	/** the files of some properties in S3 or Azure Blob (docs/FILES_AND_PANELS.md) */
	files: FilesConfig
	/** the replicas together, by a Valkey (docs/REPLICAS.md) */
	cluster: ClusterConfig
	/** the permissions, the roles and the users (docs/DATA_GATEWAY_AUTHORIZATION.md) */
	authorization: AuthorizationConfig
	/** where the gateway keeps its own state (docs/GATEWAY_STATE.md) */
	state: StateConfig
	runtime: RuntimeConfig
	/** Only the transports with a port (docs/DATA_GATEWAY.md §2.1) */
	transports: TransportsConfig
}

/** The result of reading a configuration: the config, or the problems that stop the process, plus warnings. */
export interface ConfigReading {
	config?: DataGatewayConfig
	issues: string[]
	warnings: string[]
	/** Informative notes (transports not exposed, …) */
	notes: string[]
}
