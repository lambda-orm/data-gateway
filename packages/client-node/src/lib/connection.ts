import { TransportName } from './errors'

/** The credential of `Authorization: Basic`: user:password in base64 (UTF-8) */
export const basicOf = (user: string, password: string): string => {
	if (user.includes(':')) throw new Error('the user of Authorization: Basic has no colon')
	const bytes = new TextEncoder().encode(`${user}:${password}`)
	let binary = ''
	for (const b of bytes) binary += String.fromCharCode(b)
	return btoa(binary)
}

/** How to connect: the credential and the rest, never in the URL */
export interface ConnectOptions {
	/** sent as the `X-Api-Key` header (or the one in `apiKeyHeader`); default: DATA_GATEWAY_API_KEY */
	apiKey?: string
	/** the header of the API key, when the gateway uses another one */
	apiKeyHeader?: string
	/**
	 * sent as `Authorization: Bearer <token>`; default: DATA_GATEWAY_TOKEN. A function gives it when it is needed (on
	 * every request of REST and MCP over HTTP, on opening a WebSocket): the token of an identity provider, refreshed
	 */
	token?: string | (() => string | Promise<string>)
	/**
	 * a user of the gateway and its password, sent as `Authorization: Basic` (a gateway with the authentication
	 * `local` of `type: basic`); default: DATA_GATEWAY_USER and DATA_GATEWAY_PASSWORD. A token goes before them
	 */
	user?: string
	/** the password of `user` */
	password?: string
	/** any other header */
	headers?: Record<string, string>
	/** milliseconds an operation can take before it fails with the code timeout; default 30000 */
	timeout?: number
	/**
	 * MCP only: what a list cut at mcp.maxRows gives. 'error' (default): a GatewayError with the code truncated, so a
	 * program never gets incomplete data without knowing it; 'return': the cut result, { rows, truncated, … }
	 */
	onTruncated?: 'error' | 'return'
	/** the stage of every query, unless its options say another one */
	stage?: string
	/**
	 * The context of the trace of each request (W3C Trace Context): the gateway (≥ 9.6) continues it, and its log
	 * carries its trace id. Asked on every request, in the context of the caller: over HTTP (REST, MCP) it goes in the
	 * header `traceparent` (also in the handshake of a WebSocket), over a WebSocket (JSON-RPC, MCP) in the
	 * `params._meta.traceparent` of each message. Null, undefined or empty sends nothing; if it throws, nothing is sent
	 * (a trace never fails a request). Without it, the active span of OpenTelemetry when `@opentelemetry/api` is
	 * installed (the context the application's SDK keeps): nothing to write to continue the application's trace. A
	 * function that gives nothing (`() => undefined`) sends none.
	 */
	traceparent?: () => string | undefined | null
}

export interface ConnectionTarget {
	transport: TransportName
	/** the URL of the schema for the transport: http(s)://… or ws(s)://…, without a trailing slash */
	url: string
	headers: Record<string, string>
	/** the token, when it is given by a function: asked for on every request (headersOf) */
	token?: () => Promise<string>
	/** the traceparent of the moment, or undefined: never throws (traceOf) */
	traceparent?: () => string | undefined
	timeout: number
	onTruncated: 'error' | 'return'
	stage?: string
}

const SCHEMES: Record<string, { transport: TransportName, protocol: string }> = {
	'http:': { transport: 'http', protocol: 'http' },
	'https:': { transport: 'http', protocol: 'https' },
	'ws:': { transport: 'ws', protocol: 'ws' },
	'wss:': { transport: 'ws', protocol: 'wss' },
	'mcp+http:': { transport: 'mcp+http', protocol: 'http' },
	'mcp+https:': { transport: 'mcp+http', protocol: 'https' },
	'mcp+sse:': { transport: 'mcp+sse', protocol: 'http' },
	'mcp+sses:': { transport: 'mcp+sse', protocol: 'https' },
	'mcp+ws:': { transport: 'mcp+ws', protocol: 'ws' },
	'mcp+wss:': { transport: 'mcp+ws', protocol: 'wss' }
}
const CREDENTIAL_PARAMS = ['apikey', 'api_key', 'api-key', 'key', 'token', 'access_token', 'password', 'secret']

/**
 * The transport and the URL of a connection string (docs/DATA_GATEWAY_CLIENTS_PLAN.md §2):
 * `<scheme>://host[:port][/basePath]/<schema>[?timeout=<ms>&stage=<stage>]`. A credential in the URL is an error.
 */
export const parseConnection = (connection: string | undefined, options: ConnectOptions = {}, env: NodeJS.ProcessEnv = process.env): ConnectionTarget => {
	const text = connection ?? env.DATA_GATEWAY_URL
	if (!text) throw new Error('no connection string: pass one (http://host/schema, ws://…, mcp+http://…) or set DATA_GATEWAY_URL')
	let url: URL
	try {
		url = new URL(text)
	} catch {
		throw new Error(`invalid connection string: ${text}`)
	}
	const scheme = SCHEMES[url.protocol]
	if (!scheme) throw new Error(`unknown transport ${url.protocol.slice(0, -1)} (http, https, ws, wss, mcp+http, mcp+https, mcp+sse, mcp+sses, mcp+ws, mcp+wss)`)
	if (url.username || url.password) throw new Error('the connection string has a credential (user:password@): pass it as apiKey, token or user and password, or by DATA_GATEWAY_API_KEY / DATA_GATEWAY_TOKEN / DATA_GATEWAY_USER')
	for (const name of url.searchParams.keys()) {
		if (CREDENTIAL_PARAMS.includes(name.toLowerCase())) throw new Error(`the connection string has a credential (${name}=): pass it as apiKey or token, or by DATA_GATEWAY_API_KEY / DATA_GATEWAY_TOKEN`)
		if (!['timeout', 'stage'].includes(name)) throw new Error(`unknown option of the connection string: ${name} (timeout, stage)`)
	}
	const fromUrl = Number(url.searchParams.get('timeout') ?? NaN)
	const apiKey = options.apiKey ?? env.DATA_GATEWAY_API_KEY
	const token = options.token ?? env.DATA_GATEWAY_TOKEN
	const user = options.user ?? env.DATA_GATEWAY_USER
	const password = options.password ?? env.DATA_GATEWAY_PASSWORD
	if (user && password === undefined) throw new Error('a user without its password: pass password, or DATA_GATEWAY_PASSWORD')
	const headers: Record<string, string> = {
		...(apiKey ? { [options.apiKeyHeader ?? 'X-Api-Key']: apiKey } : {}),
		...(user && !token ? { Authorization: `Basic ${basicOf(user, password!)}` } : {}),
		...(typeof token === 'string' && token ? { Authorization: `Bearer ${token}` } : {}),
		...options.headers
	}
	const given = typeof token === 'function' ? token : undefined
	const trace = options.traceparent ?? activeTraceparent
	return {
		transport: scheme.transport,
		url: `${scheme.protocol}://${url.host}${url.pathname.replace(/\/+$/, '')}`,
		headers,
		...(given ? { token: async () => given() } : {}),
		...(trace ? { traceparent: () => traceOf(trace) } : {}),
		timeout: options.timeout ?? (Number.isFinite(fromUrl) && fromUrl > 0 ? fromUrl : 30000),
		onTruncated: options.onTruncated ?? 'error',
		stage: options.stage ?? url.searchParams.get('stage') ?? undefined
	}
}

let otelApi: any | null | undefined
/** @opentelemetry/api when it is installed (an optional peer dependency), or null: looked for once */
const otel = (): any | null => {
	if (otelApi === undefined) {
		try {
			// eslint-disable-next-line @typescript-eslint/no-var-requires
			otelApi = require('@opentelemetry/api')
		} catch {
			otelApi = null
		}
	}
	return otelApi
}

/**
 * The traceparent of the active span of OpenTelemetry (W3C Trace Context), or undefined when `@opentelemetry/api` is
 * not installed or there is no valid span: its global context is the application's, whichever copy of the API loads it
 */
export const activeTraceparent = (): string | undefined => {
	const api = otel()
	if (!api) return undefined
	const span = api.trace.getSpanContext(api.context.active())
	if (!span || !api.trace.isSpanContextValid(span)) return undefined
	return `00-${span.traceId}-${span.spanId}-${(span.traceFlags & 0xff).toString(16).padStart(2, '0')}`
}

/** The value of a traceparent function, or undefined when it gives none or throws: a trace never fails a request */
const traceOf = (traceparent: () => string | undefined | null): string | undefined => {
	try {
		const value = traceparent()
		return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
	} catch {
		return undefined
	}
}

/**
 * The headers of a request: the fixed ones, the token of the moment when it is given by a function, and the
 * traceparent of the moment when there is one
 */
export const headersOf = async (target: Pick<ConnectionTarget, 'headers' | 'token' | 'traceparent'>): Promise<Record<string, string>> => {
	// asked before any await: the context of the caller (its active span) is the one of the request
	const trace = target.traceparent?.()
	let headers = target.headers
	if (target.token) {
		const token = await target.token()
		if (token) headers = { ...headers, Authorization: `Bearer ${token}` }
	}
	return trace ? { ...headers, traceparent: trace } : headers
}

/**
 * The params of a JSON-RPC message with the traceparent of the moment in its `_meta`: a copy, never the caller's
 * object; only when the params are an object or absent
 */
export const tracedParams = (params: any, traceparent: (() => string | undefined) | undefined): any => {
	const trace = traceparent?.()
	if (!trace) return params
	if (params === undefined || params === null) return { _meta: { traceparent: trace } }
	if (typeof params !== 'object' || Array.isArray(params)) return params
	const meta = params._meta !== null && typeof params._meta === 'object' && !Array.isArray(params._meta) ? params._meta : {}
	return { ...params, _meta: { ...meta, traceparent: trace } }
}
