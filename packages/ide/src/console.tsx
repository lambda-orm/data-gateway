import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Eraser, ListX, Play, RefreshCw } from 'lucide-react'
import { CodeEditor } from '@lambdaorm/ui'
import { EndpointInfo, endpointInfos, useAi, useKept } from './ai'
import { AiConnection, EndpointKind } from './aiCore'
import { endpointsOf, SwaggerTab, useSchemas, useTransports } from './tools'
import { PageFilter, PageTools, PageView } from './pageBar'
import { getJson, usePrefs } from './shared'
import { viaProxy } from './proxy'
import { Notification, openWire, RpcError, Wire, WireKind } from './wire'

/**
 * An endpoint in a tab of the IDE: what the gateway shows at its root in a browser (Swagger, the methods of the
 * WebSocket, what an agent finds in the MCP), with the connection and the credential of the IDE.
 */

const pretty = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? ''
// a very large answer (a whole stage) would freeze the editor: only its beginning is shown
const MAX_SHOWN = 200000
const cut = (text: string) => text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}\n… +${(text.length - MAX_SHOWN).toLocaleString()}` : text

type Call = Wire['call']
interface Row { name: string, type?: string, required?: boolean, description?: string }
interface Item {
	name: string
	title?: string
	description?: string
	kind: 'read' | 'write' | 'danger'
	badge?: string
	rows: Row[]
	examples: { name: string, request: unknown }[]
	run: (params: any, event: (n: Notification) => void) => Promise<{ value: unknown, failed?: boolean }>
}
interface Group { name?: string, items: Item[] }

/** One item: what it is and, open, its parameters, its request and what it answers; it is run from the bar over the tabs */
const ItemView: React.FC<{ item: Item, open: boolean, onToggle: (open: boolean) => void, cards: boolean, disabled: boolean, theme: 'light' | 'dark' }> = ({ item, open, onToggle, cards, disabled, theme }) => {
	const a = useAi()
	const [text, setText] = useState<string>()
	const [state, setState] = useState<{ busy?: boolean, failed?: boolean, ms?: number, problem?: string }>()
	const [output, setOutput] = useState<string>()
	// until it is edited, the example (its names are those of the schema once it is connected)
	const request = text ?? pretty(item.examples[0]?.request ?? {})
	const run = async () => {
		if (disabled || state?.busy) return
		let params: unknown
		try { params = request.trim() ? JSON.parse(request) : {} } catch (e: any) { return setState({ failed: true, problem: `${a.invalidRequest}: ${e.message}` }) }
		setState({ busy: true })
		const started = performance.now()
		const parts: string[] = []
		let more = 0
		const shown = (last?: string) => cut([...parts, ...(more ? [`… +${more}`] : []), ...(last === undefined ? [] : [last])].join('\n'))
		let failed = false
		try {
			const answer = await item.run(params, n => { if (parts.length < 50) { parts.push(pretty(n)); setOutput(shown()) } else more++ })
			failed = !!answer.failed
			setOutput(shown(pretty(answer.value ?? null)))
		} catch (e: any) {
			failed = true
			setOutput(e instanceof RpcError ? pretty(e.detail) : e?.message ?? String(e))
		}
		setState({ failed, ms: Math.round(performance.now() - started) })
	}
	return (
		<details className={`dg-item dg-item-${item.kind}`} open={open}>
			<summary onClick={e => { e.preventDefault(); onToggle(!open) }}>
				<code>{item.name}</code>
				<span className="dg-item-about">{item.title ?? item.description}</span>
				{item.badge && <span className="dg-chip">{item.badge}</span>}
				{cards && !open && (
					<div className="dg-item-more">
						{item.title && item.description && <p className="dg-muted">{item.description}</p>}
						{item.rows.slice(0, 6).map(r => <span key={r.name} className="dg-chip" title={r.required ? a.required : undefined}>{r.name}{r.required && ' *'}</span>)}
						{item.rows.length > 6 && <span className="dg-muted"> +{item.rows.length - 6}</span>}
					</div>
				)}
			</summary>
			{open && (
				<div className="dg-item-body">
					<PageTools tools={[
						{ label: a.clear, icon: Eraser, disabled: state?.busy || (text === undefined && !state), run: () => { setText(undefined); setState(undefined); setOutput(undefined) } },
						{ label: state?.busy ? a.executing : a.execute, icon: Play, disabled: disabled || state?.busy, run: () => { void run() } }
					]} />
					{item.description && <p>{item.description}</p>}
					<h4>{a.parameters}</h4>
					{item.rows.length
						? (
							<div className="dg-table-scroll"><table className="dg-table">
								<thead><tr><th>{a.name}</th><th>{a.type}</th><th>{a.description}</th></tr></thead>
								<tbody>{item.rows.map(r => <tr key={r.name}><td><code>{r.name}</code>{r.required && <span title={a.required}> *</span>}</td><td><code>{r.type}</code></td><td>{r.description}</td></tr>)}</tbody>
							</table></div>
							)
						: <p className="dg-muted">{a.noParameters}</p>}
					<div className="dg-tool-bar">
						<h4>{a.request}</h4>
						{item.examples.length > 1 && <select aria-label={a.example} onChange={e => setText(pretty(item.examples[Number(e.target.value)].request))}>{item.examples.map((x, i) => <option key={i} value={i}>{x.name}</option>)}</select>}
					</div>
					<CodeEditor ariaLabel={`${a.request} ${item.name}`} language="json" theme={theme} value={request} onChange={setText} height={150} onRun={run} />
					{state && <p role="status" className={state.busy ? 'dg-muted' : state.failed ? 'dg-item-failed' : 'dg-item-ok'}>{state.busy ? a.executing : state.problem ?? `${state.failed ? a.failed : a.ok} · ${state.ms} ms`}</p>}
					{output !== undefined && <CodeEditor ariaLabel={`${a.response} ${item.name}`} language="json" theme={theme} value={output} onChange={() => undefined} readOnly height={300} />}
				</div>
			)}
		</details>
	)
}

// ─── the WebSocket: its methods ─────────────────────────────────────────────

interface Method { method: string, description?: string, params?: Row[], example?: unknown, writes?: boolean, root?: boolean | 'only' }
interface Section { section?: string, methods: Method[] }
// what the examples name, with what the schema has once it is connected
const NAMES: Record<string, string> = { Entity: 'Entity', Source: 'default', Mapping: 'default' }

/** The methods an AsyncAPI document tells; of a gateway without x-methods, only their names */
const sectionsOf = (document: any): Section[] => {
	if (Array.isArray(document?.['x-methods'])) return document['x-methods']
	const names = new Set<string>()
	const walk = (v: any) => {
		if (!v || typeof v !== 'object') return
		if (typeof v.method === 'string') names.add(v.method)
		const method = v.properties?.method
		for (const m of [method?.const, ...(method?.enum ?? []), ...(method?.examples ?? [])]) if (typeof m === 'string') names.add(m)
		Object.values(v).forEach(walk)
	}
	walk(document)
	return [{ methods: [...names].sort().map(method => ({ method })) }]
}
const methodItems = (sections: Section[], root: boolean, names: Record<string, string>, changes: string, call: Call): Group[] => sections.map(s => ({
	name: s.section,
	items: s.methods.filter(m => root ? m.root : m.root !== 'only').map((m): Item => ({
		name: m.method,
		description: m.description,
		kind: m.writes ? 'write' : 'read',
		badge: m.writes ? changes : undefined,
		rows: m.params ?? [],
		examples: [{ name: '', request: JSON.parse(JSON.stringify(m.example ?? {}).replace(/\b(Entity|Source|Mapping)\b/g, n => names[n])) }],
		run: async (params, event) => ({ value: await call(m.method, params, event) })
	}))
})).filter(g => g.items.length)

// ─── the MCP: its tools, resources and prompts ──────────────────────────────

const typeOf = (s: any): string => {
	const type = Array.isArray(s?.type) ? s.type.join(' | ') : s?.type ?? (s?.enum ? 'enum' : '')
	return type === 'array' && s.items ? `${typeOf(s.items)}[]` : type
}
const emptyOf = (s: any) => s?.default ?? s?.enum?.[0] ?? ({ object: {}, array: [], number: 0, integer: 0, boolean: false } as Record<string, unknown>)[Array.isArray(s?.type) ? s.type[0] : s?.type] ?? ''
const parsed = (text: string) => { try { return JSON.parse(text) } catch { return text } }
const contentOf = (result: any) => {
	if (result?.structuredContent !== undefined) return result.structuredContent
	const parts = (result?.content ?? []).map((c: any) => c.type === 'text' ? parsed(c.text) : c)
	return parts.length === 1 ? parts[0] : parts
}
const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name)

const toolItems = (tools: any[], labels: Record<Item['kind'], string>, call: Call): Item[] => [...tools].sort(byName).map(t => {
	const hints = t.annotations ?? {}
	const kind = hints.readOnlyHint ? 'read' : hints.destructiveHint ? 'danger' : 'write'
	const schema = t.inputSchema
	const named: any[] = schema?.['x-examples'] ?? (schema?.examples ?? []).map((request: unknown) => ({ request }))
	return {
		name: t.name,
		title: t.title ?? hints.title,
		description: t.description,
		kind,
		badge: labels[kind],
		rows: Object.entries<any>(schema?.properties ?? {}).map(([name, p]) => ({ name, type: typeOf(p), required: schema.required?.includes(name), description: `${p.description ?? ''}${p.enum ? ` (${p.enum.join(', ')})` : ''}` })),
		examples: named.length
			? named.map((x, i) => ({ name: x.name || `${i + 1}`, request: x.request ?? {} }))
			: [{ name: '', request: Object.fromEntries((schema?.required ?? []).map((name: string) => [name, emptyOf(schema.properties?.[name])])) }],
		run: async args => { const r = await call('tools/call', { name: t.name, arguments: args }); return { value: contentOf(r), failed: r?.isError } }
	}
})
const resourceItems = (resources: any[], template: string, call: Call): Item[] => [...resources].sort((x, y) => x.uri.localeCompare(y.uri)).map(r => {
	const names = [...r.uri.matchAll(/\{(\w+)\}/g)].map((m: RegExpMatchArray) => m[1])
	return {
		name: r.uri,
		title: r.title ?? r.name,
		description: r.description,
		kind: 'read',
		badge: names.length ? template : r.mimeType,
		rows: names.map(name => ({ name, type: 'string', required: true })),
		examples: [{ name: '', request: Object.fromEntries(names.map(n => [n, ''])) }],
		run: async values => {
			const uri = names.reduce((u, n) => u.replace(`{${n}}`, () => encodeURIComponent(values[n] ?? '')), r.uri as string)
			const contents: any[] = (await call('resources/read', { uri }))?.contents ?? []
			return { value: contents.map(c => c.text === undefined ? pretty(c) : pretty(c.mimeType === 'application/json' ? parsed(c.text) : c.text)).join('\n') }
		}
	}
})
const promptItems = (prompts: any[], call: Call): Item[] => [...prompts].sort(byName).map(p => ({
	name: p.name,
	title: p.title,
	description: p.description,
	kind: 'read',
	rows: (p.arguments ?? []).map((x: Row) => ({ ...x, type: 'string' })),
	examples: [{ name: '', request: Object.fromEntries((p.arguments ?? []).map((x: Row) => [x.name, ''])) }],
	run: async values => {
		const args = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))
		const messages: any[] = (await call('prompts/get', { name: p.name, arguments: args }))?.messages ?? []
		return { value: messages.map(m => `[${m.role}]\n${m.content?.text ?? pretty(m.content)}`).join('\n\n') }
	}
}))

// ─── the console ────────────────────────────────────────────────────────────

const WIRE: Partial<Record<EndpointKind, WireKind>> = { webSocket: 'webSocket', mcpHttp: 'http', mcpSse: 'sse', mcpWebSocket: 'webSocket' }
const NO_SCHEMA = '\n'
type Tab = 'tools' | 'resources' | 'prompts'
interface Offer { tools: any[], resources: any[], prompts: any[] }

const RpcConsole: React.FC<{ connection: AiConnection, info: EndpointInfo, theme: 'light' | 'dark' }> = ({ connection, info, theme }) => {
	const a = useAi()
	const { t } = usePrefs()
	const mcp = info.kind !== 'webSocket'
	const schemas = useSchemas(viaProxy(connection.management))
	const [picked, setPicked] = useState<string>()
	const schema = picked ?? schemas[0]?.path
	const root = schema === NO_SCHEMA
	const path = `${schema && !root ? `/${schema}` : ''}${mcp ? info.kind === 'mcpSse' ? '/sse' : '/mcp' : ''}`
	const wire = useRef<Wire>()
	const [attempt, setAttempt] = useState(0)
	const [state, setState] = useState<{ is: 'closed' | 'connecting' | 'open', error?: string }>({ is: 'closed' })
	const [sections, setSections] = useState<Section[]>([])
	const [names, setNames] = useState(NAMES)
	const [offer, setOffer] = useState<Offer>()
	const [events, setEvents] = useState<{ at: string, text: string }[]>([])
	const [tab, setTab] = useState<Tab>('tools')
	const [view, setView] = useKept<'list' | 'cards'>('data-gateway-ide.ai.console.view', 'list')
	const [filter, setFilter] = useState('')
	// one at a time: it is what Execute, in the bar, runs
	const [opened, setOpened] = useState<string>()

	useEffect(() => {
		if (mcp || !info.docs) return
		getJson(viaProxy(info.docs), '').then(d => setSections(sectionsOf(d)), () => setSections([]))
	}, [info.docs])

	// it connects by itself: the connection of the IDE already has the credential
	useEffect(() => {
		if (schema === undefined) return
		let alive = true
		let mine: Wire | undefined
		setState({ is: 'connecting' }); setOffer(undefined); setNames(NAMES); setEvents([])
		const start = async () => {
			mine = await openWire(WIRE[info.kind]!, `${viaProxy(info.url)}${path}`, {
				headers: connection.headers,
				refused: t.unreachable,
				closed: t.closed,
				onEvent: m => { if (alive) setEvents(all => [{ at: new Date().toLocaleTimeString(), text: cut(pretty(m)) }, ...all.slice(0, 99)]) },
				onClose: error => { if (alive) setState({ is: 'closed', error }) }
			})
			if (!alive) return mine.close()
			wire.current = mine
			const { call } = mine
			if (mcp) {
				await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'data-gateway-ide', version: __APP_VERSION__ } })
				const [tools, resources, templates, prompts] = await Promise.all([
					call('tools/list', {}), call('resources/list', {}), call('resources/templates/list', {}).catch(() => undefined), call('prompts/list', {})
				])
				if (alive) setOffer({ tools: tools?.tools ?? [], resources: [...(resources?.resources ?? []), ...(templates?.resourceTemplates ?? []).map((x: any) => ({ ...x, uri: x.uriTemplate }))], prompts: prompts?.prompts ?? [] })
			} else if (!root) {
				// who can't read the schema keeps the names to replace
				const [entities, sources]: any[][] = await Promise.all(['schema.entities', 'schema.sources'].map(m => call(m, {}).catch(() => [])))
				if (alive) setNames({ Entity: entities.find(e => !e.abstract)?.name ?? NAMES.Entity, Source: sources[0]?.name ?? NAMES.Source, Mapping: sources[0]?.mapping ?? NAMES.Mapping })
			}
			if (alive) setState({ is: 'open' })
		}
		start().catch(e => { mine?.close(); if (alive) setState({ is: 'closed', error: e?.message === 'Failed to fetch' ? t.unreachable : e?.message ?? String(e) }) })
		return () => { alive = false; wire.current = undefined; mine?.close() }
	}, [schema, info.url, attempt])

	const call: Call = (...args) => wire.current ? wire.current.call(...args) : Promise.reject(new Error(t.closed))
	const groups = useMemo((): Group[] => {
		if (!mcp) return methodItems(sections, root, names, a.changesData, call)
		if (!offer) return []
		if (tab === 'tools') return [{ items: toolItems(offer.tools, { read: a.readOnly, write: a.changesData, danger: a.destructive }, call) }]
		return [{ items: tab === 'resources' ? resourceItems(offer.resources, a.template, call) : promptItems(offer.prompts, call) }]
	}, [sections, root, names, offer, tab, a])
	const terms = filter.toLowerCase().split(/\s+/).filter(Boolean)
	const matches = (i: Item) => { const text = `${i.name} ${i.title ?? ''} ${i.description ?? ''}`.toLowerCase(); return terms.every(x => text.includes(x)) }
	const cards = mcp && view === 'cards'
	const open = state.is === 'open'
	return (
		<div className="dg-pane dg-console">
			<div className="dg-tool-bar">
				<label className="dg-inline">{t.schema}
					<select aria-label={t.schema} value={schema ?? ''} onChange={e => setPicked(e.target.value)}>
						{schemas.map(s => <option key={s.path} value={s.path}>{s.path || '/'}</option>)}
						{!mcp && !schemas.some(s => !s.path) && <option value={NO_SCHEMA}>/</option>}
					</select>
				</label>
				<code className="dg-muted dg-wrap">{info.publicUrl}{path}</code>
				<span className="dg-spacer" />
				<span className={`dg-status dg-${open ? 'ready' : state.is === 'connecting' ? 'pending' : 'error'}`}>{open ? t.connected : state.is === 'connecting' ? t.checking : t.closed}</span>
				<PageFilter value={filter} onChange={setFilter} label={a.filter} />
				{mcp && <PageView label={a[info.kind]} value={view} onChange={setView} options={[{ value: 'list', label: a.list }, { value: 'cards', label: a.cards }]} />}
				<PageTools tools={[{ label: t.reconnect, icon: RefreshCw, disabled: state.is === 'connecting' || schema === undefined, run: () => setAttempt(n => n + 1) }]} />
			</div>
			{state.error && <div className="dg-error" role="alert">{state.error}</div>}
			{mcp && (
				<div className="dg-tool-tabs" role="tablist">
					{(['tools', 'resources', 'prompts'] as const).map(k => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'dg-active' : ''} onClick={() => setTab(k)}>{a[k]}{offer && ` (${offer[k].length})`}</button>)}
				</div>
			)}
			{groups.map(g => ({ ...g, items: g.items.filter(matches) })).filter(g => g.items.length).map(g => (
				<section key={g.name ?? tab} className={cards ? 'dg-item-cards' : ''}>
					{g.name && <h3>{g.name}</h3>}
					{g.items.map(i => <ItemView key={`${schema}:${tab}:${i.name}`} item={i} open={opened === `${tab}:${i.name}`} onToggle={on => setOpened(on ? `${tab}:${i.name}` : undefined)} cards={cards} disabled={!open} theme={theme} />)}
				</section>
			))}
			{!mcp && events.length > 0 && (
				<section className="dg-console-events" aria-label={t.messages}>
					<PageTools tools={[{ label: `${a.clear}: ${t.messages}`, icon: ListX, run: () => setEvents([]) }]} />
					<h3>{t.messages}</h3>
					<ol className="dg-log">{events.map((m, i) => <li key={events.length - i}><span className="dg-muted">{m.at}</span><pre>{m.text}</pre></li>)}</ol>
				</section>
			)}
		</div>
	)
}

/** An endpoint, tried in a tab of the IDE */
export const EndpointConsole: React.FC<{ connection: AiConnection, kind: EndpointKind, theme: 'light' | 'dark' }> = ({ connection, kind, theme }) => {
	const a = useAi()
	const transports = useTransports(connection.management)
	const info = endpointInfos(connection.management, transports, connection.fixed).find(e => e.kind === kind)
	if (!transports) return <div className="dg-pane"><p className="dg-muted">{a.loading}</p></div>
	if (!info) return <div className="dg-pane"><p className="dg-muted">{a.notAvailable}</p></div>
	if (kind === 'http' || kind === 'httpSse') return <SwaggerTab endpoints={endpointsOf(connection.management, transports, connection.fixed)} headers={connection.headers} tag={kind === 'httpSse' ? 'subscriptions' : undefined} />
	return <RpcConsole connection={connection} info={info} theme={theme} />
}
