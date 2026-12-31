import { ConnectionTarget, headersOf } from '../connection'
import { gatewayError, GatewayError, transportError, unsupported } from '../errors'
import { Args, Operation, REST, TRANSACTION_HEADER, WHERE } from '../operations'
import { Answer, send } from './http'
import { readRows, ROWS_TYPE, RowsError } from './rows'
import { Transport } from './transport'

// what answers rows: a gateway that has them in binary sends them so, and an older one as JSON
const WITH_ROWS: Operation[] = ['execute', 'query']
const ACCEPT_ROWS = `${ROWS_TYPE}, application/json;q=0.9`

/** The REST API: each operation a request under the route of the schema */
export class RestTransport implements Transport {
	public readonly name = 'http' as const
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly target: ConnectionTarget) {}

	public async open (): Promise<void> { /* stateless */ }
	public async close (): Promise<void> { /* stateless */ }

	/**
	 * POST /execute with Accept: application/x-ndjson: a row per line as the gateway reads them, the last line
	 * {"@end":{"rows":n}} or {"@error":{…}}. The timeout is the wait for the answer (its first row), not for all of it; a
	 * stream that ends without its last line was cut. Breaking the loop closes the connection: the gateway stops.
	 */
	public async * stream (args: Args): AsyncIterable<any[]> {
		const path = '/execute'
		const controller = new AbortController()
		const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), this.target.timeout)
		let response: Response
		try {
			response = await fetch(this.target.url + path, {
				method: 'POST',
				headers: { ...await headersOf(this.target), 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
				body: JSON.stringify({ query: args.query, data: args.data ?? {}, options: args.options }),
				signal: controller.signal
			})
		} catch (error: any) {
			clearTimeout(timer)
			if (error?.name === 'TimeoutError' || controller.signal.reason?.name === 'TimeoutError') throw new GatewayError({ code: 'timeout', message: `stream took longer than ${this.target.timeout} ms to answer`, transport: this.name, operation: 'stream' })
			throw transportError(this.name, `POST ${this.target.url + path}: ${error?.cause?.message ?? error?.message ?? error}`)
		}
		clearTimeout(timer)
		if (!response.ok) {
			const text = await response.text()
			let payload: any = null
			try { payload = JSON.parse(text) } catch { /* not JSON */ }
			throw gatewayError(this.name, { status: response.status, errorName: payload?.error, dbCode: payload?.code, fault: payload, suggestions: payload?.suggestions, message: payload?.message ?? (text || response.statusText) })
		}
		const reader = response.body!.getReader()
		const decoder = new TextDecoder()
		let pending = ''
		let ended = false
		try {
			for (;;) {
				const { done, value } = await reader.read()
				if (done) break
				pending += decoder.decode(value, { stream: true })
				const cut = pending.lastIndexOf('\n')
				if (cut === -1) continue
				const rows: any[] = []
				for (const line of pending.slice(0, cut).split('\n')) {
					if (!line) continue
					const row = JSON.parse(line)
					if (line.startsWith('{"@end"')) { ended = true; continue }
					if (line.startsWith('{"@error"')) {
						const e = row['@error']
						throw gatewayError(this.name, { status: e.status, errorName: e.error, dbCode: e.code, fault: e, message: e.message })
					}
					rows.push(row)
				}
				pending = pending.slice(cut + 1)
				if (rows.length > 0) yield rows
			}
			if (!ended) throw transportError(this.name, 'the stream was cut before its end')
		} finally {
			if (!ended) controller.abort()
			reader.releaseLock()
		}
	}

	public async call (operation: Operation, args: Args): Promise<unknown> {
		const route = REST[operation]
		if (!route) throw unsupported(this.name, operation, WHERE[operation] ?? 'not on this transport')
		const [method, path, body] = route(args)
		let response: Answer
		try {
			response = await send({
				method,
				url: this.target.url + path,
				headers: {
					...await headersOf(this.target),
					...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
					...(WITH_ROWS.includes(operation) ? { Accept: ACCEPT_ROWS } : {}),
					...(typeof args.transaction === 'string' ? { [TRANSACTION_HEADER]: args.transaction } : {})
				},
				body: body !== undefined ? JSON.stringify(body) : undefined,
				timeout: this.target.timeout
			})
		} catch (error: any) {
			if (error?.name === 'TimeoutError') throw new GatewayError({ code: 'timeout', message: `${operation} took longer than ${this.target.timeout} ms`, transport: this.name, operation })
			throw transportError(this.name, `${method} ${this.target.url + path}: ${error?.cause?.message ?? error?.message ?? error}`)
		}
		if (response.status === 204) return null
		if (response.rows) {
			try {
				return readRows(response.rows)
			} catch (error: any) {
				if (!(error instanceof RowsError)) throw transportError(this.name, `${method} ${path}: ${error?.message ?? error}`)
				const { fault } = error
				throw gatewayError(this.name, { status: fault?.status ?? 500, errorName: fault?.error, dbCode: fault?.code, fault, suggestions: fault?.suggestions, message: fault?.message })
			}
		}
		const { text } = response
		const ok = response.status >= 200 && response.status < 300
		// typings: the declarations of TypeScript, a text
		if (ok && response.contentType.startsWith('text/plain')) return text
		let payload: any = null
		try {
			payload = text === '' ? null : JSON.parse(text)
		} catch {
			if (ok) throw transportError(this.name, `${method} ${path} answered something that is not JSON`)
		}
		if (!ok) {
			throw gatewayError(this.name, {
				status: response.status,
				errorName: payload?.error,
				dbCode: payload?.code,
				fault: payload,
				suggestions: payload?.suggestions,
				message: payload?.message ?? (text || response.statusText)
			})
		}
		return payload
	}
}
