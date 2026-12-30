import React, { Suspense, useEffect, useRef, useState } from 'react'
import { getJson, SchemaState, usePrefs } from './shared'
import { viaProxy } from './proxy'
import { RefreshCw, Unplug } from 'lucide-react'
import { PageTools } from './pageBar'

/**
 * Where the transports of a connection are, and its REST API (its Swagger) with its credential; its WebSocket and its MCP
 * are in console.tsx. The management of the gateway tells its transports at
 * GET {basePath}/transports; the backend of the IDE reaches them on the host of the connection, or at the URLs the
 * connection fixes. Every URL here goes through the backend of the IDE (viaProxy).
 */
/** The validator of the MCP clients: the SDK's default (Ajv) compiles each schema into JavaScript, which the IDE's
 * Content-Security-Policy forbids (no unsafe-eval); @cfworker/json-schema interprets them instead */
export const cspSafeValidator = async () => {
	const { CfWorkerJsonSchemaValidator } = await import('@modelcontextprotocol/sdk/validation/cfworker')
	return new CfWorkerJsonSchemaValidator()
}

export interface TransportInfo { name: 'http' | 'webSocket' | 'mcpHttp' | 'mcpWebSocket', port: number, basePath: string, docs?: string, schemaPath?: string, /** mcpHttp: also the HTTP+SSE of MCP 2024-11-05 */ legacySse?: boolean, /** http: the path of its Server-Sent Events */ ssePath?: string, /** what a browser sees at it: Swagger, its methods or its MCP */ page?: string, /** where who is outside reaches it (transports.<name>.publicUrl) */ publicUrl?: string }
export interface Endpoints {
	/** the management of the gateway (the connection's URL): its schemas */
	management: string
	/** the REST base of the http transport, and its OpenAPI */
	rest?: string
	openapi?: string
	/** the WebSocket (ws(s)://…), and its AsyncAPI */
	webSocket?: string
	asyncapi?: string
	/** the MCP (Streamable HTTP) */
	mcp?: string
	/** the URLs as the backend of the IDE reaches them, to show */
	targets: { rest?: string, webSocket?: string, mcp?: string }
}

/** Where the transports of a gateway are: what it tells, on the host of the connection; what the connection fixes, first */
export const endpointsOf = (management: string, transports: TransportInfo[] | undefined, fixed: { rest?: string, webSocket?: string, mcp?: string } = {}): Endpoints => {
	const url = new URL(management)
	const at = (t: TransportInfo, scheme: string) => `${scheme}://${url.hostname}:${t.port}${t.basePath}`
	const http = transports?.find(t => t.name === 'http')
	const ws = transports?.find(t => t.name === 'webSocket')
	const mcp = transports?.find(t => t.name === 'mcpHttp')
	const secure = url.protocol === 'https:'
	const clean = (u?: string) => u?.trim().replace(/\/+$/, '') || undefined
	const targets = {
		rest: clean(fixed.rest) ?? (http ? at(http, secure ? 'https' : 'http') : undefined),
		webSocket: clean(fixed.webSocket) ?? (ws ? at(ws, secure ? 'wss' : 'ws') : undefined),
		mcp: clean(fixed.mcp) ?? (mcp ? at(mcp, secure ? 'https' : 'http') : undefined)
	}
	const rest = targets.rest ? viaProxy(targets.rest) : undefined
	const webSocket = targets.webSocket ? viaProxy(targets.webSocket) : undefined
	return {
		management: viaProxy(management),
		rest,
		openapi: rest && http?.docs ? `${rest}${http.docs}` : undefined,
		webSocket,
		asyncapi: webSocket && ws?.docs ? `${webSocket.replace(/^ws/, 'http')}${ws.docs}` : undefined,
		mcp: targets.mcp ? viaProxy(targets.mcp) : undefined,
		targets
	}
}

/** The transports a gateway tells at its management (the connection's URL, through the backend of the IDE) */
export const useTransports = (management: string) => {
	const [transports, setTransports] = useState<TransportInfo[]>()
	useEffect(() => {
		let alive = true
		getJson(viaProxy(management), '/transports').then(t => { if (alive) setTransports(t) }, () => { if (alive) setTransports(undefined) })
		return () => { alive = false }
	}, [management])
	return transports
}

export const useSchemas = (rest: string) => {
	const [schemas, setSchemas] = useState<SchemaState[]>([])
	useEffect(() => { getJson(rest, '/schemas').then((all: SchemaState[]) => setSchemas(all.filter(s => s.status === 'ready')), () => setSchemas([])) }, [rest])
	return schemas
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2)

// Swagger UI: large, loaded only when its tab opens
const SwaggerUI = React.lazy(async () => {
	await import('swagger-ui-react/swagger-ui.css')
	return import('swagger-ui-react')
})

interface StreamEvent { at: string, name: string, data: string }

/** An event of a stream of Server-Sent Events (event: and data:); none in its keep-alive */
const eventOf = (block: string): StreamEvent | undefined => {
	const of = (field: string) => block.split('\n').filter(l => l.startsWith(`${field}:`)).map(l => l.slice(field.length + 1).trim()).join('\n')
	const data = of('data')
	if (!data) return undefined
	let text = data
	try { text = pretty(JSON.parse(data)) } catch { /* as it is */ }
	return { at: new Date().toLocaleTimeString(), name: of('event') || 'message', data: text.length > 100000 ? `${text.slice(0, 100000)}\n…` : text }
}

/** The document with only the operations of a tag */
const onlyTag = (document: any, tag: string) => ({
	...document,
	tags: document.tags?.filter((x: any) => x.name === tag),
	paths: Object.fromEntries(Object.entries<any>(document.paths ?? {})
		.map(([path, operations]) => [path, Object.fromEntries(Object.entries<any>(operations).filter(([, o]) => o.tags?.includes(tag)))] as const)
		.filter(([, operations]) => Object.keys(operations).length))
})

/** Swagger shows an answer when it ends, and a stream of events doesn't: what it asks is read here, event by event */
const useEventStream = () => {
	const [events, setEvents] = useState<StreamEvent[]>([])
	const [state, setState] = useState<'none' | 'open' | 'closed'>('none')
	const current = useRef<AbortController>()
	const close = () => { current.current?.abort(); current.current = undefined; setState(s => s === 'open' ? 'closed' : s) }
	useEffect(() => () => current.current?.abort(), [])
	const open = async (url: string, { method, headers, body }: RequestInit): Promise<Response> => {
		close()
		const mine = new AbortController()
		const response = await fetch(url, { method, headers, body, signal: mine.signal })
		if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) return response
		current.current = mine
		setEvents([])
		setState('open')
		const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
		const listen = async () => {
			let text = ''
			for (;;) {
				const { done, value } = await reader.read()
				if (done) return
				const blocks = (text + value).split('\n\n')
				text = blocks.pop() ?? ''
				const found = blocks.map(eventOf).filter((e): e is StreamEvent => !!e).reverse()
				if (found.length && current.current === mine) setEvents(all => [...found, ...all].slice(0, 100))
			}
		}
		listen().catch(() => undefined).finally(() => { if (current.current === mine) close() })
		return new Response('text/event-stream', { status: response.status, headers: response.headers })
	}
	return { events, state, open, close }
}

/** The REST API of the connection in Swagger UI: its requests go to the connection, with its credential */
export const SwaggerTab: React.FC<{ endpoints: Endpoints, headers: () => Record<string, string>, /** only the operations of this tag */ tag?: string }> = ({ endpoints, headers, tag }) => {
	const { t } = usePrefs()
	const [spec, setSpec] = useState<any>()
	const [error, setError] = useState<string>()
	const stream = useEventStream()
	const schemas = useSchemas(endpoints.management)
	const [document, setDocument] = useState<any>()
	const [refresh, setRefresh] = useState(0)
	useEffect(() => {
		if (!endpoints.openapi) return
		setError(undefined)
		getJson(endpoints.openapi, '').then(setDocument, e => setError(e?.message ?? String(e)))
	}, [endpoints.openapi, refresh])
	useEffect(() => {
		if (!document) return
		// the servers it tells are the gateway's own (its port): the browser reaches each schema through the backend of the IDE
		const servers = (schemas.length ? schemas.map(x => x.path ? `/${x.path}` : '') : ['']).map(path => ({ url: `${endpoints.rest}${path}`, description: `${endpoints.targets.rest}${path}` }))
		setSpec({ ...(tag ? onlyTag(document, tag) : document), servers })
	}, [document, schemas, endpoints.rest, tag])
	if (!endpoints.openapi) return <div className="dg-pane"><p className="dg-muted">{t.notExposed}</p></div>
	return (
		<div className="dg-tool dg-swagger">
			<PageTools tools={[
				{ label: t.reload, icon: RefreshCw, run: () => setRefresh(n => n + 1) },
				!!tag && { label: t.disconnect, icon: Unplug, disabled: stream.state !== 'open', run: stream.close }
			]} />
			{error && <div className="dg-error" role="alert">{error}</div>}
			{spec && (
				<Suspense fallback={<p className="dg-muted">{t.loading}</p>}>
					<SwaggerUI spec={spec} tryItOutEnabled persistAuthorization={false} {...(tag ? { docExpansion: 'full' as const, defaultModelsExpandDepth: -1 } : {})}
						requestInterceptor={(request: any) => { request.headers = { ...request.headers, ...headers() }; if (/\/subscribe(\?|$)/.test(request.url)) request.userFetch = stream.open; return request }} />
				</Suspense>
			)}
			{stream.state !== 'none' && (
				<section className="dg-stream" aria-label={t.messages}>
					<div className="dg-tool-bar">
						<strong>{t.messages}</strong>
						<span className={`dg-status dg-${stream.state === 'open' ? 'ready' : 'error'}`}>{stream.state === 'open' ? t.connected : t.closed}</span>
					</div>
					<ol className="dg-log">{stream.events.map((e, i) => <li key={stream.events.length - i}><span className="dg-muted">{e.at} · <strong>{e.name}</strong></span><pre>{e.data}</pre></li>)}</ol>
				</section>
			)}
		</div>
	)
}
