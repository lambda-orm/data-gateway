/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import {
	QueryOptions, ScriptOptions, QueryPlan, Metadata, MetadataModel, MetadataConstraint, MetadataParameter,
	Entity, EntityMapping, Enum, Mapping, Stage, Schema, DomainSchema, SchemaData
} from '@lambdaorm/base'
import { ConnectOptions, ConnectionTarget, parseConnection } from './connection'
import { GatewayError, TransportName, unsupported } from './errors'
import { Args, Operation } from './operations'
import { McpHttpTransport, McpSseTransport, McpWebSocketTransport } from './transports/mcp'
import { RestTransport } from './transports/rest'
import { NotificationEvent, NotificationListener, Transport } from './transports/transport'
import { WebSocketTransport } from './transports/webSocket'

/** A query: the text of a λORM expression, or a function whose text is one (`p => Products.filter(...)`) */
export type Query = string | Function

/**
 * The whole metadata of a query (gateway ≥ 9.11, with the permission metadata.read): λORM's Metadata and, by sentence,
 * the source and the mapping it touches, the sentence it runs, its clauses as written and as resolved, the filters of
 * the mapping and the view, how each field is read and written, and what runs in memory (docs/pending/METADATA.md)
 */
export interface QueryMetadata extends Omit<Metadata, 'children'> {
	children?: QueryMetadata[]
	stage?: string
	view?: string
	source?: { name: string, dialect?: string, mapping: string }
	mapping?: { name: string, entity: string, table?: string, dbSchema?: string }
	sentence?: string
	clauses?: { name: string, pos?: { ln: number, col: number }, expression?: string, resolved?: string }[]
	filters?: { origin: string, entity: string, expression: string }[]
	fields?: {
		name: string, type?: string, required?: boolean, enum?: string, property?: string, inheritedFrom?: string, column?: string,
		dbType?: string, pii?: string, expression?: string, readMappingExp?: string, readExp?: string, viewReadExp?: string,
		writeExp?: string, default?: string, readValue?: string, writeValue?: string, resolved?: string
	}[]
	context?: { required?: [string, string][], check?: { view: string, entity: string, condition: string, role?: string } }
	inMemory?: string[]
}

/** What schema.search answers: one line per match; `more` beyond 40, `didYouMean` when nothing matches */
export interface DomainSearch { matches: string[], more?: number, hint?: string, didYouMean?: string[] }
/** What schema.describe answers */
export interface DescribedEntities { entities: string[], notFound?: { name: string, didYouMean: string[] }[] }

export interface Whoami { name: string, permissions: string[], schema: string, scripts: boolean }

/** A property whose value is the key of a file of a storage (docs/FILES_AND_PANELS.md) */
export interface FileProperty { entity: string, property: string, storage: string, maxBytes: number, types?: string[] }
/** What to upload: its name (for the extension of its key), its type (MIME) and its size in bytes */
export interface FileUploadRequest { name?: string, type?: string, size: number }
/**
 * A URL signed to upload a file: a request with that method and those headers to the URL, with the bytes as its body;
 * then keep `key` in the property with an update
 */
export interface FileUpload { key: string, url: string, method: string, headers?: Record<string, string>, expiresAt: string }
/** A URL signed to read the file a row names */
export interface FileUrl { url: string, expiresAt: string }
/** The state of a schema of the gateway */
export interface SchemaState { path: string, status: string, since?: string, restarts?: number, error?: string, [key: string]: unknown }

const TRANSPORTS: Record<TransportName, (target: ConnectionTarget) => Transport> = {
	http: target => new RestTransport(target),
	ws: target => new WebSocketTransport(target),
	'mcp+http': target => new McpHttpTransport(target),
	'mcp+sse': target => new McpSseTransport(target),
	'mcp+ws': target => new McpWebSocketTransport(target)
}

/**
 * The text of a query written as a lambda: `() => Countries.filter(p => p.iso3 == 'ARG').include(p => p.states)`. Its body,
 * as the function has it; without the name of the module TypeScript puts before an import when it compiles
 * (`model_1.Countries`). Not parsed here: the gateway parses it, with every function of λORM (include, bulkInsert…).
 */
export const lambdaText = (source: string): string => {
	const text = source.trim()
	const arrow = /^(?:async\s*)?(?:\(\s*\)|_\w*)\s*=>\s*([\s\S]*)$/.exec(text)
	const fn = /^(?:async\s*)?function\s*\w*\s*\(\s*\)\s*\{\s*return\s+([\s\S]*?);?\s*\}$/.exec(text)
	let body = arrow ? arrow[1] : fn ? fn[1] : text
	body = body.trim()
	// an arrow whose body is a block: { return … }
	const block = /^\{\s*return\s+([\s\S]*?);?\s*\}$/.exec(body)
	if (block) body = block[1].trim()
	return cleanLambda(body)
}

/**
 * A lambda as the gateway reads it: without what a compiler writes for an import (tsc in commonjs, esbuild): a
 * function called as `(0, functions_1.count)(p.id)` or `(0, import_x.count)(p.id)` is `count(p.id)`, and
 * `model_1.Countries` or `__model_1.Countries` is `Countries`.
 */
export const cleanLambda = (text: string): string => text
	.replace(/\(\s*0\s*,\s*[A-Za-z_$][\w$]*\.([A-Za-z_$][\w$]*)\s*\)/g, '$1')
	.replace(/(^|[^\w$.])(?:__)?[A-Za-z_$][\w$]*_\d+\.(?=[A-Za-z_$])/g, '$1')

/** the text of a query given as a function */
export const queryText = (query: Query): string => typeof query === 'string' ? query : lambdaText(query.toString())

/**
 * A connection to one schema of a Data Gateway, by the transport its connection string names. The same API on the
 * five transports (docs/DATA_GATEWAY_CLIENTS_PLAN.md §3); an operation that fails throws a GatewayError.
 */
export class DataGatewayClient {
	public readonly schema: SchemaOperations
	public readonly stage: StageOperations
	public readonly general: GeneralOperations
	public readonly files: FileOperations

	/** use connect() */
	constructor (private readonly transport: Transport, private readonly target: ConnectionTarget) {
		this.schema = new SchemaOperations(this)
		this.stage = new StageOperations(this)
		this.general = new GeneralOperations(this)
		this.files = new FileOperations(this)
	}

	/** the transport of the connection: http, ws, mcp+http, mcp+sse or mcp+ws */
	public get transportName (): TransportName { return this.transport.name }

	/** @internal one operation of the common API on the transport */
	public async call<T> (operation: Operation, args: Args = {}): Promise<T> {
		try {
			return await this.transport.call(operation, args) as T
		} catch (error) {
			if (error instanceof GatewayError && !error.operation) (error as { operation?: string }).operation = operation
			throw error
		}
	}

	private options<T extends QueryOptions> (options?: T): T | undefined {
		return this.target.stage && !options?.stage ? { ...options, stage: this.target.stage } as T : options
	}

	/**
	 * A read in streaming (the gateway ≥ 8.2, over http(s) and ws(s)): its rows as the gateway reads them, without the
	 * whole result in memory anywhere. options.batchSize (1–10 000) is the rows of each batch the gateway reads. Breaking
	 * the loop stops the read in the gateway. A write, or a query across sources, fails with StreamNotSupportedError.
	 * `for await (const row of client.stream('Orders.include(p => p.details)')) { … }`
	 */
	public async * stream<T = any> (query: Query, data: any = {}, options?: QueryOptions & { batchSize?: number }): AsyncIterable<T> {
		for await (const batch of this.streamBatches<T>(query, data, options)) yield * batch
	}

	/** stream() a batch at a time */
	public async * streamBatches<T = any> (query: Query, data: any = {}, options?: QueryOptions & { batchSize?: number }): AsyncIterable<T[]> {
		if (!this.transport.stream) throw unsupported(this.transport.name, 'stream', 'reads in streaming need http(s):// or ws(s)://')
		try {
			yield * this.transport.stream({ query: queryText(query), data, options: this.options(options) })
		} catch (error) {
			if (error instanceof GatewayError && !error.operation) (error as { operation?: string }).operation = 'stream'
			throw error
		}
	}

	/** runs a query: its rows, or what an insert, update or delete answers */
	public execute<T = any> (query: Query, data: any = {}, options?: QueryOptions): Promise<T> {
		return this.call('execute', { query: queryText(query), data, options: this.options(options) })
	}

	/** runs a script of λORM in one transaction (the gateway needs scripts.enabled): the value of its last statement */
	public executeScript<T = any> (script: string, data: any = {}, options?: ScriptOptions): Promise<T> {
		return this.call('executeScript', { script, data, options: this.options(options) })
	}

	/** queues a query to the topic: the gateway runs it in the background (on ws, `on('queue.completed')` tells when) */
	public executeQueued (query: Query, topic: string, data: any = {}, chunk?: number, options?: QueryOptions): Promise<any> {
		return this.call('executeQueued', { query: queryText(query), topic, data, chunk, options: this.options(options) })
	}

	/** the sentences a query would run, on which source and dialect, without running it */
	public plan (query: Query, options?: QueryOptions): Promise<QueryPlan> {
		return this.call('plan', { query: queryText(query), options: this.options(options) })
	}

	/** the whole metadata of a query (needs metadata.read), in its options (stage, view) */
	public metadata (query: Query, options?: QueryOptions): Promise<QueryMetadata> {
		return this.call('metadata', { query: queryText(query), options: this.options(options) })
	}
	public model (query: Query): Promise<MetadataModel[]> { return this.call('model', { query: queryText(query) }) }
	public parameters (query: Query): Promise<MetadataParameter[]> { return this.call('parameters', { query: queryText(query) }) }
	public constraints (query: Query): Promise<MetadataConstraint> { return this.call('constraints', { query: queryText(query) }) }

	/**
	 * The queries of the projects of the schema ([<namespace>.]<query>) that this credential can use, with their parameters and their
	 * model (never their text): REST and WebSocket (gateway 4.1.0, docs/NAMED_QUERIES.md)
	 */
	public queries (): Promise<{ name: string, description?: string, parameters: MetadataParameter[], model: MetadataModel[], writes: boolean }[]> { return this.call('queries') }

	/**
	 * A write that waits for a person to approve it (gateway 4.3, docs/MUTATION_APPROVAL.md): execute, query or
	 * executeScript answered { approval, status: 'pending', expiresAt } (isApprovalPending); its state now: pending, done
	 * (with its result), failed, rejected (with the reason) or expired. Every transport.
	 */
	public approval (id: string): Promise<{ id: string, status: 'pending' | 'approved' | 'done' | 'failed' | 'rejected' | 'expired', result?: unknown, error?: string, reason?: string, expiresAt: string, [key: string]: unknown }> {
		return this.call('approval', { id })
	}

	/** runs a query of the projects by its name ([<namespace>.]<query>), with its parameters: every transport */
	public query<T = any> (name: string, data: any = {}, options?: QueryOptions): Promise<T> {
		return this.call('query', { name, data, options: this.options(options) })
	}

	/**
	 * A subscription to the writes of the schema (ws only, gateway 4.2.0, docs/SUBSCRIPTIONS.md): to an entity (each
	 * write of it: action, keys its view sees, count) or to a query, a named one too (its result now, and again when it
	 * changes). The listener gets the events of this subscription only; `unsubscribe()` ends it.
	 */
	public async subscribe (
		target: { entity: string } | { query: Query, data?: any } | { name: string, data?: any },
		listener: (event: { type: 'data.changed' | 'query.changed' | 'subscription.failed', [key: string]: any }) => void
	): Promise<{ subscription: string, result?: unknown, unsubscribe: () => Promise<void> }> {
		if (!this.transport.on) throw new Error('subscriptions need a ws(s):// connection (or the SSE of GET /subscribe)')
		const started: { subscription: string, result?: unknown } = 'entity' in target
			? await this.call('subscribeEntity', { entity: target.entity })
			: 'name' in target
				? await this.call('subscribeQuery', { name: target.name, data: target.data ?? {} })
				: await this.call('subscribeQuery', { query: queryText(target.query), data: target.data ?? {} })
		const offs = (['data.changed', 'query.changed', 'subscription.failed'] as const).map(type =>
			this.transport.on!(type, params => { if (params?.subscription === started.subscription) listener({ type, ...params }) }))
		return {
			...started,
			unsubscribe: async () => {
				for (const off of offs) off()
				await this.call('unsubscribe', { subscription: started.subscription })
			}
		}
	}

	/** who the credential is and what it can do (REST only) */
	public whoami (): Promise<Whoami> { return this.call('whoami') }

	/**
	 * Begins an interactive transaction of the gateway (≥ 9.6, with transactions.enabled and the action transaction;
	 * over http(s) and ws(s)): its executes and scripts see what it wrote, until its commit or rollback. Each one holds a
	 * connection of the source in the gateway: end it (transaction() does).
	 */
	public async begin (options?: { stage?: string, view?: string }): Promise<Transaction> {
		const o = this.options(options)
		const begun = await this.call<{ id: string, stage?: string, view?: string, expiresAt?: string }>('transactionBegin', { stage: o?.stage, view: o?.view })
		return new Transaction(this, begun)
	}

	/**
	 * Runs work in an interactive transaction, as orm.transaction of @lambdaorm/lib: committed when it ends, rolled back
	 * when it throws (and the error thrown again). `await client.transaction(async tx => { await tx.execute(…) })`
	 */
	public async transaction<T> (
		first: ((tx: Transaction) => Promise<T>) | { stage?: string, view?: string },
		second?: (tx: Transaction) => Promise<T>
	): Promise<T> {
		const [options, work] = typeof first === 'function' ? [undefined, first] : [first, second]
		if (!work) throw new Error('transaction(options, work): the work is missing')
		const tx = await this.begin(options)
		let result: T
		try {
			result = await work(tx)
		} catch (error) {
			await tx.rollback().catch(() => undefined)
			throw error
		}
		if (!tx.ended) await tx.commit()
		return result
	}

	/**
	 * Notifications of the gateway (ws only): 'queue.completed' / 'queue.failed' when an executeQueued of this
	 * connection ends, 'schema.statusChanged'. Answers how to stop listening.
	 */
	public on (event: NotificationEvent, listener: NotificationListener): () => void {
		if (!this.transport.on) {
			throw new GatewayError({ code: 'unsupported', message: `notifications are not available on ${this.transport.name}: use a ws:// connection`, transport: this.transport.name, operation: 'on' })
		}
		return this.transport.on(event, listener)
	}

	public close (): Promise<void> { return this.transport.close() }
}

/** The schema as the gateway loaded it. A name that doesn't exist fails with the code not_found. */
/** An interactive transaction of the gateway (begin(), transaction()) */
export class Transaction {
	public readonly id: string
	public readonly stage?: string
	public readonly view?: string
	public readonly expiresAt?: string
	private done = false

	constructor (private readonly client: DataGatewayClient, begun: { id: string, stage?: string, view?: string, expiresAt?: string }) {
		this.id = begun.id
		this.stage = begun.stage
		this.view = begun.view
		this.expiresAt = begun.expiresAt
	}

	/** it was committed or rolled back */
	public get ended (): boolean { return this.done }

	private open (): void {
		if (this.done) throw new GatewayError({ code: 'invalid', message: `the transaction ${this.id} already ended` })
	}

	/** runs a query in the transaction */
	public execute<T = any> (query: Query, data: any = {}, options?: QueryOptions): Promise<T> {
		this.open()
		return this.client.call('execute', { query: queryText(query), data, options, transaction: this.id })
	}

	/** runs a script in the transaction (the gateway needs scripts.enabled) */
	public executeScript<T = any> (script: string, data: any = {}, options?: ScriptOptions): Promise<T> {
		this.open()
		return this.client.call('executeScript', { script, data, options, transaction: this.id })
	}

	/** makes what it wrote durable, and ends it */
	public async commit (): Promise<void> {
		this.open()
		this.done = true
		await this.client.call('transactionCommit', { id: this.id })
	}

	/** undoes what it wrote, and ends it (nothing when it already ended) */
	public async rollback (): Promise<void> {
		if (this.done) return
		this.done = true
		await this.client.call('transactionRollback', { id: this.id })
	}
}

export class SchemaOperations {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly client: DataGatewayClient) {}
	public schema (): Promise<Schema> { return this.client.call('schema') }
	public version (): Promise<{ version: string }> { return this.client.call('schemaVersion') }
	public domain (): Promise<DomainSchema> { return this.client.call('domain') }
	public entities (): Promise<Entity[]> { return this.client.call('entities') }
	public entity (entity: string): Promise<Entity> { return this.client.call('entity', { entity }) }
	/** entities, properties and relations whose name contains the text, as compact lines (`Areas.type` only in Areas) */
	public search (text: string): Promise<DomainSearch> { return this.client.call('search', { text }) }
	/** some entities, two lines each; the names that don't exist apart, with the closest ones */
	public describe (entities: string[]): Promise<DescribedEntities> { return this.client.call('describe', { entities }) }
	public enums (): Promise<Enum[]> { return this.client.call('enums') }
	public enum (name: string): Promise<Enum> { return this.client.call('enum', { enum: name }) }
	public sources (): Promise<{ name: string, dialect: string }[]> { return this.client.call('sources') }
	public source (source: string): Promise<{ name: string, dialect: string }> { return this.client.call('source', { source }) }
	public mappings (): Promise<Mapping[]> { return this.client.call('mappings') }
	public mapping (mapping: string): Promise<Mapping> { return this.client.call('mapping', { mapping }) }
	public entityMapping (mapping: string, entity: string): Promise<EntityMapping> { return this.client.call('entityMapping', { mapping, entity }) }
	public stages (): Promise<Stage[]> { return this.client.call('stages') }
	public stage (stage: string): Promise<Stage> { return this.client.call('stage', { stage }) }
	public views (): Promise<string[]> { return this.client.call('views') }
	/** the declarations of TypeScript of the domain (REST and WebSocket) */
	public typings (): Promise<string> { return this.client.call('typings') }
}

export class StageOperations {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly client: DataGatewayClient) {}
	public async exists (stage: string): Promise<boolean> { return (await this.client.call<{ exists: boolean }>('stageExists', { stage })).exists }
	public export (stage: string): Promise<SchemaData> { return this.client.call('stageExport', { stage }) }
	public async import (stage: string, data: SchemaData): Promise<void> { await this.client.call('stageImport', { stage, data }) }
}

export class GeneralOperations {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly client: DataGatewayClient) {}
	public version (): Promise<{ version: string }> { return this.client.call('version') }
	public health (): Promise<{ message: string, time: string, uptime: number }> { return this.client.call('health') }
	/** that the gateway answers, without checking the schema: { message: 'pong' } (on MCP, its own ping) */
	public ping (): Promise<{ message: string, time?: string }> { return this.client.call('ping') }
	/** the schemas of the gateway and their state: on a connection to its root (a URL without a schema), REST and WebSocket */
	public schemas (): Promise<SchemaState[]> { return this.client.call('schemas') }
}

/**
 * The files of some properties (gateway files.properties, docs/FILES_AND_PANELS.md): the gateway signs short-lived URLs,
 * the bytes go between the caller and the storage. REST and WebSocket.
 */
export class FileOperations {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly client: DataGatewayClient) {}
	/** the properties that keep files that the credential sees */
	public list (): Promise<FileProperty[]> { return this.client.call('files') }
	/** a URL to upload a file to the property (write on its entity; its type and size within what its storage takes) */
	public upload (entity: string, property: string, file: FileUploadRequest): Promise<FileUpload> {
		return this.client.call('fileUpload', { entity, property, name: file.name, type: file.type, size: file.size })
	}

	/** a URL to read the file of the key that a row of the entity keeps in the property */
	public url (entity: string, property: string, key: string): Promise<FileUrl> { return this.client.call('fileUrl', { entity, property, key }) }
}

/**
 * Connects to a schema of a Data Gateway. The scheme of the URL chooses the transport:
 * `http(s)://` REST, `ws(s)://` JSON-RPC over WebSocket, `mcp+http(s)://` MCP Streamable HTTP, `mcp+sse(s)://` MCP
 * HTTP+SSE (legacy), `mcp+ws(s)://` MCP over WebSocket. Without a URL, DATA_GATEWAY_URL.
 *
 * ```ts
 * const gateway = await connect('mcp+http://localhost:8081/northwind', { apiKey: process.env.GATEWAY_KEY })
 * const rows = await gateway.execute('Products.filter(p => p.price > min).map(p => p.name)', { min: 50 })
 * ```
 */
export const connect = async (connection?: string, options: ConnectOptions = {}): Promise<DataGatewayClient> => {
	const target = parseConnection(connection, options)
	const transport = TRANSPORTS[target.transport](target)
	await transport.open()
	return new DataGatewayClient(transport, target)
}

/** What a write that waits for a person answers at once (gateway 4.3): nothing changed yet; client.approval(id) tells */
export interface ApprovalPending { approval: string, status: 'pending', expiresAt: string, message: string }

export const isApprovalPending = (value: unknown): value is ApprovalPending =>
	!!value && typeof value === 'object' && typeof (value as any).approval === 'string' && (value as any).status === 'pending'
