// Composition root of the edge worker: every transport, the authentication and the router to the schema workers.
// It runs no queries and no code of the user; if it falls, the supervisor restarts it and the schemas keep running.
import { MessagePort } from 'worker_threads'
import { SchemaRouter } from '../../application/runtime/schemaRouter'
import { MessagePortChannel, PendingChannel, PooledChannel, SocketChannel } from '../output/channel/channelClients'
import { SystemClock } from '../output/clock/systemClock'
import { NoMetrics, PromClientMetrics } from '../output/metrics/promClientMetrics'
import { buildAdmin, buildLogger, measureConnections, schemaAuthenticators } from './dataGatewayBuilder'
import { MeasuredSchemaDirectory } from '../../application/runtime/measuredDirectory'
import { AuthenticatorRegistry, TransportRegistry } from './registries'
import { control, EdgeWorkerData } from './workerControl'
import { startObservability, stopObservability } from './observability'
import { buildGatewayState } from './stateBuilder'
import { effectiveExplore } from './observability'

const run = async (): Promise<void> => {
	const ctl = control()
	const data = ctl.data<EdgeWorkerData>()
	const yaml = data.config
	const logger = buildLogger(yaml, '[edge]')
	// the roles of the YAML and of the state of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md), before the transports; an observability
	// saved (here or in another replica) is told to the supervisor, which restarts the edge and the workers with it
	const state = await buildGatewayState(yaml, logger, new SystemClock(), override => ctl.send({ type: 'observability', override }), () => ctl.send({ type: 'persist' }))
	// where its traces, metrics and logs are seen: the YAML with what the administration changed
	const config = { ...yaml, explore: effectiveExplore(yaml, data.observabilityOverride) }
	const registry = new AuthenticatorRegistry(state.catalog)
	const routed = ({ descriptor, settings }: EdgeWorkerData['schemas'][number]) => ({
		path: descriptor.path,
		workspace: descriptor.workspace,
		transports: settings.transports,
		maxConcurrent: settings.server.maxConcurrent,
		timeout: settings.server.timeout,
		scriptsEnabled: settings.scripts.enabled,
		authenticators: schemaAuthenticators(config, descriptor, settings, registry)
	})
	// the SDK of the edge: the spans of the transports, and their traceparent to the workers
	const tracing = await startObservability(data.observability, logger)
	const router = new SchemaRouter(data.schemas.map(routed), new SystemClock(), data.version, tracing)
	router.grants = state.catalog
	// the schemas it serves: the longest path that is a prefix of a role is its schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.1)
	state.catalog.schemaPaths = () => router.schemas().map(s => s.path)
	const metrics = config.metrics.enabled ? new PromClientMetrics('edge') : new NoMetrics()
	// /metrics: the edge's and every schema worker's, asked through its channel (the ones served at that moment)
	metrics.addSource(() => Promise.all(router.states().map(s => router.workerMetrics(s.path).catch(() => []))))
	const directory = metrics.enabled ? new MeasuredSchemaDirectory(router, metrics) : router
	const admin = buildAdmin(config, directory, logger, new SystemClock(), config.orm.watch.enabled)
	// the actions of a workspace are those of the roles of who asks in its schema
	if (admin) {
		admin.service.actions = state.catalog
		admin.commands.actions = state.catalog
		// who creates a schema gets a role of it with everything
		admin.service.onCreated = (who, path) => state.roles.grantCreator(who, path)
	}
	const transports = new TransportRegistry().build({ config, directory, metrics, logger, admin, state })
	measureConnections(metrics, transports)
	ctl.on(async request => {
		switch (request.type) {
		case 'ping':
			ctl.send({ type: 'pong' })
			break
		case 'state':
			router.setState(request.state)
			break
		case 'add':
			router.add(routed(request.schema))
			break
		case 'remove':
			router.remove(request.path)
			break
		case 'workspace':
			router.workspaceChanged(request.change)
			break
		case 'connect':
			try {
				// the workers of the schema (runtime.workers): a channel to each, as one
				const channels: PendingChannel[] = [
					...(request.ports ?? []).map(port => new MessagePortChannel(port as MessagePort)),
					...await Promise.all((request.socketPaths ?? []).map(socketPath => SocketChannel.connect(socketPath)))
				]
				const channel = request.ports || request.socketPaths
					? new PooledChannel(channels)
					: request.port
						? new MessagePortChannel(request.port as MessagePort)
						: await SocketChannel.connect(request.socketPath!)
				router.connect(request.path, channel, request.info)
			} catch (error: any) {
				logger.error(`[data-gateway] edge: no channel to schema "${request.path || '/'}": ${error?.message ?? error}`)
			}
			break
		case 'stop':
			// stop taking requests, let the ones in flight finish (the transports wait for them), then go
			await Promise.all(transports.map(t => t.stop().catch(error => logger.error(error))))
			router.closeAll()
			await state.close().catch(() => undefined)
			await stopObservability().catch(() => undefined)
			process.exit(0)
		}
	})
	try {
		await Promise.all(transports.map(t => t.start()))
	} catch (error: any) {
		const reason = error?.message ?? String(error)
		logger.error(`[data-gateway] edge did not start: ${reason}`)
		ctl.send({ type: 'failed', reason })
		setTimeout(() => process.exit(1), 50)
		return
	}
	ctl.send({ type: 'ready' })
}

process.on('uncaughtException', error => {
	console.error('[data-gateway] edge worker: uncaught exception', error)
	process.exit(1)
})

run()
