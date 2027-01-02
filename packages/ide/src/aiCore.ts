import type { AiTexts } from './aiTexts'
import type { ManagementClient } from './management'
import type { SchemaState } from './shared'
import type { TransportInfo } from './tools'

/*
 * What the tree and the tabs of the IDE need of the sections AI and Endpoints, apart from their pages (ai.tsx), which are
 * loaded when one is opened.
 */

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? `{${k}}`)

/** Whose tools: the MCP of the administration (management) or that of a schema (its mcpHttp) */
export type ToolSource = 'admin' | `schema:${string}`
/** How the MCP of a source is called */
export const mcpName = (a: AiTexts, source: ToolSource): string => { const schema = schemaOfSource(source); return schema === undefined ? a.adminMcp : fill(a.schemaMcp, { name: schema || '/' }) }
export const schemaOfSource = (source: ToolSource): string | undefined => source === 'admin' ? undefined : source.slice('schema:'.length)

/** What a connection gives these pages: its management, where its transports are, its credential */
export interface AiConnection {
	client: ManagementClient
	/** the URL of its management (as the IDE reaches it) */
	management: string
	/** the URLs the connection fixes for its transports */
	fixed: { rest?: string, webSocket?: string, mcp?: string }
	headers: () => Record<string, string>
	credential: { kind: string, header?: string }
}

export type EndpointKind = 'http' | 'httpSse' | 'webSocket' | 'mcpHttp' | 'mcpSse' | 'mcpWebSocket'
export const ENDPOINT_KINDS: EndpointKind[] = ['http', 'httpSse', 'webSocket', 'mcpHttp', 'mcpSse', 'mcpWebSocket']

/** The transport each endpoint is on */
const TRANSPORT: Record<EndpointKind, TransportInfo['name']> = { http: 'http', httpSse: 'http', webSocket: 'webSocket', mcpHttp: 'mcpHttp', mcpSse: 'mcpHttp', mcpWebSocket: 'mcpWebSocket' }

export const DATA = ['read', 'write', 'script', 'queue']

/** What of the interfaces of a gateway its credential may use */
export interface Available {
	endpoints: EndpointKind[]
	/** the schemas whose MCP it may use */
	mcps: string[]
}

/**
 * The endpoints of the connection that are exposed and usable by its credential, and the schemas with an MCP for it (for
 * the tree of the administration): its transports (GET /transports) and its data permissions in each schema (whoami);
 * none without a data permission
 */
export const availableOf = async (connection: AiConnection): Promise<Available> => {
	const transports: TransportInfo[] = await connection.client.fetch(`${connection.client.base}/transports`).then(r => r.ok ? r.json() : [], () => [])
	const schemas: SchemaState[] = await connection.client.fetch(`${connection.client.base}/schemas`).then(r => r.ok ? r.json() : [], () => [])
	const ready = (Array.isArray(schemas) ? schemas : []).filter(s => s.status === 'ready')
	const permissions = await Promise.all(ready.map(async s => {
		const r = await connection.client.fetch(`${connection.client.base}${s.path ? `/${s.path}` : ''}/whoami`).catch(() => undefined)
		const who = r?.ok ? await r.json().catch(() => undefined) : undefined
		return (Array.isArray(who?.permissions) ? who.permissions as string[] : [])
	}))
	const usable = ready.filter((_, i) => permissions[i].some(x => DATA.includes(x))).map(s => s.path)
	if (!usable.length) return { endpoints: [], mcps: [] }
	const exposed = new Set((Array.isArray(transports) ? transports : []).map(t => t.name))
	const sse = (Array.isArray(transports) ? transports : []).some(t => t.name === 'http' && t.ssePath)
	const mcpSse = (Array.isArray(transports) ? transports : []).some(t => t.name === 'mcpHttp' && t.legacySse)
	return {
		endpoints: ENDPOINT_KINDS.filter(k => exposed.has(TRANSPORT[k]) && (k !== 'httpSse' || sse) && (k !== 'mcpSse' || mcpSse)),
		mcps: exposed.has('mcpHttp') || exposed.has('mcpWebSocket') ? usable : []
	}
}
