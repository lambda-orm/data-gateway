import http from 'node:http'
import https from 'node:https'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { ROWS_TYPE } from './rows'

/** An answer of HTTP, whole: its text, or its bytes when they are rows in binary */
export interface Answer { status: number, statusText: string, contentType: string, text: string, rows?: Buffer }

export interface HttpRequest { method: string, url: string, headers: Record<string, string>, body?: string, timeout: number }

// what fetch does with its connections: one without a request for 4 seconds is closed
const options = { keepAlive: true, timeout: 4000 }
const agents = { 'http:': new http.Agent(options), 'https:': new https.Agent(options) }

const decoders: Record<string, (body: Buffer) => Promise<Buffer>> = {
	gzip: promisify(zlib.gunzip) as (body: Buffer) => Promise<Buffer>,
	br: promisify(zlib.brotliDecompress) as (body: Buffer) => Promise<Buffer>
}

// The connections of fetch are the ones of its dispatcher, that a program can change (a proxy, its certificates)
const DISPATCHER = Symbol.for('undici.globalDispatcher.1')

/** Whether a dispatcher is as Node makes it: an Agent without options */
export const plain = (dispatcher: any): boolean => {
	if (dispatcher === undefined) return true
	// one with interceptors has another dispatch
	if (dispatcher?.constructor?.name !== 'Agent' || dispatcher.dispatch !== dispatcher.constructor.prototype.dispatch) return false
	const own = (name: string): any => dispatcher[Object.getOwnPropertySymbols(dispatcher).find(s => s.description === name) ?? '']
	const options = own('options')
	return options !== undefined && own('factory')?.name === 'defaultFactory' &&
		Object.values(options).every(value => value === undefined || value === Infinity)
}

let seen: { dispatcher: unknown, plain: boolean } | undefined
const nodeFetch = /undici/i.test(String(globalThis.fetch)) ? globalThis.fetch : undefined

/** Whether fetch is the one of Node, as Node has it: then the requests can go by node:http, that does the same with less work */
const unchanged = (): boolean => {
	if (globalThis.fetch !== nodeFetch || process.env.NODE_USE_ENV_PROXY !== undefined) return false
	const dispatcher = (globalThis as any)[DISPATCHER]
	if (seen === undefined || seen.dispatcher !== dispatcher) seen = { dispatcher, plain: plain(dispatcher) }
	return seen.plain
}

const timedOut = (): Error => new DOMException('The operation was aborted due to timeout', 'TimeoutError')

const byFetch = async ({ method, url, headers, body, timeout }: HttpRequest): Promise<Answer> => {
	const response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeout) })
	const contentType = response.headers.get('content-type') ?? ''
	const answer = { status: response.status, statusText: response.statusText, contentType }
	return contentType.startsWith(ROWS_TYPE)
		? { ...answer, text: '', rows: Buffer.from(await response.arrayBuffer()) }
		: { ...answer, text: await response.text() }
}

const byNode = ({ method, url, headers, body, timeout }: HttpRequest): Promise<Answer & { redirect: boolean }> => new Promise((resolve, reject) => {
	const secure = url.startsWith('https:')
	const length = body !== undefined ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}
	const request = (secure ? https : http).request(url, {
		method,
		agent: agents[secure ? 'https:' : 'http:'],
		headers: { 'Accept-Encoding': 'gzip, br', Accept: '*/*', ...length, ...headers }
	})
	const timer = setTimeout(() => {
		reject(timedOut())
		request.destroy()
	}, timeout)
	const fail = (error: any): void => {
		clearTimeout(timer)
		// a host with several addresses: an error for each one
		reject(error?.message ? error : error?.errors?.[0] ?? error)
	}
	request.on('error', fail)
	request.on('response', response => {
		const pieces: Buffer[] = []
		response.on('error', fail)
		response.on('data', piece => pieces.push(piece))
		response.on('end', () => {
			clearTimeout(timer)
			const answer = (bytes: Buffer): void => {
				const status = response.statusCode ?? 0
				const contentType = response.headers['content-type'] ?? ''
				const rows = contentType.startsWith(ROWS_TYPE) ? bytes : undefined
				resolve({
					status,
					statusText: response.statusMessage ?? '',
					contentType,
					rows,
					// as fetch: without the mark of the order of the bytes
					text: rows ? '' : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.toString('utf8', 3) : bytes.toString('utf8'),
					redirect: [301, 302, 303, 307, 308].includes(status) && response.headers.location !== undefined
				})
			}
			const whole = pieces.length === 1 ? pieces[0] : Buffer.concat(pieces)
			const decode = decoders[response.headers['content-encoding'] ?? '']
			if (decode && whole.length > 0) decode(whole).then(answer, reject)
			else answer(whole)
		})
	})
	request.end(body)
})

/** Sends a request, and reads its answer. An error of the connection, or a DOMException TimeoutError */
export const send = async (request: HttpRequest): Promise<Answer> => {
	if (!unchanged()) return byFetch(request)
	const answer = await byNode(request)
	// a redirection did nothing yet: fetch knows how to follow it
	return answer.redirect ? byFetch(request) : answer
}
