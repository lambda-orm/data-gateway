import React, { useEffect, useMemo, useState } from 'react'
import { CodeEditor, fromYaml, toJson, toYaml, useRecentTab } from '@lambdaorm/ui'
import { Braces, Eraser, ExternalLink, MessageSquareText, Eye, FileJson, FileText, Lightbulb, Pencil, Play, RefreshCw, ShieldAlert } from 'lucide-react'
import { ManagementClient } from './management'
import { PageFilter, PageTools, PageView } from './pageBar'
import { getJson, SchemaState, usePrefs } from './shared'
import { aiTextsOf, AiTexts } from './aiTexts'
import { cspSafeValidator, endpointsOf, SwaggerTab, TransportInfo, useTransports } from './tools'
import { viaProxy } from './proxy'
import { readyAsyncApi } from './asyncapi'

/**
 * The AI and Endpoints sections of the administration of a connection: the tools of its MCPs (that of the
 * administration, on the management port, and that of each schema, on the mcpHttp transport) with their definitions,
 * and where clients reach the gateway by each transport, with what they need to connect.
 */

const fill = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? `{${k}}`))
export const useAi = (): AiTexts => aiTextsOf(usePrefs().locale)

// ─── what is read ───────────────────────────────────────────────────────────

/** A tool as MCP lists it (tools/list) */
export interface McpTool {
	name: string
	title?: string
	description?: string
	inputSchema?: JsonSchema
	outputSchema?: JsonSchema
	annotations?: { title?: string, readOnlyHint?: boolean, destructiveHint?: boolean, idempotentHint?: boolean, openWorldHint?: boolean, [k: string]: unknown }
}

interface JsonSchema {
	type?: string | string[]
	description?: string
	properties?: Record<string, JsonSchema>
	required?: string[]
	items?: JsonSchema
	enum?: unknown[]
	default?: unknown
	examples?: unknown[]
	/** the examples with their names (data-gateway): what a person picks from */
	'x-examples'?: { name?: string, description?: string, request?: unknown }[]
	[k: string]: unknown
}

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

const failedOf = async (response: Response) => (await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`

/** The schemas of the gateway that are ready */
const useSchemas = (client: ManagementClient): SchemaState[] => {
	const [schemas, setSchemas] = useState<SchemaState[]>([])
	useEffect(() => {
		let alive = true
		client.fetch(`${client.base}/schemas`).then(r => r.ok ? r.json() : []).then(
			(all: SchemaState[]) => { if (alive) setSchemas(Array.isArray(all) ? all.filter(s => s.status === 'ready') : []) },
			() => { if (alive) setSchemas([]) })
		return () => { alive = false }
	}, [client])
	return schemas
}

/** The data permissions of the credential in each ready schema (its whoami, through the management) */
const useSchemaPermissions = (client: ManagementClient): Record<string, string[]> | undefined => {
	const schemas = useSchemas(client)
	const [permissions, setPermissions] = useState<Record<string, string[]>>()
	useEffect(() => {
		let alive = true
		Promise.all(schemas.map(async s => {
			const r = await client.fetch(`${client.base}${s.path ? `/${s.path}` : ''}/whoami`).catch(() => undefined)
			const who = r?.ok ? await r.json().catch(() => undefined) : undefined
			return [s.path, Array.isArray(who?.permissions) ? who.permissions as string[] : []] as const
		})).then(all => { if (alive) setPermissions(Object.fromEntries(all)) })
		return () => { alive = false }
	}, [schemas, client])
	return permissions
}

const DATA = ['read', 'write', 'script', 'queue']

/** tools/list of the MCP of the administration: a JSON-RPC message on the management port */
const adminTools = async (client: ManagementClient): Promise<McpTool[]> => {
	const response = await client.fetch(`${client.base}/admin/mcp`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
	})
	if (!response.ok) throw new Error(await failedOf(response))
	const answer = await response.json()
	if (answer?.error) throw new Error(answer.error.message ?? JSON.stringify(answer.error))
	return answer?.result?.tools ?? []
}

/** tools/list of the MCP of a schema, on its mcpHttp transport (Streamable HTTP, with the credential) */
const schemaTools = async (url: string, headers: Record<string, string>): Promise<McpTool[]> => {
	const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
		import('@modelcontextprotocol/sdk/client/index.js'),
		import('@modelcontextprotocol/sdk/client/streamableHttp.js')
	])
	const c = new Client({ name: 'data-gateway-ide', version: __APP_VERSION__ }, { jsonSchemaValidator: await cspSafeValidator() })
	try {
		await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
		return ((await c.listTools()).tools ?? []) as McpTool[]
	} finally {
		await c.close().catch(() => undefined)
	}
}

/** The tools of a source, read again when asked */
const useTools = (connection: AiConnection, source: ToolSource, refresh: number): { tools?: McpTool[], error?: string } => {
	const transports = useTransports(connection.management)
	const endpoints = endpointsOf(connection.management, transports, connection.fixed)
	const schema = schemaOfSource(source)
	const url = schema === undefined ? '' : endpoints.mcp ? `${endpoints.mcp}${schema ? `/${schema}` : ''}/mcp` : ''
	const [state, setState] = useState<{ tools?: McpTool[], error?: string }>({})
	useEffect(() => {
		let alive = true
		setState({})
		if (schema !== undefined && !url) {
			if (transports) setState({ error: 'unreachable' })
			return
		}
		const read = schema === undefined ? adminTools(connection.client) : schemaTools(url, connection.headers())
		read.then(
			tools => { if (alive) setState({ tools: [...tools].sort((a, b) => a.name.localeCompare(b.name)) }) },
			e => { if (alive) setState({ error: e?.message === 'Failed to fetch' ? 'unreachable' : (e?.message ?? String(e)) }) })
		return () => { alive = false }
	}, [connection.client, source, url, refresh, transports])
	return state
}

/** tools/call: the answer of the tool (its content, structuredContent and isError), as MCP gives it */
interface ToolResult { content?: { type: string, text?: string, [k: string]: unknown }[], structuredContent?: unknown, isError?: boolean, [k: string]: unknown }

const callAdmin = async (client: ManagementClient, name: string, args: unknown): Promise<ToolResult> => {
	const response = await client.fetch(`${client.base}/admin/mcp`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
	})
	if (!response.ok) throw new Error(await failedOf(response))
	const answer = await response.json()
	if (answer?.error) throw new Error(answer.error.message ?? JSON.stringify(answer.error))
	return answer?.result ?? {}
}

const callSchema = async (url: string, headers: Record<string, string>, name: string, args: Record<string, unknown>): Promise<ToolResult> => {
	const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
		import('@modelcontextprotocol/sdk/client/index.js'),
		import('@modelcontextprotocol/sdk/client/streamableHttp.js')
	])
	const c = new Client({ name: 'data-gateway-ide', version: __APP_VERSION__ }, { jsonSchemaValidator: await cspSafeValidator() })
	try {
		await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
		return await c.callTool({ name, arguments: args }) as ToolResult
	} finally {
		await c.close().catch(() => undefined)
	}
}

/** What a result says, to show: structuredContent, else each text content (JSON parsed when it is JSON) */
const valueOfResult = (result: ToolResult): unknown => {
	if (result.structuredContent !== undefined) return result.structuredContent
	const parts = (result.content ?? []).map(c => {
		if (c.type !== 'text' || typeof c.text !== 'string') return c
		try { return JSON.parse(c.text) } catch { return c.text }
	})
	return parts.length === 1 ? parts[0] : parts
}

// the validators of the input schemas, one each (@cfworker/json-schema: it interprets the schema, without generating
// code — the IDE's Content-Security-Policy forbids eval —; loaded only when a tool is executed)
const validators = new WeakMap<object, (data: unknown) => { message: string, path: string }[]>()
// the keywords that only say that something under them failed: the error under them says what
const WRAPPERS = new Set(['properties', 'items', 'prefixItems', 'allOf', '$ref', 'false'])
const validatorOf = async (schema: JsonSchema): Promise<(data: unknown) => { message: string, path: string }[]> => {
	const known = validators.get(schema)
	if (known) return known
	const { Validator } = await import('@cfworker/json-schema')
	const validator = new Validator(schema as object, '2020-12', false)
	const check = (data: unknown) => validator.validate(data).errors
		.filter(e => !WRAPPERS.has(e.keyword))
		.map(e => ({ path: e.instanceLocation.replace(/^#/, '') || '/', message: e.error }))
	validators.set(schema, check)
	return check
}

/** A request built from a schema when it has no examples: its required properties, each with its default, its first value or an empty one of its type */
const skeletonOf = (schema?: JsonSchema): unknown => {
	if (!schema) return {}
	if (schema.default !== undefined) return schema.default
	if (schema.enum?.length) return schema.enum[0]
	const type = Array.isArray(schema.type) ? schema.type[0] : schema.type
	switch (type) {
	case 'object': {
		const out: Record<string, unknown> = {}
		for (const key of schema.required ?? []) out[key] = skeletonOf(schema.properties?.[key])
		return out
	}
	case 'array': return []
	case 'string': return ''
	case 'number': case 'integer': return 0
	case 'boolean': return false
	default: return schema.properties ? skeletonOf({ ...schema, type: 'object' }) : null
	}
}

type Format = 'yaml' | 'json'
const textOf = (value: unknown, format: Format) => format === 'yaml' ? toYaml(value) : toJson(value)
const parseOf = (text: string, format: Format): unknown => text.trim() === '' ? {} : format === 'yaml' ? fromYaml(text) : JSON.parse(text)

// ─── shared pieces ──────────────────────────────────────────────────────────

const typeOf = (s?: JsonSchema): string => {
	if (!s) return ''
	const type = Array.isArray(s.type) ? s.type.join(' | ') : s.type ?? (s.enum ? 'enum' : s.properties ? 'object' : '')
	return type === 'array' && s.items ? `${typeOf(s.items)}[]` : type
}
const shown = (v: unknown) => v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v)

/** Two buttons, one pressed: how a page is shown */
export const Toggle = <T extends string, >({ value, options, onChange, label }: { value: T, options: { value: T, label: string, icon?: React.ReactNode }[], onChange: (v: T) => void, label: string }) => (
	<div className="dg-toggle" role="group" aria-label={label}>
		{options.map(o => (
			<button key={o.value} type="button" aria-pressed={value === o.value} className={value === o.value ? 'dg-selected' : ''} onClick={() => onChange(o.value)}>
				{o.icon}{o.label}
			</button>
		))}
	</div>
)

/** A choice kept in this browser (how a page was last seen) */
export const useKept = <T extends string, >(key: string, initial: T): [T, (v: T) => void] => {
	const [value, setValue] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? initial)
	return [value, (v: T) => { setValue(v); localStorage.setItem(key, v) }]
}

/** Whose tools, resources or prompts are shown: the MCP chosen in the tree */
const McpHead: React.FC<{ title: string, source: ToolSource }> = ({ title, source }) => {
	const a = useAi()
	return <h2>{title} <span className="dg-muted">· {mcpName(a, source)}</span></h2>
}

const Flags: React.FC<{ tool: McpTool }> = ({ tool }) => {
	const a = useAi()
	return (
		<>
			{tool.annotations?.readOnlyHint && <span className="dg-chip">{a.readOnly}</span>}
			{tool.annotations?.destructiveHint && <span className="dg-chip dg-chip-warn">{a.destructive}</span>}
		</>
	)
}

/** What a tool does to the data, by its annotations: it only reads, it may destroy, or it changes something */
const kindOf = (tool: McpTool): 'read' | 'destructive' | 'change' =>
	tool.annotations?.readOnlyHint ? 'read' : tool.annotations?.destructiveHint ? 'destructive' : 'change'
const KindIcon: React.FC<{ tool: McpTool, size?: number }> = ({ tool, size = 16 }) => {
	const kind = kindOf(tool)
	const Icon = kind === 'read' ? Eye : kind === 'destructive' ? ShieldAlert : Pencil
	return <span className={`dg-tool-kind dg-tool-kind-${kind}`} aria-hidden="true"><Icon size={size} /></span>
}
const examplesOf = (tool: McpTool) => {
	const named = tool.inputSchema?.['x-examples']
	return Array.isArray(named) ? named.length : Array.isArray(tool.inputSchema?.examples) ? tool.inputSchema.examples.length : 0
}

// ─── AI › MCP › Tools ───────────────────────────────────────────────────────

/** The tools of an MCP of the connection: filtered, as a grid or as cards; a click opens one */
export const McpToolsPage: React.FC<{ connection: AiConnection, source: ToolSource, onOpen: (source: ToolSource, name: string) => void }> = ({ connection, source, onOpen }) => {
	const a = useAi()
	const [refresh, setRefresh] = useState(0)
	const { tools, error } = useTools(connection, source, refresh)
	const [filter, setFilter] = useState('')
	const [view, setView] = useKept<'grid' | 'cards'>('data-gateway-ide.ai.tools.view', 'grid')
	const terms = filter.toLowerCase().split('+').map(x => x.trim()).filter(Boolean)
	const visible = useMemo(() => (tools ?? []).filter(x => {
		const text = `${x.name} ${x.title ?? x.annotations?.title ?? ''} ${x.description ?? ''}`.toLowerCase()
		return terms.every(term => text.includes(term))
	}), [tools, filter])
	const titleOf = (x: McpTool) => x.title ?? x.annotations?.title ?? ''
	const parametersOf = (x: McpTool) => Object.keys(x.inputSchema?.properties ?? {})
	return (
		<div className="dg-pane">
			<McpHead title={a.tools} source={source} />
			<p className="dg-muted">{source === 'admin' ? a.adminMcpNote : a.mcpHttpAbout}</p>
			<div className="dg-tool-bar">
				<PageFilter value={filter} onChange={setFilter} label={a.filter} />
				<PageView label={a.tools} value={view} onChange={setView} options={[
					{ value: 'grid', label: a.grid },
					{ value: 'cards', label: a.cards }
				]} />
				<PageTools tools={[{ label: a.reload, icon: RefreshCw, run: () => setRefresh(n => n + 1) }]} />
			</div>
			{error && <div className="dg-error" role="alert">{error === 'unreachable' ? a.notAvailable : error}</div>}
			{!tools && !error && <p className="dg-muted">{a.loading}</p>}
			{tools && <p className="dg-muted">{fill(a.toolCount, { shown: visible.length, total: tools.length })}</p>}
			{tools && visible.length === 0 && <p className="dg-muted">{a.noTools}</p>}
			{tools && visible.length > 0 && (view === 'grid'
				? (
					<div className="dg-table-scroll"><table className="dg-table dg-clickable">
						<thead><tr><th>{a.name}</th><th>{a.title}</th><th>{a.description}</th><th>{a.parameters}</th><th>{a.annotations}</th></tr></thead>
						<tbody>
							{visible.map(x => (
								<tr key={x.name} tabIndex={0} onClick={() => onOpen(source, x.name)} onKeyDown={e => { if (e.key === 'Enter') onOpen(source, x.name) }}>
									<td><code>{x.name}</code></td>
									<td>{titleOf(x)}</td>
									<td className="dg-muted">{x.description}</td>
									<td>{parametersOf(x).join(', ')}</td>
									<td><Flags tool={x} /></td>
								</tr>
							))}
						</tbody>
					</table></div>
					)
				: (
					<div className="dg-tool-cards">
						{visible.map(x => {
							const required = new Set(x.inputSchema?.required ?? [])
							const parameters = parametersOf(x)
							const examples = examplesOf(x)
							return (
								<button key={x.name} type="button" className={`dg-tool-card dg-tool-card-${kindOf(x)}`} onClick={() => onOpen(source, x.name)}>
									<div className="dg-tool-card-head">
										<KindIcon tool={x} />
										<div className="dg-tool-card-names">
											<strong>{titleOf(x) || x.name}</strong>
											<code>{x.name}</code>
										</div>
									</div>
									{x.description && <p className="dg-clamp dg-tool-card-about">{x.description}</p>}
									<div className="dg-tool-card-params">
										{parameters.length === 0
											? <span className="dg-muted">{a.noParameters}</span>
											: parameters.slice(0, 6).map(p => <span key={p} className={`dg-param${required.has(p) ? ' dg-param-required' : ''}`} title={required.has(p) ? a.required : undefined}>{p}{required.has(p) ? '*' : ''}</span>)}
										{parameters.length > 6 && <span className="dg-muted">+{parameters.length - 6}</span>}
									</div>
									<div className="dg-card-foot">
										<Flags tool={x} />
										<span className="dg-spacer" />
										{examples > 0 && <span className="dg-muted"><Lightbulb size={12} aria-hidden="true" /> {fill(examples === 1 ? a.oneExample : a.someExamples, { n: examples })}</span>}
									</div>
								</button>
							)
						})}
					</div>
					))}
		</div>
	)
}

/** The properties of a JSON schema as rows, nested ones indented under their parent */
const SchemaRows: React.FC<{ schema?: JsonSchema, depth?: number, prefix?: string }> = ({ schema, depth = 0, prefix = '' }) => {
	const a = useAi()
	const required = new Set(schema?.required ?? [])
	return (
		<>
			{Object.entries(schema?.properties ?? {}).map(([name, p]) => {
				const nested = p.properties ? p : p.items?.properties ? p.items : undefined
				return (
					<React.Fragment key={`${prefix}${name}`}>
						<tr>
							<td style={{ paddingLeft: 8 + depth * 16 }}><code>{name}</code>{required.has(name) && <span className="dg-chip">{a.required}</span>}</td>
							<td><code>{typeOf(p)}</code></td>
							<td>{shown(p.default)}</td>
							<td className="dg-schema-values">{p.enum?.map((v, i) => <span key={i} className="dg-param">{shown(v)}</span>)}</td>
							<td className="dg-muted dg-schema-about">{p.description}</td>
						</tr>
						{nested && <SchemaRows schema={nested} depth={depth + 1} prefix={`${prefix}${name}.`} />}
					</React.Fragment>
				)
			})}
		</>
	)
}

const SchemaForm: React.FC<{ schema?: JsonSchema, empty: string }> = ({ schema, empty }) => {
	const a = useAi()
	if (!schema || !Object.keys(schema.properties ?? {}).length) {
		return <p className="dg-muted">{schema && typeOf(schema) && typeOf(schema) !== 'object' ? <code>{typeOf(schema)}</code> : empty}</p>
	}
	return (
		<div className="dg-table-scroll"><table className="dg-table">
			<thead><tr><th>{a.name}</th><th>{a.type}</th><th>{a.defaultValue}</th><th>{a.values}</th><th>{a.description}</th></tr></thead>
			<tbody><SchemaRows schema={schema} /></tbody>
		</table></div>
	)
}

/** A tool: its definition (as a form or YAML), a request to execute it (validated against its input schema) and its response */
export const McpToolPage: React.FC<{ connection: AiConnection, source: ToolSource, name: string, theme: 'light' | 'dark' }> = ({ connection, source, name, theme }) => {
	const a = useAi()
	const [refresh, setRefresh] = useState(0)
	const { tools, error } = useTools(connection, source, refresh)
	const [tab, setTab, showTab] = useRecentTab<'definition' | 'request' | 'response'>(['definition', 'request'], 'definition')
	const [view, setView] = useKept<'yaml' | 'form'>('data-gateway-ide.ai.tool.view', 'form')
	const [format, setFormat] = useKept<Format>('data-gateway-ide.ai.tool.format', 'yaml')
	const [responseFormat, setResponseFormat] = useKept<Format>('data-gateway-ide.ai.tool.responseFormat', 'yaml')
	const [request, setRequest] = useState('')
	const [example, setExample] = useState<number>()
	const [problems, setProblems] = useState<{ message: string, path: string }[]>()
	const [running, setRunning] = useState(false)
	const [response, setResponse] = useState<{ value?: unknown, isError?: boolean, error?: string, ms: number }>()
	const tool = tools?.find(x => x.name === name)
	const schema = schemaOfSource(source)
	const transports = useTransports(connection.management)
	const endpoints = endpointsOf(connection.management, transports, connection.fixed)
	// its examples: with their names (x-examples), else the requests of JSON Schema (examples), else one made from its schema
	const examples = useMemo((): { name: string, description?: string, request: unknown }[] => {
		const named = Array.isArray(tool?.inputSchema?.['x-examples']) ? tool.inputSchema['x-examples'] : []
		if (named.length) return named.map((e, i) => ({ name: e.name || fill(a.exampleOf, { n: i + 1, of: named.length }), description: e.description, request: e.request ?? {} }))
		const plain = Array.isArray(tool?.inputSchema?.examples) ? tool.inputSchema.examples : []
		if (plain.length) return plain.map((request, i) => ({ name: fill(a.exampleOf, { n: i + 1, of: plain.length }), request }))
		return tool ? [{ name: a.fromSchema, description: a.fromSchemaAbout, request: skeletonOf({ type: 'object', ...tool.inputSchema }) }] : []
	}, [tool, a])
	// the definition: its input and output schemas (name, title and description are above the tabs)
	const definition = tool && { inputSchema: tool.inputSchema ?? {}, outputSchema: tool.outputSchema ?? null }
	// the request in the other format: what it says, written again (as it is when it doesn't parse)
	const changeFormat = (next: Format) => {
		if (next === format) return
		try { if (request.trim()) setRequest(textOf(parseOf(request, format), next)) } catch { /* kept as it is */ }
		setFormat(next)
	}
	const pickExample = (index: number) => {
		const chosen = examples[index]
		if (!chosen) return
		setExample(index)
		setRequest(textOf(chosen.request, format))
		setProblems(undefined)
	}
	const clear = () => { setRequest(''); setExample(undefined); setProblems(undefined) }
	// validated against its input schema first: nothing is sent while it doesn't fit
	const execute = async () => {
		if (!tool || running) return
		showTab('request')
		let args: unknown
		try {
			args = parseOf(request, format)
		} catch (e: any) {
			setProblems([{ path: '/', message: `${a.invalidRequest} (${format.toUpperCase()}): ${e?.message ?? String(e)}` }])
			return
		}
		const found = await validatorOf({ type: 'object', ...tool.inputSchema }).then(check => check(args), (e: any) => [{ path: '/', message: `${a.invalidSchema}: ${e?.message ?? String(e)}` }])
		setProblems(found)
		if (found.length) return
		setRunning(true)
		const started = performance.now()
		try {
			const result = schema === undefined
				? await callAdmin(connection.client, tool.name, args)
				: await callSchema(`${endpoints.mcp}${schema ? `/${schema}` : ''}/mcp`, connection.headers(), tool.name, args as Record<string, unknown>)
			setResponse({ value: valueOfResult(result), isError: !!result.isError, ms: performance.now() - started })
		} catch (e: any) {
			setResponse({ error: e?.message === 'Failed to fetch' ? a.notAvailable : (e?.message ?? String(e)), ms: performance.now() - started })
		} finally {
			setRunning(false)
			showTab('response')
		}
	}
	return (
		<div className="dg-pane">
			<div className="dg-card-head dg-tool-head">
				{tool && <KindIcon tool={tool} size={20} />}
				<div className="dg-tool-head-names">
					<h2>{tool?.title ?? tool?.annotations?.title ?? name}</h2>
					<span><code>{name}</code> <span className="dg-muted">· {schema === undefined ? a.adminMcp : fill(a.schemaMcp, { name: schema || '/' })}</span></span>
				</div>
				<PageTools tools={[
					{ label: a.reload, icon: RefreshCw, run: () => setRefresh(n => n + 1) },
					tab === 'request' && { label: a.clear, icon: Eraser, run: clear },
					{ label: running ? a.executing : a.execute, icon: Play, disabled: !tool || running, run: () => { if (tab === 'request') void execute(); else showTab('request') } }
				]} />
			</div>
			{error && <div className="dg-error" role="alert">{error === 'unreachable' ? a.notAvailable : error}</div>}
			{!tools && !error && <p className="dg-muted">{a.loading}</p>}
			{tools && !tool && <p className="dg-muted">{fill(a.notFound, { name })}</p>}
			{tool && (
				<>
					{tool.description && <p className="dg-tool-about">{tool.description}</p>}
					<div className="dg-chips"><Flags tool={tool} /></div>
					<div className="dg-tool-tabs" role="tablist" aria-label={name}>
						{(['definition', 'request', 'response'] as const).map(t => (
							<button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'dg-active' : ''} onClick={() => setTab(t)}>
								{a[t]}{t === 'response' && response ? (response.error || response.isError ? ' ●' : '') : ''}
							</button>
						))}
						<span className="dg-spacer" />
						{tab === 'definition' && <PageView label={a.definition} value={view} onChange={setView} options={[{ value: 'form', label: a.form }, { value: 'yaml', label: a.yaml }]} />}
					</div>
					{tab === 'definition' && (
						<>
							{view === 'yaml' && definition && (
								<CodeEditor ariaLabel={name} language="yaml" theme={theme} value={toYaml(definition)} onChange={() => undefined} readOnly height="fill" minHeight={320} />
							)}
							{view === 'form' && (
								<>
									<section className="dg-card">
										<h3>{a.inputSchema}</h3>
										<SchemaForm schema={tool.inputSchema} empty={a.noParameters} />
									</section>
									<section className="dg-card">
										<h3>{a.outputSchema}</h3>
										<SchemaForm schema={tool.outputSchema} empty={a.noOutputSchema} />
									</section>
								</>
							)}
						</>
					)}
					{tab === 'request' && (
						<>
							<div className="dg-tool-bar">
								<Toggle label={a.request} value={format} onChange={changeFormat} options={[{ value: 'yaml', label: 'YAML' }, { value: 'json', label: 'JSON' }]} />
								<span className="dg-spacer" />
								<label className="dg-example-pick">
									<Lightbulb size={14} aria-hidden="true" />
									<span>{a.example}</span>
									<select aria-label={a.example} value={example ?? ''} disabled={!examples.length} onChange={e => e.target.value !== '' && pickExample(Number(e.target.value))}>
										<option value="">{fill(a.examplesCount, { n: examples.length })}</option>
										{examples.map((x, i) => <option key={i} value={i}>{x.name}</option>)}
									</select>
								</label>
							</div>
							{example !== undefined && examples[example]?.description && <p className="dg-muted dg-example-about">{examples[example].description}</p>}
							{problems && problems.length > 0 && (
								<div className="dg-error" role="alert">
									<strong>{a.requestInvalid}</strong>
									<ul className="dg-problems">{problems.map((p, i) => <li key={i}><code>{p.path}</code> {p.message}</li>)}</ul>
								</div>
							)}
							<CodeEditor ariaLabel={a.request} language={format} theme={theme} value={request} onChange={v => { setRequest(v); setProblems(undefined) }} height="fill" minHeight={300} />
							<details className="dg-card">
								<summary>{a.inputSchema}</summary>
								<SchemaForm schema={tool.inputSchema} empty={a.noParameters} />
							</details>
						</>
					)}
					{tab === 'response' && (
						<>
							<div className="dg-tool-bar">
								<Toggle label={a.response} value={responseFormat} onChange={setResponseFormat} options={[{ value: 'yaml', label: 'YAML' }, { value: 'json', label: 'JSON' }]} />
								<span className="dg-spacer" />
								{response && <span className={response.error || response.isError ? 'dg-chip dg-chip-warn' : 'dg-chip'}>{response.error || response.isError ? a.failed : a.ok} · {Math.round(response.ms)} ms</span>}
							</div>
							{!response && <p className="dg-muted">{a.noResponse}</p>}
							{response?.error && <div className="dg-error" role="alert">{response.error}</div>}
							{response && !response.error && (
								<CodeEditor ariaLabel={a.response} language={responseFormat} theme={theme} value={textOf(response.value, responseFormat)} onChange={() => undefined} readOnly height="fill" minHeight={320} />
							)}
						</>
					)}
				</>
			)}
		</div>
	)
}

// ─── Endpoints ──────────────────────────────────────────────────────────────

export type EndpointKind = 'http' | 'httpSse' | 'webSocket' | 'mcpHttp' | 'mcpSse' | 'mcpWebSocket'
export const ENDPOINT_KINDS: EndpointKind[] = ['http', 'httpSse', 'webSocket', 'mcpHttp', 'mcpSse', 'mcpWebSocket']

/** The transport each endpoint is on */
const TRANSPORT: Record<EndpointKind, TransportInfo['name']> = { http: 'http', httpSse: 'http', webSocket: 'webSocket', mcpHttp: 'mcpHttp', mcpSse: 'mcpHttp', mcpWebSocket: 'mcpWebSocket' }

export interface EndpointInfo {
	kind: EndpointKind
	/** the base URL as the IDE's backend reaches it */
	url: string
	/** the path of a schema after the base */
	path: string
	protocol: string
	docs?: string
	legacySse?: boolean
	/** where the clients reach it: what the gateway says is its public URL, else the one of the backend */
	publicUrl: string
	/** what a browser opens to see it and try it; none in a gateway without that page */
	page?: string
}

/** The endpoints a gateway exposes (GET /transports), with their URLs on the host of the connection or the fixed ones */
export const endpointInfos = (management: string, transports: TransportInfo[] | undefined, fixed: AiConnection['fixed']): EndpointInfo[] => {
	if (!transports) return []
	const url = new URL(management)
	const secure = url.protocol === 'https:'
	const clean = (u?: string) => u?.trim().replace(/\/+$/, '') || undefined
	const at = (t: TransportInfo, scheme: string) => `${scheme}://${url.hostname}:${t.port}${t.basePath}`
	const of = (name: TransportInfo['name']) => transports.find(t => t.name === name)
	const out: EndpointInfo[] = []
	const open = (t: TransportInfo, base: string) => {
		const publicUrl = clean(t.publicUrl) ?? base
		return { publicUrl, page: t.page ? `${publicUrl.replace(/^ws/, 'http')}${t.page}` : undefined }
	}
	const http = of('http')
	if (http) {
		const base = clean(fixed.rest) ?? at(http, secure ? 'https' : 'http')
		const opened = open(http, base)
		out.push({ kind: 'http', url: base, ...opened, path: '/{schema}/…', protocol: 'HTTP/1.1, JSON', docs: http.docs ? `${base}${http.docs}` : undefined })
		if (http.ssePath) out.push({ kind: 'httpSse', url: base, ...opened, page: opened.page && `${opened.page}?tag=subscriptions`, path: http.ssePath, protocol: 'HTTP, text/event-stream', docs: http.docs ? `${base}${http.docs}` : undefined })
	}
	const ws = of('webSocket')
	if (ws) {
		const base = clean(fixed.webSocket) ?? at(ws, secure ? 'wss' : 'ws')
		out.push({ kind: 'webSocket', url: base, ...open(ws, base), path: ws.schemaPath ?? '/{schema}', protocol: 'WebSocket, JSON-RPC 2.0', docs: ws.docs ? `${base.replace(/^ws/, 'http')}${ws.docs}` : undefined })
	}
	const mcp = of('mcpHttp')
	if (mcp) {
		const base = clean(fixed.mcp) ?? at(mcp, secure ? 'https' : 'http')
		const opened = open(mcp, base)
		out.push({ kind: 'mcpHttp', url: base, ...opened, path: mcp.schemaPath ?? '/{schema}/mcp', protocol: 'MCP, Streamable HTTP', legacySse: mcp.legacySse })
		// the older HTTP+SSE of MCP, on the same port
		if (mcp.legacySse) out.push({ kind: 'mcpSse', url: base, ...opened, page: opened.page && `${opened.page}?transport=sse`, path: '/{schema}/sse', protocol: 'MCP 2024-11-05, HTTP+SSE' })
	}
	const mcpWs = of('mcpWebSocket')
	if (mcpWs) {
		const base = at(mcpWs, secure ? 'wss' : 'ws')
		out.push({ kind: 'mcpWebSocket', url: base, ...open(mcpWs, base), path: mcpWs.schemaPath ?? '/{schema}/mcp', protocol: 'MCP, WebSocket', docs: mcpWs.docs ? `${base.replace(/^ws/, 'http')}${mcpWs.docs}` : undefined })
	}
	return out
}

const nameOf = (a: AiTexts, kind: EndpointKind) => a[kind]
const aboutOf = (a: AiTexts, kind: EndpointKind) => a[`${kind}About` as const]

/** The schemas a credential may use: those where it has a data permission */
const usable = (permissions: Record<string, string[]> | undefined) => Object.entries(permissions ?? {}).filter(([, p]) => p.some(x => DATA.includes(x)))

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

/** The credential of the connection as a header (its value hidden) */
const credentialHeader = (credential: AiConnection['credential']): { name: string, value: string } | undefined => {
	switch (credential.kind) {
	case 'bearer': case 'oidc': return { name: 'Authorization', value: 'Bearer <token>' }
	case 'apikey': return { name: credential.header || 'x-api-key', value: '<key>' }
	case 'basic': return { name: 'Authorization', value: 'Basic <base64 user:password>' }
	default: return undefined
	}
}

const exampleOf = (e: EndpointInfo, schema: string, header?: { name: string, value: string }): { language: 'plaintext' | 'json', text: string } => {
	const prefix = schema ? `/${schema}` : ''
	const h = header ? ` -H '${header.name}: ${header.value}'` : ''
	switch (e.kind) {
	case 'http':
		return { language: 'plaintext', text: `curl -X POST '${e.publicUrl}${prefix}/execute'${h} \\\n  -H 'Content-Type: application/json' \\\n  -d '{"query": "Entities.map(p => p)", "options": {"maxRows": 10}}'` }
	case 'httpSse':
		return { language: 'plaintext', text: `curl -N '${e.publicUrl}${prefix}/subscribe?entity=Entities'${h} \\\n  -H 'Accept: text/event-stream'` }
	case 'webSocket':
		return { language: 'json', text: `// ${e.publicUrl}${prefix}\n// the credential: the header in the handshake, or in the subprotocol lambdaorm.headers.<base64url of {"${header?.name ?? 'Authorization'}": "…"}>\n{ "jsonrpc": "2.0", "id": 1, "method": "execute", "params": { "query": "Entities.map(p => p)" } }` }
	case 'mcpHttp':
		return { language: 'json', text: JSON.stringify({ mcpServers: { [schema || 'data-gateway']: { type: 'http', url: `${e.publicUrl}${prefix}/mcp`, ...(header ? { headers: { [header.name]: header.value } } : {}) } } }, null, 2) }
	case 'mcpSse':
		return { language: 'json', text: JSON.stringify({ mcpServers: { [schema || 'data-gateway']: { type: 'sse', url: `${e.publicUrl}${prefix}/sse`, ...(header ? { headers: { [header.name]: header.value } } : {}) } } }, null, 2) }
	case 'mcpWebSocket':
		return { language: 'json', text: JSON.stringify({ mcpServers: { [schema || 'data-gateway']: { type: 'websocket', url: `${e.publicUrl}${prefix}/mcp`, ...(header ? { headers: { [header.name]: header.value } } : {}) } } }, null, 2) }
	}
}

/** Opens in another tab of the browser what the endpoint shows at its root: Swagger, its methods or its MCP */
const OpenPage: React.FC<{ info: EndpointInfo, connection: AiConnection }> = ({ info, connection }) => {
	const a = useAi()
	const page = info.page
	if (!page) return null
	// the page asks for the credential of the connection: it is given once, to that window and only at the origin of the
	// endpoint, never in the URL. In the desktop app it opens in the browser of the system, which can't ask
	const open = (event: React.MouseEvent) => {
		if (event.ctrlKey || event.metaKey || event.shiftKey) return
		event.preventDefault()
		const { origin } = new URL(page)
		const answer = (e: MessageEvent) => {
			if (!opened || e.source !== opened || e.origin !== origin || e.data?.type !== 'lambdaorm-credential?') return
			window.removeEventListener('message', answer)
			opened.postMessage({ type: 'lambdaorm-credential', headers: connection.headers() }, origin)
		}
		window.addEventListener('message', answer)
		const opened = window.open(page, '_blank')
		window.setTimeout(() => window.removeEventListener('message', answer), 60000)
	}
	return <a className="dg-open-page" href={page} target="_blank" rel="noopener noreferrer" onClick={open} title={page} aria-label={`${a.openPage}: ${nameOf(a, info.kind)}`}><ExternalLink size={14} aria-hidden="true" />{a.openPage}</a>
}

/** The two ways to try an endpoint: in a tab of the IDE, with its connection, or in one of the browser */
const OpenEndpoint: React.FC<{ info: EndpointInfo, connection: AiConnection, onTry: () => void }> = ({ info, connection, onTry }) => {
	const a = useAi()
	return (
		<div className="dg-open-endpoint">
			<button type="button" className="dg-open-page" onClick={onTry} aria-label={`${a.openHere}: ${nameOf(a, info.kind)}`}><Play size={14} aria-hidden="true" />{a.openHere}</button>
			<OpenPage info={info} connection={connection} />
		</div>
	)
}

/** The endpoints of the connection, as cards; a click opens one */
export const EndpointsPage: React.FC<{ connection: AiConnection, onOpen: (kind: EndpointKind) => void, /** opens its console */ onTry: (kind: EndpointKind) => void }> = ({ connection, onOpen, onTry }) => {
	const a = useAi()
	const transports = useTransports(connection.management)
	const permissions = useSchemaPermissions(connection.client)
	const infos = endpointInfos(connection.management, transports, connection.fixed)
	const schemas = usable(permissions)
	return (
		<div className="dg-pane">
			<h2>{a.endpoints}</h2>
			<p className="dg-muted">{a.endpointsNote}</p>
			{(!transports || !permissions) && <p className="dg-muted">{a.loading}</p>}
			{transports && permissions && (!schemas.length || !infos.length) && <p className="dg-muted">{a.notAvailable}</p>}
			{schemas.length > 0 && (
				<div className="dg-cards">
					{infos.map(e => (
						<div key={e.kind} className="dg-endpoint">
							<button type="button" className="dg-card dg-card-button" onClick={() => onOpen(e.kind)}>
								<h3>{nameOf(a, e.kind)}</h3>
								<code className="dg-wrap">{e.publicUrl}{e.path}</code>
								<p className="dg-clamp">{aboutOf(a, e.kind)}</p>
							</button>
							<OpenEndpoint info={e} connection={connection} onTry={() => onTry(e.kind)} />
						</div>
					))}
				</div>
			)}
		</div>
	)
}

// AsyncAPI's own viewer (the standard of event-driven APIs, as OpenAPI is of REST), loaded only when it shows; without its
// parser, which the Content-Security-Policy stops: readyAsyncApi does what the viewer takes of it
const AsyncApiViewer = React.lazy(async (): Promise<{ default: React.ComponentType<{ schema: unknown, config?: unknown }> }> => {
	await import('@asyncapi/react-component/styles/default.min.css')
	return import('@asyncapi/react-component/lib/esm/without-parser')
})
const ASYNC_API_CONFIG = { show: { sidebar: true, errors: true } }

/** The AsyncAPI document of a transport (its WebSocket), in AsyncAPI's viewer */
const AsyncApiView: React.FC<{ url: string }> = ({ url }) => {
	const a = useAi()
	const [document, setDocument] = useState<unknown>()
	const [error, setError] = useState<string>()
	useEffect(() => {
		let alive = true
		setDocument(undefined)
		setError(undefined)
		getJson(url, '').then(d => { if (alive) setDocument(readyAsyncApi(d)) }).catch(e => { if (alive) setError(e?.message ?? String(e)) })
		return () => { alive = false }
	}, [url])
	const loading = <p className="dg-muted">{a.loading}</p>
	if (error) return <div className="dg-error" role="alert">{error}</div>
	if (!document) return loading
	return <React.Suspense fallback={loading}><div className="dg-asyncapi"><AsyncApiViewer schema={document} config={ASYNC_API_CONFIG} /></div></React.Suspense>
}

/** The definition of an endpoint: OpenAPI (Swagger) for HTTP and its SSE, AsyncAPI for the WebSockets */
const Definition: React.FC<{ connection: AiConnection, info: EndpointInfo }> = ({ connection, info }) => {
	const transports = useTransports(connection.management)
	const endpoints = endpointsOf(connection.management, transports, connection.fixed)
	if (info.kind === 'http') return <SwaggerTab endpoints={endpoints} headers={connection.headers} />
	if (info.kind === 'httpSse') return <SwaggerTab endpoints={endpoints} headers={connection.headers} tag="subscriptions" />
	return info.docs ? <AsyncApiView url={info.kind === 'webSocket' && endpoints.asyncapi ? endpoints.asyncapi : viaProxy(info.docs)} /> : null
}

/** How to connect to one endpoint: its URL, path, protocol, credential, documentation, schemas and an example */
export const EndpointPage: React.FC<{ connection: AiConnection, kind: EndpointKind, theme: 'light' | 'dark', /** opens its console */ onTry: () => void }> = ({ connection, kind, theme, onTry }) => {
	const a = useAi()
	const transports = useTransports(connection.management)
	const permissions = useSchemaPermissions(connection.client)
	const info = endpointInfos(connection.management, transports, connection.fixed).find(e => e.kind === kind)
	const schemas = usable(permissions)
	const [schema, setSchema] = useState<string>()
	useEffect(() => { if (schema === undefined && schemas[0]) setSchema(schemas[0][0]) }, [schemas.length])
	const header = credentialHeader(connection.credential)
	const [view, setView] = useKept<'connection' | 'definition'>(`data-gateway-ide.ai.endpoint.${kind}.view`, 'connection')
	if (!transports || !permissions) return <div className="dg-pane"><h2>{nameOf(a, kind)}</h2><p className="dg-muted">{a.loading}</p></div>
	if (!info || !schemas.length) return <div className="dg-pane"><h2>{nameOf(a, kind)}</h2><p className="dg-muted">{a.notAvailable}</p></div>
	const example = exampleOf(info, schema ?? '', header)
	// HTTP and its SSE: OpenAPI; the WebSockets: AsyncAPI, when the gateway publishes it
	const defined = info.kind !== 'mcpHttp' && info.kind !== 'mcpSse' && !!info.docs
	return (
		<div className="dg-pane">
			<div className="dg-card-head">
				<h2>{nameOf(a, kind)}</h2>
				<span className="dg-spacer" />
				<OpenEndpoint info={info} connection={connection} onTry={onTry} />
				{defined && <Toggle label={nameOf(a, kind)} value={view} onChange={setView} options={[
					{ value: 'connection', label: a.connection },
					{ value: 'definition', label: `${a.definition} (${info.kind === 'http' || info.kind === 'httpSse' ? 'OpenAPI' : 'AsyncAPI'})` }
				]} />}
			</div>
			<p className="dg-muted">{aboutOf(a, kind)}</p>
			{defined && view === 'definition' && <div className="dg-definition"><Definition connection={connection} info={info} /></div>}
			{(!defined || view === 'connection') && <>
			<section className="dg-card">
				<dl className="dg-facts">
					<dt>{a.url}</dt><dd><code className="dg-wrap">{info.publicUrl}</code>{info.publicUrl === info.url && <div className="dg-muted">{a.via}</div>}</dd>
					<dt>{a.path}</dt><dd><code>{info.path}</code></dd>
					<dt>{a.protocol}</dt><dd>{info.protocol}</dd>
					<dt>{a.credential}</dt><dd>{header ? <code>{header.name}: {header.value}</code> : '—'}</dd>
					{info.docs && <><dt>{a.docs}</dt><dd><code className="dg-wrap">{info.docs}</code></dd></>}
					{kind === 'mcpHttp' && <><dt>HTTP+SSE</dt><dd>{info.legacySse ? <code>GET {info.publicUrl}/{'{schema}'}/sse · POST {info.publicUrl}/{'{schema}'}/messages</code> : <span className="dg-muted">{a.legacySseOff}</span>}</dd></>}
					{kind === 'mcpHttp' && <><dt>{a.adminMcp}</dt><dd><code className="dg-wrap">{connection.management}/admin/mcp</code><div className="dg-muted">{a.adminMcpNote}</div></dd></>}
				</dl>
			</section>
			<section className="dg-card">
				<h3>{a.availableFor}</h3>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{a.schemas}</th><th>{a.url}</th><th>{a.permissions}</th></tr></thead>
					<tbody>
						{schemas.map(([path, p]) => (
							<tr key={path} className={path === schema ? 'dg-selected' : ''} onClick={() => setSchema(path)}>
								<td><code>{path || '/'}</code></td>
								<td><code className="dg-wrap">{info.publicUrl}{info.path.replace('/{schema}', path ? `/${path}` : '')}</code></td>
								<td>{p.filter(x => DATA.includes(x)).join(', ')}</td>
							</tr>
						))}
					</tbody>
				</table></div>
			</section>
			<section className="dg-card">
				<h3>{kind === 'mcpHttp' || kind === 'mcpSse' || kind === 'mcpWebSocket' ? a.clientConfig : a.example}</h3>
				<CodeEditor ariaLabel={a.example} language={example.language} theme={theme} value={example.text} onChange={() => undefined} readOnly height={180} />
			</section>
			</>}
		</div>
	)
}

// ─── AI › MCP › Connection ──────────────────────────────────────────────────

/** How a client connects to an MCP: each of its transports, with its URL and the configuration for it */
export const McpConnectionPage: React.FC<{ connection: AiConnection, source: ToolSource, theme: 'light' | 'dark' }> = ({ connection, source, theme }) => {
	const a = useAi()
	const transports = useTransports(connection.management)
	const schema = schemaOfSource(source)
	const header = credentialHeader(connection.credential)
	// how the MCP of the administration is reached: a gateway before 9.52.0 doesn't say it, and has only HTTP
	const [adminTransports, setAdminTransports] = useState<string[]>(['http'])
	useEffect(() => {
		if (schema !== undefined) return
		let alive = true
		connection.client.fetch(`${connection.client.base}/admin`).then(r => r.ok ? r.json() : undefined).then(
			about => { if (alive && Array.isArray(about?.mcp)) setAdminTransports(about.mcp) }, () => undefined)
		return () => { alive = false }
	}, [connection.client, schema])
	const facts = (url: string, protocol: string, credential: string) => (
		<dl className="dg-facts">
			<dt>{a.url}</dt><dd><code className="dg-wrap">{url}</code></dd>
			<dt>{a.protocol}</dt><dd>{protocol}</dd>
			<dt>{a.credential}</dt><dd><code>{credential}</code></dd>
		</dl>
	)
	const configuration = (name: string, text: string) => (
		<>
			<h4>{a.clientConfig}</h4>
			<CodeEditor ariaLabel={`${a.clientConfig}: ${name}`} language="json" theme={theme} value={text} onChange={() => undefined} readOnly height={190} />
		</>
	)
	const head = <McpHead title={a.connection} source={source} />
	if (schema === undefined) {
		const url = `${connection.management.replace(/\/+$/, '')}/admin`
		const headers = { 'X-Data-Gateway-Session': '<token>' }
		const all: { is: string, kind: EndpointKind, type: string, url: string, protocol: string }[] = [
			{ is: 'http', kind: 'mcpHttp', type: 'http', url: `${url}/mcp`, protocol: 'MCP, Streamable HTTP' },
			{ is: 'sse', kind: 'mcpSse', type: 'sse', url: `${url}/sse`, protocol: 'MCP 2024-11-05, HTTP+SSE' },
			{ is: 'webSocket', kind: 'mcpWebSocket', type: 'websocket', url: `${url.replace(/^http/, 'ws')}/mcp`, protocol: 'MCP, WebSocket' }
		]
		return (
			<div className="dg-pane">
				{head}
				<p className="dg-muted">{a.adminMcpNote}</p>
				<p className="dg-muted">{a.adminMcpSession}</p>
				{all.filter(x => adminTransports.includes(x.is)).map(x => (
					<section key={x.kind} className="dg-card">
						<h3>{nameOf(a, x.kind)}</h3>
						{facts(x.url, x.protocol, 'X-Data-Gateway-Session: <token>')}
						{configuration(nameOf(a, x.kind), JSON.stringify({ mcpServers: { 'data-gateway-admin': { type: x.type, url: x.url, headers } } }, null, 2))}
					</section>
				))}
			</div>
		)
	}
	const infos = endpointInfos(connection.management, transports, connection.fixed).filter(e => e.kind.startsWith('mcp'))
	return (
		<div className="dg-pane">
			{head}
			{!transports && <p className="dg-muted">{a.loading}</p>}
			{transports && !infos.length && <p className="dg-muted">{a.notAvailable}</p>}
			{infos.map(e => (
				<section key={e.kind} className="dg-card">
					<h3>{nameOf(a, e.kind)}</h3>
					<p className="dg-muted">{aboutOf(a, e.kind)}</p>
					{facts(`${e.publicUrl}${e.path.replace('/{schema}', schema ? `/${schema}` : '')}`, e.protocol, header ? `${header.name}: ${header.value}` : '—')}
					{configuration(nameOf(a, e.kind), exampleOf(e, schema, header).text)}
				</section>
			))}
		</div>
	)
}

// ─── AI › MCP › Resources ───────────────────────────────────────────────────

/** A resource as MCP lists it (resources/list), or a template of resources (resources/templates/list) */
export interface McpResource {
	uri: string
	name?: string
	title?: string
	description?: string
	mimeType?: string
	/** a template: its URI has {parameters} (lambdaorm://entities/{entity}) */
	template?: boolean
}

/** One message to an MCP: of the administration (management) or of a schema (its mcpHttp) */
const mcpRequest = async (connection: AiConnection, source: ToolSource, url: string, method: string, params: Record<string, unknown>): Promise<any> => {
	if (schemaOfSource(source) === undefined) {
		const response = await connection.client.fetch(`${connection.client.base}/admin/mcp`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
		})
		if (!response.ok) throw new Error(await failedOf(response))
		const answer = await response.json()
		if (answer?.error) throw new Error(answer.error.message ?? JSON.stringify(answer.error))
		return answer?.result ?? {}
	}
	const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
		import('@modelcontextprotocol/sdk/client/index.js'),
		import('@modelcontextprotocol/sdk/client/streamableHttp.js')
	])
	const c = new Client({ name: 'data-gateway-ide', version: __APP_VERSION__ }, { jsonSchemaValidator: await cspSafeValidator() })
	try {
		await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: connection.headers() } }))
		if (method === 'resources/list') return await c.listResources()
		if (method === 'resources/templates/list') return await c.listResourceTemplates()
		if (method === 'prompts/list') return await c.listPrompts()
		if (method === 'prompts/get') return await c.getPrompt(params as { name: string, arguments?: Record<string, string> })
		return await c.readResource(params as { uri: string })
	} finally {
		await c.close().catch(() => undefined)
	}
}

/** The URL of the MCP of a schema (empty for the administration, or when it can't be reached) */
const useMcpUrl = (connection: AiConnection, source: ToolSource): { url: string, transports: unknown } => {
	const transports = useTransports(connection.management)
	const endpoints = endpointsOf(connection.management, transports, connection.fixed)
	const schema = schemaOfSource(source)
	return { url: schema === undefined ? '' : endpoints.mcp ? `${endpoints.mcp}${schema ? `/${schema}` : ''}/mcp` : '', transports }
}

/** The resources and the templates of a source, read again when asked */
const useResources = (connection: AiConnection, source: ToolSource, refresh: number): { resources?: McpResource[], error?: string } => {
	const { url, transports } = useMcpUrl(connection, source)
	const schema = schemaOfSource(source)
	const [state, setState] = useState<{ resources?: McpResource[], error?: string }>({})
	useEffect(() => {
		let alive = true
		setState({})
		if (schema !== undefined && !url) {
			if (transports) setState({ error: 'unreachable' })
			return
		}
		Promise.all([
			mcpRequest(connection, source, url, 'resources/list', {}),
			mcpRequest(connection, source, url, 'resources/templates/list', {}).catch(() => ({ resourceTemplates: [] }))
		]).then(
			([list, templates]) => {
				if (!alive) return
				const plain: McpResource[] = (list?.resources ?? []).map((r: McpResource) => ({ ...r }))
				const shaped: McpResource[] = (templates?.resourceTemplates ?? []).map((r: any) => ({ uri: r.uriTemplate, name: r.name, title: r.title, description: r.description, mimeType: r.mimeType, template: true }))
				setState({ resources: [...plain, ...shaped].sort((a, b) => a.uri.localeCompare(b.uri)) })
			},
			e => { if (alive) setState({ error: e?.message === 'Failed to fetch' ? 'unreachable' : (e?.message ?? String(e)) }) })
		return () => { alive = false }
	}, [connection.client, source, url, refresh, transports])
	return state
}

/** The group of a resource, by its URI: lambdaorm://docs/queries/Select → docs/queries */
const groupOf = (r: McpResource): string => {
	const path = r.uri.replace(/^[a-z]+:\/\//, '').split('/')
	return path.length > 2 ? `${path[0]}/${path[1]}` : path[0]
}

const ResourceIcon: React.FC<{ resource: McpResource, size?: number }> = ({ resource, size = 16 }) => {
	const Icon = resource.template ? Braces : resource.mimeType === 'application/json' ? FileJson : FileText
	return <span className="dg-tool-kind dg-tool-kind-read" aria-hidden="true"><Icon size={size} /></span>
}

/** The resources of an MCP of the connection: filtered, as a grid or as cards; a click opens one */
export const McpResourcesPage: React.FC<{ connection: AiConnection, source: ToolSource, onOpen: (source: ToolSource, uri: string) => void }> = ({ connection, source, onOpen }) => {
	const a = useAi()
	const [refresh, setRefresh] = useState(0)
	const { resources, error } = useResources(connection, source, refresh)
	const [filter, setFilter] = useState('')
	const [view, setView] = useKept<'grid' | 'cards'>('data-gateway-ide.ai.resources.view', 'grid')
	const terms = filter.toLowerCase().split('+').map(x => x.trim()).filter(Boolean)
	const visible = useMemo(() => (resources ?? []).filter(x => {
		const text = `${x.uri} ${x.name ?? ''} ${x.title ?? ''} ${x.description ?? ''}`.toLowerCase()
		return terms.every(term => text.includes(term))
	}), [resources, filter])
	return (
		<div className="dg-pane">
			<McpHead title={a.resources} source={source} />
			<p className="dg-muted">{a.resourcesAbout}</p>
			<div className="dg-tool-bar">
				<PageFilter value={filter} onChange={setFilter} label={a.filter} />
				<PageView label={a.resources} value={view} onChange={setView} options={[
					{ value: 'grid', label: a.grid },
					{ value: 'cards', label: a.cards }
				]} />
				<PageTools tools={[{ label: a.reload, icon: RefreshCw, run: () => setRefresh(n => n + 1) }]} />
			</div>
			{error && <div className="dg-error" role="alert">{error === 'unreachable' ? a.notAvailable : error}</div>}
			{!resources && !error && <p className="dg-muted">{a.loading}</p>}
			{resources && <p className="dg-muted">{fill(a.resourceCount, { shown: visible.length, total: resources.length })}</p>}
			{resources && visible.length === 0 && <p className="dg-muted">{a.noResources}</p>}
			{resources && visible.length > 0 && (view === 'grid'
				? (
					<div className="dg-table-scroll"><table className="dg-table dg-clickable">
						<thead><tr><th>URI</th><th>{a.title}</th><th>{a.description}</th><th>{a.group}</th><th>{a.mimeType}</th></tr></thead>
						<tbody>
							{visible.map(x => (
								<tr key={x.uri} tabIndex={0} onClick={() => onOpen(source, x.uri)} onKeyDown={e => { if (e.key === 'Enter') onOpen(source, x.uri) }}>
									<td><code>{x.uri}</code>{x.template && <span className="dg-chip">{a.template}</span>}</td>
									<td>{x.title ?? x.name}</td>
									<td className="dg-muted">{x.description}</td>
									<td>{groupOf(x)}</td>
									<td><code>{x.mimeType}</code></td>
								</tr>
							))}
						</tbody>
					</table></div>
					)
				: (
					<div className="dg-tool-cards">
						{visible.map(x => (
							<button key={x.uri} type="button" className="dg-tool-card dg-tool-card-read" onClick={() => onOpen(source, x.uri)}>
								<div className="dg-tool-card-head">
									<ResourceIcon resource={x} />
									<div className="dg-tool-card-names">
										<strong>{x.title ?? x.name ?? x.uri}</strong>
										<code>{x.uri}</code>
									</div>
								</div>
								{x.description && <p className="dg-clamp dg-tool-card-about">{x.description}</p>}
								<div className="dg-card-foot">
									<span className="dg-param">{groupOf(x)}</span>
									{x.template && <span className="dg-chip">{a.template}</span>}
									<span className="dg-spacer" />
									{x.mimeType && <code className="dg-muted">{x.mimeType}</code>}
								</div>
							</button>
						))}
					</div>
					))}
		</div>
	)
}

/** A resource: what it is and its content (resources/read); a template asks for its parameters first */
export const McpResourcePage: React.FC<{ connection: AiConnection, source: ToolSource, uri: string, theme: 'light' | 'dark' }> = ({ connection, source, uri, theme }) => {
	const a = useAi()
	const [refresh, setRefresh] = useState(0)
	const { resources, error } = useResources(connection, source, refresh)
	const { url } = useMcpUrl(connection, source)
	const resource = resources?.find(x => x.uri === uri)
	const parameters = useMemo(() => [...uri.matchAll(/\{(\w+)\}/g)].map(m => m[1]), [uri])
	const [values, setValues] = useState<Record<string, string>>({})
	const [content, setContent] = useState<{ text?: string, mimeType?: string, error?: string, ms?: number, uri?: string }>()
	const [reading, setReading] = useState(false)
	const schema = schemaOfSource(source)
	const target = parameters.reduce((u, p) => u.replace(`{${p}}`, encodeURIComponent(values[p] ?? '')), uri)
	const read = async () => {
		if (reading || parameters.some(p => !values[p])) return
		setReading(true)
		const started = performance.now()
		try {
			const answer = await mcpRequest(connection, source, url, 'resources/read', { uri: target })
			const first = answer?.contents?.[0] ?? {}
			const text = typeof first.text === 'string' ? first.text : first.blob ? a.binary : JSON.stringify(first)
			setContent({ text, mimeType: first.mimeType, ms: performance.now() - started, uri: target })
		} catch (e: any) {
			setContent({ error: e?.message === 'Failed to fetch' ? a.notAvailable : (e?.message ?? String(e)), ms: performance.now() - started })
		} finally {
			setReading(false)
		}
	}
	// a resource without parameters is read when it is opened
	useEffect(() => { if (resource && !parameters.length && !content) read() }, [resource, url])
	const language = content?.mimeType === 'application/json' ? 'json' : content?.mimeType?.includes('markdown') ? 'markdown' : 'plaintext'
	const shownText = language === 'json' && content?.text ? (() => { try { return JSON.stringify(JSON.parse(content.text), null, 2) } catch { return content.text } })() : content?.text ?? ''
	return (
		<div className="dg-pane">
			<div className="dg-card-head dg-tool-head">
				{resource && <ResourceIcon resource={resource} size={20} />}
				<div className="dg-tool-head-names">
					<h2>{resource?.title ?? resource?.name ?? uri}</h2>
					<span><code>{uri}</code> <span className="dg-muted">· {schema === undefined ? a.adminMcp : fill(a.schemaMcp, { name: schema || '/' })}</span></span>
				</div>
				<PageTools tools={[
					{ label: a.reload, icon: RefreshCw, run: () => { setContent(undefined); setRefresh(n => n + 1) } },
					parameters.length > 0 && { label: reading ? a.reading : a.read, icon: Play, disabled: reading || parameters.some(p => !values[p]), run: () => { void read() } }
				]} />
			</div>
			{error && <div className="dg-error" role="alert">{error === 'unreachable' ? a.notAvailable : error}</div>}
			{!resources && !error && <p className="dg-muted">{a.loading}</p>}
			{resources && !resource && <p className="dg-muted">{fill(a.notFound, { name: uri })}</p>}
			{resource && (
				<>
					{resource.description && <p className="dg-tool-about">{resource.description}</p>}
					<div className="dg-chips">
						<span className="dg-param">{groupOf(resource)}</span>
						{resource.mimeType && <code className="dg-muted">{resource.mimeType}</code>}
						{resource.template && <span className="dg-chip">{a.template}</span>}
					</div>
					{parameters.length > 0 && (
						<section className="dg-card">
							<h3>{a.parameters}</h3>
							<p className="dg-muted">{a.templateAbout}</p>
							<div className="dg-tool-bar">
								{parameters.map(p => (
									<label key={p} className="dg-inline">{p}
										<input value={values[p] ?? ''} aria-label={p} onChange={e => setValues(v => ({ ...v, [p]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') read() }} />
									</label>
								))}
							</div>
						</section>
					)}
					{reading && <p className="dg-muted">{a.loading}</p>}
					{content?.error && <div className="dg-error" role="alert">{content.error}</div>}
					{content?.text !== undefined && (
						<>
							<p className="dg-muted">{fill(a.readIn, { uri: content.uri ?? uri, ms: Math.round(content.ms ?? 0), size: content.text.length.toLocaleString() })}</p>
							<CodeEditor ariaLabel={uri} language={language} theme={theme} value={shownText} onChange={() => undefined} readOnly height="fill" minHeight={320} />
						</>
					)}
				</>
			)}
		</div>
	)
}

// ─── AI › MCP › Prompts ─────────────────────────────────────────────────────

/** A prompt as MCP lists it (prompts/list): a message ready for an agent, with its arguments */
export interface McpPrompt {
	name: string
	title?: string
	description?: string
	arguments?: { name: string, description?: string, required?: boolean }[]
}

/** The prompts of a source, read again when asked */
const usePrompts = (connection: AiConnection, source: ToolSource, refresh: number): { prompts?: McpPrompt[], error?: string } => {
	const { url, transports } = useMcpUrl(connection, source)
	const schema = schemaOfSource(source)
	const [state, setState] = useState<{ prompts?: McpPrompt[], error?: string }>({})
	useEffect(() => {
		let alive = true
		setState({})
		if (schema !== undefined && !url) {
			if (transports) setState({ error: 'unreachable' })
			return
		}
		mcpRequest(connection, source, url, 'prompts/list', {}).then(
			answer => { if (alive) setState({ prompts: [...(answer?.prompts ?? [])].sort((a: McpPrompt, b: McpPrompt) => a.name.localeCompare(b.name)) }) },
			e => { if (alive) setState({ error: e?.message === 'Failed to fetch' ? 'unreachable' : (e?.message ?? String(e)) }) })
		return () => { alive = false }
	}, [connection.client, source, url, refresh, transports])
	return state
}

const PromptIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
	<span className="dg-tool-kind dg-tool-kind-read" aria-hidden="true"><MessageSquareText size={size} /></span>
)

/** The prompts of an MCP of the connection: filtered, as a grid or as cards; a click opens one */
export const McpPromptsPage: React.FC<{ connection: AiConnection, source: ToolSource, onOpen: (source: ToolSource, name: string) => void }> = ({ connection, source, onOpen }) => {
	const a = useAi()
	const [refresh, setRefresh] = useState(0)
	const { prompts, error } = usePrompts(connection, source, refresh)
	const [filter, setFilter] = useState('')
	const [view, setView] = useKept<'grid' | 'cards'>('data-gateway-ide.ai.prompts.view', 'grid')
	const terms = filter.toLowerCase().split('+').map(x => x.trim()).filter(Boolean)
	const visible = useMemo(() => (prompts ?? []).filter(x => {
		const text = `${x.name} ${x.title ?? ''} ${x.description ?? ''}`.toLowerCase()
		return terms.every(term => text.includes(term))
	}), [prompts, filter])
	const argumentsOf = (x: McpPrompt) => x.arguments ?? []
	return (
		<div className="dg-pane">
			<McpHead title={a.prompts} source={source} />
			<p className="dg-muted">{a.promptsAbout}</p>
			<div className="dg-tool-bar">
				<PageFilter value={filter} onChange={setFilter} label={a.filter} />
				<PageView label={a.prompts} value={view} onChange={setView} options={[
					{ value: 'grid', label: a.grid },
					{ value: 'cards', label: a.cards }
				]} />
				<PageTools tools={[{ label: a.reload, icon: RefreshCw, run: () => setRefresh(n => n + 1) }]} />
			</div>
			{error && <div className="dg-error" role="alert">{error === 'unreachable' ? a.notAvailable : error}</div>}
			{!prompts && !error && <p className="dg-muted">{a.loading}</p>}
			{prompts && <p className="dg-muted">{fill(a.promptCount, { shown: visible.length, total: prompts.length })}</p>}
			{prompts && visible.length === 0 && <p className="dg-muted">{a.noPrompts}</p>}
			{prompts && visible.length > 0 && (view === 'grid'
				? (
					<div className="dg-table-scroll"><table className="dg-table dg-clickable">
						<thead><tr><th>{a.name}</th><th>{a.title}</th><th>{a.description}</th><th>{a.parameters}</th></tr></thead>
						<tbody>
							{visible.map(x => (
								<tr key={x.name} tabIndex={0} onClick={() => onOpen(source, x.name)} onKeyDown={e => { if (e.key === 'Enter') onOpen(source, x.name) }}>
									<td><code>{x.name}</code></td>
									<td>{x.title}</td>
									<td className="dg-muted">{x.description}</td>
									<td>{argumentsOf(x).map(p => `${p.name}${p.required ? '*' : ''}`).join(', ')}</td>
								</tr>
							))}
						</tbody>
					</table></div>
					)
				: (
					<div className="dg-tool-cards">
						{visible.map(x => (
							<button key={x.name} type="button" className="dg-tool-card dg-tool-card-read" onClick={() => onOpen(source, x.name)}>
								<div className="dg-tool-card-head">
									<PromptIcon />
									<div className="dg-tool-card-names">
										<strong>{x.title ?? x.name}</strong>
										<code>{x.name}</code>
									</div>
								</div>
								{x.description && <p className="dg-clamp dg-tool-card-about">{x.description}</p>}
								<div className="dg-tool-card-params">
									{argumentsOf(x).length === 0
										? <span className="dg-muted">{a.noParameters}</span>
										: argumentsOf(x).map(p => <span key={p.name} className={`dg-param${p.required ? ' dg-param-required' : ''}`} title={p.description}>{p.name}{p.required ? '*' : ''}</span>)}
								</div>
							</button>
						))}
					</div>
					))}
		</div>
	)
}

/** A prompt: its arguments, and the messages it gives (prompts/get), as the agent gets them */
export const McpPromptPage: React.FC<{ connection: AiConnection, source: ToolSource, name: string, theme: 'light' | 'dark' }> = ({ connection, source, name, theme }) => {
	const a = useAi()
	const [refresh, setRefresh] = useState(0)
	const { prompts, error } = usePrompts(connection, source, refresh)
	const { url } = useMcpUrl(connection, source)
	const prompt = prompts?.find(x => x.name === name)
	const [values, setValues] = useState<Record<string, string>>({})
	const [result, setResult] = useState<{ messages?: { role: string, text: string }[], error?: string, ms?: number }>()
	const [getting, setGetting] = useState(false)
	const schema = schemaOfSource(source)
	const missing = (prompt?.arguments ?? []).some(p => p.required && !values[p.name])
	const get = async () => {
		if (getting || missing) return
		setGetting(true)
		const started = performance.now()
		try {
			const args = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== ''))
			const answer = await mcpRequest(connection, source, url, 'prompts/get', { name, arguments: args })
			const messages = (answer?.messages ?? []).map((m: any) => ({
				role: String(m.role ?? ''),
				text: m.content?.type === 'text' ? String(m.content.text ?? '') : m.content?.type === 'resource' ? String(m.content.resource?.text ?? m.content.resource?.uri ?? '') : JSON.stringify(m.content, null, 2)
			}))
			setResult({ messages, ms: performance.now() - started })
		} catch (e: any) {
			setResult({ error: e?.message === 'Failed to fetch' ? a.notAvailable : (e?.message ?? String(e)), ms: performance.now() - started })
		} finally {
			setGetting(false)
		}
	}
	return (
		<div className="dg-pane">
			<div className="dg-card-head dg-tool-head">
				{prompt && <PromptIcon size={20} />}
				<div className="dg-tool-head-names">
					<h2>{prompt?.title ?? name}</h2>
					<span><code>{name}</code> <span className="dg-muted">· {schema === undefined ? a.adminMcp : fill(a.schemaMcp, { name: schema || '/' })}</span></span>
				</div>
				<PageTools tools={[
					{ label: a.reload, icon: RefreshCw, run: () => { setResult(undefined); setRefresh(n => n + 1) } },
					{ label: getting ? a.reading : a.getPrompt, icon: Play, disabled: !prompt || getting || missing, run: () => { void get() } }
				]} />
			</div>
			{error && <div className="dg-error" role="alert">{error === 'unreachable' ? a.notAvailable : error}</div>}
			{!prompts && !error && <p className="dg-muted">{a.loading}</p>}
			{prompts && !prompt && <p className="dg-muted">{fill(a.notFound, { name })}</p>}
			{prompt && (
				<>
					{prompt.description && <p className="dg-tool-about">{prompt.description}</p>}
					<section className="dg-card">
						<h3>{a.parameters}</h3>
						{(prompt.arguments ?? []).length === 0
							? <p className="dg-muted">{a.noParameters}</p>
							: (
								<div className="dg-table-scroll"><table className="dg-table">
									<thead><tr><th>{a.name}</th><th>{a.values}</th><th>{a.description}</th></tr></thead>
									<tbody>
										{(prompt.arguments ?? []).map(p => (
											<tr key={p.name}>
												<td><code>{p.name}</code>{p.required && <span className="dg-chip">{a.required}</span>}</td>
												<td><textarea rows={2} className="dg-grow" aria-label={p.name} value={values[p.name] ?? ''} onChange={e => setValues(v => ({ ...v, [p.name]: e.target.value }))} /></td>
												<td className="dg-muted">{p.description}</td>
											</tr>
										))}
									</tbody>
								</table></div>
								)}
						<p className="dg-muted">{a.promptHow}</p>
					</section>
					{result?.error && <div className="dg-error" role="alert">{result.error}</div>}
					{result?.messages && (
						<>
							<p className="dg-muted">{fill(a.promptMessages, { n: result.messages.length, ms: Math.round(result.ms ?? 0), size: result.messages.reduce((n, m) => n + m.text.length, 0).toLocaleString() })}</p>
							{result.messages.map((m, i) => (
								<section key={i} className="dg-card">
									<h3><span className="dg-chip">{m.role}</span></h3>
									<CodeEditor ariaLabel={`${name} ${m.role}`} language="markdown" theme={theme} value={m.text} onChange={() => undefined} readOnly height={result.messages!.length === 1 ? 'fill' : 560} minHeight={320} />
								</section>
							))}
						</>
					)}
				</>
			)}
		</div>
	)
}
