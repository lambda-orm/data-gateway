import { ApprovalGate } from '../approval/approvals'
import { Metadata, MetadataConstraint, MetadataModel, MetadataParameter, QueryPlan } from '@lambdaorm/base'
import { authorize, authorizeQuery } from '../../domain/auth/authorizationPolicy'
import { badRequest, GatewayError } from '../../domain/errors/gatewayError'
import { BATCH_SIZE_MAX } from '../../domain/runtime/rowStream'
import { classifyQuery, QueryClassification } from '../../domain/query/queryClassification'
import { ExecuteRequest, QueryRequest, RequestContext, StreamRequest } from '../ports/input/dataGatewayPort'
import { OrmQueryPort } from '../ports/output/ormPorts'
import { Auditor } from './auditor'
import { requestOptions } from './requestOptions'
import { NO_VIEWS, ViewResolver } from './viewResolver'
import { ResultCache } from '../cache/resultCache'
import { readEntities, RelatedEntity } from '../../domain/query/readEntities'

/** The cache of the reads of a schema (docs/RESULT_CACHE.md), and its domain (the relations a read goes through) */
export interface ReadsCache {
	results: ResultCache
	domain: () => RelatedEntity[]
}

export const requireQuery = (query: unknown): string => {
	if (typeof query !== 'string' || query.trim() === '') {
		throw badRequest('QueryError', 'query is required')
	}
	return query
}

/** What λORM answers about a query, and its execution: authorized with the query's classification, writes audited. */
export class QueryUseCases {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly orm: OrmQueryPort,
		private readonly auditor: Auditor,
		private readonly views: ViewResolver = NO_VIEWS,
		private readonly cache?: ReadsCache,
		/** the writes that wait for a person (docs/MUTATION_APPROVAL.md) */
		private readonly approvals?: ApprovalGate
	) {}

	/** its writes wait for a person (docs/MUTATION_APPROVAL.md) */
	public needsApproval (ctx: RequestContext): boolean {
		return !!this.approvals?.needs(ctx)
	}

	/** the view of λORM of who calls (docs/VIEWS_BY_IDENTITY.md) */
	public viewOf (ctx: RequestContext): string | undefined {
		return this.views.of(ctx.principal)
	}

	/** the options of the metadata of a query: the view of who calls */
	private inView (ctx: RequestContext): { view?: string } {
		const view = this.viewOf(ctx)
		return view ? { view } : {}
	}

	public async plan (ctx: RequestContext, request: QueryRequest): Promise<QueryPlan> {
		const query = requireQuery(request.query)
		authorizeQuery(ctx.principal, 'plan', await this.classify(query, ctx))
		return this.orm.plan(query, requestOptions(request.options, ctx, this.viewOf(ctx)))
	}

	public async metadata (ctx: RequestContext, request: QueryRequest): Promise<Metadata> {
		authorize(ctx.principal, 'metadata')
		return this.orm.metadata(requireQuery(request.query), this.inView(ctx))
	}

	public async model (ctx: RequestContext, request: QueryRequest): Promise<MetadataModel[]> {
		authorize(ctx.principal, 'model')
		return this.orm.model(requireQuery(request.query), this.inView(ctx))
	}

	public async parameters (ctx: RequestContext, request: QueryRequest): Promise<MetadataParameter[]> {
		authorize(ctx.principal, 'parameters')
		return this.orm.parameters(requireQuery(request.query), this.inView(ctx))
	}

	public async constraints (ctx: RequestContext, request: QueryRequest): Promise<MetadataConstraint> {
		authorize(ctx.principal, 'constraints')
		return this.orm.constraints(requireQuery(request.query), this.inView(ctx))
	}

	/**
	 * What the query does (λORM metadata, before connecting to any database), in the view of who calls: an entity the
	 * view excludes is a ViewError (403) here
	 */
	public async classify (query: string, ctx?: RequestContext): Promise<QueryClassification> {
		return classifyQuery(await this.orm.metadata(query, ctx ? this.inView(ctx) : {}))
	}

	/** named: the name of a query of the projects ([<namespace>.]<query>) run by it (its audit says it) */
	public async execute (ctx: RequestContext, request: ExecuteRequest, named?: string): Promise<any> {
		const query = requireQuery(request.query)
		const classification = await this.classify(query, ctx)
		authorizeQuery(ctx.principal, 'execute', classification)
		const options = requestOptions(request.options, ctx, this.viewOf(ctx))
		// a write that waits for a person: nothing runs now (docs/MUTATION_APPROVAL.md §3)
		if (classification.writes && this.approvals?.needs(ctx)) return this.approvals.request(ctx, 'execute', query, request.data, request.options as Record<string, unknown> | undefined, named, options as Record<string, unknown>)
		const run = () => this.orm.execute(query, request.data, options)
		// a hit for a transport that only sends it stays JSON (PF2); a named query too: λORM keeps its maxRows (PF8)
		if (!classification.writes) return this.cache ? this.cached(query, request.data, options, classification.entities, run, ctx.serialized === true) : run()
		return this.auditor.track(ctx, {
			operation: 'execute',
			actions: classification.actions,
			entities: classification.entities,
			query,
			...(named ? { name: named } : {}),
			data: request.data
		}, run)
	}

	/**
	 * A read in streaming (PERFORMANCE.md PF9): with the permissions, the view and the options of execute, in batches of
	 * at most options.batchSize rows. Only a read of one source: a write, or what λORM solves in memory (across sources,
	 * a transformation), is 422 StreamNotSupportedError (run it with execute). Never through the result cache.
	 */
	public async stream (ctx: RequestContext, request: StreamRequest): Promise<AsyncIterable<unknown[]>> {
		const query = requireQuery(request.query)
		const classification = await this.classify(query, ctx)
		authorizeQuery(ctx.principal, 'execute', classification)
		if (classification.writes) throw notStreamable('a stream reads: run a write with execute')
		const options = requestOptions(request.options, ctx, this.viewOf(ctx)) as StreamRequest['options'] & { actor?: unknown }
		if (options.batchSize !== undefined) {
			const size = Number(options.batchSize)
			if (!Number.isInteger(size) || size < 1 || size > BATCH_SIZE_MAX) throw badRequest('ValidationError', `options.batchSize is a number of rows from 1 to ${BATCH_SIZE_MAX}`)
			options.batchSize = size
		}
		return streamable(this.orm.executeStream(query, request.data, options as any))
	}

	/**
	 * A read through the cache: its key is the query, its data and its options (the stage, the view and the context of
	 * who calls; never the actor), so two identities never share a result. A read of an entity the cache doesn't keep
	 * goes to the database.
	 */
	private async cached (query: string, data: unknown, options: object, sentences: string[], run: () => Promise<unknown>, serialized = false): Promise<unknown> {
		const cache = this.cache!
		const entities = readEntities(query, sentences, cache.domain())
		if (cache.results.ttlFor(entities) === undefined) return run()
		const relevant: Record<string, unknown> = { ...options }
		delete relevant.actor
		const key = cache.results.keyOf({ query, data: data ?? null, options: relevant })
		const hit = serialized ? cache.results.getSerialized(key) : cache.results.get(key)
		if (hit) return hit.value
		const value = await run()
		cache.results.set(key, value, entities)
		return value
	}

}

const notStreamable = (message: string): GatewayError => new GatewayError(422, 'StreamNotSupportedError', message)

/** λORM's refusals of executeStream (across sources, a transformation…) as 422: the client runs it with execute */
async function * streamable (batches: AsyncIterable<unknown[]>): AsyncIterable<unknown[]> {
	try {
		yield * batches
	} catch (error: any) {
		if (error?.name === 'Error' && typeof error.message === 'string' && error.message.startsWith('executeStream')) throw notStreamable(error.message)
		throw error
	}
}
