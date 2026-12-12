import { ConnectionTarget, headersOf } from '../connection'
import { gatewayError, GatewayError, transportError, unsupported } from '../errors'
import { Args, clean, Operation, RPC, WHERE } from '../operations'
import { RpcMessage, RpcSocket } from './rpcSocket'
import { NotificationEvent, NotificationListener, Transport, withTimeout } from './transport'

/** The JSON-RPC 2.0 API of the gateway over WebSocket, with its notifications */
export class WebSocketTransport implements Transport {
	public readonly name = 'ws' as const
	private readonly socket: RpcSocket

	constructor (private readonly target: ConnectionTarget) {
		this.socket = new RpcSocket(target.url, () => headersOf(target), target.traceparent)
	}

	public async open (): Promise<void> {
		try {
			await withTimeout(this.socket.open(), this.target.timeout, () => new Error(`no answer from ${this.target.url} in ${this.target.timeout} ms`))
		} catch (error: any) {
			throw transportError(this.name, error.message)
		}
	}

	public async close (): Promise<void> { this.socket.close() }

	public async call (operation: Operation, args: Args): Promise<unknown> {
		const route = RPC[operation]
		if (!route) throw unsupported(this.name, operation, WHERE[operation] ?? 'not on this transport')
		const [method, params] = route(args)
		const message = await withTimeout(this.socket.request(method, clean(params)), this.target.timeout,
			() => new GatewayError({ code: 'timeout', message: `${operation} took longer than ${this.target.timeout} ms`, transport: this.name, operation }))
		if (message.error) {
			const data = message.error.data ?? {}
			if (message.error.code === -32603 && data.status === undefined) throw transportError(this.name, message.error.message)
			// a JSON-RPC error of its own (an unknown method, invalid params) has no status: the gateway's codes say which
			const status = data.status ?? (message.error.code === -32601 ? 404 : message.error.code === -32602 ? 400 : 500)
			throw gatewayError(this.name, { status, errorName: data.name, dbCode: data.code, fault: data, suggestions: data.suggestions, message: message.error.message })
		}
		return message.result ?? null
	}

	/**
	 * query.stream: the rows come in query.rows notifications with the id of the request, the answer at the end.
	 * Breaking the loop sends query.cancel.
	 */
	public async * stream (args: Args): AsyncIterable<any[]> {
		const batches: any[][] = []
		let wake: (() => void) | undefined
		let id = 0
		const off = this.socket.on('query.rows', params => {
			if (params?.id !== id) return
			batches.push(params.rows)
			wake?.()
		})
		const { id: started, answer } = this.socket.start('query.stream', clean({ query: args.query, data: args.data ?? {}, options: args.options }))
		id = started
		let final: RpcMessage | undefined
		answer.then(message => { final = message; wake?.() })
		try {
			for (;;) {
				if (batches.length > 0) {
					yield batches.shift()!
					continue
				}
				if (final) break
				await new Promise<void>(resolve => { wake = resolve })
				wake = undefined
			}
			if (final.error) this.fail(final)
		} finally {
			off()
			if (!final) this.socket.request('query.cancel', { id }).catch(() => undefined)
		}
	}

	private fail (message: RpcMessage): never {
		const data = message.error!.data ?? {}
		if (message.error!.code === -32603 && data.status === undefined) throw transportError(this.name, message.error!.message)
		const status = data.status ?? (message.error!.code === -32601 ? 404 : message.error!.code === -32602 ? 400 : 500)
		throw gatewayError(this.name, { status, errorName: data.name, dbCode: data.code, fault: data, suggestions: data.suggestions, message: message.error!.message })
	}

	public on (event: NotificationEvent, listener: NotificationListener): () => void {
		return this.socket.on(event, listener)
	}
}
