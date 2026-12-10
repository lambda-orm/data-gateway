import { DataChangeSummary } from '../../domain/runtime/channelProtocol'
import { FileSchemaHistory } from '../output/admin/fileSchemaHistory'
import { applicableObservability, effectiveExplore, startObservability, stopObservability } from './observability'
import { otelMetricsAsPromJson } from '../output/metrics/otelPrometheus'
import path from 'path'
import fs from 'fs'
import { InlineSchema, InlineSchemaDirectory } from '../../application/runtime/inlineSchemaDirectory'
import { MeasuredSchemaDirectory } from '../../application/runtime/measuredDirectory'
import { LoggerPort, MetricsPort, AuditPort, ClockPort, AuthenticatorPort, QueueOutcome } from '../../application/ports/output/supportPorts'
import { Listeners } from '../../application/runtime/listeners'
import { DataGatewayConfig, TransportName } from '../../domain/config/dataGatewayConfig'
import { ConfigError, GatewayError } from '../../domain/errors/gatewayError'
import { effectiveAuthentication, effectiveSettings, resolveSchemas, SchemaDescriptor, SchemaSettings } from '../../domain/runtime/schemas'
import { Transport } from '../input/transport'
import { StdoutAuditAdapter } from '../output/audit/stdoutAuditAdapter'
import { SystemClock } from '../output/clock/systemClock'
import { FileSystemSchemaDiscovery } from '../output/discovery/fileSystemSchemaDiscovery'
import { ConsoleLogger, WinstonLogger } from '../output/logger/loggers'
import { NoMetrics, PromClientMetrics } from '../output/metrics/promClientMetrics'
import { AuthenticatorRegistry, TransportRegistry } from './registries'
import { composeSchema, ComposedSchema } from './schemaComposer'
import { AdminService } from '../../application/admin/adminService'
import { CommandService } from '../../application/admin/commandService'
import { ModelKeeper } from '../../application/admin/modelKeeper'
import { SchemaDirectoryPort } from '../../application/ports/input/schemaDirectoryPort'
import { FileWorkspaceStore } from '../output/admin/fileWorkspaceStore'
import { LambdaSchemaValidator } from '../output/admin/lambdaSchemaValidator'
import { YamlAdapter } from '../output/admin/yamlAdapter'
import { NodeCodeGenerator } from '../output/admin/nodeCodeGenerator'
import { ThreeExprLanguage } from '../output/admin/threeExprLanguage'
import { uiStateStoreOf } from '../output/state/stateStores'
import { stateSourceOf } from '../../domain/config/stateSource'
import { buildGatewayState } from './stateBuilder'

export interface BuildOptions {
	logger?: LoggerPort
	metrics?: MetricsPort
	audit?: AuditPort
	clock?: ClockPort
	authenticators?: AuthenticatorRegistry
	transports?: TransportRegistry
	version?: string
	/** Open a connection of each source at start (default false in the inline runtime) */
	checkConnections?: boolean
}

/** The gateway running inline: its transports and what has to be closed on shutdown. */
export class RunningGateway {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		public readonly transports: Transport[],
		private readonly schemas: ComposedSchema[],
		private readonly logger: LoggerPort,
		/** the state of the gateway it holds open (docs/GATEWAY_STATE.md) */
		private readonly closeState: () => Promise<void> = async () => undefined
	) {}

	public async start (): Promise<void> {
		await Promise.all(this.transports.map(transport => transport.start()))
	}

	/** Stops accepting requests, then closes the queues and the connection pools */
	public async stop (): Promise<void> {
		await Promise.all(this.transports.map(transport => transport.stop().catch(error => this.logger.error(error))))
		await Promise.all(this.schemas.map(schema => schema.stop()))
		await this.closeState().catch(error => this.logger.error(error))
		await stopObservability().catch(() => undefined)
	}
}

/** The logger of a worker, its lines labeled with it ([edge], [schema:iot/v1], [supervisor]) */
export const buildLogger = (config: Pick<DataGatewayConfig, 'logger'>, label = ''): LoggerPort =>
	config.logger.adapter === 'winston' ? new WinstonLogger(config.logger.level, label) : new ConsoleLogger(config.logger.level, label)

/** The configuration as it can be logged: secrets and the variables given to the schemas masked */
export const maskSecrets = (config: DataGatewayConfig): unknown => JSON.parse(JSON.stringify(config, (key, value) =>
	['value', 'password', 'hash', 'token', 'secret', 'secretAccessKey', 'accountKey'].includes(key) && typeof value === 'string' ? '***'
		// a url with a password (cluster.valkey.url, state.source.connection): without it
		: ['url', 'connection', 'connectionString', 'uri'].includes(key) && typeof value === 'string' && /^[a-z]+:\/\/[^/]*@/i.test(value) ? value.replace(/\/\/[^/]*@/, '//***@')
		: key === 'env' && value && typeof value === 'object' && !Array.isArray(value) && !('isolate' in value)
			? Object.fromEntries(Object.keys(value).map(k => [k, '***']))
			: value))

export const packageVersion = (): string => {
	for (const candidate of ['../../../package.json', '../../../../package.json', '../../package.json']) {
		const file = path.join(__dirname, candidate)
		if (fs.existsSync(file)) {
			const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
			if (pkg.name === '@lambdaorm/data-gateway-node') return pkg.version
		}
	}
	return '0.0.0'
}

/** data_gateway_connections{transport}: open WebSocket connections, SSE streams and sessions */
export const measureConnections = (metrics: MetricsPort, transports: Transport[]): void => {
	metrics.gauge('data_gateway_connections', 'Open connections by transport (WebSocket, SSE, stateful sessions)', ['transport'],
		() => transports.filter(t => t.connections !== undefined).map(t => ({ labels: { transport: t.name }, value: t.connections! })))
}

/** Discovered under orm.workspacePath + declared in orm.schemas, checked; ConfigError with every problem */
export const resolveConfiguredSchemas = (config: DataGatewayConfig, logger?: LoggerPort): { descriptor: SchemaDescriptor, settings: SchemaSettings }[] => {
	const discovered = config.orm.workspacePath ? new FileSystemSchemaDiscovery().discover(config.orm.workspacePath) : []
	const { schemas, issues, waiting } = resolveSchemas(config, discovered)
	if (issues.length) throw new ConfigError(issues)
	for (const problem of waiting) logger?.warn(`[data-gateway] ${problem}: waiting for it (orm.watch)`)
	return schemas.map(descriptor => ({ descriptor, settings: effectiveSettings(config, descriptor) }))
}

/** transports.management: the administration of the workspaces of the schemas the directory serves */
export const buildAdmin = (config: DataGatewayConfig, directory: SchemaDirectoryPort, logger: LoggerPort, clock: ClockPort, reloads = false): { service: AdminService, commands: CommandService } | undefined => {
	if (!config.admin.enabled) return undefined
	const anonymousAdmin = config.admin.allowAnonymous && config.authentication.adapter === 'none'
	const store = new FileWorkspaceStore()
	const stateOf = (path: string) => directory.states().find(s => s.path === path)
	// a lambdaORM.yaml written is served once the monitor of the workspaces reloads it (the process, with orm.watch)
	const reloaded = async (path: string, since: string | undefined): Promise<void> => {
		if (!reloads) throw new GatewayError(409, 'ConflictError', 'this gateway does not reload its schemas (orm.watch, the process runtime): incorporate can\'t push the new schema')
		const pendingBefore = stateOf(path)?.pending
		const end = Date.now() + config.admin.commandTimeoutMs
		while (Date.now() < end) {
			const state = stateOf(path)
			if (state?.status === 'ready' && state.since !== since && !state.pending) return
			if (state?.pending && state.pending !== pendingBefore) throw new GatewayError(422, 'SchemaValidationError', state.pending)
			await new Promise(resolve => setTimeout(resolve, 200))
		}
		throw new GatewayError(504, 'TimeoutError', `schema "${path}" did not reload in ${config.admin.commandTimeoutMs} ms`)
	}
	const commands = new CommandService({ anonymousAdmin, timeoutMs: config.admin.commandTimeoutMs, previewTtlMs: 10 * 60000, keepJobs: 200, reloaded, since: path => stateOf(path)?.since, reloads },
		() => directory.schemas(), store, new YamlAdapter(), clock, logger)
	const service = new AdminService({
		root: config.orm.workspacePath ? path.resolve(config.orm.workspacePath) : undefined,
		anonymousAdmin: config.admin.allowAnonymous && config.authentication.adapter === 'none',
		maxFileBytes: config.admin.maxFileBytes
	},
	() => directory.schemas().filter(s => s.workspace !== undefined).map(s => ({ path: s.path, workspace: s.workspace! })),
	() => directory.states(),
	store, new LambdaSchemaValidator(), new YamlAdapter(), clock, logger, new NodeCodeGenerator(), new ThreeExprLanguage(),
	uiStateStoreOf(stateSourceOf(config.state, config.orm.workspacePath)),
	new FileSchemaHistory(change => directory.workspaceChanged?.(change)))
	// admin.model: the model.ts of each workspace in step with its domain, from each version of the schema that starts
	if (config.admin.model !== 'off') new ModelKeeper(service, directory, config.admin.model, logger).start()
	return { service, commands }
}

/** The authenticator of a schema on each transport that exposes it: schema → transport → global */
export const schemaAuthenticators = (config: DataGatewayConfig, descriptor: SchemaDescriptor, settings: SchemaSettings, registry: AuthenticatorRegistry): Partial<Record<TransportName, AuthenticatorPort>> =>
	Object.fromEntries(settings.transports.map(transport => [transport, registry.build(effectiveAuthentication(config, descriptor, transport))]))

/**
 * Composition root of the inline runtime: every schema in this thread, next to the transports (tests, and tools that
 * embed the gateway). The process runs the supervisor (supervisorMain), with a worker per schema and the edge.
 */
export class DataGatewayBuilder {
	public async build (yaml: DataGatewayConfig, options: BuildOptions = {}): Promise<RunningGateway> {
		const logger = options.logger ?? buildLogger(yaml)
		const metrics = options.metrics ?? (yaml.metrics.enabled ? new PromClientMetrics() : new NoMetrics())
		const clock = options.clock ?? new SystemClock()
		const audit = options.audit ?? new StdoutAuditAdapter()
		const version = options.version ?? packageVersion()
		// the roles of the YAML and of the state of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md)
		const state = await buildGatewayState(yaml, logger, clock)
		// where its traces, metrics and logs are seen: the YAML with what the administration changed (applied at the start)
		const config = { ...yaml, explore: effectiveExplore(yaml, state.observabilityOverride) }
		const authenticators = options.authenticators ?? new AuthenticatorRegistry(state.catalog)
		// the SDK before λORM (inline, one for every schema of this thread)
		const observability = applicableObservability(yaml, state.observabilityOverride, process.env, logger)
		await startObservability(observability, logger)
		// λORM's metrics (OpenTelemetry) in /metrics, with the gateway's
		if (metrics.enabled) metrics.addSource(() => otelMetricsAsPromJson('edge'))

		const composed: ComposedSchema[] = []
		const inline: InlineSchema[] = []
		try {
			// inline nothing is watched: an empty volume, or an adjustment of nothing, is a problem as without orm.watch
			const unwatched = { ...config, orm: { ...config.orm, watch: { ...config.orm.watch, enabled: false } } }
			for (const { descriptor, settings } of resolveConfiguredSchemas(unwatched)) {
				const queueOutcomes = new Listeners<QueueOutcome>()
				const dataChanges = new Listeners<DataChangeSummary[]>()
				const schema = await composeSchema({
					path: descriptor.path,
					workspace: descriptor.workspace,
					settings,
					audit: config.audit,
					mcpName: config.mcp.name,
					pageSize: config.mcp.pageSize,
					version,
					checkConnections: options.checkConnections ?? false,
					admin: config.admin.enabled,
					observability
				}, { logger, audit, clock, queueEvents: { completed: outcome => queueOutcomes.emit(outcome) }, dataEvents: changes => dataChanges.emit(changes) })
				composed.push(schema)
				inline.push({
					path: descriptor.path,
					workspace: descriptor.workspace,
					commands: schema.commands,
					gateway: schema.gateway,
					mcp: schema.mcp,
					transports: settings.transports,
					features: { scripts: settings.scripts.enabled },
					queueOutcomes,
					dataChanges,
					authenticators: schemaAuthenticators(config, descriptor, settings, authenticators)
				})
			}
		} catch (error) {
			await Promise.all(composed.map(schema => schema.stop()))
			await state.close()
			throw error
		}
		const inlineDirectory = new InlineSchemaDirectory(inline, clock, version)
		inlineDirectory.grants = state.catalog
		// the schemas it serves: the longest path that is a prefix of a role is its schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.1)
		state.catalog.schemaPaths = () => inlineDirectory.schemas().map(s => s.path)
		const directory = metrics.enabled ? new MeasuredSchemaDirectory(inlineDirectory, metrics) : inlineDirectory
		const admin = buildAdmin(config, directory, logger, clock)
		// the actions of a workspace are those of the roles of who asks in its schema
		if (admin) {
		admin.service.actions = state.catalog
		admin.commands.actions = state.catalog
		// who creates a schema gets a role of it with everything
		admin.service.onCreated = (who, path) => state.roles.grantCreator(who, path)
	}
		const transports = (options.transports ?? new TransportRegistry()).build({ config, directory, metrics, logger, admin, state })
		measureConnections(metrics, transports)
		logger.info(`[data-gateway] ${version} (inline): schemas ${inline.map(s => `/${s.path}`).join(', ')}; rate limit ${config.rateLimit.max > 0 ? `${config.rateLimit.max} per ${config.rateLimit.windowMs} ms` : 'off'}; ` +
			`scripts ${config.scripts.enabled ? 'enabled' : 'disabled'}; audit ${config.audit.enabled ? 'on' : 'off'}; authentication ${config.authentication.adapter}`)
		return new RunningGateway(transports, composed, logger, () => state.close())
	}
}
