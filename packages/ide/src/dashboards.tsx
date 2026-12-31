import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Cable, Database, Layers, LayoutDashboard, RefreshCw, Server, X } from 'lucide-react'
import { BarMenu, MapDiagram, MapNode, MapStatus } from '@lambdaorm/ui'
import { DashboardsTexts, dashboardsTextsOf } from './dashboardsTexts'
import type { ManagementClient } from './management'
import { ConnectionInfo, durationOf, idOf, KINDS, overviewOf, Ref, SchemaInfo } from './overview'
import { settingsTextsOf } from './settingsTexts'
import { usePrefs, Who } from './shared'

/** A connection as the dashboards see it */
export interface DashboardConnection {
	id: string
	name: string
	url: string
	client?: ManagementClient
	who?: Who
	problem?: string
	settings: boolean
	onOpen: () => void
	onSettings: () => void
}
export interface DashboardProps { connections: DashboardConnection[], theme: 'light' | 'dark' }

/** 1 stage, 3 stages: λORM names, in English in every language */
const count = (n: number, name: string) => `${n} ${name}${n === 1 ? '' : 's'}`
const countsOf = (s: SchemaInfo) => `${count(s.stages.length, 'stage')} · ${count(s.sources.length, 'source')}`

/** The dashboards of the IDE: each one, a tab. A new one goes here */
export const DASHBOARDS: { key: string, title: (x: DashboardsTexts) => string, icon: React.ReactNode, Page: React.FC<DashboardProps> }[] = [
	{ key: 'overview', title: x => x.overview, icon: <LayoutDashboard size={14} aria-hidden="true" />, Page: props => <OverviewPage {...props} /> }
]
export const dashboardKey = (key: string) => `dashboard:${key}`

/** The button of the bar: the dashboards there are */
export const DashboardsMenu: React.FC<{ onOpen: (key: string) => void }> = ({ onOpen }) => {
	const { locale } = usePrefs()
	const x = dashboardsTextsOf(locale)
	return (
		<BarMenu label={x.dashboards} icon={<LayoutDashboard size={18} aria-hidden="true" />} empty={false}>{close =>
			DASHBOARDS.map(d => <button key={d.key} type="button" role="menuitem" onClick={() => { close(); onOpen(dashboardKey(d.key)) }}>{d.icon} {d.title(x)}</button>)}
		</BarMenu>
	)
}

const read = async (client: ManagementClient, path: string, body?: unknown): Promise<any> => {
	const response = await client.fetch(`${client.base}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
	const answer = await response.json().catch(() => undefined)
	if (!response.ok) throw new Error(answer?.message ?? `HTTP ${response.status}`)
	return answer
}
const list = (value: unknown): any[] => Array.isArray(value) ? value : []
const message = (e: any): string => e?.message ?? String(e)
/** the route of a schema in a path: it may have several segments (killbill/v1) */
const route = (schema: string) => schema ? `/${schema.split('/').map(encodeURIComponent).join('/')}` : ''
/** the same in the administration, one segment */
const admin = (schema: string) => `/admin/workspaces/${schema ? encodeURIComponent(schema) : '~'}`

/** The schemas of a gateway with their stages and sources; one that fails doesn't hide the others */
const readConnection = async (client: ManagementClient): Promise<ConnectionInfo> => {
	const [schemas, health, version] = await Promise.all([read(client, '/schemas'), read(client, '/health').catch(() => undefined), read(client, '/version').catch(() => undefined)])
	return {
		version: version?.version,
		uptime: health?.uptime,
		schemas: await Promise.all(list(schemas).map(async (s): Promise<SchemaInfo> => {
			const info: SchemaInfo = { ...s, stages: [], sources: [] }
			if (s.status !== 'ready') return info
			try {
				const [stages, sources, who] = await Promise.all([read(client, `${route(s.path)}/stages`), read(client, `${route(s.path)}/sources`).catch(() => []), read(client, `${route(s.path)}/whoami`).catch(() => undefined)])
				return { ...info, stages: list(stages).map(x => ({ name: x.name, sources: list(x.sources) })), sources: list(sources), defaultStage: who?.stage, view: who?.view, roles: who?.roles, permissions: list(who?.permissions) }
			} catch (e) {
				return { ...info, problem: message(e) }
			}
		}))
	}
}

/** What each connection has, read when it comes in and again when its gateway says that something changed */
const useOverview = (connections: DashboardConnection[]) => {
	const [infos, setInfos] = useState<Record<string, ConnectionInfo | undefined>>({})
	const [reading, setReading] = useState(0)
	const alive = useRef(true)
	const last = useRef<Record<string, number>>({})
	const load = useCallback(async (id: string, client: ManagementClient) => {
		const turn = last.current[id] = (last.current[id] ?? 0) + 1
		setReading(n => n + 1)
		const info = await readConnection(client).catch((e): ConnectionInfo => ({ schemas: [], problem: message(e) }))
		if (!alive.current) return
		setReading(n => n - 1)
		// the answer of an earlier reading, after that of a later one
		if (last.current[id] === turn) setInfos(all => ({ ...all, [id]: info }))
	}, [])
	useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
	const now = useRef(connections)
	now.current = connections
	const signedIn = connections.filter(c => c.client && c.who).map(c => `${c.id}|${c.url}|${c.who!.name}`).join(',')
	useEffect(() => {
		const stops = now.current.map(c => {
			const client = c.client
			if (!client || !c.who) return undefined
			load(c.id, client).catch(() => undefined)
			// what comes together, once
			let timer: ReturnType<typeof setTimeout> | undefined
			const stop = client.changes(() => { clearTimeout(timer); timer = setTimeout(() => { load(c.id, client).catch(() => undefined) }, 1000) })
			return () => { clearTimeout(timer); stop() }
		})
		// one that is no longer in: nothing of it is told
		const inside = new Set(now.current.filter(c => c.client && c.who).map(c => c.id))
		setInfos(all => Object.fromEntries(Object.entries(all).filter(([id]) => inside.has(id))))
		return () => { for (const stop of stops) stop?.() }
	}, [signedIn, load])
	const refresh = () => { for (const c of now.current) if (c.client && c.who) load(c.id, c.client).catch(() => undefined) }
	return { infos, reading: reading > 0, refresh }
}

/** something read for the panel, when what is chosen changes */
const useRead = <T, >(key: string, load: () => Promise<T>): { value?: T, error?: string, done: boolean } => {
	const [state, setState] = useState<{ key: string, value?: T, error?: string }>()
	useEffect(() => {
		let alive = true
		load().then(value => { if (alive) setState({ key, value }) }, e => { if (alive) setState({ key, error: message(e) }) })
		return () => { alive = false }
	}, [key])
	return state?.key === key ? { ...state, done: true } : { done: false }
}

interface Check { ok: boolean, ms: number, error?: string }
type Checks = Record<string, Check | 'checking'>
interface Routing { sources: { name: string, error?: string, entities: { entity: string, table: string }[] }[], unrouted?: string[] }

const Facts: React.FC<{ rows: [string, React.ReactNode][] }> = ({ rows }) => (
	<dl className="dg-facts">{rows.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([term, value]) => <React.Fragment key={term}><dt>{term}</dt><dd>{value}</dd></React.Fragment>)}</dl>
)
const Chips: React.FC<{ names: string[] }> = ({ names }) => <span className="dg-chips">{names.map(n => <span key={n} className="dg-chip">{n}</span>)}</span>

/** What the panel of a node is given */
interface PanelProps {
	x: DashboardsTexts
	connection: DashboardConnection
	info?: ConnectionInfo
	schema?: SchemaInfo
	choose: (ref: Ref) => void
	checks: Checks
	check: (schema: SchemaInfo, sources: string[]) => void
}

/** another node, from the panel */
const Go: React.FC<{ to: Ref, choose: (ref: Ref) => void, children: React.ReactNode }> = ({ to, choose, children }) => <button type="button" className="lw-link" onClick={() => choose(to)}>{children}</button>

const CheckResult: React.FC<{ x: DashboardsTexts, check?: Check | 'checking' }> = ({ x, check }) => check === undefined
	? null
	: check === 'checking'
		? <span className="dg-muted">{x.checking}</span>
		: check.ok ? <span className="dg-overview-ok">{x.answers.replace('{ms}', String(Math.round(check.ms)))}</span> : <span className="dg-error">{check.error}</span>

const ConnectionPanel: React.FC<PanelProps> = ({ x, connection: c, info, choose }) => {
	const { t, locale } = usePrefs()
	const more = useRead(`${c.id}|${c.who?.name ?? ''}|${info?.version ?? ''}`, async () => {
		if (!c.client || !c.who) return undefined
		const [settings, transports] = await Promise.all([c.settings ? read(c.client, '/admin/settings').catch(() => undefined) : undefined, read(c.client, '/transports').catch(() => [])])
		return { settings, transports: list(transports) }
	})
	const { settings, transports = [] } = more.value ?? {}
	const problem = c.problem ?? info?.problem
	return (
		<>
			{problem && <p className="dg-error" role="alert">{problem}</p>}
			<Facts rows={[
				[x.status, c.who ? x.connected : x.notConnected],
				[x.address, <code key="url">{c.url}</code>],
				[x.version, info?.version],
				[x.running, info?.uptime === undefined ? undefined : durationOf(info.uptime)],
				[x.user, c.who?.name],
				[x.configuration, settings && (settings.repository?.place ?? x.ownFile)],
				[settingsTextsOf(locale).vault, settings?.vault?.place]
			]} />
			{settings?.repository?.started?.from === 'copy' && <p className="dg-overview-warning">{x.repositoryCopy}{settings.repository.started.reason ? <><br /><small>{settings.repository.started.reason}</small></> : null}</p>}
			{info && info.schemas.length > 0 && (
				<section>
					<h4>{x.schemas}</h4>
					<ul>{info.schemas.map(s => <li key={s.path}><Go to={{ kind: 'schema', connection: c.id, schema: s.path }} choose={choose}>{s.path || '/'}</Go> <span className="dg-muted">{s.status === 'ready' ? countsOf(s) : s.status}</span></li>)}</ul>
				</section>
			)}
			{transports.length > 0 && (
				<section>
					<h4>{x.interfaces}</h4>
					<Facts rows={transports.map((tr): [string, React.ReactNode] => [tr.name, <code key="at">{tr.publicUrl ?? `:${tr.port}${tr.basePath ?? ''}`}</code>])} />
				</section>
			)}
			<div className="dg-overview-actions">
				<button type="button" onClick={c.onOpen}>{x.openConnection}</button>
				{c.settings && <button type="button" onClick={c.onSettings}>{settingsTextsOf(locale).settings}</button>}
				{!c.who && !problem && <span className="dg-muted">{t.needsKey}</span>}
			</div>
		</>
	)
}

const SchemaPanel: React.FC<PanelProps & { schema: SchemaInfo }> = ({ x, connection: c, schema: s, choose, checks, check }) => {
	const { culture } = usePrefs()
	const entities = useRead(`${c.id}|${s.path}|${s.since ?? ''}`, async () => s.status === 'ready' ? list(await read(c.client!, `${route(s.path)}/entities`)) : [])
	const at = { connection: c.id, schema: s.path }
	return (
		<>
			{(s.error ?? s.problem) && <p className="dg-error" role="alert">{s.error ?? s.problem}</p>}
			<Facts rows={[
				[x.connection, <Go key="c" to={{ kind: 'connection', connection: c.id }} choose={choose}>{c.name}</Go>],
				[x.status, s.status === 'ready' ? x.ready : s.status],
				[x.since, s.since && new Date(s.since).toLocaleString(culture || undefined)],
				[x.restarts, s.restarts ? s.restarts : undefined],
				[x.entities, entities.error ?? (entities.done ? entities.value!.length : x.reading)],
				[x.view, s.view],
				[x.roles, s.roles?.length ? <Chips key="r" names={s.roles} /> : undefined]
			]} />
			<section>
				<h4>Stages</h4>
				<ul>{s.stages.map(stage => <li key={stage.name}><Go to={{ kind: 'stage', ...at, name: stage.name }} choose={choose}>{stage.name}</Go>{stage.name === s.defaultStage && <span className="dg-chip">{x.byDefault}</span>} <span className="dg-muted">{stage.sources.map(o => o.name).join(', ')}</span></li>)}</ul>
			</section>
			<section>
				<h4>Sources</h4>
				<ul>{s.sources.map(o => <li key={o.name}><Go to={{ kind: 'source', ...at, name: o.name }} choose={choose}>{o.name}</Go> <span className="dg-muted">{o.dialect}</span> <CheckResult x={x} check={checks[idOf({ kind: 'source', ...at, name: o.name })]} /></li>)}</ul>
				{s.permissions?.includes('infrastructure.read') && s.sources.length > 0 && <div className="dg-overview-actions"><button type="button" onClick={() => check(s, s.sources.map(o => o.name))}>{x.database}: {x.check}</button></div>}
			</section>
		</>
	)
}

const useRouting = (c: DashboardConnection, s: SchemaInfo, stages: string[]) => useRead(`${c.id}|${s.path}|${s.since ?? ''}|${stages.join('|')}`, async () =>
	Object.fromEntries(await Promise.all(stages.map(async stage => [stage, await read(c.client!, `${admin(s.path)}/stages/${encodeURIComponent(stage)}/routing`).catch(() => undefined)] as [string, Routing | undefined]))))

const Condition: React.FC<{ x: DashboardsTexts, text?: string, error?: string }> = ({ x, text, error }) => (
	<>{text ? <code className="dg-overview-condition">{text}</code> : <span className="dg-muted">{x.always}</span>}{error && <span className="dg-error">{error}</span>}</>
)

const StagePanel: React.FC<PanelProps & { schema: SchemaInfo, name: string }> = ({ x, connection: c, schema: s, name, choose, checks, check }) => {
	const stage = s.stages.find(o => o.name === name)
	const routing = useRouting(c, s, [name]).value?.[name]
	if (!stage) return null
	const at = { connection: c.id, schema: s.path }
	return (
		<>
			<Facts rows={[
				[x.connection, <Go key="c" to={{ kind: 'connection', connection: c.id }} choose={choose}>{c.name}</Go>],
				[x.schema, <Go key="s" to={{ kind: 'schema', ...at }} choose={choose}>{s.path || '/'}</Go>],
				[x.byDefault, name === s.defaultStage ? x.defaultStage : undefined]
			]} />
			<section>
				<h4>Sources</h4>
				<p className="dg-muted">{x.order}</p>
				<ol>{stage.sources.map((o, i) => {
					const taken = routing?.sources[i]?.name === o.name ? routing.sources[i] : undefined
					return (
						<li key={`${i}:${o.name}`}>
							<div><Go to={{ kind: 'source', ...at, name: o.name }} choose={choose}>{o.name}</Go> <span className="dg-muted">{s.sources.find(k => k.name === o.name)?.dialect}</span> <CheckResult x={x} check={checks[idOf({ kind: 'source', ...at, name: o.name })]} /></div>
							<Condition x={x} text={o.condition} error={taken?.error} />
							{taken && taken.entities.length > 0 && <Chips names={taken.entities.map(e => e.entity)} />}
						</li>
					)
				})}</ol>
				{s.permissions?.includes('infrastructure.read') && <div className="dg-overview-actions"><button type="button" onClick={() => check(s, [...new Set(stage.sources.map(o => o.name))])}>{x.database}: {x.check}</button></div>}
			</section>
			{!!routing?.unrouted?.length && <section><h4 className="dg-overview-warning">{x.unrouted}</h4><Chips names={routing.unrouted} /></section>}
		</>
	)
}

const SourcePanel: React.FC<PanelProps & { schema: SchemaInfo, name: string }> = ({ x, connection: c, schema: s, name, choose, checks, check }) => {
	const source = s.sources.find(o => o.name === name)
	const stages = s.stages.filter(o => o.sources.some(k => k.name === name))
	const routing = useRouting(c, s, stages.map(o => o.name)).value
	const at = { connection: c.id, schema: s.path }
	const can = (['transactions', 'locks', 'joins', 'sequences'] as const).filter(k => source?.capabilities?.[k])
	const result = checks[idOf({ kind: 'source', ...at, name })]
	return (
		<>
			<Facts rows={[
				[x.connection, <Go key="c" to={{ kind: 'connection', connection: c.id }} choose={choose}>{c.name}</Go>],
				[x.schema, <Go key="s" to={{ kind: 'schema', ...at }} choose={choose}>{s.path || '/'}</Go>],
				[x.engine, source?.dialect],
				['Mapping', source?.mapping],
				[x.can, can.length ? <Chips key="can" names={can.map(k => x[k])} /> : undefined]
			]} />
			{s.permissions?.includes('infrastructure.read') && (
				<section>
					<h4>{x.database}</h4>
					<div className="dg-overview-actions"><button type="button" disabled={result === 'checking'} onClick={() => check(s, [name])}>{x.check}</button><span role="status"><CheckResult x={x} check={result} /></span></div>
				</section>
			)}
			<section>
				<h4>{x.usedIn}</h4>
				<ul>{stages.map(stage => {
					const i = stage.sources.findIndex(k => k.name === name)
					const taken = routing?.[stage.name]?.sources.find(k => k.name === name)
					return (
						<li key={stage.name}>
							<div><Go to={{ kind: 'stage', ...at, name: stage.name }} choose={choose}>{stage.name}</Go></div>
							<Condition x={x} text={stage.sources[i].condition} error={taken?.error} />
							{taken && taken.entities.length > 0 && <Chips names={taken.entities.map(e => e.entity)} />}
						</li>
					)
				})}</ul>
			</section>
		</>
	)
}

const ICONS = { connection: Cable, schema: Database, stage: Layers, source: Server }

/** The connections of the IDE, the schemas of each one, their stages and the sources of each stage, in a diagram; what is known of the chosen one, in a panel */
const OverviewPage: React.FC<DashboardProps> = ({ connections, theme }) => {
	const { t, locale } = usePrefs()
	const x = dashboardsTextsOf(locale)
	const { infos, reading, refresh } = useOverview(connections)
	const [selected, setSelected] = useState<string>()
	const [checks, setChecks] = useState<Checks>({})
	const { refs, edges } = useMemo(() => overviewOf(connections, infos), [connections, infos])
	// removed, or of a gateway that is no longer in
	const ref = selected ? refs.get(selected) : undefined
	const choose = (to: Ref) => setSelected(idOf(to))
	const nodes = useMemo(() => [...refs].map(([id, r]): MapNode => {
		const node = (title: string, subtitle?: string, status?: MapStatus, statusText?: string): MapNode => ({ id, column: KINDS.indexOf(r.kind), icon: ICONS[r.kind], title, subtitle, status, statusText })
		const c = connections.find(o => o.id === r.connection)!
		if (r.kind === 'connection') {
			const problem = c.problem ?? infos[c.id]?.problem
			return node(c.name, c.url.replace(/^https?:\/\//, ''), problem ? 'error' : c.who ? 'ok' : 'off', problem ?? (c.who ? x.connected : x.notConnected))
		}
		const s = infos[c.id]!.schemas.find(o => o.path === r.schema)!
		if (r.kind === 'schema') {
			const ready = s.status === 'ready'
			return node(s.path || '/', ready ? countsOf(s) : s.status, s.error || s.problem ? 'error' : ready ? 'ok' : 'warning', s.error ?? s.problem ?? (ready ? x.ready : s.status))
		}
		if (r.kind === 'stage') return node(r.name, r.name === s.defaultStage ? x.byDefault : count(s.stages.find(o => o.name === r.name)!.sources.length, 'source'))
		const check = checks[id]
		const known = check !== undefined && check !== 'checking'
		return node(r.name, s.sources.find(o => o.name === r.name)?.dialect, known ? (check.ok ? 'ok' : 'error') : undefined, known ? (check.ok ? x.answers.replace('{ms}', String(Math.round(check.ms))) : check.error) : undefined)
	}), [refs, connections, infos, checks, locale])
	const c = ref && connections.find(o => o.id === ref.connection)
	const info = ref && infos[ref.connection]
	const schema = ref && 'schema' in ref ? info?.schemas.find(o => o.path === ref.schema) : undefined
	const check = (s: SchemaInfo, sources: string[]) => {
		if (!c?.client) return
		const key = (name: string) => idOf({ kind: 'source', connection: c.id, schema: s.path, name })
		const all = (of: (name: string) => Check | 'checking') => setChecks(now => ({ ...now, ...Object.fromEntries(sources.map(name => [key(name), of(name)])) }))
		all(() => 'checking')
		read(c.client, `${admin(s.path)}/sources/check`, { sources }).then(
			answer => { const got = list(answer?.checks); all(name => got.find(k => k.source === name) ?? { ok: false, ms: 0, error: '?' }) },
			e => all(() => ({ ok: false, ms: 0, error: message(e) }))
		)
	}
	if (!connections.length) return <div className="dg-pane"><h2>{x.overview}</h2><p className="dg-muted">{x.none}</p></div>
	const props = c && { x, connection: c, info, choose, checks, check }
	const Icon = ref && ICONS[ref.kind]
	const panel = ref && props && Icon && (
		<aside className="dg-overview-panel" aria-label={nodes.find(n => n.id === selected)?.title}>
			<header>
				<span className={`dg-overview-kind dg-overview-${ref.kind}`}><Icon size={18} aria-hidden="true" /></span>
				<span><small>{ref.kind === 'connection' ? x.connection : ref.kind === 'schema' ? x.schema : ref.kind === 'stage' ? 'Stage' : 'Source'}</small><strong>{nodes.find(n => n.id === selected)?.title}</strong></span>
				<button type="button" className="lw-icon" aria-label={t.close} title={t.close} onClick={() => setSelected(undefined)}><X size={18} aria-hidden="true" /></button>
			</header>
			{ref.kind === 'connection' && <ConnectionPanel key={selected} {...props} />}
			{ref.kind === 'schema' && schema && <SchemaPanel key={selected} {...props} schema={schema} />}
			{ref.kind === 'stage' && schema && <StagePanel key={selected} {...props} schema={schema} name={ref.name} />}
			{ref.kind === 'source' && schema && <SourcePanel key={selected} {...props} schema={schema} name={ref.name} />}
		</aside>
	)
	return (
		<MapDiagram nodes={nodes} edges={edges} columns={[t.connections, x.schemas, 'Stages', 'Sources']} selected={ref && selected} onSelect={setSelected} panel={panel} panelName="overview"
			label={x.overview} fileName="overview" searchLabel={x.find} theme={theme} locale={locale}
			tools={<button type="button" className="lw-tool" aria-label={x.refresh} title={x.refresh} aria-busy={reading} disabled={reading} onClick={refresh}><RefreshCw size={18} aria-hidden="true" /></button>} />
	)
}
