import { isApprovalPending } from '../../domain/approval/approval'
import { toHttpError } from '../../domain/errors/errorStatus'
import { GatewayError } from '../../domain/errors/gatewayError'
import { SerializedJson } from '../../domain/runtime/serializedJson'
import { RowStream } from '../../domain/runtime/rowStream'
import {
	ChannelChunk, ChannelControl, ChannelRequest, ChannelResponse, COMMAND_OPERATIONS, DataChangeSummary, CommandOperation, CONTEXT_FREE_OPERATIONS, fromWire, GATEWAY_OPERATIONS, MCP_OPERATIONS, WireError
} from '../../domain/runtime/channelProtocol'
import { DataGatewayPort, RequestContext } from '../ports/input/dataGatewayPort'
import { McpServerPort } from '../ports/input/mcpServerPort'
import { LoggerPort, NO_TRACING, TracingPort } from '../ports/output/supportPorts'

export const responseTooLarge = (bytes: number, max: number, partial = false): GatewayError =>
	new GatewayError(413, 'ResponseTooLargeError', `the result has ${partial ? 'more than ' : ''}${bytes} bytes, more than server.maxResponseBytes (${max}): use .page(1, n), aggregate in the query or filter more`)

const encoder = new TextEncoder()
/** the rows serialized before their bytes are counted: few encodes, and the count close to where it went past */
const CHUNK_CHARS = 64 * 1024

/**
 * The JSON of a result within maxResponseBytes (0 = no limit). The rows of an array are serialized one by one and
 * their bytes counted as they go: a result too large stops where it goes past the limit (PERFORMANCE.md PF8), before
 * the whole text exists (a text of several hundred MB, besides the memory, can be longer than V8 allows). The bytes are
 * those of JSON.stringify of the whole result.
 */
export const serializeWithin = (result: unknown, max: number): Uint8Array => {
	if (!Array.isArray(result) || max <= 0) {
		const json = encoder.encode(JSON.stringify(result))
		if (max > 0 && json.byteLength > max) throw responseTooLarge(json.byteLength, max)
		return json
	}
	const chunks: Buffer[] = []
	let pending = '['
	let total = 0
	const flush = () => {
		const chunk = Buffer.from(pending, 'utf8')
		total += chunk.byteLength
		if (total > max) throw responseTooLarge(total, max, true)
		chunks.push(chunk)
		pending = ''
	}
	for (let i = 0; i < result.length; i++) {
		// as JSON.stringify of the array: what has no JSON (undefined, a function) is null
		pending += (i > 0 ? ',' : '') + (JSON.stringify(result[i]) ?? 'null')
		if (pending.length >= CHUNK_CHARS) flush()
	}
	pending += ']'
	flush()
	// its own memory, never Node's shared pool of small Buffers: the channel transfers json.buffer to the edge
	const json = new Uint8Array(total)
	let offset = 0
	for (const chunk of chunks) {
		json.set(chunk, offset)
		offset += chunk.byteLength
	}
	return json
}

/** A stream of one connection of the edge, waiting for its pull */
interface OpenStream {
	pulled: boolean
	cancelled: boolean
	wake?: () => void
}

/**
 * The streams of one connection of the edge (a MessagePort, a socket): their ids are of that connection. The receiver
 * sends the chunks and passes the pulls and cancels; when the connection closes, its streams stop.
 */
export class StreamLink {
	public readonly open = new Map<number, OpenStream>()

	// eslint-disable-next-line no-useless-constructor
	constructor (public readonly send: (chunk: ChannelChunk) => void) {}

	public control (message: ChannelControl): void {
		const stream = this.open.get(message.id)
		if (!stream) return
		if (message.type === 'cancel') stream.cancelled = true
		else stream.pulled = true
		const wake = stream.wake
		stream.wake = undefined
		wake?.()
	}

	/** the connection closed: nobody reads its streams */
	public close (): void {
		for (const id of [...this.open.keys()]) this.control({ type: 'cancel', id })
	}
}

/**
 * The schema worker's side of the channel: runs an operation of the edge on the real facade or MCP server and
 * answers with the result already serialized (bytes, transferable without a copy) or a wire error. Only the
 * operations of the ports are callable; a request past its deadline is skipped (nobody waits for it).
 */
export class ChannelDispatcher {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly gateway: DataGatewayPort,
		private readonly mcp: McpServerPort,
		private readonly maxResponseBytes: number,
		private readonly logger: LoggerPort,
		/** runtime.metrics: this worker's metrics, for the edge to aggregate */
		private readonly metrics?: () => Promise<unknown>,
		/** the commands of the workspace (admin) */
		private readonly commands?: { run (ctx: RequestContext, op: CommandOperation, args: unknown[]): Promise<unknown> },
		/** the trace of the edge: what the worker does is part of it */
		private readonly tracing: TracingPort = NO_TRACING,
		/** the writes of another worker of the schema (runtime.workers), that the edge forwards */
		private readonly siblingChanges?: (changes: DataChangeSummary[]) => void
	) {}

	public async dispatch (request: ChannelRequest, link?: StreamLink): Promise<ChannelResponse | undefined> {
		if (Date.now() > request.deadline) return undefined
		if (request.stream) return this.stream(request, link)
		try {
			const result = await this.tracing.within(request.trace, () => this.run(request))
			if (result === undefined) return { type: 'response', id: request.id }
			// a result that is already JSON (a hit of the result cache) goes as it is
			const json = result instanceof SerializedJson ? result.bytes : serializeWithin(result, this.maxResponseBytes)
			if (this.maxResponseBytes > 0 && json.byteLength > this.maxResponseBytes) throw responseTooLarge(json.byteLength, this.maxResponseBytes)
			// a write waiting for a person is answered otherwise (202): the edge needs to see it
			const serialized = request.serialized === true && !isApprovalPending(result)
			return { type: 'response', id: request.id, json, ...(serialized ? { serialized } : {}) }
		} catch (error: any) {
			return { type: 'response', id: request.id, error: this.wire(error) }
		}
	}

	/**
	 * A read in streaming (PF9): each batch is a chunk, and the next one is read while the edge sends it (one batch ahead)
	 * but sent only when the edge pulls (its client took the one before): memory of two batches. The end is the response
	 * ({ rows }); an error, its wire error; a cancel (who asked left), nothing more, and λORM closes its cursor.
	 */
	private async stream (request: ChannelRequest, link: StreamLink | undefined): Promise<ChannelResponse | undefined> {
		if (!link) return { type: 'response', id: request.id, error: this.wire(new GatewayError(400, 'StreamNotSupportedError', 'this channel has no streams')) }
		const open: OpenStream = { pulled: false, cancelled: false }
		link.open.set(request.id, open)
		let rows: RowStream | undefined
		let ended = false
		try {
			rows = await this.tracing.within(request.trace, () => this.run(request)) as RowStream
			let total = 0
			let next = rows.next()
			for (;;) {
				const batch = await next
				if (open.cancelled) return undefined
				if (!batch) break
				total += batch.rows
				next = rows.next()
				// its error, if any, is the stream's when it is awaited
				next.catch(() => undefined)
				link.send({ type: 'chunk', id: request.id, json: batch.json, rows: batch.rows })
				if (!open.pulled && !open.cancelled) await new Promise<void>(resolve => { open.wake = resolve })
				open.pulled = false
				if (open.cancelled) return undefined
			}
			ended = true
			return { type: 'response', id: request.id, json: encoder.encode(JSON.stringify({ rows: total })) }
		} catch (error: any) {
			ended = true
			return open.cancelled ? undefined : { type: 'response', id: request.id, error: this.wire(error) }
		} finally {
			link.open.delete(request.id)
			if (!ended) await rows?.cancel().catch(() => undefined)
		}
	}

	private wire (error: any): WireError {
		const wire: WireError = { name: error?.name ?? 'Error', message: error?.message ?? String(error) }
		const status = error?.status ?? error?.statusCode
		if (Number.isInteger(status)) wire.status = status
		if (error?.code !== undefined && error?.code !== null) wire.code = String(error.code)
		if (Array.isArray(error?.suggestions) && error.suggestions.length > 0) wire.suggestions = error.suggestions
		const details = toHttpError(error).body.details
		if (details !== undefined) wire.details = details
		const thrown = error?.value
		if (thrown && typeof thrown === 'object') {
			wire.value = {}
			if (Number.isInteger(thrown.status)) wire.value.status = thrown.status
			if (typeof thrown.message === 'string') wire.value.message = thrown.message
			if (thrown.code !== undefined && thrown.code !== null) wire.value.code = String(thrown.code)
		}
		if (!(error instanceof GatewayError) && wire.status === undefined && !wire.code && !wire.value) this.logger.error(error)
		return wire
	}

	private run (request: ChannelRequest): Promise<unknown> {
		const ctx: RequestContext | undefined = request.principal
			? { principal: fromWire(request.principal), transport: request.transport, ...(request.serialized ? { serialized: true } : {}) }
			: undefined
		if (request.target === 'gateway' && (GATEWAY_OPERATIONS as readonly string[]).includes(request.op)) {
			const method = (this.gateway as any)[request.op] as (...args: unknown[]) => Promise<unknown>
			if (CONTEXT_FREE_OPERATIONS.includes(request.op)) return method.apply(this.gateway, request.args)
			if (!ctx) throw new GatewayError(401, 'UnauthorizedError', 'the operation needs a principal')
			return method.apply(this.gateway, [ctx, ...request.args])
		}
		if (request.target === 'mcp' && (MCP_OPERATIONS as readonly string[]).includes(request.op)) {
			if (!ctx) throw new GatewayError(401, 'UnauthorizedError', 'the operation needs a principal')
			const method = (this.mcp as any)[request.op] as (...args: unknown[]) => Promise<unknown>
			return method.apply(this.mcp, [ctx, ...request.args])
		}
		if (request.target === 'runtime' && request.op === 'metrics') return this.metrics ? this.metrics() : Promise.resolve([])
		if (request.target === 'runtime' && request.op === 'changes') {
			if (Array.isArray(request.args[0])) this.siblingChanges?.(request.args[0] as DataChangeSummary[])
			return Promise.resolve(undefined)
		}
		if (request.target === 'commands' && this.commands && (COMMAND_OPERATIONS as readonly string[]).includes(request.op)) {
			if (!ctx) throw new GatewayError(401, 'UnauthorizedError', 'the operation needs a principal')
			return this.commands.run(ctx, request.op as CommandOperation, request.args)
		}
		throw new GatewayError(400, 'ChannelError', `unknown operation ${request.target}.${request.op}`)
	}
}
