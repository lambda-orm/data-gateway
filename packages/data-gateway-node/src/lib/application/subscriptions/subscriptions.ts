import { authorizeEntity, authorizeQuery } from '../../domain/auth/authorizationPolicy'
import { badRequest, GatewayError, notFound } from '../../domain/errors/gatewayError'
import { classifyQuery } from '../../domain/query/queryClassification'
import { readEntities } from '../../domain/query/readEntities'
import { DataChangeSummary, toWire } from '../../domain/runtime/channelProtocol'
import { SerializedJson } from '../../domain/runtime/serializedJson'
import { DataGatewayPort, RequestContext } from '../ports/input/dataGatewayPort'

export interface SubscriptionLimits {
	/** subscriptions at a time on one connection */
	max: number
	/** a subscribed query is run again at most once in this time, however many writes arrive */
	debounceMs: number
}

interface EntitySubscription {
	kind: 'entity'
	entity: string
	primaryKey: string[]
}

interface QuerySubscription {
	kind: 'query'
	/** the text, or the name of a query of the projects ([<namespace>.]<query>) */
	query?: string
	name?: string
	data: unknown
	reads: string[]
	/** its last result as JSON: a new one is sent only when it differs */
	last: Buffer
	timer?: NodeJS.Timeout
	running: boolean
	again: boolean
}

type Subscription = EntitySubscription | QuerySubscription

/**
 * The runs of the subscribed queries of a schema (by its facade) since its last write. A write reaches every subscriber
 * at once: those with the same identity (without its actor, as the result cache) and the same query with its data share
 * one run (PERFORMANCE.md §5). Each write starts a new generation: nothing of before it is reused.
 */
interface SharedRuns {
	generation: number
	/** the events of writes already counted (every connection receives the same one) */
	seen: WeakSet<object>
	runs: Map<string, Promise<unknown>>
}
const sharedRuns = new WeakMap<DataGatewayPort, SharedRuns>()

const runsOf = (gateway: DataGatewayPort): SharedRuns => {
	let shared = sharedRuns.get(gateway)
	if (!shared) sharedRuns.set(gateway, shared = { generation: 0, seen: new WeakSet(), runs: new Map() })
	return shared
}

/** a write: the results of before it are not reused */
const written = (gateway: DataGatewayPort, changes: object): void => {
	const shared = runsOf(gateway)
	if (shared.seen.has(changes)) return
	shared.seen.add(changes)
	shared.generation++
	shared.runs.clear()
}

const shared = (gateway: DataGatewayPort, key: string, run: () => Promise<unknown>): Promise<unknown> => {
	const { runs } = runsOf(gateway)
	const existing = runs.get(key)
	if (existing) return existing
	const started = run()
	runs.set(key, started)
	// a failure is not shared with the next ones
	started.catch(() => { if (runs.get(key) === started) runs.delete(key) })
	return started
}

/** the JSON of a result: the bytes the worker made, or serialized here */
const jsonOf = (result: unknown): Buffer => result instanceof SerializedJson
	? Buffer.from(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength)
	: Buffer.from(JSON.stringify(result ?? null))

/**
 * The subscriptions of one connection (a WebSocket, an SSE stream) to the writes of its schema (docs/SUBSCRIPTIONS.md),
 * always with the identity of who subscribed: its permissions, its view and its context.
 *
 * - To an entity: each write of it (action, keys, count), never the data; with keys, only those its view sees.
 * - To a query (or a named one): run again when something it reads is written, at most once per debounce, and its new
 *   result sent only when it changed.
 */
export class ConnectionSubscriptions {
	private readonly subscriptions = new Map<string, Subscription>()
	private sequence = 0
	private readonly off: () => void
	/** who runs the subscribed queries, as the runs of other connections compare it */
	private readonly identity: string

	constructor (
		private readonly gateway: DataGatewayPort,
		private readonly ctx: RequestContext,
		onDataChange: (listener: (changes: DataChangeSummary[]) => void) => () => void,
		private readonly emit: (event: 'data.changed' | 'query.changed' | 'subscription.failed', params: Record<string, unknown>) => void,
		private readonly limits: SubscriptionLimits
	) {
		this.off = onDataChange(changes => {
			written(gateway, changes)
			this.changed(changes).catch(() => undefined)
		})
		const who: Partial<ReturnType<typeof toWire>> = toWire(ctx.principal)
		delete who.actor
		this.identity = JSON.stringify({ who, transport: ctx.transport })
	}

	/**
	 * who subscribes as its schema scopes it (docs/DATA_GATEWAY_AUTHORIZATION.md §4): its stage and what it may do there
	 * (the principal of the connection is the edge's, before its stage)
	 */
	private async scoped (): Promise<RequestContext['principal']> {
		const scope = await this.gateway.scope(this.ctx)
		return { ...this.ctx.principal, permissions: new Set(scope.permissions as any), access: scope.access, stage: scope.stage }
	}

	private nextId (): string {
		if (this.subscriptions.size >= this.limits.max) {
			throw new GatewayError(429, 'TooManySubscriptionsError', `at most ${this.limits.max} subscriptions on a connection`)
		}
		return `s${++this.sequence}`
	}

	/** to the writes of an entity of its view */
	public async entity (entity: unknown): Promise<{ subscription: string }> {
		if (typeof entity !== 'string' || !entity) throw badRequest('ValidationError', 'entity is required (the name of an entity)')
		authorizeEntity(await this.scoped(), entity, 'read')
		// an entity its view excludes is not there for it
		const found = await this.gateway.entity(this.ctx, entity)
		const subscription = this.nextId()
		this.subscriptions.set(subscription, { kind: 'entity', entity, primaryKey: (found as { primaryKey?: string[] }).primaryKey ?? [] })
		return { subscription }
	}

	/** to a query (its text and data) or a named one: its result now, and again when it changes */
	public async query (params: { query?: unknown, name?: unknown, data?: unknown }): Promise<{ subscription: string, result: unknown }> {
		let reads: string[]
		if (typeof params.name === 'string' && params.name) {
			const info = (await this.gateway.queries(this.ctx)).find(q => q.name === params.name)
			if (!info) throw notFound(`query ${params.name} not found (GET /queries lists them)`)
			if (info.writes) throw badRequest('ValidationError', `the query ${params.name} writes: only a read can be subscribed`)
			reads = info.reads
		} else if (typeof params.query === 'string' && params.query.trim()) {
			const classification = classifyQuery(await this.gateway.metadata(this.ctx, { query: params.query }))
			if (classification.writes) throw badRequest('ValidationError', 'the query writes: only a read can be subscribed')
			authorizeQuery(await this.scoped(), 'execute', classification)
			reads = readEntities(params.query, classification.entities, await this.gateway.entities(this.ctx) as { name: string, relations?: { name: string, entity: string }[] }[])
		} else {
			throw badRequest('ValidationError', 'query (its text) or name (of a query of the projects: [<namespace>.]<query>) is required')
		}
		const subscription = this.nextId()
		const sub: QuerySubscription = {
			kind: 'query',
			...(typeof params.name === 'string' && params.name ? { name: params.name } : { query: params.query as string }),
			data: params.data ?? {},
			reads,
			last: Buffer.alloc(0),
			running: false,
			again: false
		}
		const result = await this.run(sub)
		sub.last = jsonOf(result)
		this.subscriptions.set(subscription, sub)
		return { subscription, result }
	}

	public unsubscribe (subscription: unknown): { unsubscribed: boolean } {
		const sub = typeof subscription === 'string' ? this.subscriptions.get(subscription) : undefined
		if (!sub) throw notFound(`no subscription "${String(subscription)}" on this connection`)
		if (sub.kind === 'query' && sub.timer) clearTimeout(sub.timer)
		this.subscriptions.delete(subscription as string)
		return { unsubscribed: true }
	}

	/** the connection closed: every subscription goes */
	public close (): void {
		this.off()
		for (const sub of this.subscriptions.values()) if (sub.kind === 'query' && sub.timer) clearTimeout(sub.timer)
		this.subscriptions.clear()
	}

	public get size (): number { return this.subscriptions.size }

	/**
	 * its result as the worker serialized it (compared as bytes, sent as they are where the transport can: PF2); run
	 * again after a write, shared with the subscribers of the same identity and query
	 */
	private run (sub: QuerySubscription, again = false): Promise<unknown> {
		const ctx: RequestContext = { ...this.ctx, serialized: true }
		const run = () => sub.name
			? this.gateway.query(ctx, sub.name, { data: sub.data })
			: this.gateway.execute(ctx, { query: sub.query!, data: sub.data })
		if (!again) return run()
		return shared(this.gateway, JSON.stringify([this.identity, sub.name ?? null, sub.query ?? null, sub.data ?? null]), run)
	}

	private async changed (changes: DataChangeSummary[]): Promise<void> {
		const entities = new Set(changes.map(c => c.entity))
		for (const [subscription, sub] of this.subscriptions) {
			if (sub.kind === 'entity') {
				for (const change of changes.filter(c => c.entity === sub.entity)) await this.entityChanged(subscription, sub, change)
			} else if (sub.reads.some(entity => entities.has(entity))) {
				this.schedule(subscription, sub)
			}
		}
	}

	/** a write of a subscribed entity: with keys, only those its view sees (read in its view, docs/SUBSCRIPTIONS.md §4) */
	private async entityChanged (subscription: string, sub: EntitySubscription, change: DataChangeSummary): Promise<void> {
		let keys = change.keys
		if (keys?.length && sub.primaryKey.length) {
			try {
				keys = await this.visible(sub, keys)
			} catch {
				return
			}
			if (keys.length === 0) return
		}
		this.emit('data.changed', {
			subscription,
			entity: change.entity,
			action: change.action,
			...(keys?.length ? { keys } : {}),
			...(change.count !== undefined ? { count: change.count } : {})
		})
	}

	/** the keys of the change that its view sees: they are read with its identity (its view, its context) */
	private async visible (sub: EntitySubscription, keys: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
		const data: Record<string, unknown> = {}
		const conditions = keys.map((key, i) => sub.primaryKey.map((field, j) => {
			data[`k${i}_${j}`] = key[field]
			return `p.${field} == k${i}_${j}`
		}).join(' && '))
		const query = `${sub.entity}.filter(p => ${conditions.map(c => `(${c})`).join(' || ')}).map(p => [${sub.primaryKey.map(f => `p.${f}`).join(', ')}])`
		const rows = await this.gateway.execute(this.ctx, { query, data }) as Record<string, unknown>[]
		const seen = new Set((rows ?? []).map(row => JSON.stringify(sub.primaryKey.map(f => row[f]))))
		return keys.filter(key => seen.has(JSON.stringify(sub.primaryKey.map(f => key[f]))))
	}

	/** run the query again, at most once per debounce; a write during a run makes it run once more after */
	private schedule (subscription: string, sub: QuerySubscription): void {
		if (sub.running) { sub.again = true; return }
		if (sub.timer) return
		sub.timer = setTimeout(() => {
			sub.timer = undefined
			sub.running = true
			this.run(sub, true)
				.then(result => {
					const json = jsonOf(result)
					if (!json.equals(sub.last) && this.subscriptions.get(subscription) === sub) {
						sub.last = json
						this.emit('query.changed', { subscription, result })
					}
				}, (error: any) => {
					if (this.subscriptions.get(subscription) === sub) this.emit('subscription.failed', { subscription, error: error?.name ?? 'Error', message: error?.message ?? String(error) })
				})
				.finally(() => {
					sub.running = false
					if (sub.again) { sub.again = false; this.schedule(subscription, sub) }
				})
		}, this.limits.debounceMs)
	}
}
