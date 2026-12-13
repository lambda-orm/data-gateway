// The five transports of the reference runner: each one turns an operation of the common API
// (docs/DATA_GATEWAY_CLIENTS_PLAN.md §3) into its call, and its answer or error into the same result. Node ≥ 22, no
// dependencies (fetch and WebSocket are global).
import { errorCode } from './errors.mjs'

export class GatewayError extends Error {
	constructor ({ code, name, status, dbCode, category, entity, action, message, transport }) {
		super(message)
		this.name = 'GatewayError'
		Object.assign(this, { code, errorName: name, status, dbCode, category, entity, action, transport })
	}
}

/** the category, entity and action of a failure of the database, of the body (or data) of an error that has them */
const fault = from => ({ category: from?.category, entity: from?.entity, action: from?.action })

const fail = (transport, { name, status, dbCode, category, entity, action, message }) =>
	new GatewayError({ code: errorCode({ name, status, dbCode, category }), name, status, dbCode, category, entity, action, message, transport })

/** operation → [method, path, body] of the REST API, under the route of the schema */
const REST = {
	execute: a => ['POST', '/execute', { query: a.query, data: a.data ?? {}, options: a.options }],
	executeScript: a => ['POST', '/script', { script: a.script, data: a.data ?? {}, options: a.options }],
	plan: a => ['POST', '/plan', { query: a.query, options: a.options }],
	metadata: a => ['POST', '/metadata', { query: a.query }],
	model: a => ['POST', '/model', { query: a.query }],
	parameters: a => ['POST', '/parameters', { query: a.query }],
	constraints: a => ['POST', '/constraints', { query: a.query }],
	schemaVersion: () => ['GET', '/schema/version'],
	domain: () => ['GET', '/domain'],
	entities: () => ['GET', '/entities'],
	entity: a => ['GET', `/entities/${encodeURIComponent(a.entity)}`],
	search: a => ['GET', `/search?q=${encodeURIComponent(a.text)}`],
	describe: a => ['GET', `/describe?entities=${a.entities.map(encodeURIComponent).join(',')}`],
	enums: () => ['GET', '/enums'],
	enum: a => ['GET', `/enums/${encodeURIComponent(a.enum)}`],
	sources: () => ['GET', '/sources'],
	source: a => ['GET', `/sources/${encodeURIComponent(a.source)}`],
	mappings: () => ['GET', '/mappings'],
	mapping: a => ['GET', `/mappings/${encodeURIComponent(a.mapping)}`],
	stages: () => ['GET', '/stages'],
	stage: a => ['GET', `/stages/${encodeURIComponent(a.stage)}`],
	views: () => ['GET', '/views'],
	stageExists: a => ['GET', `/stages/${encodeURIComponent(a.stage)}/exists`],
	stageExport: a => ['GET', `/stages/${encodeURIComponent(a.stage)}/export`],
	version: () => ['GET', '/version'],
	health: () => ['GET', '/health'],
	queries: () => ['GET', '/queries'],
	query: a => ['POST', `/queries/${encodeURIComponent(a.name)}`, { data: a.data ?? {}, options: a.options }],
	ping: () => ['GET', '/ping'],
	// text/plain: the declarations of TypeScript of the domain
	typings: () => ['GET', '/typings'],
	whoami: () => ['GET', '/whoami'],
	// of the gateway: a connection to its root (no schema in the URL)
	schemas: () => ['GET', '/schemas'],
	files: () => ['GET', '/files'],
	fileUpload: a => ['POST', `/files/${encodeURIComponent(a.entity)}/${encodeURIComponent(a.property)}/upload`, { name: a.name, type: a.type, size: a.size }],
	fileUrl: a => ['GET', `/files/${encodeURIComponent(a.entity)}/${encodeURIComponent(a.property)}/url?key=${encodeURIComponent(a.key)}`],
	// the interactive transactions (G1): an execute or a script in one has its header (X-Data-Gateway-Transaction)
	transactionBegin: a => ['POST', '/transactions', { stage: a.stage, view: a.view }],
	transactionCommit: a => ['POST', `/transactions/${encodeURIComponent(a.id)}/commit`],
	transactionRollback: a => ['POST', `/transactions/${encodeURIComponent(a.id)}/rollback`]
}

/** operation → [method, params] of the JSON-RPC API (webSocket) */
const RPC = {
	execute: a => ['query.execute', { query: a.query, data: a.data ?? {}, options: a.options, transaction: a.transaction }],
	executeScript: a => ['query.script', { script: a.script, data: a.data ?? {}, options: a.options, transaction: a.transaction }],
	plan: a => ['query.plan', { query: a.query, options: a.options }],
	metadata: a => ['query.metadata', { query: a.query }],
	model: a => ['query.model', { query: a.query }],
	parameters: a => ['query.parameters', { query: a.query }],
	constraints: a => ['query.constraints', { query: a.query }],
	schemaVersion: () => ['schema.version', {}],
	domain: () => ['schema.domain', {}],
	entities: () => ['schema.entities', {}],
	entity: a => ['schema.entity', { entity: a.entity }],
	search: a => ['schema.search', { text: a.text }],
	describe: a => ['schema.describe', { entities: a.entities }],
	enums: () => ['schema.enums', {}],
	enum: a => ['schema.enum', { enum: a.enum }],
	sources: () => ['schema.sources', {}],
	source: a => ['schema.source', { source: a.source }],
	mappings: () => ['schema.mappings', {}],
	mapping: a => ['schema.mapping', { mapping: a.mapping }],
	stages: () => ['schema.stages', {}],
	stage: a => ['schema.stage', { stage: a.stage }],
	views: () => ['schema.views', {}],
	stageExists: a => ['stage.exists', { stage: a.stage }],
	stageExport: a => ['stage.export', { stage: a.stage }],
	version: () => ['general.version', {}],
	health: () => ['general.health', {}],
	queries: () => ['queries.list', {}],
	query: a => ['queries.execute', { name: a.name, data: a.data ?? {}, options: a.options }],
	ping: () => ['general.ping', {}],
	typings: () => ['schema.typings', {}],
	whoami: () => ['general.whoami', {}],
	schemas: () => ['gateway.schemas', {}],
	files: () => ['files.list', {}],
	fileUpload: a => ['files.upload', { entity: a.entity, property: a.property, name: a.name, type: a.type, size: a.size }],
	fileUrl: a => ['files.url', { entity: a.entity, property: a.property, key: a.key }],
	transactionBegin: a => ['transaction.begin', { stage: a.stage, view: a.view }],
	transactionCommit: a => ['transaction.commit', { id: a.id }],
	transactionRollback: a => ['transaction.rollback', { id: a.id }]
}

/** operation → [tool, arguments] of the MCP server of the schema */
const MCP = {
	execute: a => ['orm_execute', { query: a.query, data: a.data ?? {}, options: a.options, transaction: a.transaction }],
	executeScript: a => ['orm_execute_script', { script: a.script, data: a.data ?? {}, options: a.options, transaction: a.transaction }],
	transactionBegin: a => ['transaction_begin', { stage: a.stage, view: a.view }],
	transactionCommit: a => ['transaction_commit', { id: a.id }],
	transactionRollback: a => ['transaction_rollback', { id: a.id }],
	whoami: () => ['gateway_whoami', {}],
	typings: () => ['schema_typings', {}],
	queries: () => ['queries_list', {}],
	plan: a => ['orm_plan', { query: a.query, options: a.options }],
	metadata: a => ['orm_metadata', { query: a.query }],
	model: a => ['orm_model', { query: a.query }],
	parameters: a => ['orm_parameters', { query: a.query }],
	constraints: a => ['orm_constraints', { query: a.query }],
	schemaVersion: () => ['schema_version', {}],
	domain: () => ['schema_domain', {}],
	entities: () => ['schema_entities', {}],
	entity: a => ['schema_entities', { entity: a.entity }],
	search: a => ['schema_search', { text: a.text }],
	describe: a => ['schema_describe', { entities: a.entities }],
	enums: () => ['schema_enums', {}],
	enum: a => ['schema_enums', { enum: a.enum }],
	sources: () => ['schema_sources', {}],
	source: a => ['schema_sources', { source: a.source }],
	mappings: () => ['schema_mappings', {}],
	mapping: a => ['schema_mappings', { mapping: a.mapping }],
	stages: () => ['schema_stages', {}],
	stage: a => ['schema_stages', { stage: a.stage }],
	views: () => ['schema_views', {}],
	stageExists: a => ['stage_exists', { stage: a.stage }],
	stageExport: a => ['stage_export', { stage: a.stage }],
	version: () => ['gateway_version', {}],
	health: () => ['gateway_health', {}],
	// a named query is the tool query_[<namespace>__]<query> (a tool name has no dot; queries_list lists them)
	query: a => [`query_${String(a.name).replace(/\./g, '__')}`, a.data ?? {}]
}

const clean = (value) => JSON.parse(JSON.stringify(value)) // drops undefined (options not given)
const unsupported = (transport, operation) => new GatewayError({
	code: 'unsupported', status: undefined, message: `${operation} is not available on ${transport}`, transport
})

// ------------------------------------------------------------------------------------------------------------- REST
export class RestTransport {
	constructor (url, headers) { this.name = 'http'; this.base = url; this.headers = headers }
	async open () {}
	async close () {}
	async call (operation, args) {
		const route = REST[operation]
		if (!route) throw unsupported(this.name, operation)
		const [method, path, body] = route(args)
		const response = await fetch(this.base + path, {
			method,
			headers: {
				...this.headers,
				...(body ? { 'Content-Type': 'application/json' } : {}),
				...(typeof args.transaction === 'string' ? { 'X-Data-Gateway-Transaction': args.transaction } : {})
			},
			body: body ? JSON.stringify(clean(body)) : undefined
		})
		if (response.status === 204) return null
		const text = await response.text()
		if (response.ok && (response.headers.get('content-type') ?? '').startsWith('text/plain')) return text
		const payload = text === '' ? null : JSON.parse(text)
		if (!response.ok) {
			throw fail(this.name, { name: payload?.error, status: response.status, dbCode: payload?.code, ...fault(payload), message: payload?.message ?? text })
		}
		return payload
	}

	/**
	 * A read in streaming (gateway ≥ 8.2): POST /execute with Accept: application/x-ndjson, a row per line, the last one
	 * {"@end":…} or {"@error":…} (an error after the first rows). Its batches as they come; stopping the iteration
	 * aborts the request, which stops the read in the gateway. A stream without its last line was cut: transport.
	 */
	async * stream (args) {
		const abort = new AbortController()
		const response = await fetch(this.base + '/execute', {
			method: 'POST',
			headers: { ...this.headers, 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
			body: JSON.stringify(clean({ query: args.query, data: args.data ?? {}, options: args.options })),
			signal: abort.signal
		})
		if (!response.ok) {
			const text = await response.text()
			const payload = text === '' ? null : JSON.parse(text)
			throw fail(this.name, { name: payload?.error, status: response.status, dbCode: payload?.code, ...fault(payload), message: payload?.message ?? text })
		}
		const decoder = new TextDecoder()
		let pending = ''
		let ended = false
		try {
			for await (const chunk of response.body) {
				pending += decoder.decode(chunk, { stream: true })
				const cut = pending.lastIndexOf('\n')
				if (cut === -1) continue
				const rows = []
				for (const line of pending.slice(0, cut).split('\n')) {
					if (line === '') continue
					const value = JSON.parse(line)
					if (line.startsWith('{"@end"')) { ended = true; continue }
					if (line.startsWith('{"@error"')) {
						if (rows.length > 0) yield rows
						const e = value['@error']
						throw fail(this.name, { name: e.error, status: e.status, dbCode: e.code, ...fault(e), message: e.message })
					}
					rows.push(value)
				}
				pending = pending.slice(cut + 1)
				if (rows.length > 0) yield rows
			}
		} finally {
			abort.abort()
		}
		if (!ended) throw new GatewayError({ code: 'transport', message: 'the stream was cut before its end', transport: this.name })
	}
}

// ---------------------------------------------------------------------------------------------- JSON-RPC over a socket
class RpcSocket {
	constructor (url, headers) { this.url = url; this.headers = headers; this.next = 1; this.pending = new Map(); this.listeners = new Set() }
	open () {
		return new Promise((resolve, reject) => {
			this.ws = new WebSocket(this.url, { headers: this.headers })
			this.ws.onopen = () => resolve()
			this.ws.onerror = () => reject(new Error(`can't connect to ${this.url}`))
			this.ws.onmessage = (event) => {
				const message = JSON.parse(event.data)
				const waiting = message.id !== undefined && this.pending.get(message.id)
				if (!waiting) { for (const listener of this.listeners) listener(message); return } // a notification
				this.pending.delete(message.id)
				waiting(message)
			}
			this.ws.onclose = () => {
				for (const waiting of this.pending.values()) waiting({ error: { code: -32603, message: 'the connection was closed' } })
				this.pending.clear()
			}
		})
	}
	request (method, params) { return this.start(method, params).answer }
	/** a request whose id is needed before its answer (query.stream: its rows come in notifications with it) */
	start (method, params) {
		const id = this.next++
		const answer = new Promise(resolve => {
			this.pending.set(id, resolve)
			this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
		})
		return { id, answer }
	}
	notify (method, params) { this.ws.send(JSON.stringify({ jsonrpc: '2.0', method, params })) }
	close () { this.ws?.close() }
}

export class WebSocketTransport {
	constructor (url, headers) { this.name = 'ws'; this.socket = new RpcSocket(url, headers) }
	open () { return this.socket.open() }
	async close () { this.socket.close() }
	async call (operation, args) {
		const route = RPC[operation]
		if (!route) throw unsupported(this.name, operation)
		const [method, params] = route(args)
		const message = await this.socket.request(method, clean(params))
		if (message.error) {
			const data = message.error.data ?? {}
			throw fail(this.name, { name: data.name, status: data.status, dbCode: data.code, ...fault(data), message: message.error.message })
		}
		return message.result ?? null
	}

	/**
	 * A read in streaming: query.stream, its rows in query.rows notifications with the id of the request, then its
	 * answer { rows }. Stopping the iteration sends query.cancel { id }.
	 */
	async * stream (args) {
		const batches = []
		let wake
		const listener = (message) => {
			if (message.method !== 'query.rows' || message.params?.id !== started.id) return
			batches.push(message.params.rows)
			wake?.()
		}
		this.socket.listeners.add(listener)
		const started = this.socket.start('query.stream', clean({ query: args.query, data: args.data ?? {}, options: args.options }))
		let message
		started.answer.then(answer => { message = answer; wake?.() })
		let done = false
		try {
			for (;;) {
				if (batches.length > 0) { yield batches.shift(); continue }
				if (message) break
				await new Promise(resolve => { wake = resolve })
				wake = undefined
			}
			done = true
		} finally {
			this.socket.listeners.delete(listener)
			if (!done && !message) this.socket.notify('query.cancel', { id: started.id })
		}
		if (message.error) {
			const data = message.error.data ?? {}
			throw fail(this.name, { name: data.name, status: data.status, dbCode: data.code, ...fault(data), message: message.error.message })
		}
	}
}

// ----------------------------------------------------------------------------------------------------------------- MCP
const INITIALIZE = { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'data-gateway-conformance', version: '0.1.0' } }

/** The answer of tools/call as what REST answers; a cut list (mcp.maxRows) is an error unless onTruncated is return */
const toolResult = (transport, result) => {
	const text = result.content?.find(c => c.type === 'text')?.text
	if (result.isError) {
		const structured = result.structuredContent ?? {}
		const name = structured.error ?? text?.slice(0, text.indexOf(':'))
		throw fail(transport, { name, status: structured.status, dbCode: structured.code, ...fault(structured), message: structured.message ?? text })
	}
	const value = text === undefined || text === '' ? null : JSON.parse(text)
	if (value && typeof value === 'object' && value.truncated === true && Array.isArray(value.rows)) {
		throw new GatewayError({ code: 'truncated', message: `${value.returned} of ${value.total} rows (mcp.maxRows): ${value.hint}`, transport })
	}
	return value
}

class McpBase {
	// eslint-disable-next-line require-yield
	async * stream () { throw unsupported(this.name, 'stream') }

	async call (operation, args) {
		// MCP's own ping: the server answers {}, so the result is the pong of the other transports
		if (operation === 'ping') {
			const message = await this.request('ping', {})
			if (message.error) throw fail(this.name, { name: 'McpError', status: 400, message: message.error.message })
			return { message: 'pong' }
		}
		const route = MCP[operation]
		if (!route) throw unsupported(this.name, operation)
		const [tool, toolArgs] = route(args)
		const message = await this.request('tools/call', { name: tool, arguments: clean(toolArgs) })
		if (message.error) throw fail(this.name, { name: 'McpError', status: message.error.code === -32001 ? 401 : 400, message: message.error.message })
		return toolResult(this.name, message.result)
	}
}

/** MCP Streamable HTTP: every request a POST to {schema}/mcp (the gateway is stateless) */
export class McpHttpTransport extends McpBase {
	constructor (url, headers) { super(); this.name = 'mcp+http'; this.url = url + '/mcp'; this.headers = headers; this.next = 1 }
	async post (body) {
		const response = await fetch(this.url, {
			method: 'POST',
			headers: { ...this.headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(this.session ? { 'mcp-session-id': this.session } : {}) },
			body: JSON.stringify(body)
		})
		this.session = response.headers.get('mcp-session-id') ?? this.session
		const text = await response.text()
		if (body.id === undefined) return undefined
		if (response.status === 401) return { error: { code: -32001, message: JSON.parse(text).error?.message ?? text } }
		// a JSON answer, or a stream with the answer as the data of one event
		if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
			const data = text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).pop()
			return JSON.parse(data)
		}
		return JSON.parse(text)
	}
	async request (method, params) { return this.post({ jsonrpc: '2.0', id: this.next++, method, params }) }
	async open () {
		const answer = await this.request('initialize', INITIALIZE)
		if (answer.error) throw fail(this.name, { name: 'McpError', status: answer.error.code === -32001 ? 401 : 400, message: answer.error.message })
		await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' })
	}
	async close () {}
}

/** MCP HTTP+SSE (legacy): GET {schema}/sse opens the stream, whose first event names where to POST the requests */
export class McpSseTransport extends McpBase {
	constructor (url, headers) { super(); this.name = 'mcp+sse'; this.url = url + '/sse'; this.headers = headers; this.next = 1; this.pending = new Map() }
	async open () {
		this.abort = new AbortController()
		const response = await fetch(this.url, { headers: { ...this.headers, Accept: 'text/event-stream' }, signal: this.abort.signal })
		if (!response.ok) throw fail(this.name, { name: 'McpError', status: response.status, message: `GET ${this.url} answered ${response.status}` })
		const endpoint = new Promise((resolve) => { this.onEndpoint = resolve })
		this.reading = this.read(response.body.getReader())
		this.endpoint = new URL(await endpoint, this.url).toString()
		await this.request('initialize', INITIALIZE)
		await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' })
	}
	async read (reader) {
		const decoder = new TextDecoder()
		let buffer = ''
		try {
			for (;;) {
				const { value, done } = await reader.read()
				if (done) break
				buffer += decoder.decode(value, { stream: true })
				let end
				while ((end = buffer.indexOf('\n\n')) >= 0) {
					const raw = buffer.slice(0, end)
					buffer = buffer.slice(end + 2)
					let event = 'message'
					const data = []
					for (const line of raw.split('\n')) {
						if (line.startsWith('event:')) event = line.slice(6).trim()
						else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
					}
					if (event === 'endpoint') this.onEndpoint(data.join('\n'))
					else if (event === 'message' && data.length) {
						const message = JSON.parse(data.join('\n'))
						const waiting = message.id !== undefined && this.pending.get(message.id)
						if (waiting) { this.pending.delete(message.id); waiting(message) }
					}
				}
			}
		} catch { /* aborted */ }
	}
	async post (body) {
		const response = await fetch(this.endpoint, { method: 'POST', headers: { ...this.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
		await response.text()
	}
	request (method, params) {
		const id = this.next++
		const answer = new Promise(resolve => this.pending.set(id, resolve))
		return this.post({ jsonrpc: '2.0', id, method, params }).then(() => answer)
	}
	async close () { this.abort?.abort(); await this.reading }
}

/** MCP over WebSocket (not standard): the same JSON-RPC messages on a socket at {schema}/mcp */
export class McpWebSocketTransport extends McpBase {
	constructor (url, headers) { super(); this.name = 'mcp+ws'; this.socket = new RpcSocket(url + '/mcp', headers) }
	async open () {
		await this.socket.open()
		await this.socket.request('initialize', INITIALIZE)
		this.socket.notify('notifications/initialized')
	}
	request (method, params) { return this.socket.request(method, params) }
	async close () { this.socket.close() }
}

/** The transport of a connection string: the scheme of the URL (docs/DATA_GATEWAY_CLIENTS_PLAN.md §2) */
export const connect = async (connection, headers) => {
	const url = new URL(connection)
	const rest = (scheme) => `${scheme}://${url.host}${url.pathname.replace(/\/$/, '')}`
	const transports = {
		'http:': () => new RestTransport(rest('http'), headers),
		'https:': () => new RestTransport(rest('https'), headers),
		'ws:': () => new WebSocketTransport(rest('ws'), headers),
		'wss:': () => new WebSocketTransport(rest('wss'), headers),
		'mcp+http:': () => new McpHttpTransport(rest('http'), headers),
		'mcp+https:': () => new McpHttpTransport(rest('https'), headers),
		'mcp+sse:': () => new McpSseTransport(rest('http'), headers),
		'mcp+sses:': () => new McpSseTransport(rest('https'), headers),
		'mcp+ws:': () => new McpWebSocketTransport(rest('ws'), headers),
		'mcp+wss:': () => new McpWebSocketTransport(rest('wss'), headers)
	}
	const create = transports[url.protocol]
	if (!create) throw new Error(`unknown transport ${url.protocol} (http, https, ws, wss, mcp+http, mcp+https, mcp+sse, mcp+sses, mcp+ws, mcp+wss)`)
	const transport = create()
	await transport.open()
	return transport
}
