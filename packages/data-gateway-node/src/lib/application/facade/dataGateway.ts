import { FilesUseCases, UploadRequest } from '../files/files'
import { GatewayError } from '../../domain/errors/gatewayError'
import { ApprovalUseCases } from '../approval/approvals'
import { notFound, timeout } from '../../domain/errors/gatewayError'
import { NamedQueryRequest, NamedQueryUseCases } from '../usecases/namedQueryUseCases'
import {
	DataGatewayPort, ExecuteRequest, QueryRequest, QueuedRequest, RequestContext, ScriptRequest, StreamRequest
} from '../ports/input/dataGatewayPort'
import { ClockPort } from '../ports/output/supportPorts'
import { OrmSchemaPort } from '../ports/output/ormPorts'
import { QueryUseCases } from '../usecases/queryUseCases'
import { RowStream, rowStreamOf } from '../../domain/runtime/rowStream'
import { ScriptUseCase } from '../usecases/scriptUseCase'
import { QueueUseCase } from '../usecases/queueUseCase'
import { SchemaUseCases, StageUseCases } from '../usecases/schemaUseCases'

export interface DataGatewayUseCases {
	queries: QueryUseCases
	script: ScriptUseCase
	queue: QueueUseCase
	schema: SchemaUseCases
	stages: StageUseCases
	/** the queries of the projects of the schema; without them, none */
	named?: NamedQueryUseCases
	/** the writes that wait for a person (docs/MUTATION_APPROVAL.md) */
	approvals?: ApprovalUseCases
	/** the files of some properties (docs/FILES_AND_PANELS.md); without it, none */
	files?: FilesUseCases
}

/**
 * The gateway for one schema: the single entry point of every transport. Delegates to the use cases (which authorize
 * and audit) and answers 504 when an operation takes longer than server.timeout. The operation itself is not
 * cancelled (λORM has no cancellation): a script stops on its own timeout, a query when the database answers.
 */
export class DataGateway implements DataGatewayPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly useCases: DataGatewayUseCases,
		private readonly orm: OrmSchemaPort,
		private readonly clock: ClockPort,
		private readonly packageVersion: string,
		private readonly timeoutMs: number,
		/** reads in streaming at once (server.maxStreams); 0 = no limit */
		private readonly maxStreams = 0
	) {}

	/** the reads in streaming open now: each holds a connection of λORM's pool until it ends */
	private streams = 0

	private limit<T> (operation: () => Promise<T>): Promise<T> {
		let timer: ReturnType<typeof setTimeout> | undefined
		const expired = new Promise<never>((_resolve, reject) => {
			timer = setTimeout(() => reject(timeout(this.timeoutMs)), this.timeoutMs)
		})
		return Promise.race([Promise.resolve().then(operation), expired]).finally(() => clearTimeout(timer))
	}

	public async version () { return { version: this.packageVersion } }

	public async health () {
		this.orm.check()
		return { message: 'OK', time: this.clock.now().toISOString(), uptime: this.clock.uptimeSeconds() }
	}

	public async ping () { return { message: 'pong', time: this.clock.now().toISOString() } }

	public plan (ctx: RequestContext, request: QueryRequest) { return this.limit(() => this.useCases.queries.plan(ctx, request)) }
	public metadata (ctx: RequestContext, request: QueryRequest) { return this.limit(() => this.useCases.queries.metadata(ctx, request)) }
	public model (ctx: RequestContext, request: QueryRequest) { return this.limit(() => this.useCases.queries.model(ctx, request)) }
	public parameters (ctx: RequestContext, request: QueryRequest) { return this.limit(() => this.useCases.queries.parameters(ctx, request)) }
	public constraints (ctx: RequestContext, request: QueryRequest) { return this.limit(() => this.useCases.queries.constraints(ctx, request)) }
	public execute (ctx: RequestContext, request: ExecuteRequest) { return this.limit(() => this.useCases.queries.execute(ctx, request)) }
	/**
	 * Over server.maxStreams, 429 at once (with Retry-After): a stream over the pool would wait for a connection and fail
	 * at its connect timeout. Its place is free when it ends, fails or is cancelled.
	 */
	public async stream (ctx: RequestContext, request: StreamRequest): Promise<RowStream> {
		if (this.maxStreams > 0 && this.streams >= this.maxStreams) throw tooManyStreams(this.maxStreams)
		this.streams++
		let held = true
		const release = () => {
			if (!held) return
			held = false
			this.streams--
		}
		try {
			return counted(rowStreamOf(await this.limit(() => this.useCases.queries.stream(ctx, request))), release)
		} catch (error) {
			release()
			throw error
		}
	}
	public executeScript (ctx: RequestContext, request: ScriptRequest) { return this.limit(() => this.useCases.script.execute(ctx, request)) }
	public executeQueued (ctx: RequestContext, request: QueuedRequest) { return this.limit(() => this.useCases.queue.execute(ctx, request)) }
	public async approval (ctx: RequestContext, id: string) {
		if (!this.useCases.approvals) throw new GatewayError(404, 'NotFoundError', `the approval "${id}" doesn't exist`)
		return this.useCases.approvals.status(ctx, String(id ?? ''))
	}

	/** without a scope (a facade not decorated: tests), what its principal says */
	public async scope (ctx: RequestContext) {
		const p = ctx.principal
		const view = p.view ?? 'default'
		const stage = p.stage ?? 'default'
		const access = p.access ?? { '*': { read: p.permissions.has('read'), write: p.permissions.has('write') } }
		return { view, stage, views: [view], stages: [stage], permissions: [...p.permissions], access, roles: [...(p.roles ?? [])], ...(p.maxRows !== undefined ? { maxRows: p.maxRows } : {}) }
	}

	public async files (ctx: RequestContext) { return this.useCases.files ? this.useCases.files.list(ctx) : [] }

	private filesOf (entity: string, property: string): FilesUseCases {
		if (!this.useCases.files) throw new GatewayError(404, 'NotFoundError', `${entity}.${property} keeps no files (files.properties)`)
		return this.useCases.files
	}

	public fileUpload (ctx: RequestContext, entity: string, property: string, request: UploadRequest) {
		return this.limit(() => this.filesOf(entity, property).upload(ctx, String(entity), String(property), request))
	}

	public fileUrl (ctx: RequestContext, entity: string, property: string, key: string) {
		return this.limit(() => this.filesOf(entity, property).url(ctx, String(entity), String(property), key))
	}

	public async queries (ctx: RequestContext) { return this.useCases.named ? this.useCases.named.list(ctx) : [] }
	public query (ctx: RequestContext, name: string, request: NamedQueryRequest) {
		const named = this.useCases.named
		if (!named) return Promise.reject(notFound(`query ${name} not found (the projects of the schema have no queries)`))
		return this.limit(() => named.execute(ctx, name, request ?? {}))
	}

	public schema (ctx: RequestContext) { return this.useCases.schema.schema(ctx) }
	public schemaVersion (ctx: RequestContext) { return this.useCases.schema.version(ctx) }
	public domain (ctx: RequestContext) { return this.useCases.schema.domain(ctx) }
	public sources (ctx: RequestContext) { return this.useCases.schema.sources(ctx) }
	public source (ctx: RequestContext, name: string) { return this.useCases.schema.source(ctx, name) }
	public entities (ctx: RequestContext) { return this.useCases.schema.entities(ctx) }
	public entity (ctx: RequestContext, name: string) { return this.useCases.schema.entity(ctx, name) }
	public enums (ctx: RequestContext) { return this.useCases.schema.enums(ctx) }
	public enum (ctx: RequestContext, name: string) { return this.useCases.schema.enum(ctx, name) }
	public mappings (ctx: RequestContext) { return this.useCases.schema.mappings(ctx) }
	public mapping (ctx: RequestContext, name: string) { return this.useCases.schema.mapping(ctx, name) }
	public entityMapping (ctx: RequestContext, mapping: string, entity: string) { return this.useCases.schema.entityMapping(ctx, mapping, entity) }
	public stages (ctx: RequestContext) { return this.useCases.schema.stages(ctx) }
	public stage (ctx: RequestContext, name: string) { return this.useCases.schema.stage(ctx, name) }
	public views (ctx: RequestContext) { return this.useCases.schema.views(ctx) }
	public typings (ctx: RequestContext) { return this.useCases.schema.typings(ctx) }
	public search (ctx: RequestContext, text: string) { return this.useCases.schema.search(ctx, text) }
	public describe (ctx: RequestContext, entities: string[]) { return this.useCases.schema.describe(ctx, entities) }

	public stageExists (ctx: RequestContext, stage: string) { return this.limit(() => this.useCases.stages.exists(ctx, stage)) }
	public stageExport (ctx: RequestContext, stage: string) { return this.limit(() => this.useCases.stages.export(ctx, stage)) }
	public stageImport (ctx: RequestContext, stage: string, data: unknown) { return this.limit(() => this.useCases.stages.import(ctx, stage, data)) }
}

const tooManyStreams = (max: number): GatewayError =>
	new GatewayError(429, 'TooManyRequestsError', `the schema has ${max} reads in streaming open (server.maxStreams): retry later`)

/** a RowStream that calls release once: at its end, its error or its cancel */
const counted = (stream: RowStream, release: () => void): RowStream => ({
	next: async () => {
		try {
			const batch = await stream.next()
			if (!batch) release()
			return batch
		} catch (error) {
			release()
			throw error
		}
	},
	cancel: async () => {
		release()
		await stream.cancel()
	}
})
