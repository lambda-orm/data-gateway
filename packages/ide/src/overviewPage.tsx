import React, { useMemo, useState } from 'react'
import { Cable, Database, Layers, Server } from 'lucide-react'
import { MapDiagram, MapNode, MapStatus } from '@lambdaorm/ui'
import { admin, Chips, connectionNode, count, DashboardConnection, DashboardProps, Facts, list, message, Panel, read, RefreshButton, route, schemaNode, useInfos, useRead } from './dashboardParts'
import { DashboardsTexts, dashboardsTextsOf } from './dashboardsTexts'
import type { ManagementClient } from './management'
import { ConnectionInfo, durationOf, idOf, KINDS, overviewOf, Ref, SchemaInfo } from './overview'
import { settingsTextsOf } from './settingsTexts'
import { usePrefs } from './shared'

const countsOf = (s: SchemaInfo) => `${count(s.stages.length, 'stage')} · ${count(s.sources.length, 'source')}`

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

interface Check { ok: boolean, ms: number, error?: string }
type Checks = Record<string, Check | 'checking'>
interface Routing { sources: { name: string, error?: string, entities: { entity: string, table: string }[] }[], unrouted?: string[] }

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

const FAILED = (problem: string): ConnectionInfo => ({ schemas: [], problem })

/** The connections of the IDE, the schemas of each one, their stages and the sources of each stage, in a diagram; what is known of the chosen one, in a panel */
export const OverviewPage: React.FC<DashboardProps> = ({ connections, theme }) => {
	const { t, locale } = usePrefs()
	const x = dashboardsTextsOf(locale)
	const { infos, reading, refresh } = useInfos(connections, readConnection, FAILED)
	const [selected, setSelected] = useState<string>()
	const [checks, setChecks] = useState<Checks>({})
	const { refs, edges } = useMemo(() => overviewOf(connections, infos), [connections, infos])
	// removed, or of a gateway that is no longer in
	const ref = selected ? refs.get(selected) : undefined
	const choose = (to: Ref) => setSelected(idOf(to))
	const nodes = useMemo(() => [...refs].map(([id, r]): MapNode => {
		const column = KINDS.indexOf(r.kind)
		const node = (title: string, subtitle?: string, status?: MapStatus, statusText?: string): MapNode => ({ id, column, icon: ICONS[r.kind], title, subtitle, status, statusText })
		const c = connections.find(o => o.id === r.connection)!
		if (r.kind === 'connection') return { id, column, ...connectionNode(c, x, infos[c.id]?.problem) }
		const s = infos[c.id]!.schemas.find(o => o.path === r.schema)!
		if (r.kind === 'schema') return { id, column, ...schemaNode(s, x, countsOf(s)) }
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
	const panel = ref && props && (
		<Panel kind={ref.kind} of={ref.kind === 'connection' ? x.connection : ref.kind === 'schema' ? x.schema : ref.kind === 'stage' ? 'Stage' : 'Source'}
			title={nodes.find(n => n.id === selected)?.title ?? ''} icon={ICONS[ref.kind]} onClose={() => setSelected(undefined)}>
			{ref.kind === 'connection' && <ConnectionPanel key={selected} {...props} />}
			{ref.kind === 'schema' && schema && <SchemaPanel key={selected} {...props} schema={schema} />}
			{ref.kind === 'stage' && schema && <StagePanel key={selected} {...props} schema={schema} name={ref.name} />}
			{ref.kind === 'source' && schema && <SourcePanel key={selected} {...props} schema={schema} name={ref.name} />}
		</Panel>
	)
	return (
		<MapDiagram nodes={nodes} edges={edges} columns={[t.connections, x.schemas, 'Stages', 'Sources']} selected={ref && selected} onSelect={setSelected} panel={panel} panelName="overview"
			label={x.overview} fileName="overview" searchLabel={x.find} theme={theme} locale={locale}
			tools={<RefreshButton x={x} reading={reading} onClick={refresh} />} />
	)
}
