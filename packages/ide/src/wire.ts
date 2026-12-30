/**
 * JSON-RPC to an endpoint of a gateway over each of its transports: a POST per message (Streamable HTTP), the older
 * HTTP+SSE of MCP (the answers come in a stream) and a WebSocket. Its URL goes through the backend of the IDE.
 */
export type WireKind = 'http' | 'sse' | 'webSocket'
export interface Notification { method: string, params?: any }
export interface Wire {
	call: (method: string, params: unknown, event?: (n: Notification) => void) => Promise<any>
	close: () => void
}

/** What the gateway answered as an error of JSON-RPC: its detail is shown as it is */
export class RpcError extends Error {
	constructor(readonly detail: any) { super(detail?.message ?? 'error') }
}

/** The credential of a WebSocket from a browser: in its subprotocols (it can't send headers), the gateway reads them */
const protocolsFor = (headers: Record<string, string>): string[] => {
	const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(headers)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
	return ['lambdaorm', `lambdaorm.headers.${base64}`]
}

const failureOf = async (r: Response) => {
	const answer = await r.json().catch(() => undefined)
	return new Error(`${r.status} ${answer?.error?.message ?? answer?.message ?? r.statusText}`)
}

export interface WireOptions {
	headers: () => Record<string, string>
	/** a notification that is of no request */
	onEvent?: (message: any) => void
	/** it ended without being closed here */
	onClose?: (why: string) => void
	/** what is said of a refused WebSocket: a browser doesn't tell why */
	refused: string
	closed: string
}

export const openWire = async (kind: WireKind, url: string, options: WireOptions): Promise<Wire> => {
	const { headers, onEvent, onClose, refused, closed } = options
	let nextId = 1
	const waiting = new Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, event?: (n: Notification) => void }>()
	const abort = new AbortController()
	const end = (why: string) => {
		for (const w of waiting.values()) w.reject(new Error(why))
		waiting.clear()
	}
	const receive = (m: any) => {
		if (m.method) {
			// the rows and the trace of a streamed query say which request they are of
			const of = m.method === 'query.rows' || m.method === 'query.trace' ? waiting.get(m.params?.id) : undefined
			return of?.event ? of.event(m) : onEvent?.(m)
		}
		const w = waiting.get(m.id)
		if (!w) return onEvent?.(m)
		waiting.delete(m.id)
		if (m.error) w.reject(new RpcError(m.error))
		else w.resolve(m.result)
	}
	const ask = (method: string, params: unknown, event: ((n: Notification) => void) | undefined, send: (message: string) => Promise<void> | void) => new Promise<any>((resolve, reject) => {
		const id = nextId++
		waiting.set(id, { resolve, reject, event })
		Promise.resolve(send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))).catch(e => { waiting.delete(id); reject(e) })
	})

	if (kind === 'webSocket') {
		const ws = new WebSocket(url, protocolsFor(headers()))
		let mine = false
		await new Promise<void>((resolve, reject) => {
			let opened = false
			ws.onopen = () => { opened = true; resolve() }
			ws.onmessage = e => receive(JSON.parse(String(e.data)))
			ws.onclose = e => {
				const why = opened ? `${closed}${e.reason ? `: ${e.reason}` : ''}` : refused
				end(why)
				reject(new Error(why))
				if (opened && !mine) onClose?.(why)
			}
		})
		return {
			call: (method, params, event) => ws.readyState === WebSocket.OPEN ? ask(method, params, event, message => ws.send(message)) : Promise.reject(new Error(closed)),
			close: () => { mine = true; ws.close() }
		}
	}

	if (kind === 'sse') {
		const response = await fetch(url, { headers: { ...headers(), Accept: 'text/event-stream' }, signal: abort.signal })
		if (!response.ok || !response.body) throw await failureOf(response)
		const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
		// its first event says where to POST the messages: only its query is taken, the path is the one of the backend
		const messages = await new Promise<string>((resolve, reject) => {
			const read = async () => {
				let text = ''
				for (;;) {
					const { done, value } = await reader.read()
					if (done) throw new Error(closed)
					const blocks = (text + value).split('\n\n')
					text = blocks.pop() ?? ''
					for (const block of blocks) {
						const of = (field: string) => block.split('\n').filter(l => l.startsWith(`${field}:`)).map(l => l.slice(field.length + 1).trim()).join('\n')
						if (of('event') === 'endpoint') resolve(`${url.replace(/\/sse$/, '/messages')}?${of('data').split('?')[1] ?? ''}`)
						else if (of('data')) receive(JSON.parse(of('data')))
					}
				}
			}
			read().catch(e => {
				const why = e?.message ?? String(e)
				end(why)
				reject(e)
				if (!abort.signal.aborted) onClose?.(why)
			})
		})
		return {
			call: (method, params, event) => abort.signal.aborted ? Promise.reject(new Error(closed)) : ask(method, params, event, async message => {
				const r = await fetch(messages, { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: message, signal: abort.signal })
				if (!r.ok) throw await failureOf(r)
			}),
			close: () => abort.abort()
		}
	}

	return {
		call: async (method, params) => {
			const r = await fetch(url, {
				method: 'POST',
				headers: { ...headers(), 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
				body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
				signal: abort.signal
			})
			const answer = await r.clone().json().catch(() => undefined)
			if (answer?.error?.message) throw new RpcError(answer.error)
			if (!r.ok) throw await failureOf(r)
			return answer?.result
		},
		close: () => abort.abort()
	}
}
