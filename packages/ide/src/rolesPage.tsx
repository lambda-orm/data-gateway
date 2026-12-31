import React, { useMemo, useState } from 'react'
import { Cable, Database, Eye, UserCog } from 'lucide-react'
import { fromYaml, MapDiagram, MapNode } from '@lambdaorm/ui'
import { admin, Chips, connectionNode, count, DashboardConnection, DashboardProps, Facts, list, message, Panel, read, RefreshButton, route, schemaNode, useInfos } from './dashboardParts'
import { DashboardsTexts, dashboardsTextsOf } from './dashboardsTexts'
import type { ManagementClient } from './management'
import { permissionTextsOf } from './permissions'
import { Access, Granted, RoleInfo, ROLES_KINDS, RolesConnection, rolesIdOf, rolesMapOf, RolesRef, RolesSchema, UserInfo, ViewInfo, viewsOf } from './roles'
import { usePrefs } from './shared'

/** the views as they are written; the ones in a file of their own, read from it. Undefined: who is in can't read the configuration */
const writtenViews = async (client: ManagementClient, schema: string): Promise<unknown> => {
	const text = await read(client, `${admin(schema)}/schema`).then(answer => answer?.text, () => undefined)
	if (typeof text !== 'string') return undefined
	const doc: any = fromYaml(text)
	return await Promise.all(list(doc?.infrastructure?.views).map(async view => {
		if (!view?.file) return view
		const own: any = await read(client, `${admin(schema)}/view-file?file=${encodeURIComponent(view.file)}`).then(answer => fromYaml(answer.text), () => undefined)
		return own && typeof own === 'object' && !Array.isArray(own) ? { ...own, ...view } : view
	}))
}

/** The views and the roles of the schemas of a gateway, with its users; one that fails doesn't hide the others */
const readRoles = async (client: ManagementClient): Promise<RolesConnection> => {
	const [schemas, users, adminRoles] = await Promise.all([
		read(client, '/schemas').then(list),
		read(client, '/admin/users').then(all => list(all).map((u): UserInfo => ({ name: u.name, agent: u.agent, roles: list(u.config?.roles) })), () => undefined),
		read(client, '/admin/roles').then(all => list(all).map(r => ({ name: String(r.role ?? r.name), actions: list(r.config?.actions) })), () => undefined)
	])
	const paths = schemas.map(s => String(s.path))
	return {
		users,
		adminRoles,
		schemas: await Promise.all(schemas.map(async (s): Promise<RolesSchema> => {
			const info: RolesSchema = { path: s.path, status: s.status, error: s.error, defined: false, views: [], loose: [] }
			if (s.status !== 'ready') return info
			try {
				const [views, names, granted] = await Promise.all([
					writtenViews(client, s.path),
					read(client, `${route(s.path)}/views`).then(list, () => []),
					read(client, `/admin/schemas/${s.path ? encodeURIComponent(s.path) : '~'}/roles`).then(list, () => [])
				])
				return { ...info, defined: views !== undefined, ...viewsOf(s.path, paths, views, names.map(n => typeof n === 'string' ? n : String(n?.name)), granted, users ?? []) }
			} catch (e) {
				return { ...info, problem: message(e) }
			}
		}))
	}
}
const FAILED = (problem: string): RolesConnection => ({ schemas: [], problem })
const countsOf = (s: RolesSchema) => `${count(s.views.length, 'view')} · ${count(s.views.reduce((n, v) => n + v.roles.length, 0), 'role')}`

interface PanelProps { x: DashboardsTexts, connection: DashboardConnection, info?: RolesConnection, choose: (ref: RolesRef) => void }
const Go: React.FC<{ to: RolesRef, choose: (ref: RolesRef) => void, children: React.ReactNode }> = ({ to, choose, children }) => <button type="button" className="lw-link" onClick={() => choose(to)}>{children}</button>

/** the users, each one opening its page when who is in can see it */
const Users: React.FC<{ connection: DashboardConnection, names: string[] }> = ({ connection: c, names }) => (
	<span className="dg-chips">{names.map(n => c.onOpenUser
		? <button key={n} type="button" className="dg-chip" onClick={() => c.onOpenUser!(n)}>{n}</button>
		: <span key={n} className="dg-chip">{n}</span>)}</span>
)
const UsersOf: React.FC<PanelProps & { names: string[] }> = ({ x, connection, info, names }) => (
	<section>
		<h4>{x.users}</h4>
		{!info?.users ? <p className="dg-muted">{x.usersHidden}</p> : names.length ? <Users connection={connection} names={names} /> : <p className="dg-muted">{x.nobody}</p>}
	</section>
)
/** actions of the gateway, each one with what it is for */
const Actions: React.FC<{ names: string[] }> = ({ names }) => {
	const what = permissionTextsOf(usePrefs().locale)
	return <span className="dg-chips">{names.map(n => <span key={n} className="dg-chip" title={what[n]}>{n}</span>)}</span>
}

const ConnectionPanel: React.FC<PanelProps> = ({ x, connection: c, info, choose }) => {
	const problem = c.problem ?? info?.problem
	return (
		<>
			{problem && <p className="dg-error" role="alert">{problem}</p>}
			<Facts rows={[
				[x.status, c.who ? x.connected : x.notConnected],
				[x.address, <code key="url">{c.url}</code>],
				[x.user, c.who?.name]
			]} />
			{info && info.schemas.length > 0 && (
				<section>
					<h4>{x.schemas}</h4>
					<ul>{info.schemas.map(s => <li key={s.path}><Go to={{ kind: 'schema', connection: c.id, schema: s.path }} choose={choose}>{s.path || '/'}</Go> <span className="dg-muted">{s.status === 'ready' ? countsOf(s) : s.status}</span></li>)}</ul>
				</section>
			)}
			{!!info?.adminRoles?.length && (
				<section>
					<h4>{x.adminRoles}</h4>
					<ul>{info.adminRoles.map(r => {
						const names = (info.users ?? []).filter(u => u.roles.includes(r.name)).map(u => u.name)
						return <li key={r.name}><div><strong>{r.name}</strong> <Actions names={r.actions} /></div>{names.length > 0 && <Users connection={c} names={names} />}</li>
					})}</ul>
				</section>
			)}
			{c.who && info && (
				<section>
					<h4>{x.users}</h4>
					{info.users
						? <ul>{info.users.map(u => <li key={u.name}><Users connection={c} names={[u.name]} /><Chips names={u.roles} /></li>)}</ul>
						: <p className="dg-muted">{x.usersHidden}</p>}
				</section>
			)}
			<div className="dg-overview-actions"><button type="button" onClick={c.onOpen}>{x.openConnection}</button></div>
		</>
	)
}

const SchemaPanel: React.FC<PanelProps & { schema: RolesSchema }> = ({ x, connection: c, info, schema: s, choose }) => {
	const users = (info?.users ?? []).filter(u => s.views.some(v => v.users.includes(u.name) || v.roles.some(r => r.users.includes(u.name)))).map(u => u.name)
	return (
		<>
			{(s.error ?? s.problem) && <p className="dg-error" role="alert">{s.error ?? s.problem}</p>}
			<Facts rows={[
				[x.connection, <Go key="c" to={{ kind: 'connection', connection: c.id }} choose={choose}>{c.name}</Go>],
				[x.status, s.status === 'ready' ? x.ready : s.status]
			]} />
			{s.status === 'ready' && !s.problem && !s.defined && <p className="dg-overview-warning">{x.onlyNames}</p>}
			<section>
				<h4>Views</h4>
				<ul>{s.views.map(v => (
					<li key={v.name}>
						<Go to={{ kind: 'view', connection: c.id, schema: s.path, view: v.name }} choose={choose}>{v.name}</Go>
						{v.description && <div className="dg-muted">{v.description}</div>}
						<div className="dg-chips">{v.roles.map(r => <button key={r.name} type="button" className="dg-chip" onClick={() => choose({ kind: 'role', connection: c.id, schema: s.path, view: v.name, role: r.name })}>{r.name}</button>)}</div>
					</li>
				))}</ul>
			</section>
			<UsersOf {...{ x, connection: c, info, choose }} names={users} />
			{s.defined && s.loose.length > 0 && <section><h4>{x.loose}</h4><p className="dg-muted">{x.looseWhy}</p><Chips names={s.loose} /></section>}
		</>
	)
}

const ViewPanel: React.FC<PanelProps & { schema: RolesSchema, view: ViewInfo }> = ({ x, connection: c, info, schema: s, view: v, choose }) => {
	const at = { connection: c.id, schema: s.path }
	return (
		<>
			{v.description && <p>{v.description}</p>}
			<Facts rows={[
				[x.connection, <Go key="c" to={{ kind: 'connection', connection: c.id }} choose={choose}>{c.name}</Go>],
				[x.schema, <Go key="s" to={{ kind: 'schema', ...at }} choose={choose}>{s.path || '/'}</Go>],
				[x.personal, v.pii && ({ mask: x.masked, hash: x.hashed, exclude: x.excluded }[v.pii] ?? v.pii)]
			]} />
			<section>
				<h4>Roles</h4>
				{v.roles.length
					? <ul>{v.roles.map(r => <li key={r.name}><Go to={{ kind: 'role', ...at, view: v.name, role: r.name }} choose={choose}>{r.name}</Go>{r.description && <div className="dg-muted">{r.description}</div>}</li>)}</ul>
					: <p className="dg-muted">{x.noRoles}</p>}
			</section>
			{!v.roles.length && <UsersOf {...{ x, connection: c, info, choose }} names={v.users} />}
			{s.defined && (
				<section>
					<h4>{x.entities}</h4>
					<ul>{v.entities.map(e => {
						const properties = list(e.properties)
						const hidden = properties.filter(p => p.exclude).map(p => p.name)
						const shown = properties.filter(p => !p.exclude)
						return (
							<li key={e.name}>
								<div><strong>{e.name === '*' ? x.allEntities : e.name}</strong>{e.childs && <span className="dg-muted"> + {x.children}</span>}</div>
								{e.filter && <Rows label={x.onlyRows} text={e.filter} />}
								{shown.length > 0 && <Properties names={shown.map(p => ({ name: p.name === '*' ? x.allProperties : p.name, value: p.readExp }))} />}
								{hidden.length > 0 && <div className="dg-muted">{x.without}: {hidden.join(', ')}</div>}
							</li>
						)
					})}</ul>
				</section>
			)}
		</>
	)
}

const Rows: React.FC<{ label: string, text: string }> = ({ label, text }) => <div><small className="dg-muted">{label}</small><code className="dg-overview-condition">{text}</code></div>
/** the properties; one that is read through an expression (a mask), with it */
const Properties: React.FC<{ names: { name: string, value?: string }[] }> = ({ names }) => (
	<span className="dg-chips">{names.map(p => <span key={p.name} className="dg-chip" title={p.value}>{p.name}{p.value ? ` = ${p.value}` : ''}</span>)}</span>
)

const AccessRow: React.FC<{ x: DashboardsTexts, access: Access, others: boolean }> = ({ x, access: a, others }) => {
	const written = a.properties?.filter(p => p.write).map(p => p.name) ?? []
	const read = a.properties?.filter(p => p.read) ?? []
	return (
		<li>
			<div className="dg-access">
				<strong>{a.entity === '*' ? (others ? x.restEntities : x.allEntities) : a.entity}</strong>
				{a.read && <span className="dg-chip dg-access-read">{x.reads}</span>}
				{a.write && <span className="dg-chip dg-access-write">{x.writes}</span>}
			</div>
			{a.read && a.readExp && <Rows label={x.readsRows} text={a.readExp} />}
			{/* a write without its own filter has that of what it reads */}
			{a.write && (a.writeExp ?? a.readExp) && <Rows label={x.writesRows} text={(a.writeExp ?? a.readExp)!} />}
			{a.properties && a.read && <div><small className="dg-muted">{x.readsProperties}</small><Properties names={read.map(p => ({ name: p.name, value: p.readExp }))} /></div>}
			{a.properties && a.write && written.length > 0 && <div><small className="dg-muted">{x.writesProperties}</small><Properties names={written.map(name => ({ name }))} /></div>}
		</li>
	)
}

const LIMITS = ['maxRows', 'maxTotalRows', 'maxBytes', 'maxQueriesPerMinute', 'timeout', 'approval']
const GrantedOf: React.FC<{ x: DashboardsTexts, granted: Granted }> = ({ x, granted }) => (
	<section>
		<h4>{x.inGateway}</h4>
		<Facts rows={[
			['Stages', granted.stages?.length ? (granted.stages.includes('*') ? x.all : granted.stages.join(', ')) : undefined],
			...LIMITS.map((k): [string, React.ReactNode] => [k, granted[k] as string | number | undefined]),
			[x.permissions, granted.actions?.length ? <Actions key="a" names={granted.actions} /> : undefined]
		]} />
	</section>
)

const RolePanel: React.FC<PanelProps & { schema: RolesSchema, view: ViewInfo, role: RoleInfo }> = ({ x, connection: c, info, schema: s, view: v, role: r, choose }) => {
	const at = { connection: c.id, schema: s.path }
	return (
		<>
			{r.description && <p>{r.description}</p>}
			<Facts rows={[
				[x.connection, <Go key="c" to={{ kind: 'connection', connection: c.id }} choose={choose}>{c.name}</Go>],
				[x.schema, <Go key="s" to={{ kind: 'schema', ...at }} choose={choose}>{s.path || '/'}</Go>],
				['View', <Go key="v" to={{ kind: 'view', ...at, view: v.name }} choose={choose}>{v.name}</Go>],
				[x.extendsRole, r.extends && <Go key="e" to={{ kind: 'role', ...at, view: v.name, role: r.extends }} choose={choose}>{r.extends}</Go>],
				[x.context, r.context.length ? <Chips key="x" names={r.context} /> : undefined]
			]} />
			<UsersOf {...{ x, connection: c, info, choose }} names={r.users} />
			<section>
				<h4>{x.access}</h4>
				{s.defined ? <ul>{r.access.map(a => <AccessRow key={a.entity} x={x} access={a} others={r.access.length > 1} />)}</ul> : <p className="dg-overview-warning">{x.onlyNames}</p>}
			</section>
			{r.granted && <GrantedOf x={x} granted={r.granted} />}
		</>
	)
}

/** The connections of the IDE, the views of their schemas and the roles of each view, in a diagram; what the chosen one gives and who has it, in a panel */
export const RolesPage: React.FC<DashboardProps> = ({ connections, theme }) => {
	const { t, locale } = usePrefs()
	const x = dashboardsTextsOf(locale)
	const { infos, reading, refresh } = useInfos(connections, readRoles, FAILED)
	const [selected, setSelected] = useState<string>()
	const { refs, edges } = useMemo(() => rolesMapOf(connections, infos), [connections, infos])
	const ref = selected ? refs.get(selected) : undefined
	const choose = (to: RolesRef) => setSelected(rolesIdOf(to))
	const at = (r: RolesRef) => {
		const info = infos[r.connection]
		const schema = 'schema' in r ? info?.schemas.find(s => s.path === r.schema) : undefined
		const view = 'view' in r ? schema?.views.find(v => v.name === r.view) : undefined
		return { connection: connections.find(c => c.id === r.connection)!, info, schema, view, role: 'role' in r ? view?.roles.find(o => o.name === r.role) : undefined }
	}
	const nodes = useMemo(() => [...refs].map(([id, r]): MapNode => {
		const { connection, info, schema, view, role } = at(r)
		const column = ROLES_KINDS.indexOf(r.kind)
		if (role) {
			const nobody = !!info?.users && !role.users.length
			return { id, column, icon: UserCog, title: role.name, subtitle: info?.users ? (nobody ? x.nobody : role.users.join(', ')) : undefined, status: nobody ? 'off' : undefined, statusText: nobody ? x.nobody : undefined }
		}
		if (view) return { id, column, icon: Eye, title: view.name, subtitle: count(view.roles.length, 'role') }
		if (schema) return { id, column, ...schemaNode(schema, x, countsOf(schema)) }
		return { id, column, ...connectionNode(connection, x, info?.problem) }
	}), [refs, connections, infos, locale])
	if (!connections.length) return <div className="dg-pane"><h2>{x.roles}</h2><p className="dg-muted">{x.none}</p></div>
	const chosen = ref && at(ref)
	const props = chosen && { x, connection: chosen.connection, info: chosen.info, choose }
	const panel = ref && chosen && props && (
		<Panel kind={{ connection: 'connection', schema: 'schema', view: 'stage', role: 'source' }[ref.kind]} icon={{ connection: Cable, schema: Database, view: Eye, role: UserCog }[ref.kind]}
			of={{ connection: x.connection, schema: x.schema, view: 'View', role: 'Role' }[ref.kind]} title={nodes.find(n => n.id === selected)?.title ?? ''} onClose={() => setSelected(undefined)}>
			{ref.kind === 'connection' && <ConnectionPanel key={selected} {...props} />}
			{ref.kind === 'schema' && chosen.schema && <SchemaPanel key={selected} {...props} schema={chosen.schema} />}
			{ref.kind === 'view' && chosen.schema && chosen.view && <ViewPanel key={selected} {...props} schema={chosen.schema} view={chosen.view} />}
			{ref.kind === 'role' && chosen.schema && chosen.view && chosen.role && <RolePanel key={selected} {...props} schema={chosen.schema} view={chosen.view} role={chosen.role} />}
		</Panel>
	)
	return (
		<MapDiagram nodes={nodes} edges={edges} columns={[t.connections, x.schemas, 'Views', 'Roles']} selected={ref && selected} onSelect={setSelected} panel={panel} panelName="overview"
			label={x.roles} fileName="roles" searchLabel={x.find} theme={theme} locale={locale} tools={<RefreshButton x={x} reading={reading} onClick={refresh} />} />
	)
}
