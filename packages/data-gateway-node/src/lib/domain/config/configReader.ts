import { ObservabilityConfig } from '@lambdaorm/base'
import { readExplore, readObservabilitySdk } from './observabilitySettings'
import { crossCheck, readAuthorization, readSchemaAuthorization } from '../auth/authorizationConfig'
import {
	AuthenticationConfig, AuthenticationType, AuthorizationConfig, StateConfig, StateDialect, STATE_DIALECTS, ConfigReading, DataGatewayConfig, ExploreConfig, JwtConfig, CacheConfig, ClusterConfig, FilesConfig, FileStorageConfig, OutboxConfig, OutboxDestinationConfig, LoggerConfig, McpConfig,
	OrmConfig, RuntimeConfig, RuntimeMode, SchemaConfig, SessionsConfig, TransportConfig, TransportName, TransportsConfig, WatchConfig
} from './dataGatewayConfig'
import { parseDuration } from './durations'
import { normalizeSchemaPath, schemaPathIssues } from '../runtime/schemaPath'
import { parseSize } from './sizes'

/** Transports of the design that this version does not serve yet (docs/DATA_GATEWAY_PLAN.md). */
const LATER_TRANSPORTS: string[] = []
const TRANSPORTS = ['http', 'mcpHttp', 'mcpWebSocket', 'webSocket', 'management']
const KNOWN_SECTIONS = ['orm', 'admin', 'server', 'logger', 'metrics', 'observability', 'audit', 'authentication', 'rateLimit', 'scripts', 'mcp', 'runtime', 'transports', 'cache', 'outbox', 'cluster', 'files', 'authorization', 'state']
const SCHEMA_KEYS = ['path', 'workspace', 'transports', 'authentication', 'authorization', 'env', 'scripts', 'mcp', 'server', 'runtime', 'view', 'stage', 'roles', 'queries', 'cache', 'outbox', 'files']
/** The tools of docs/DATA_GATEWAY.md §5.1: mcp.tools.include / exclude must name them */
export const TOOL_NAMES = [
	'orm_execute', 'orm_execute_script', 'orm_execute_queued', 'approval_status', 'orm_plan', 'orm_metadata', 'orm_model', 'orm_parameters',
	'orm_constraints', 'schema_get', 'schema_version', 'schema_domain', 'schema_entities', 'schema_search', 'schema_describe', 'schema_enums', 'schema_sources',
	'schema_mappings', 'schema_views', 'schema_stages', 'stage_exists', 'stage_export', 'stage_import', 'gateway_version',
	'gateway_health', 'admin_schema_get', 'admin_schema_validate', 'admin_stage_fetch'
]

type Raw = Record<string, any>

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Turns the configuration file (already parsed, with its environment variables resolved: an undefined variable is
 * undefined) into a DataGatewayConfig with defaults, or the list of problems. Values that come from environment
 * variables are strings: numbers and booleans are accepted as strings too.
 */
export class ConfigReader {
	private issues: string[] = []
	private warnings: string[] = []
	private notes: string[] = []

	public read (raw: unknown): ConfigReading {
		this.issues = []
		this.warnings = []
		this.notes = []
		if (!isObject(raw)) {
			return { issues: ['the configuration must be a YAML object'], warnings: [], notes: [] }
		}
		for (const key of Object.keys(raw)) {
			if (!KNOWN_SECTIONS.includes(key)) this.warnings.push(`unknown section "${key}" ignored`)
		}
		const authentication = this.authentication(raw.authentication, 'authentication') ?? { adapter: 'none' }
		const config: DataGatewayConfig = {
			orm: this.orm(raw.orm),
			admin: {
				enabled: false,
				allowAnonymous: this.bool(raw.admin?.allowAnonymous, false, 'admin.allowAnonymous'),
				maxFileBytes: this.size(raw.admin?.maxFileBytes, 2 * 1024 ** 2, 'admin.maxFileBytes'),
				commandTimeoutMs: this.int(raw.admin?.commandTimeoutMs, 600000, 'admin.commandTimeoutMs', 1000),
				model: this.modelMode(raw.admin?.model)
			},
			server: {
				timeout: this.int(raw.server?.timeout, 120000, 'server.timeout', 1),
				requestBodySize: this.str(raw.server?.requestBodySize, '14MB'),
				maxConcurrent: this.int(raw.server?.maxConcurrent, 64, 'server.maxConcurrent', 0),
				maxStreams: this.int(raw.server?.maxStreams, 0, 'server.maxStreams', 0),
				maxResponseBytes: this.size(raw.server?.maxResponseBytes, 256 * 1024 ** 2, 'server.maxResponseBytes'),
				compression: {
					enabled: this.bool(raw.server?.compression?.enabled, true, 'server.compression.enabled'),
					threshold: this.size(raw.server?.compression?.threshold, 8 * 1024, 'server.compression.threshold')
				},
				keepAliveTimeout: this.int(raw.server?.keepAliveTimeout, 65000, 'server.keepAliveTimeout', 1000),
				headersTimeout: 0
			},
			logger: this.logger(raw.logger),
			metrics: { enabled: this.bool(raw.metrics?.enabled, true, 'metrics.enabled') },
			observability: this.observability(raw.observability),
			explore: this.explore(isObject(raw.observability) ? raw.observability.explore : undefined),
			audit: {
				enabled: this.bool(raw.audit?.enabled, true, 'audit.enabled'),
				includeData: this.bool(raw.audit?.includeData, false, 'audit.includeData')
			},
			authentication,
			rateLimit: {
				windowMs: this.int(raw.rateLimit?.windowMs, 30000, 'rateLimit.windowMs', 1),
				max: this.int(raw.rateLimit?.max, 600, 'rateLimit.max', 0)
			},
			scripts: {
				enabled: this.bool(raw.scripts?.enabled, false, 'scripts.enabled'),
				maxLength: this.int(raw.scripts?.maxLength, 20000, 'scripts.maxLength', 1),
				timeoutMs: this.int(raw.scripts?.timeoutMs, 30000, 'scripts.timeoutMs', 1),
				maxIterations: this.int(raw.scripts?.maxIterations, 100000, 'scripts.maxIterations', 1)
			},
			mcp: this.mcp(raw.mcp),
			cache: this.cache(raw.cache, 'cache'),
			outbox: this.outbox(raw.outbox, 'outbox'),
			cluster: this.cluster(raw.cluster),
			files: this.files(raw.files, 'files'),
			authorization: this.authorization(raw.authorization),
			state: this.state(raw.state),
			runtime: this.runtime(raw.runtime),
			transports: this.transports(raw.transports)
		}
		for (const schema of config.orm.schemas) {
			for (const transport of schema.transports ?? []) {
				if (!TRANSPORTS.includes(transport)) this.issues.push(`orm.schemas "${schema.path}": unknown transport "${transport}"`)
			}
		}
		this.rolesTogether(config)
		// several replicas on one SQLite lose data (docs/GATEWAY_STATE.md §2)
		if (config.cluster.valkey && (config.state.source?.dialect ?? 'SQLite') === 'SQLite' && config.orm.workspacePath) {
			this.issues.push('cluster.valkey (several replicas) with the state of the gateway in SQLite: give state.source another database (PostgreSQL)')
		}
		// since 4.0.0 the administration is on when its transport is exposed
		// the headers of a request may take a little more than an idle connection lives (Node's own rule)
		config.server.headersTimeout = this.int(raw.server?.headersTimeout, config.server.keepAliveTimeout + 1000, 'server.headersTimeout', 1000)
		if (config.server.headersTimeout <= config.server.keepAliveTimeout) {
			this.issues.push(`server.headersTimeout (${config.server.headersTimeout}) must be more than server.keepAliveTimeout (${config.server.keepAliveTimeout})`)
		}
		config.admin.enabled = config.transports.management !== undefined
		if (raw.admin?.enabled !== undefined) {
			this.warnings.push('admin.enabled was removed in 4.0.0: ignored; the administration is on when transports.management has a port')
		}
		if (config.admin.enabled && !config.orm.workspacePath) this.notes.push('transports.management without orm.workspacePath: the workspaces can be edited, but none can be created')
		if (config.admin.enabled && config.authentication.adapter === 'none' && !config.admin.allowAnonymous) {
			this.warnings.push('transports.management with authentication none: nobody can administer (admin.allowAnonymous: true, only for local development)')
		}
		const reading: ConfigReading = { issues: this.issues, warnings: this.warnings, notes: this.notes }
		if (this.issues.length === 0) reading.config = config
		return reading
	}

	// ─── sections ────────────────────────────────────────────────────────────

	private orm (raw: unknown): OrmConfig {
		if (raw !== undefined && !isObject(raw)) {
			this.issues.push('orm must be an object')
			return { schemas: [], watch: { enabled: false, intervalMs: 0, debounceMs: 0 } }
		}
		const workspacePath = raw?.workspacePath !== undefined ? this.str(raw.workspacePath, '') || undefined : undefined
		const schemas: SchemaConfig[] = []
		if (raw?.schemas !== undefined) {
			if (!Array.isArray(raw.schemas)) {
				this.issues.push('orm.schemas must be a list')
			} else {
				raw.schemas.forEach((entry: unknown, i: number) => {
					const schema = this.schema(entry, `orm.schemas[${i}]`)
					if (schema) schemas.push(schema)
				})
			}
		}
		if (!workspacePath && !schemas.some(s => s.workspace !== undefined)) {
			this.issues.push('orm.workspacePath (or an orm.schemas entry with workspace) is required')
		}
		return { workspacePath, schemas, watch: this.watch(raw?.watch) }
	}

	/** orm.watch: true / false, or { enabled, intervalMs, debounceMs } */
	private watch (raw: unknown): WatchConfig {
		const object = isObject(raw) ? raw : { enabled: raw }
		return {
			enabled: this.bool(object.enabled, true, 'orm.watch.enabled'),
			intervalMs: this.int(object.intervalMs, 5000, 'orm.watch.intervalMs', 0),
			debounceMs: this.int(object.debounceMs, 300, 'orm.watch.debounceMs', 0)
		}
	}

	/** An entry of orm.schemas: with workspace it defines a schema, without it adjusts a discovered one */
	private schema (entry: unknown, at: string): SchemaConfig | undefined {
		if (!isObject(entry) || entry.path === undefined || entry.path === null) {
			this.issues.push(`${at}: path is required`)
			return undefined
		}
		const path = normalizeSchemaPath(String(entry.path))
		const key = `orm.schemas "${path || '/'}"`
		for (const name of Object.keys(entry)) {
			if (!SCHEMA_KEYS.includes(name)) this.warnings.push(`${key}: unknown key "${name}" ignored`)
		}
		this.issues.push(...schemaPathIssues(path))
		const schema: SchemaConfig = { path }
		if (entry.workspace !== undefined && entry.workspace !== null && entry.workspace !== '') schema.workspace = String(entry.workspace)
		if (entry.transports !== undefined) {
			if (!Array.isArray(entry.transports)) this.issues.push(`${key}.transports must be a list`)
			else schema.transports = entry.transports.map(String) as TransportName[]
		}
		const authentication = this.authentication(entry.authentication, `${key}.authentication`)
		if (authentication) schema.authentication = authentication
		if (entry.view !== undefined) {
			const view = this.viewName(entry.view, `${key}.view`)
			if (view) schema.view = view
		}
		if (entry.stage !== undefined) {
			if (typeof entry.stage !== 'string' || !entry.stage) this.issues.push(`${key}.stage must be the name of a stage of the schema`)
			else schema.stage = entry.stage
		}
		const authorization = readSchemaAuthorization(entry.authorization, `${key}.authorization`, this.issues)
		if (authorization) schema.authorization = authorization
		if (entry.roles !== undefined) this.issues.push(`${key}.roles: the roles of a schema go in ${key}.authorization.roles`)
		if (entry.cache !== undefined) schema.cache = this.cache(entry.cache, `${key}.cache`)
		if (entry.outbox !== undefined) schema.outbox = this.outbox(entry.outbox, `${key}.outbox`)
		if (entry.files !== undefined) schema.files = this.files(entry.files, `${key}.files`)
		if (entry.queries !== undefined) {
			if (!isObject(entry.queries)) this.issues.push(`${key}.queries must be an object (the name of a query: its limits)`)
			else {
				schema.queries = {}
				for (const [name, limits] of Object.entries(entry.queries)) {
					const at = `${key}.queries.${name}`
					if (!isObject(limits)) { this.issues.push(`${at} must be { maxRows, timeout }`); continue }
					schema.queries[name] = {
						...(limits.maxRows !== undefined ? { maxRows: this.int(limits.maxRows, 0, `${at}.maxRows`, 1) } : {}),
						...(limits.timeout !== undefined ? { timeoutMs: this.duration(limits.timeout, 0, `${at}.timeout`) } : {})
					}
				}
			}
		}
		if (entry.env !== undefined) {
			if (!isObject(entry.env)) {
				this.issues.push(`${key}.env must be an object`)
			} else {
				// a variable of the gateway that is not defined leaves the key out: the schema fails alone when it connects
				schema.env = Object.fromEntries(Object.entries(entry.env).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]))
			}
		}
		if (isObject(entry.scripts)) {
			const scripts: SchemaConfig['scripts'] = {}
			if (entry.scripts.enabled !== undefined) scripts.enabled = this.bool(entry.scripts.enabled, false, `${key}.scripts.enabled`)
			if (entry.scripts.maxLength !== undefined) scripts.maxLength = this.int(entry.scripts.maxLength, 20000, `${key}.scripts.maxLength`, 1)
			if (entry.scripts.timeoutMs !== undefined) scripts.timeoutMs = this.int(entry.scripts.timeoutMs, 30000, `${key}.scripts.timeoutMs`, 1)
			if (entry.scripts.maxIterations !== undefined) scripts.maxIterations = this.int(entry.scripts.maxIterations, 100000, `${key}.scripts.maxIterations`, 1)
			schema.scripts = scripts
		}
		if (isObject(entry.mcp)) {
			schema.mcp = {}
			if (entry.mcp.maxRows !== undefined) schema.mcp.maxRows = this.int(entry.mcp.maxRows, 500, `${key}.mcp.maxRows`, 0)
			if (entry.mcp.freeQueries !== undefined) schema.mcp.freeQueries = this.bool(entry.mcp.freeQueries, true, `${key}.mcp.freeQueries`)
			const approval = this.approvalMode(entry.mcp.approval, `${key}.mcp.approval`)
			if (approval) schema.mcp.approval = approval
			if (entry.mcp.approvalExpires !== undefined) schema.mcp.approvalExpiresMs = this.duration(entry.mcp.approvalExpires, 3600000, `${key}.mcp.approvalExpires`)
			if (entry.mcp.tools !== undefined) {
				schema.mcp.tools = {
					include: this.toolNames(entry.mcp.tools?.include, `${key}.mcp.tools.include`),
					exclude: this.toolNames(entry.mcp.tools?.exclude, `${key}.mcp.tools.exclude`)
				}
			}
		}
		if (isObject(entry.server)) {
			schema.server = {}
			if (entry.server.timeout !== undefined) schema.server.timeout = this.int(entry.server.timeout, 120000, `${key}.server.timeout`, 1)
			if (entry.server.maxConcurrent !== undefined) schema.server.maxConcurrent = this.int(entry.server.maxConcurrent, 64, `${key}.server.maxConcurrent`, 0)
			if (entry.server.maxStreams !== undefined) schema.server.maxStreams = this.int(entry.server.maxStreams, 0, `${key}.server.maxStreams`, 0)
			if (entry.server.maxResponseBytes !== undefined) schema.server.maxResponseBytes = this.size(entry.server.maxResponseBytes, 0, `${key}.server.maxResponseBytes`)
		}
		if (isObject(entry.runtime)) {
			schema.runtime = {}
			if (entry.runtime.mode !== undefined) schema.runtime.mode = this.mode(entry.runtime.mode, `${key}.runtime.mode`)
			if (entry.runtime.maxMemoryMb !== undefined) schema.runtime.maxMemoryMb = this.int(entry.runtime.maxMemoryMb, 512, `${key}.runtime.maxMemoryMb`, 16)
			if (entry.runtime.checkConnections !== undefined) schema.runtime.checkConnections = this.bool(entry.runtime.checkConnections, true, `${key}.runtime.checkConnections`)
			if (entry.runtime.workers !== undefined) schema.runtime.workers = this.workers(entry.runtime.workers, 1, `${key}.runtime.workers`)
		}
		return schema
	}

	private mode (raw: unknown, key: string): RuntimeMode {
		const mode = this.str(raw, 'thread')
		if (mode !== 'thread' && mode !== 'process') {
			this.issues.push(`${key} "${mode}" is not thread or process`)
			return 'thread'
		}
		return mode
	}

	private runtime (raw: unknown): RuntimeConfig {
		if (raw !== undefined && !isObject(raw)) this.issues.push('runtime must be an object')
		const r: Raw = isObject(raw) ? raw : {}
		const transports = this.str(r.transports, 'shared')
		if (transports !== 'shared') {
			if (['thread', 'process'].includes(transports)) this.warnings.push(`runtime.transports "${transports}" is not available in this version: every transport runs in the shared edge worker`)
			else this.issues.push(`runtime.transports "${transports}" is not shared, thread or process`)
		}
		let threadpoolSize: number | undefined
		if (r.threadpoolSize !== undefined && r.threadpoolSize !== null && String(r.threadpoolSize) !== 'auto') {
			threadpoolSize = this.int(r.threadpoolSize, 4, 'runtime.threadpoolSize', 1)
			if (threadpoolSize > 1024) this.issues.push('runtime.threadpoolSize must be at most 1024')
		}
		const passthrough = r.env?.passthrough ?? []
		if (!Array.isArray(passthrough)) this.issues.push('runtime.env.passthrough must be a list')
		const heartbeat = {
			intervalMs: this.int(r.heartbeat?.intervalMs, 5000, 'runtime.heartbeat.intervalMs', 10),
			timeoutMs: this.int(r.heartbeat?.timeoutMs, 30000, 'runtime.heartbeat.timeoutMs', 10)
		}
		if (heartbeat.timeoutMs <= heartbeat.intervalMs) this.issues.push('runtime.heartbeat.timeoutMs must be greater than intervalMs')
		return {
			transports: 'shared',
			schemas: this.mode(r.schemas, 'runtime.schemas'),
			maxMemoryMb: this.int(r.maxMemoryMb, 512, 'runtime.maxMemoryMb', 16),
			workers: this.workers(r.workers, 1, 'runtime.workers'),
			checkConnections: this.bool(r.checkConnections, true, 'runtime.checkConnections'),
			threadpoolSize,
			heartbeat,
			restart: {
				initialDelayMs: this.int(r.restart?.initialDelayMs, 1000, 'runtime.restart.initialDelayMs', 1),
				maxDelayMs: this.int(r.restart?.maxDelayMs, 300000, 'runtime.restart.maxDelayMs', 1)
			},
			env: {
				isolate: this.bool(r.env?.isolate, true, 'runtime.env.isolate'),
				passthrough: Array.isArray(passthrough) ? passthrough.map(String) : []
			}
		}
	}

	/** checked in full (with its trace rules) when the gateway starts, where 3xpr is: here only its form */
	private observability (raw: unknown): ObservabilityConfig | undefined {
		return readObservabilitySdk(raw, this.issues)
	}

	private explore (raw: unknown): ExploreConfig | undefined {
		return readExplore(raw, this.issues)
	}

	private logger (raw: Raw | undefined): LoggerConfig {
		const adapter = this.str(raw?.adapter, 'console')
		const level = this.str(raw?.level, 'info')
		if (!['console', 'winston'].includes(adapter)) this.issues.push(`logger.adapter "${adapter}" is not console or winston`)
		if (!['error', 'warn', 'info', 'debug'].includes(level)) this.issues.push(`logger.level "${level}" is not error, warn, info or debug`)
		return { adapter: adapter as LoggerConfig['adapter'], level: level as LoggerConfig['level'] }
	}

	private mcp (raw: unknown): McpConfig {
		if (raw !== undefined && !isObject(raw)) this.issues.push('mcp must be an object')
		const section: Raw = isObject(raw) ? raw : {}
		return {
			name: this.str(section.name, 'data-gateway'),
			tools: {
				include: this.toolNames(section.tools?.include, 'mcp.tools.include'),
				exclude: this.toolNames(section.tools?.exclude, 'mcp.tools.exclude')
			},
			pageSize: this.int(section.pageSize, 50, 'mcp.pageSize', 1),
			maxRows: this.int(section.maxRows, 500, 'mcp.maxRows', 0),
			freeQueries: this.bool(section.freeQueries, true, 'mcp.freeQueries'),
			approval: this.approvalMode(section.approval, 'mcp.approval') ?? 'none',
			approvalExpiresMs: this.duration(section.approvalExpires, 3600000, 'mcp.approvalExpires')
		}
	}

	private toolNames (raw: unknown, key: string): string[] {
		if (raw === undefined || raw === null) return []
		if (!Array.isArray(raw)) {
			this.issues.push(`${key} must be a list`)
			return []
		}
		// query_[<namespace>__]<query>: a query of the projects (docs/NAMED_QUERIES.md), checked when the schema loads
		const known = (name: string) => TOOL_NAMES.includes(name) || /^query_[A-Za-z_][A-Za-z0-9_]*$/.test(name)
		const unknown = raw.filter(name => !known(String(name)))
		if (unknown.length) this.issues.push(`${key}: unknown tools ${unknown.join(', ')}`)
		return raw.map(String).filter(known)
	}

	private transports (raw: unknown): TransportsConfig {
		const transports: TransportsConfig = {}
		if (raw === undefined) {
			this.issues.push('no transport exposed: configure transports.<name>.port')
			return transports
		}
		if (!isObject(raw)) {
			this.issues.push('transports must be an object')
			return transports
		}
		const endpoints = new Map<string, string>()
		for (const [name, section] of Object.entries(raw)) {
			if (LATER_TRANSPORTS.includes(name)) {
				this.warnings.push(`transports.${name} is not available in this version: not exposed`)
				continue
			}
			if (!TRANSPORTS.includes(name)) {
				this.issues.push(`unknown transport "${name}"`)
				continue
			}
			if (!isObject(section) || section.port === undefined || section.port === null || section.port === '') {
				this.notes.push(`${name} not exposed: no port configured`)
				continue
			}
			const port = Number(section.port)
			if (!Number.isInteger(port) || port < 1 || port > 65535) {
				this.issues.push(`transports.${name}.port "${section.port}" is not an integer between 1 and 65535`)
				continue
			}
			const host = this.str(section.host, '0.0.0.0')
			const endpoint = `${host}:${port}`
			if (endpoints.has(endpoint)) {
				this.issues.push(`transports.${name} and transports.${endpoints.get(endpoint)} use the same ${endpoint}`)
				continue
			}
			endpoints.set(endpoint, name)
			const key = `transports.${name}`
			const base: TransportConfig = { port, host, basePath: this.basePath(section.basePath, `${key}.basePath`) }
			const authentication = this.authentication(section.authentication, `${key}.authentication`)
			if (authentication) base.authentication = authentication
			if (name === 'http') {
				transports.http = {
					...base,
					swagger: { enabled: this.bool(section.swagger?.enabled, true, `${key}.swagger.enabled`) },
					trustedProxies: this.addresses(section.trustedProxies, `${key}.trustedProxies`)
				}
				if (section.ui !== undefined) this.warnings.push(`${key}.ui was removed in 4.0.0 (the gateway serves no UI): ignored; the UI is the data-gateway-ide, through transports.management`)
			} else if (name === 'management') {
				transports.management = {
					...base,
					sessions: this.sessions(section.sessions, `${key}.sessions`),
					trustedProxies: this.addresses(section.trustedProxies, `${key}.trustedProxies`)
				}
			} else if (name === 'mcpHttp') {
				transports.mcpHttp = {
					...base,
					legacySse: this.bool(section.legacySse, true, `${key}.legacySse`),
					stateful: this.bool(section.stateful, false, `${key}.stateful`),
					maxConnections: this.int(section.maxConnections, 100, `${key}.maxConnections`, 1),
					trustedProxies: this.addresses(section.trustedProxies, `${key}.trustedProxies`)
				}
			} else if (name === 'webSocket') {
				transports.webSocket = {
					...base,
					maxConnections: this.int(section.maxConnections, 100, `${key}.maxConnections`, 1),
					asyncapi: { enabled: this.bool(section.asyncapi?.enabled, true, `${key}.asyncapi.enabled`) }
				}
			} else {
				transports.mcpWebSocket = {
					...base,
					maxConnections: this.int(section.maxConnections, 100, `${key}.maxConnections`, 1),
					asyncapi: { enabled: this.bool(section.asyncapi?.enabled, true, `${key}.asyncapi.enabled`) }
				}
			}
		}
		if (Object.keys(transports).length === 0 && !this.issues.some(i => i.startsWith('transports'))) {
			this.issues.push('no transport exposed: configure transports.<name>.port')
		}
		return transports
	}

	private sessions (raw: unknown, key: string): SessionsConfig {
		const r = isObject(raw) ? raw : {}
		if (raw !== undefined && !isObject(raw)) this.issues.push(`${key} must be an object`)
		const store = this.str(r.store, 'auto')
		if (store !== 'auto' && store !== 'memory') this.issues.push(`${key}.store "${store}" is not auto or memory`)
		const sessions: SessionsConfig = {
			idleTimeoutMs: this.duration(r.idleTimeout, 30 * 60000, `${key}.idleTimeout`),
			maxLifetimeMs: this.duration(r.maxLifetime, 12 * 3600000, `${key}.maxLifetime`),
			maxPerCredential: this.int(r.maxPerCredential, 0, `${key}.maxPerCredential`, 0),
			store: store === 'memory' ? 'memory' : 'auto'
		}
		if (sessions.idleTimeoutMs > sessions.maxLifetimeMs) this.warnings.push(`${key}.idleTimeout is longer than maxLifetime: a session ends at maxLifetime`)
		return sessions
	}

	/** '30m', '12h', a number of ms; at least a second */
	private duration (value: unknown, defaultValue: number, key: string): number {
		if (value === undefined || value === null || value === '') return defaultValue
		const ms = parseDuration(value as string | number)
		if (ms === undefined || ms < 1000) {
			this.issues.push(`${key} "${value}" is not a duration of at least 1s (30s, 30m, 12h, 7d)`)
			return defaultValue
		}
		return ms
	}

	/** IPv4 / IPv6 addresses or networks in CIDR (10.0.0.0/8, ::1) */
	private addresses (raw: unknown, key: string): string[] {
		if (raw === undefined || raw === null) return []
		const list = Array.isArray(raw) ? raw : [raw]
		const valid: string[] = []
		for (const entry of list.map(String)) {
			const match = /^([0-9a-fA-F:.]+)(?:\/(\d{1,3}))?$/.exec(entry.trim())
			const ipv4 = match && /^\d{1,3}(\.\d{1,3}){3}$/.test(match[1])
			const ipv6 = match && !ipv4 && match[1].includes(':')
			const prefix = match?.[2] !== undefined ? Number(match[2]) : undefined
			if (!match || (!ipv4 && !ipv6) || (prefix !== undefined && prefix > (ipv4 ? 32 : 128))) {
				this.issues.push(`${key}: "${entry}" is not an IP address or a CIDR network (10.0.0.0/8, ::1)`)
				continue
			}
			valid.push(entry.trim())
		}
		return valid
	}

	private basePath (raw: unknown, key: string): string {
		const value = this.str(raw, '')
		if (value === '' || value === '/') return ''
		if (!/^(\/[a-zA-Z0-9_.-]+)+\/?$/.test(value)) {
			this.issues.push(`${key} "${value}" must look like /segment/segment`)
			return ''
		}
		return value.replace(/\/+$/, '')
	}

	/**
	 * `none`, `jwt`, or `local` with its type (apikey, bearer, basic): the keys and the passwords are of the users
	 * (authorization.users, docs/DATA_GATEWAY_AUTHORIZATION.md §3).
	 */
	private authentication (raw: unknown, key: string): AuthenticationConfig | undefined {
		if (raw === undefined) return undefined
		if (!isObject(raw)) {
			this.issues.push(`${key} must be an object`)
			return undefined
		}
		if (raw.methods !== undefined) return this.methods(raw, key)
		const adapter = this.str(raw.adapter, 'none')
		if (adapter === 'none') return { adapter: 'none' }
		if (adapter === 'jwt') {
			const jwt = this.jwt(raw, key)
			return jwt ? { adapter: 'jwt', jwt } : undefined
		}
		if (adapter !== 'local') {
			this.issues.push(`${key}.adapter "${adapter}" is not none, local or jwt`)
			return undefined
		}
		const type = this.str(raw.type, '') as AuthenticationType
		if (!['bearer', 'apikey', 'basic'].includes(type)) {
			this.issues.push(`${key}.type must be apikey, bearer or basic`)
			return undefined
		}
		// before 6.0 a method had its own keys, tokens and users
		const own = ['tokens', 'keys', 'users', 'token', 'value', 'username', 'password', 'roles', 'context'].filter(k => raw[k] !== undefined)
		if (own.length) {
			this.issues.push(`${key}: ${own.join(', ')}: the keys and the passwords are of the users (authorization.users.<name>.keys and .password)`)
			return undefined
		}
		for (const k of Object.keys(raw)) if (!['adapter', 'type', 'header'].includes(k)) this.warnings.push(`unknown key "${key}.${k}" ignored`)
		const header = type === 'apikey' ? this.str(raw.header, 'x-api-key').toLowerCase() : undefined
		return { adapter: 'local', type, ...(header ? { header } : {}) }
	}

	/** methods: several authentications in order (jwt for the users, local keys for the services); none is not one */
	private methods (raw: Raw, key: string): AuthenticationConfig | undefined {
		if (raw.adapter !== undefined && raw.adapter !== 'methods') {
			this.issues.push(`${key}: adapter and methods together; use methods alone`)
			return undefined
		}
		if (!Array.isArray(raw.methods) || raw.methods.length === 0) {
			this.issues.push(`${key}.methods must be a non empty list`)
			return undefined
		}
		const methods: AuthenticationConfig[] = []
		raw.methods.forEach((entry: unknown, i: number) => {
			const at = `${key}.methods[${i}]`
			if (isObject(entry) && (entry.methods !== undefined || this.str(entry.adapter, 'none') === 'none')) {
				this.issues.push(`${at}: a method is local or jwt (none would let everyone in; methods don't nest)`)
				return
			}
			const method = this.authentication(entry, at)
			if (method) methods.push(method)
		})
		return methods.length === raw.methods.length ? { adapter: 'methods', methods } : undefined
	}

	/** adapter: jwt (docs/JWT.md): the tokens of an issuer, their roles mapped to permissions and their claims to the context */
	private jwt (raw: Raw, key: string): JwtConfig | undefined {
		const before = this.issues.length
		const url = (value: unknown, at: string): string | undefined => {
			if (value === undefined) return undefined
			try {
				const parsed = new URL(String(value))
				if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(parsed.protocol)
				return String(value)
			} catch {
				this.issues.push(`${at} "${value}" is not an http(s) URL`)
				return undefined
			}
		}
		const issuer = url(raw.issuer, `${key}.issuer`)
		if (raw.issuer === undefined) this.issues.push(`${key}.issuer is required (the iss of the tokens)`)
		const audience = raw.audience === undefined ? [] : (Array.isArray(raw.audience) ? raw.audience : [raw.audience]).map(String).filter(Boolean)
		const jwksUri = url(raw.jwksUri, `${key}.jwksUri`)
		const secret = raw.secret === undefined || raw.secret === null || raw.secret === '' ? undefined : String(raw.secret)
		if (raw.secret !== undefined && !secret) this.issues.push(`${key}.secret is empty (a variable not given?)`)
		if (secret && jwksUri) this.issues.push(`${key}: secret and jwksUri together; a secret (HS256) is for development, the keys of the issuer for the rest`)
		const algorithms = raw.algorithms === undefined
			? (secret ? ['HS256'] : ['RS256', 'ES256', 'PS256'])
			: (Array.isArray(raw.algorithms) ? raw.algorithms.map(String) : [])
		if (!algorithms.length) this.issues.push(`${key}.algorithms must be a non empty list`)
		for (const algorithm of algorithms) {
			const shared = algorithm.startsWith('HS')
			if (!/^(RS|PS|ES|HS)(256|384|512)$|^EdDSA$/.test(algorithm)) this.issues.push(`${key}.algorithms: "${algorithm}" is not RS, PS, ES or HS 256/384/512, nor EdDSA`)
			else if (shared !== !!secret) this.issues.push(`${key}.algorithms: ${algorithm} ${shared ? 'needs a secret' : 'is for the keys of the issuer, not a secret'}`)
		}
		const clockToleranceSec = raw.clockTolerance === undefined ? 30 : Math.round((parseDuration(raw.clockTolerance as string | number) ?? -1) / 1000)
		if (clockToleranceSec < 0 || clockToleranceSec > 300) this.issues.push(`${key}.clockTolerance "${raw.clockTolerance}" is not a duration up to 5m (30s)`)
		const principalRaw = raw.principal === undefined ? {} : raw.principal
		if (!isObject(principalRaw)) this.issues.push(`${key}.principal must be an object`)
		const p = isObject(principalRaw) ? principalRaw : {}
		const name = this.str(p.name, 'sub')
		// the roles come in the token (docs/DATA_GATEWAY_AUTHORIZATION.md §3.5)
		const claimOf = (what: 'roles'): string => {
			const at = `${key}.principal.${what}`
			const value = p[what]
			// by default, the claim roles
			if (value === undefined) return what
			if (!isObject(value) || !this.str(value.claim, '')) { this.issues.push(`${at} needs claim (where the ${what} are in the token)`); return '' }
			return String(value.claim)
		}
		if (p.permissions !== undefined) this.issues.push(`${key}.principal.permissions: the claim of the roles is principal.roles.claim`)
		for (const old of ['view', 'views']) {
			if (p[old] !== undefined) this.issues.push(`${key}.principal.${old}: the view is part of the role of each schema (<schema>.<view>.<role>), in the claim of the roles (principal.roles.claim)`)
		}
		const roles = claimOf('roles')
		const context: Record<string, string> = {}
		if (raw.context !== undefined) {
			if (!isObject(raw.context)) this.issues.push(`${key}.context must be an object (variable: claim)`)
			else {
				for (const [variable, path] of Object.entries(raw.context)) {
					if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) this.issues.push(`${key}.context: "${variable}" is not a name of a variable`)
					else if (typeof path !== 'string' || !path) this.issues.push(`${key}.context.${variable} must be the claim it takes`)
					else context[variable] = path
				}
			}
		}
		if (this.issues.length > before || !issuer) return undefined
		return { issuer, audience, ...(jwksUri ? { jwksUri } : {}), ...(secret ? { secret } : {}), algorithms, clockToleranceSec, principal: { name, roles }, context }
	}

	/** outbox (docs/OUTBOX_DISPATCHER.md §2): its destinations; without them, nothing is dispatched */
	private outbox (raw: unknown, key: string): OutboxConfig {
		const none: OutboxConfig = { dispatch: true, intervalMs: 1000, batch: 100, destinations: [] }
		if (raw === undefined) return none
		if (!isObject(raw)) {
			this.issues.push(`${key} must be an object`)
			return none
		}
		const destinations: OutboxDestinationConfig[] = []
		if (raw.destinations !== undefined && !Array.isArray(raw.destinations)) this.issues.push(`${key}.destinations must be a list`)
		;(Array.isArray(raw.destinations) ? raw.destinations : []).forEach((entry: unknown, i: number) => {
			const at = `${key}.destinations[${i}]`
			if (!isObject(entry)) { this.issues.push(`${at} must be an object`); return }
			const entities = entry.entities === undefined ? undefined : (Array.isArray(entry.entities) ? entry.entities.map(String) : (this.issues.push(`${at}.entities must be a list`), undefined))
			if (entry.type === 'webhook') {
				let url = ''
				try {
					const parsed = new URL(String(entry.url))
					if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(parsed.protocol)
					url = String(entry.url)
				} catch { this.issues.push(`${at}.url "${entry.url}" is not an http(s) URL`); return }
				if (entry.secret !== undefined && !String(entry.secret)) this.issues.push(`${at}.secret is empty (a variable not given?)`)
				destinations.push({ type: 'webhook', url, ...(entry.secret ? { secret: String(entry.secret) } : {}), timeoutMs: this.duration(entry.timeout, 5000, `${at}.timeout`), ...(entities ? { entities } : {}) })
			} else if (entry.type === 'kafka') {
				if (!this.str(entry.topic, '')) { this.issues.push(`${at}.topic is required`); return }
				destinations.push({ type: 'kafka', topic: String(entry.topic), ...(entities ? { entities } : {}) })
			} else {
				this.issues.push(`${at}.type must be webhook or kafka`)
			}
		})
		return {
			dispatch: this.bool(raw.dispatch, true, `${key}.dispatch`),
			intervalMs: this.duration(raw.interval, none.intervalMs, `${key}.interval`),
			batch: this.int(raw.batch, none.batch, `${key}.batch`, 1),
			destinations
		}
	}

	/** files (docs/FILES_AND_PANELS.md §1): its storages (s3, azureBlob) and the properties that keep their keys */
	private files (raw: unknown, key: string): FilesConfig {
		const none: FilesConfig = { storages: {}, properties: {} }
		if (raw === undefined) return none
		if (!isObject(raw)) { this.issues.push(`${key} must be an object: { storages, properties }`); return none }
		const storages: Record<string, FileStorageConfig> = {}
		for (const [name, entry] of Object.entries(isObject(raw.storages) ? raw.storages : {})) {
			const at = `${key}.storages.${name}`
			if (!isObject(entry)) { this.issues.push(`${at} must be an object`); continue }
			const need = (field: string): string => {
				const value = typeof entry[field] === 'string' ? entry[field].trim() : ''
				if (!value) this.issues.push(`${at}.${field} is required (a variable not given?)`)
				return value
			}
			const endpoint = entry.endpoint === undefined ? undefined : String(entry.endpoint)
			if (endpoint !== undefined) {
				try { if (!/^https?:$/.test(new URL(endpoint).protocol)) throw new Error() } catch { this.issues.push(`${at}.endpoint "${endpoint}" is not an http(s) URL`) }
			}
			const types = entry.types === undefined ? undefined : Array.isArray(entry.types) ? entry.types.map(String) : (this.issues.push(`${at}.types must be a list (image/png)`), undefined)
			const common = {
				prefix: this.str(entry.prefix, '').replace(/^\/+/, ''),
				maxBytes: this.size(entry.maxBytes, 10 * 1024 * 1024, `${at}.maxBytes`),
				...(types ? { types } : {}),
				expiresMs: this.duration(entry.expires, 5 * 60000, `${at}.expires`)
			}
			if (entry.type === 's3') {
				storages[name] = { type: 's3', bucket: need('bucket'), region: this.str(entry.region, 'us-east-1'), ...(endpoint ? { endpoint } : {}), accessKeyId: need('accessKeyId'), secretAccessKey: need('secretAccessKey'), ...common }
			} else if (entry.type === 'azureBlob') {
				storages[name] = { type: 'azureBlob', account: need('account'), container: need('container'), accountKey: need('accountKey'), ...(endpoint ? { endpoint } : {}), ...common }
			} else {
				this.issues.push(`${at}.type must be s3 or azureBlob`)
			}
		}
		const properties: Record<string, string> = {}
		for (const [property, storage] of Object.entries(isObject(raw.properties) ? raw.properties : {})) {
			if (!/^[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*$/.test(property)) { this.issues.push(`${key}.properties: "${property}" must be Entity.property`); continue }
			if (typeof storage !== 'string' || !storages[storage]) { this.issues.push(`${key}.properties.${property}: "${storage}" is not one of its storages`); continue }
			properties[property] = storage
		}
		return { storages, properties }
	}

	/** none or writes (docs/MUTATION_APPROVAL.md §2); not given, undefined */
	private approvalMode (raw: unknown, key: string): 'none' | 'writes' | undefined {
		if (raw === undefined || raw === null) return undefined
		if (raw === 'none' || raw === 'writes') return raw
		this.issues.push(`${key} must be none or writes`)
		return undefined
	}

	/** authorization (docs/DATA_GATEWAY_AUTHORIZATION.md §3): the roles of the administration and the users */
	private authorization (raw: unknown): AuthorizationConfig {
		return readAuthorization(raw, this.issues)
	}

	/** what the users say of the roles of the schemas (with a workspace, more schemas may be found there) */
	private rolesTogether (config: DataGatewayConfig): void {
		crossCheck(config.authorization, Object.fromEntries(config.orm.schemas.map(s => [s.path, s.authorization])), this.issues, this.warnings, !config.orm.workspacePath)
	}

	/** state (docs/GATEWAY_STATE.md §2): where the gateway keeps its own; none, a SQLite of the volume */
	private state (raw: unknown): StateConfig {
		const state: StateConfig = { refreshMs: 30000, required: false }
		if (raw === undefined || raw === null) return state
		if (!isObject(raw)) { this.issues.push('state must be an object: { source, refresh, required }'); return state }
		for (const key of Object.keys(raw)) if (!['source', 'refresh', 'required'].includes(key)) this.warnings.push(`unknown key "state.${key}" ignored`)
		state.refreshMs = this.duration(raw.refresh, 30000, 'state.refresh')
		state.required = this.bool(raw.required, false, 'state.required')
		if (raw.source !== undefined) {
			const source = raw.source
			if (!isObject(source)) { this.issues.push('state.source must be { dialect, connection }'); return state }
			const dialect = source.dialect === 'SQLjs' || source.dialect === 'SqlLite' ? source.dialect : String(source.dialect ?? '')
			if (dialect === 'SQLjs') {
				// sql.js keeps the database in memory and writes it when it ends: a crash loses the state, two workers overwrite it
				this.issues.push('state.source: SQLjs keeps the database in memory until it ends; for the state use SQLite (a file) or a server')
			} else if (!(STATE_DIALECTS as readonly string[]).includes(dialect === 'SqlLite' ? 'SQLite' : dialect)) {
				this.issues.push(`state.source.dialect must be one of ${STATE_DIALECTS.join(', ')}`)
			} else if (source.connection === undefined || source.connection === null || source.connection === '') {
				this.warnings.push('state.source has no connection (a variable not given?): the state in a SQLite of the volume')
			} else {
				state.source = { dialect: (dialect === 'SqlLite' ? 'SQLite' : dialect) as StateDialect, connection: source.connection }
			}
		}
		return state
	}

	/** cluster (docs/REPLICAS.md §2): a Valkey shared by the replicas; without it, each replica on its own */
	private cluster (raw: unknown): ClusterConfig {
		if (raw === undefined) return {}
		if (!isObject(raw)) { this.issues.push('cluster must be an object'); return {} }
		for (const key of Object.keys(raw)) if (key !== 'valkey') this.warnings.push(`unknown key "cluster.${key}" ignored`)
		if (raw.valkey === undefined) return {}
		if (!isObject(raw.valkey)) { this.issues.push('cluster.valkey must be an object: { url, prefix }'); return {} }
		const url = typeof raw.valkey.url === 'string' ? raw.valkey.url.trim() : ''
		// a url whose variable is not defined: not set, as a transport without its port
		if (!url) { this.warnings.push('cluster.valkey has no url (a variable not given?): each replica on its own'); return {} }
		try {
			const protocol = new URL(url).protocol
			if (!['valkey:', 'valkeys:', 'redis:', 'rediss:'].includes(protocol)) throw new Error(protocol)
		} catch {
			this.issues.push('cluster.valkey.url must be valkey://, valkeys://, redis:// or rediss://')
			return {}
		}
		const prefix = this.str(raw.valkey.prefix, 'data-gateway')
		if (!/^[A-Za-z0-9_.:-]+$/.test(prefix)) this.issues.push('cluster.valkey.prefix: letters, digits and _ . : - only')
		return { valkey: { url, prefix } }
	}

	/** cache (docs/RESULT_CACHE.md §2): off unless enabled; ttl, maxEntries, maxRowBytes and its entities */
	private cache (raw: unknown, key: string): CacheConfig {
		const off: CacheConfig = { enabled: false, ttlMs: 60000, maxEntries: 10000, maxBytes: 1024 * 1024, entities: {} }
		if (raw === undefined) return off
		if (!isObject(raw)) {
			this.issues.push(`${key} must be an object`)
			return off
		}
		if (raw.store !== undefined && raw.store !== 'memory') this.issues.push(`${key}.store "${raw.store}" is not memory (redis comes later)`)
		const entities: CacheConfig['entities'] = {}
		if (raw.entities !== undefined) {
			if (!isObject(raw.entities)) this.issues.push(`${key}.entities must be an object (an entity: { enabled, ttl })`)
			else {
				for (const [entity, value] of Object.entries(raw.entities)) {
					if (!isObject(value)) { this.issues.push(`${key}.entities.${entity} must be { enabled, ttl }`); continue }
					entities[entity] = {
						...(value.enabled !== undefined ? { enabled: this.bool(value.enabled, true, `${key}.entities.${entity}.enabled`) } : {}),
						...(value.ttl !== undefined ? { ttlMs: this.duration(value.ttl, off.ttlMs, `${key}.entities.${entity}.ttl`) } : {})
					}
				}
			}
		}
		return {
			enabled: this.bool(raw.enabled, false, `${key}.enabled`),
			ttlMs: this.duration(raw.ttl, off.ttlMs, `${key}.ttl`),
			maxEntries: this.int(raw.maxEntries, off.maxEntries, `${key}.maxEntries`, 1),
			maxBytes: this.size(raw.maxRowBytes, off.maxBytes, `${key}.maxRowBytes`),
			entities
		}
	}

	/** the name of a view of λORM (it is checked against the schema when it loads) */
	private viewName (value: unknown, key: string): string | undefined {
		if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(value)) {
			this.issues.push(`${key} must be the name of a view of the schema`)
			return undefined
		}
		return value
	}

	// ─── values ──────────────────────────────────────────────────────────────

	private str (value: unknown, defaultValue: string): string {
		return value === undefined || value === null ? defaultValue : String(value)
	}

	/** workers of a schema: 1 to 64 */
	private workers (value: unknown, defaultValue: number, key: string): number {
		const workers = this.int(value, defaultValue, key, 1)
		if (workers > 64) this.issues.push(`${key} must be at most 64`)
		return workers
	}

	private size (value: unknown, defaultValue: number, key: string): number {
		if (value === undefined || value === null || value === '') return defaultValue
		const bytes = parseSize(value as string | number)
		if (bytes === undefined) {
			this.issues.push(`${key} "${value}" must be a size (bytes, or like 256MB)`)
			return defaultValue
		}
		return bytes
	}

	private int (value: unknown, defaultValue: number, key: string, min: number): number {
		if (value === undefined || value === null || value === '') return defaultValue
		const number = Number(value)
		if (!Number.isInteger(number) || number < min) {
			this.issues.push(`${key} "${value}" must be an integer >= ${min}`)
			return defaultValue
		}
		return number
	}

	private modelMode (value: unknown): 'off' | 'update' | 'create' {
		if (value === undefined || value === null || value === '') return 'update'
		if (value === 'off' || value === 'update' || value === 'create') return value
		if (value === false || value === 'false') return 'off'
		this.issues.push(`admin.model "${value}" must be off, update or create`)
		return 'update'
	}

	private bool (value: unknown, defaultValue: boolean, key: string): boolean {
		if (value === undefined || value === null || value === '') return defaultValue
		if (typeof value === 'boolean') return value
		const text = String(value).toLowerCase()
		if (text === 'true') return true
		if (text === 'false') return false
		this.issues.push(`${key} "${value}" must be true or false`)
		return defaultValue
	}
}
