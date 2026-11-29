import React, { useCallback, useEffect, useState } from 'react'
import { Check, Minus } from 'lucide-react'
import { ManagementClient } from './management'
import { usePrefs } from './shared'
import { SecurityTexts, securityTextsOf } from './securityTexts'
import { describePermission } from './permissions'

/*
 * The security of a gateway in the IDE (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1): its users, its roles of the
 * administration and its actions, the methods of authentication; by schema, its roles and its permissions. What the
 * YAML says and what the administration changed are shown together; a change applies at once.
 */

// ─── what the gateway says ──────────────────────────────────────────────────

interface Listed<T> { name: string, config?: T, source: 'yaml' | 'state', inYaml: boolean, removed?: boolean, updatedAt?: string, updatedBy?: string }
interface ShownUser { views: string[], roles: string[], context?: Record<string, string | number | boolean>, password: boolean, keys: string[] }
interface SchemaRole { stages: string[], permissions: string[], actions: string[], maxRows?: number, approval?: 'writes' }
interface AdminRole { actions: string[] }
type Permission = Record<string, { read: boolean, write: boolean, relations?: boolean }>
type ListedRole = Listed<SchemaRole | AdminRole> & { schema?: string, role: string, builtIn?: boolean }
type ListedPermission = Listed<Permission> & { schema: string, permission: string }
interface Scope { path: string, views: string[], stages: string[], entities: string[] }
interface AccessInfo { gatewayActions: string[], schemaActions: string[] }
interface Change { id: string, key: string, by: string, at: string, reason?: string, after?: unknown }

/** what the tree of a connection shows of its security */
export interface SecurityIndex {
	users: string[]
	adminRoles: string[]
	/** by the path of each schema: its roles (the owner first) and its permissions */
	schemas: Record<string, { roles: string[], permissions: string[] }>
}

/** a route in one segment: iot%2Fv1; ~ the root */
const segment = (schema: string) => schema === '' ? '~' : encodeURIComponent(schema)
const qualified = (schema: string, name: string) => `${schema === '' ? '/' : schema}.${name}`
/** <schema>.<name>, cut at the last dot; the root is / */
const split = (name: string): { schema: string, name: string } | undefined => {
	const dot = name.lastIndexOf('.')
	if (dot <= 0) return undefined
	const schema = name.slice(0, dot)
	return { schema: schema === '/' ? '' : schema, name: name.slice(dot + 1) }
}
const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
const failed = async (response: Response) => (await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`

const read = async <T, >(client: ManagementClient, path: string): Promise<T> => {
	const response = await client.fetch(`${client.base}${path}`)
	if (!response.ok) throw new Error(await failed(response))
	return response.json()
}

/** the users, the roles and the permissions of a gateway, for its tree (with the action roles) */
export const loadSecurity = async (client: ManagementClient): Promise<SecurityIndex> => {
	const [users, roles, scopes] = await Promise.all([
		read<Listed<ShownUser>[]>(client, '/admin/users'),
		read<ListedRole[]>(client, '/admin/roles'),
		read<Scope[]>(client, '/admin/scopes')
	])
	const schemas = Object.fromEntries(await Promise.all(scopes.map(async s => {
		const [schemaRoles, permissions] = await Promise.all([
			read<ListedRole[]>(client, `/admin/schemas/${segment(s.path)}/roles`).catch(() => []),
			read<ListedPermission[]>(client, `/admin/schemas/${segment(s.path)}/permissions`).catch(() => [])
		])
		return [s.path, { roles: schemaRoles.map(r => r.role), permissions: permissions.map(p => p.permission) }] as const
	})))
	return { users: users.map(u => u.name), adminRoles: roles.map(r => r.role), schemas }
}

/** a resource of the administration, read again when asked */
const useAdmin = <T, >(client: ManagementClient, path: string | undefined, refresh = 0): { value?: T, error?: string, reload: () => void } => {
	const [value, setValue] = useState<T>()
	const [error, setError] = useState<string>()
	const [n, setN] = useState(0)
	useEffect(() => {
		if (!path) return
		let alive = true
		read<T>(client, path).then(v => { if (alive) { setValue(v); setError(undefined) } }, e => { if (alive) setError(e?.message ?? String(e)) })
		return () => { alive = false }
	}, [client, path, refresh, n])
	return { value, error, reload: useCallback(() => setN(x => x + 1), []) }
}

const useSecurityTexts = (): SecurityTexts => securityTextsOf(usePrefs().locale)

/** a change of the administration: PUT, DELETE, POST revert; its error, or undefined */
const send = async (client: ManagementClient, method: 'PUT' | 'DELETE' | 'POST', path: string, body?: unknown): Promise<string | undefined> => {
	const response = await client.fetch(`${client.base}${path}`, {
		method,
		...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
	})
	return response.ok ? undefined : failed(response)
}

const Granted: React.FC<{ on: boolean, label: string }> = ({ on, label }) => on
	? <Check size={14} aria-label={label} />
	: <Minus size={14} aria-hidden="true" />

/** where an item is: the YAML, the administration (by whom, when), removed */
const SourceOf: React.FC<{ item?: Listed<unknown> }> = ({ item }) => {
	const s = useSecurityTexts()
	const { culture } = usePrefs()
	if (!item) return null
	const when = (iso: string) => new Date(iso).toLocaleString(culture, { dateStyle: 'short', timeStyle: 'short' })
	return (
		<span className="dg-muted">
			{[item.inYaml ? s.fromConfig : undefined, item.source === 'state' ? `${s.fromState}${item.updatedBy ? ` · ${fill(s.changedBy, { name: item.updatedBy, time: when(item.updatedAt!) })}` : ''}` : undefined].filter(Boolean).join(' · ')}
		</span>
	)
}

/** the changes of one item (user:ana, role:shop.auditor, permission:shop.ventas) */
const ChangesOf: React.FC<{ client: ManagementClient, keyOf: string, refresh: number }> = ({ client, keyOf, refresh }) => {
	const s = useSecurityTexts()
	const { culture } = usePrefs()
	const changes = useAdmin<Change[]>(client, '/admin/changes?limit=200', refresh)
	const mine = (changes.value ?? []).filter(c => c.key === keyOf)
	if (!mine.length) return null
	const when = (iso: string) => new Date(iso).toLocaleString(culture, { dateStyle: 'short', timeStyle: 'short' })
	return (
		<details className="dg-card">
			<summary>{s.changes}</summary>
			<ul className="dg-list">{mine.map(c => <li key={c.id}>{c.by} · {when(c.at)}{c.reason ? ` · ${c.reason}` : ''}{c.after === undefined || c.after === null ? ` · ${s.remove}` : ''}</li>)}</ul>
		</details>
	)
}

/** Edit, Remove (confirmed) and Back to the configuration of an item */
const ItemActions: React.FC<{ item?: Listed<unknown>, busy: boolean, onEdit?: () => void, onRemove?: () => void, onRevert?: () => void }> = ({ item, busy, onEdit, onRemove, onRevert }) => {
	const s = useSecurityTexts()
	const { t } = usePrefs()
	const [confirming, setConfirming] = useState(false)
	return (
		<span className="dg-form-actions">
			{onEdit && !item?.removed && <button type="button" className="dg-primary" disabled={busy} onClick={onEdit}>{s.edit}</button>}
			{onRevert && item?.source === 'state' && item.inYaml && <button type="button" disabled={busy} onClick={onRevert}>{s.revert}</button>}
			{onRemove && !item?.removed && (confirming
				? <><span className="dg-muted">{s.confirmRemove}</span><button type="button" onClick={() => setConfirming(false)}>{t.cancel}</button><button type="button" className="dg-danger" disabled={busy} onClick={() => { setConfirming(false); onRemove() }}>{s.remove}</button></>
				: <button type="button" className="dg-danger" disabled={busy} onClick={() => setConfirming(true)}>{s.remove}</button>)}
		</span>
	)
}

const toggled = (list: string[], x: string, on: boolean) => on ? [...new Set([...list, x])] : list.filter(y => y !== x)

// ─── users ──────────────────────────────────────────────────────────────────

/** Users: each with its views and roles by schema, whether it has a password and its keys */
export const UsersPage: React.FC<{ client: ManagementClient, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const users = useAdmin<Listed<ShownUser>[]>(client, '/admin/users', refresh)
	return (
		<div className="dg-pane">
			<div className="dg-card-head"><h2>{s.users}</h2><span className="dg-spacer" /><button type="button" className="dg-primary" onClick={onAdd}>{s.addUser}</button></div>
			<p className="dg-muted">{s.usersNote}</p>
			{users.error && <div className="dg-error" role="alert">{users.error}</div>}
			<div className="dg-table-scroll"><table className="dg-table">
				<thead><tr><th>{s.userName}</th><th>{s.view}</th><th>{s.roles}</th><th>{s.password}</th><th>{s.keys}</th><th /></tr></thead>
				<tbody>
					{(users.value ?? []).map(u => (
						<tr key={u.name} aria-label={u.name} className={u.removed ? 'dg-muted' : undefined}>
							<td><button type="button" className="dg-link" onClick={() => onOpen(u.name)}><strong>{u.name}</strong></button></td>
							<td className="dg-wrap">{u.config?.views.join(', ') || '—'}</td>
							<td className="dg-wrap">{u.config?.roles.join(', ') || '—'}</td>
							<td>{u.config && <Granted on={u.config.password} label={s.hasPassword} />}</td>
							<td>{u.config?.keys.length ?? 0}</td>
							<td>{u.removed ? <span className="dg-chip">{s.remove}</span> : <SourceOf item={u} />}</td>
						</tr>
					))}
				</tbody>
			</table></div>
			{users.value && !users.value.length && <p className="dg-muted">{s.none}</p>}
		</div>
	)
}

interface UserDraft {
	name: string
	/** by schema, its view ('' none) */
	views: Record<string, string>
	roles: string[]
	context: string
	password: string
	noPassword: boolean
	keys: string[]
	reason: string
}

const contextOf = (text: string): Record<string, string | number | boolean> | undefined => {
	const entries = text.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
		const colon = line.indexOf(':')
		const key = (colon < 0 ? line : line.slice(0, colon)).trim()
		const raw = colon < 0 ? '' : line.slice(colon + 1).trim()
		const value: string | number | boolean = raw === 'true' ? true : raw === 'false' ? false : raw !== '' && !isNaN(Number(raw)) ? Number(raw) : raw
		return [key, value] as const
	}).filter(([key, value]) => key && value !== '')
	return entries.length ? Object.fromEntries(entries) : undefined
}
const contextText = (context?: Record<string, unknown>) => Object.entries(context ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join('\n')

/**
 * A user: its view and its roles in each schema (grouped by schema), its roles of the administration, its context, its
 * password and its keys. A new key is shown once.
 */
export const UserPage: React.FC<{ client: ManagementClient, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, name, refresh, onSaved, onRemoved }) => {
	const s = useSecurityTexts()
	const { t } = usePrefs()
	const users = useAdmin<Listed<ShownUser>[]>(client, '/admin/users', refresh)
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const scopes = useAdmin<Scope[]>(client, '/admin/scopes', refresh)
	const [schemaRoles, setSchemaRoles] = useState<Record<string, string[]>>({})
	useEffect(() => {
		let alive = true
		for (const scope of scopes.value ?? []) {
			read<ListedRole[]>(client, `/admin/schemas/${segment(scope.path)}/roles`)
				.then(list => { if (alive) setSchemaRoles(all => ({ ...all, [scope.path]: list.filter(r => !r.removed).map(r => r.role) })) }, () => undefined)
		}
		return () => { alive = false }
	}, [client, scopes.value, refresh])
	const user = users.value?.find(u => u.name === name)
	const [draft, setDraft] = useState<UserDraft>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const [newKey, setNewKey] = useState('')
	const [created, setCreated] = useState<{ name: string, value: string }>()
	const paths = [...new Set([...(scopes.value ?? []).map(x => x.path), ...(user?.config?.views ?? []).map(v => split(v)?.schema ?? ''), ...(user?.config?.roles ?? []).map(r => split(r)?.schema).filter((x): x is string => x !== undefined)])]
	const startEditing = () => {
		const c = user?.config
		setDraft({
			name: name ?? '',
			views: Object.fromEntries(paths.map(p => [p, (c?.views ?? []).map(split).find(q => q?.schema === p)?.name ?? ''])),
			roles: [...(c?.roles ?? [])],
			context: contextText(c?.context),
			password: '',
			noPassword: false,
			keys: [...(c?.keys ?? [])],
			reason: ''
		})
		setError(undefined)
	}
	useEffect(() => { if (!name && scopes.value && !draft) startEditing() }, [name, scopes.value])
	const save = async (event: React.FormEvent) => {
		event.preventDefault()
		if (!draft?.name.trim()) return
		setBusy(true)
		try {
			const context = contextOf(draft.context)
			const config = {
				views: Object.entries(draft.views).filter(([, v]) => v).map(([p, v]) => qualified(p, v)),
				roles: draft.roles,
				...(context ? { context } : {}),
				...(draft.noPassword ? { password: null } : draft.password ? { password: draft.password } : {}),
				...(name ? { keys: draft.keys } : {})
			}
			const problem = await send(client, 'PUT', `/admin/users/${encodeURIComponent(draft.name.trim())}`, { config, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) })
			if (problem) { setError(problem); return }
			setDraft(undefined)
			setError(undefined)
			onSaved(draft.name.trim())
		} finally { setBusy(false) }
	}
	const createKey = async () => {
		if (!name || !newKey.trim()) return
		setBusy(true)
		try {
			const response = await client.fetch(`${client.base}/admin/users/${encodeURIComponent(name)}/keys`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newKey.trim() }) })
			if (!response.ok) { setError(await failed(response)); return }
			setCreated(await response.json())
			setNewKey('')
			users.reload()
		} finally { setBusy(false) }
	}
	const act = async (method: 'DELETE' | 'POST', path: string, after: () => void) => {
		setBusy(true)
		try {
			const problem = await send(client, method, path, method === 'POST' ? {} : undefined)
			if (problem) setError(problem)
			else after()
		} finally { setBusy(false) }
	}
	if (name && users.value && !user) return <div className="dg-pane"><h2>{s.userName}: {name}</h2><p className="dg-muted">{s.gone}</p></div>
	const adminRoles = (roles.value ?? []).filter(r => !r.removed).map(r => r.role)
	const c = user?.config
	const rolesIn = (path: string, list: string[]) => list.map(split).filter(q => q?.schema === path).map(q => q!.name)
	const viewsOf = (path: string) => (scopes.value ?? []).find(x => x.path === path)?.views ?? []

	const details = c && (
		<>
			<section className="dg-card">
				<h3>{s.viewsByRole}</h3>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{t.schema}</th><th>{s.view}</th><th>{s.roles}</th></tr></thead>
					<tbody>
						{paths.map(p => {
							const view = c.views.map(split).find(q => q?.schema === p)?.name
							const its = rolesIn(p, c.roles)
							if (!view && !its.length) return null
							return (
								<tr key={p} aria-label={p || '/'}>
									<td><strong>{p || '/'}</strong></td>
									<td>{view ?? <span className="dg-muted">{s.noView}</span>}</td>
									<td>{its.join(', ') || '—'}</td>
								</tr>
							)
						})}
					</tbody>
				</table></div>
			</section>
			<section className="dg-card">
				<dl className="dg-facts">
					<dt>{s.adminRoles}</dt><dd>{c.roles.filter(r => !split(r)).join(', ') || '—'}</dd>
					<dt>{s.context}</dt><dd>{contextText(c.context).split('\n').join(', ') || '—'}</dd>
					<dt>{s.password}</dt><dd><Granted on={c.password} label={s.hasPassword} /></dd>
					<dt>{s.keys}</dt><dd>{c.keys.join(', ') || '—'}</dd>
				</dl>
				<SourceOf item={user} />
			</section>
			<section className="dg-card">
				<h3>{s.createKey}</h3>
				<div className="dg-form-actions">
					<input aria-label={s.keyName} placeholder={s.keyName} value={newKey} onChange={e => setNewKey(e.target.value)} spellCheck={false} />
					<button type="button" className="dg-primary" disabled={busy || !newKey.trim()} onClick={createKey}>{s.createKey}</button>
				</div>
				{created && <p role="status"><strong>{created.name}</strong>: <code className="dg-secret">{created.value}</code> · <span className="dg-muted">{s.keyCreated}</span></p>}
			</section>
		</>
	)

	const form = draft && (
		<form className="dg-form" onSubmit={save} aria-label={s.save}>
			{!name && <label>{s.userName}<input aria-label={s.userName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} spellCheck={false} autoFocus /></label>}
			<fieldset>
				<legend>{s.viewsByRole}</legend>
				{paths.map(p => (
					<div key={p} className="dg-schema-scope" aria-label={p || '/'}>
						<strong>{p || '/'}</strong>
						<label>{s.view}
							<select aria-label={`${p || '/'} ${s.view}`} value={draft.views[p] ?? ''} onChange={e => setDraft({ ...draft, views: { ...draft.views, [p]: e.target.value } })}>
								<option value="">— ({s.noView})</option>
								{[...new Set([...viewsOf(p), ...(draft.views[p] ? [draft.views[p]] : [])])].map(v => <option key={v} value={v}>{v}</option>)}
							</select>
						</label>
						<div>
							<span className="dg-muted">{s.schemaRoles}</span>
							{(schemaRoles[p] ?? ['owner']).map(r => (
								<label key={r} className="dg-check">
									<input type="checkbox" checked={draft.roles.includes(qualified(p, r))} onChange={e => setDraft({ ...draft, roles: toggled(draft.roles, qualified(p, r), e.target.checked) })} /> {r}
								</label>
							))}
						</div>
					</div>
				))}
			</fieldset>
			<fieldset>
				<legend>{s.adminRoles}</legend>
				{adminRoles.map(r => (
					<label key={r} className="dg-check"><input type="checkbox" checked={draft.roles.includes(r)} onChange={e => setDraft({ ...draft, roles: toggled(draft.roles, r, e.target.checked) })} /> {r}</label>
				))}
			</fieldset>
			<label>{s.context}<textarea aria-label={s.context} rows={3} value={draft.context} onChange={e => setDraft({ ...draft, context: e.target.value })} spellCheck={false} /><span className="dg-muted">{s.contextHint}</span></label>
			<label>{s.newPassword}<input type="password" aria-label={s.newPassword} value={draft.password} disabled={draft.noPassword} onChange={e => setDraft({ ...draft, password: e.target.value })} autoComplete="new-password" /></label>
			{name && c?.password && <label className="dg-check"><input type="checkbox" checked={draft.noPassword} onChange={e => setDraft({ ...draft, noPassword: e.target.checked })} /> {s.noPassword}</label>}
			{name && (c?.keys.length ?? 0) > 0 && (
				<fieldset>
					<legend>{s.keys}</legend>
					{c!.keys.map(k => <label key={k} className="dg-check"><input type="checkbox" checked={draft.keys.includes(k)} onChange={e => setDraft({ ...draft, keys: toggled(draft.keys, k, e.target.checked) })} /> {k} <span className="dg-muted">({s.keepKey})</span></label>)}
				</fieldset>
			)}
			<label>{s.reason}<input aria-label={s.reason} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
			<span className="dg-form-actions">
				<span className="dg-spacer" />
				{name && <button type="button" onClick={() => { setDraft(undefined); setError(undefined) }}>{t.cancel}</button>}
				<button type="submit" className="dg-primary" disabled={busy || !draft.name.trim()}>{s.save}</button>
			</span>
		</form>
	)

	return (
		<div className="dg-pane">
			<div className="dg-card-head">
				<h2>{name ? `${s.userName}: ${name}` : s.newUser}</h2>
				<span className="dg-spacer" />
				{name && !draft && (
					<ItemActions item={user} busy={busy} onEdit={startEditing}
						onRemove={() => act('DELETE', `/admin/users/${encodeURIComponent(name)}`, () => { users.reload(); onRemoved() })}
						onRevert={() => act('POST', `/admin/users/${encodeURIComponent(name)}/revert`, () => { users.reload(); onSaved(name) })} />
				)}
			</div>
			{(error ?? users.error ?? scopes.error) && <div className="dg-error" role="alert">{error ?? users.error ?? scopes.error}</div>}
			{user?.removed && <p className="dg-muted">{s.removedNote}</p>}
			{draft ? form : details}
			{name && <ChangesOf client={client} keyOf={`user:${name}`} refresh={refresh} />}
		</div>
	)
}

// ─── roles of the administration ────────────────────────────────────────────

/** The roles of the administration: by role, its actions (those of the gateway) */
export const AdminRolesPage: React.FC<{ client: ManagementClient, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const actions = access.value?.gatewayActions ?? []
	return (
		<div className="dg-pane">
			<div className="dg-card-head"><h2>{s.adminRoles}</h2><span className="dg-spacer" /><button type="button" className="dg-primary" onClick={onAdd}>{s.addRole}</button></div>
			<p className="dg-muted">{s.adminRolesNote}</p>
			{(roles.error ?? access.error) && <div className="dg-error" role="alert">{roles.error ?? access.error}</div>}
			<div className="dg-table-scroll"><table className="dg-table dg-matrix">
				<thead><tr><th>{s.roleName}</th>{actions.map(a => <th key={a}><code>{a}</code></th>)}<th /></tr></thead>
				<tbody>
					{(roles.value ?? []).map(r => (
						<tr key={r.name} aria-label={r.name}>
							<td><button type="button" className="dg-link" onClick={() => onOpen(r.name)}><strong>{r.name}</strong></button></td>
							{actions.map(a => {
								const on = !!(r.config as AdminRole | undefined)?.actions?.includes(a)
								return <td key={a} className={on ? 'dg-granted' : 'dg-denied'} aria-label={`${r.name} ${a}`}><Granted on={on} label={a} /></td>
							})}
							<td>{r.removed ? <span className="dg-chip">{s.remove}</span> : <SourceOf item={r} />}</td>
						</tr>
					))}
				</tbody>
			</table></div>
		</div>
	)
}

/** A role of the administration: its actions, edited, removed or back to the configuration */
export const AdminRolePage: React.FC<{ client: ManagementClient, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, name, refresh, onSaved, onRemoved }) => {
	const s = useSecurityTexts()
	const { t, locale } = usePrefs()
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const role = roles.value?.find(r => r.name === name)
	const [draft, setDraft] = useState<{ name: string, actions: string[], reason: string }>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const startEditing = () => { setDraft({ name: name ?? '', actions: [...((role?.config as AdminRole | undefined)?.actions ?? [])], reason: '' }); setError(undefined) }
	useEffect(() => { if (!name && !draft) startEditing() }, [name])
	const act = async (method: 'PUT' | 'DELETE' | 'POST', path: string, body: unknown, after: () => void) => {
		setBusy(true)
		try {
			const problem = await send(client, method, path, body)
			if (problem) setError(problem)
			else { setError(undefined); after() }
		} finally { setBusy(false) }
	}
	if (name && roles.value && !role) return <div className="dg-pane"><h2>{s.roleName}: {name}</h2><p className="dg-muted">{s.gone}</p></div>
	const actions = access.value?.gatewayActions ?? []
	const current = (role?.config as AdminRole | undefined)?.actions ?? []
	return (
		<div className="dg-pane">
			<div className="dg-card-head">
				<h2>{name ? `${s.adminRoles}: ${name}` : s.newRole}</h2>
				<span className="dg-spacer" />
				{name && !draft && <ItemActions item={role} busy={busy} onEdit={startEditing}
					onRemove={() => act('DELETE', `/admin/roles/${encodeURIComponent(name)}`, undefined, onRemoved)}
					onRevert={() => act('POST', `/admin/roles/${encodeURIComponent(name)}/revert`, {}, () => onSaved(name))} />}
			</div>
			{(error ?? roles.error) && <div className="dg-error" role="alert">{error ?? roles.error}</div>}
			{role?.removed && <p className="dg-muted">{s.removedNote}</p>}
			{draft
				? (
					<form className="dg-form" aria-label={s.save} onSubmit={e => { e.preventDefault(); if (draft.name.trim()) act('PUT', `/admin/roles/${encodeURIComponent(draft.name.trim())}`, { config: { actions: draft.actions }, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) }, () => { setDraft(undefined); onSaved(draft.name.trim()) }) }}>
						{!name && <label>{s.roleName}<input aria-label={s.roleName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} spellCheck={false} autoFocus /></label>}
						<fieldset className="dg-permission-boxes">
							<legend>{s.actions}</legend>
							{actions.map(a => (
								<label key={a} className="dg-check" title={describePermission(a, locale)}>
									<input type="checkbox" checked={draft.actions.includes(a)} onChange={e => setDraft({ ...draft, actions: toggled(draft.actions, a, e.target.checked) })} /> <code>{a}</code>
								</label>
							))}
						</fieldset>
						<label>{s.reason}<input aria-label={s.reason} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
						<span className="dg-form-actions">
							<span className="dg-spacer" />
							{name && <button type="button" onClick={() => setDraft(undefined)}>{t.cancel}</button>}
							<button type="submit" className="dg-primary" disabled={busy || !draft.name.trim() || !draft.actions.length}>{s.save}</button>
						</span>
					</form>
					)
				: role && (
					<section className="dg-card">
						<ul className="dg-permission-grid">
							{actions.map(a => <li key={a} className={current.includes(a) ? 'dg-granted' : 'dg-denied'} title={describePermission(a, locale)}><Granted on={current.includes(a)} label={a} /> <code>{a}</code></li>)}
						</ul>
						<SourceOf item={role} />
					</section>
					)}
			{name && <ChangesOf client={client} keyOf={`role:${name}`} refresh={refresh} />}
		</div>
	)
}

/** The actions there are: of the gateway (and the roles of the administration that have each), and of a schema */
export const ActionsPage: React.FC<{ client: ManagementClient, refresh: number }> = ({ client, refresh }) => {
	const s = useSecurityTexts()
	const { locale } = usePrefs()
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const holders = (a: string) => (roles.value ?? []).filter(r => !r.removed && (r.config as AdminRole | undefined)?.actions?.includes(a)).map(r => r.name)
	return (
		<div className="dg-pane">
			<h2>{s.actions}</h2>
			<p className="dg-muted">{s.actionsNote}</p>
			{(roles.error ?? access.error) && <div className="dg-error" role="alert">{roles.error ?? access.error}</div>}
			<section className="dg-card">
				<h3>{s.gatewayActions}</h3>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{s.actions}</th><th /><th>{s.whoHasIt}</th></tr></thead>
					<tbody>{(access.value?.gatewayActions ?? []).map(a => <tr key={a}><td><code>{a}</code></td><td className="dg-wrap">{describePermission(a, locale)}</td><td>{holders(a).join(', ') || '—'}</td></tr>)}</tbody>
				</table></div>
			</section>
			<section className="dg-card">
				<h3>{s.schemaActions}</h3>
				<ul className="dg-list">{(access.value?.schemaActions ?? []).map(a => <li key={a}><code>{a}</code> · {describePermission(a, locale)}</li>)}</ul>
			</section>
		</div>
	)
}

// ─── roles and permissions of a schema ──────────────────────────────────────

/** The roles of a schema: the owner first; by role its stages, permissions and actions */
export const SchemaRolesPage: React.FC<{ client: ManagementClient, schema: string, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, schema, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const roles = useAdmin<ListedRole[]>(client, `/admin/schemas/${segment(schema)}/roles`, refresh)
	return (
		<div className="dg-pane">
			<div className="dg-card-head"><h2>{s.roles} · {schema || '/'}</h2><span className="dg-spacer" /><button type="button" className="dg-primary" onClick={onAdd}>{s.addRole}</button></div>
			<p className="dg-muted">{fill(s.rolesNote, { schema: schema || '/' })}</p>
			{roles.error && <div className="dg-error" role="alert">{roles.error}</div>}
			<div className="dg-table-scroll"><table className="dg-table">
				<thead><tr><th>{s.roleName}</th><th>{s.stages}</th><th>{s.permissions}</th><th>{s.actions}</th><th /></tr></thead>
				<tbody>
					{(roles.value ?? []).map(r => {
						const c = r.config as SchemaRole | undefined
						return (
							<tr key={r.name} aria-label={r.role} className={r.removed ? 'dg-muted' : undefined}>
								<td><button type="button" className="dg-link" onClick={() => onOpen(r.role)}><strong>{r.role}</strong></button></td>
								<td>{c?.stages.join(', ')}</td>
								<td className="dg-wrap">{r.builtIn ? s.everyEntity : c?.permissions.join(', ') || '—'}</td>
								<td className="dg-wrap">{c?.actions.join(', ') || '—'}</td>
								<td>{r.builtIn ? <span className="dg-chip">owner</span> : r.removed ? <span className="dg-chip">{s.remove}</span> : <SourceOf item={r} />}</td>
							</tr>
						)
					})}
				</tbody>
			</table></div>
		</div>
	)
}

/** A role of a schema: its stages, its permissions, its actions, its limits; the owner only shown */
export const SchemaRolePage: React.FC<{ client: ManagementClient, schema: string, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, schema, name, refresh, onSaved, onRemoved }) => {
	const s = useSecurityTexts()
	const { t, locale } = usePrefs()
	const base = `/admin/schemas/${segment(schema)}`
	const roles = useAdmin<ListedRole[]>(client, `${base}/roles`, refresh)
	const permissions = useAdmin<ListedPermission[]>(client, `${base}/permissions`, refresh)
	const scopes = useAdmin<Scope[]>(client, '/admin/scopes', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const role = roles.value?.find(r => r.role === name)
	const config = role?.config as SchemaRole | undefined
	const [draft, setDraft] = useState<SchemaRole & { name: string, maxRowsText: string, reason: string }>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const startEditing = () => {
		setDraft({ name: name ?? '', stages: [...(config?.stages ?? [])], permissions: [...(config?.permissions ?? [])], actions: [...(config?.actions ?? [])], maxRowsText: config?.maxRows ? String(config.maxRows) : '', ...(config?.approval ? { approval: config.approval } : {}), reason: '' })
		setError(undefined)
	}
	useEffect(() => { if (!name && !draft) startEditing() }, [name])
	const act = async (method: 'PUT' | 'DELETE' | 'POST', path: string, body: unknown, after: () => void) => {
		setBusy(true)
		try {
			const problem = await send(client, method, path, body)
			if (problem) setError(problem)
			else { setError(undefined); after() }
		} finally { setBusy(false) }
	}
	if (name && roles.value && !role) return <div className="dg-pane"><h2>{s.roleName}: {qualified(schema, name)}</h2><p className="dg-muted">{s.gone}</p></div>
	const stages = [...new Set(['*', ...((scopes.value ?? []).find(x => x.path === schema)?.stages ?? []), ...(draft?.stages ?? [])])]
	const permissionNames = (permissions.value ?? []).filter(p => !p.removed).map(p => p.permission)
	const actions = access.value?.schemaActions ?? []
	const save = (e: React.FormEvent) => {
		e.preventDefault()
		if (!draft?.name.trim()) return
		const body = { stages: draft.stages, permissions: draft.permissions, actions: draft.actions, ...(draft.maxRowsText.trim() ? { maxRows: Number(draft.maxRowsText) } : {}), ...(draft.approval ? { approval: 'writes' } : {}) }
		act('PUT', `${base}/roles/${encodeURIComponent(draft.name.trim())}`, { config: body, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) }, () => { setDraft(undefined); onSaved(draft.name.trim()) })
	}
	return (
		<div className="dg-pane">
			<div className="dg-card-head">
				<h2>{name ? `${s.roleName}: ${qualified(schema, name)}` : `${s.newRole} · ${schema || '/'}`}</h2>
				<span className="dg-spacer" />
				{name && !draft && !role?.builtIn && <ItemActions item={role} busy={busy} onEdit={startEditing}
					onRemove={() => act('DELETE', `${base}/roles/${encodeURIComponent(name)}`, undefined, onRemoved)}
					onRevert={() => act('POST', `${base}/roles/${encodeURIComponent(name)}/revert`, {}, () => onSaved(name))} />}
			</div>
			{(error ?? roles.error) && <div className="dg-error" role="alert">{error ?? roles.error}</div>}
			{role?.builtIn && <p className="dg-muted">{s.owner}</p>}
			{role?.removed && <p className="dg-muted">{s.removedNote}</p>}
			{draft
				? (
					<form className="dg-form" aria-label={s.save} onSubmit={save}>
						{!name && <label>{s.roleName}<input aria-label={s.roleName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} spellCheck={false} autoFocus /></label>}
						<fieldset><legend>{s.stages}</legend>
							{stages.map(x => <label key={x} className="dg-check"><input type="checkbox" checked={draft.stages.includes(x)} onChange={e => setDraft({ ...draft, stages: toggled(draft.stages, x, e.target.checked) })} /> {x === '*' ? s.everyStage : x}</label>)}
						</fieldset>
						<fieldset><legend>{s.permissions}</legend>
							{permissionNames.length ? permissionNames.map(p => <label key={p} className="dg-check"><input type="checkbox" checked={draft.permissions.includes(p)} onChange={e => setDraft({ ...draft, permissions: toggled(draft.permissions, p, e.target.checked) })} /> {p}</label>) : <span className="dg-muted">{s.none}</span>}
						</fieldset>
						<fieldset className="dg-permission-boxes"><legend>{s.actions}</legend>
							{actions.map(a => <label key={a} className="dg-check" title={describePermission(a, locale)}><input type="checkbox" checked={draft.actions.includes(a)} onChange={e => setDraft({ ...draft, actions: toggled(draft.actions, a, e.target.checked) })} /> <code>{a}</code></label>)}
						</fieldset>
						<label>{s.maxRows}<input aria-label={s.maxRows} value={draft.maxRowsText} onChange={e => setDraft({ ...draft, maxRowsText: e.target.value })} /></label>
						<label className="dg-check"><input type="checkbox" checked={draft.approval === 'writes'} onChange={e => setDraft({ ...draft, approval: e.target.checked ? 'writes' : undefined })} /> {s.approval}</label>
						<label>{s.reason}<input aria-label={s.reason} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
						<span className="dg-form-actions">
							<span className="dg-spacer" />
							{name && <button type="button" onClick={() => setDraft(undefined)}>{t.cancel}</button>}
							<button type="submit" className="dg-primary" disabled={busy || !draft.name.trim() || !draft.stages.length}>{s.save}</button>
						</span>
					</form>
					)
				: config && (
					<section className="dg-card">
						<dl className="dg-facts">
							<dt>{s.stages}</dt><dd>{config.stages.map(x => x === '*' ? s.everyStage : x).join(', ')}</dd>
							<dt>{s.permissions}</dt><dd>{role?.builtIn ? s.everyEntity : config.permissions.join(', ') || '—'}</dd>
							<dt>{s.actions}</dt><dd className="dg-wrap">{config.actions.join(', ') || '—'}</dd>
							<dt>{s.maxRows}</dt><dd>{config.maxRows ?? '—'}</dd>
							<dt>{s.approval}</dt><dd><Granted on={config.approval === 'writes'} label={s.approval} /></dd>
						</dl>
						{!role?.builtIn && <SourceOf item={role} />}
					</section>
					)}
			{name && !role?.builtIn && <ChangesOf client={client} keyOf={`role:${qualified(schema, name)}`} refresh={refresh} />}
		</div>
	)
}

/** The permissions of a schema: by permission, the entities it names */
export const SchemaPermissionsPage: React.FC<{ client: ManagementClient, schema: string, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, schema, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const permissions = useAdmin<ListedPermission[]>(client, `/admin/schemas/${segment(schema)}/permissions`, refresh)
	return (
		<div className="dg-pane">
			<div className="dg-card-head"><h2>{s.permissions} · {schema || '/'}</h2><span className="dg-spacer" /><button type="button" className="dg-primary" onClick={onAdd}>{s.addPermission}</button></div>
			<p className="dg-muted">{s.permissionsNote}</p>
			{permissions.error && <div className="dg-error" role="alert">{permissions.error}</div>}
			<div className="dg-table-scroll"><table className="dg-table">
				<thead><tr><th>{s.permissionName}</th><th>{s.entity}</th><th /></tr></thead>
				<tbody>
					{(permissions.value ?? []).map(p => (
						<tr key={p.name} aria-label={p.permission} className={p.removed ? 'dg-muted' : undefined}>
							<td><button type="button" className="dg-link" onClick={() => onOpen(p.permission)}><strong>{p.permission}</strong></button></td>
							<td className="dg-wrap">{Object.entries(p.config ?? {}).map(([e, a]) => `${e} (${[a.read ? 'r' : '', a.write ? 'w' : '', a.relations ? '+' : ''].join('')})`).join(', ')}</td>
							<td>{p.removed ? <span className="dg-chip">{s.remove}</span> : <SourceOf item={p} />}</td>
						</tr>
					))}
				</tbody>
			</table></div>
			{permissions.value && !permissions.value.length && <p className="dg-muted">{s.none}</p>}
		</div>
	)
}

/**
 * A permission of a schema: the entities of the schema (and '*', and the patterns it has) with the boxes Read, Write
 * and Relations
 */
export const PermissionPage: React.FC<{ client: ManagementClient, schema: string, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, schema, name, refresh, onSaved, onRemoved }) => {
	const s = useSecurityTexts()
	const { t } = usePrefs()
	const base = `/admin/schemas/${segment(schema)}`
	const permissions = useAdmin<ListedPermission[]>(client, `${base}/permissions`, refresh)
	const scopes = useAdmin<Scope[]>(client, '/admin/scopes', refresh)
	const permission = permissions.value?.find(p => p.permission === name)
	const [draft, setDraft] = useState<{ name: string, entities: Permission, added: string, reason: string }>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const startEditing = () => { setDraft({ name: name ?? '', entities: structuredClone(permission?.config ?? {}), added: '', reason: '' }); setError(undefined) }
	useEffect(() => { if (!name && !draft) startEditing() }, [name])
	const act = async (method: 'PUT' | 'DELETE' | 'POST', path: string, body: unknown, after: () => void) => {
		setBusy(true)
		try {
			const problem = await send(client, method, path, body)
			if (problem) setError(problem)
			else { setError(undefined); after() }
		} finally { setBusy(false) }
	}
	if (name && permissions.value && !permission) return <div className="dg-pane"><h2>{s.permissionName}: {qualified(schema, name)}</h2><p className="dg-muted">{s.gone}</p></div>
	const shown = draft?.entities ?? permission?.config ?? {}
	const entities = [...new Set(['*', ...((scopes.value ?? []).find(x => x.path === schema)?.entities ?? []), ...Object.keys(shown)])]
	const set = (entity: string, key: 'read' | 'write' | 'relations', on: boolean) => {
		if (!draft) return
		const current = draft.entities[entity] ?? { read: false, write: false }
		const next = { ...current, [key]: on }
		const entitiesNext = { ...draft.entities, [entity]: next }
		if (!next.read && !next.write) delete entitiesNext[entity]
		setDraft({ ...draft, entities: entitiesNext })
	}
	const save = (e: React.FormEvent) => {
		e.preventDefault()
		if (!draft?.name.trim()) return
		const body = Object.fromEntries(Object.entries(draft.entities).map(([entity, a]) => [entity, { read: a.read, write: a.write, ...(a.relations && entity !== '*' ? { relations: true } : {}) }]))
		act('PUT', `${base}/permissions/${encodeURIComponent(draft.name.trim())}`, { config: body, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) }, () => { setDraft(undefined); onSaved(draft.name.trim()) })
	}
	const editing = draft !== undefined
	return (
		<div className="dg-pane">
			<div className="dg-card-head">
				<h2>{name ? `${s.permissionName}: ${qualified(schema, name)}` : `${s.newPermission} · ${schema || '/'}`}</h2>
				<span className="dg-spacer" />
				{name && !draft && <ItemActions item={permission} busy={busy} onEdit={startEditing}
					onRemove={() => act('DELETE', `${base}/permissions/${encodeURIComponent(name)}`, undefined, onRemoved)}
					onRevert={() => act('POST', `${base}/permissions/${encodeURIComponent(name)}/revert`, {}, () => onSaved(name))} />}
			</div>
			<p className="dg-muted">{s.permissionsNote}</p>
			{(error ?? permissions.error ?? scopes.error) && <div className="dg-error" role="alert">{error ?? permissions.error ?? scopes.error}</div>}
			{permission?.removed && <p className="dg-muted">{s.removedNote}</p>}
			<form className="dg-form" aria-label={s.save} onSubmit={save}>
				{editing && !name && <label>{s.permissionName}<input aria-label={s.permissionName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} spellCheck={false} autoFocus /></label>}
				<div className="dg-table-scroll"><table className="dg-table dg-matrix">
					<thead><tr><th>{s.entity}</th><th>{s.read}</th><th>{s.write}</th><th title={s.relationsHint}>{s.relations}</th></tr></thead>
					<tbody>
						{entities.map(entity => {
							const a = shown[entity] ?? { read: false, write: false }
							const box = (key: 'read' | 'write' | 'relations') => editing
								? <input type="checkbox" aria-label={`${entity} ${s[key]}`} checked={!!a[key]} disabled={key === 'relations' && (entity === '*' || (!a.read && !a.write))} onChange={e => set(entity, key, e.target.checked)} />
								: <Granted on={!!a[key]} label={`${entity} ${s[key]}`} />
							return (
								<tr key={entity} aria-label={entity}>
									<td>{entity === '*' ? <><code>*</code> <span className="dg-muted">{s.everyEntity}</span></> : entity.includes('*') ? <code>{entity}</code> : entity}</td>
									<td>{box('read')}</td><td>{box('write')}</td><td>{entity !== '*' && box('relations')}</td>
								</tr>
							)
						})}
					</tbody>
				</table></div>
				{editing && (
					<>
						<span className="dg-form-actions">
							<input aria-label={s.addPattern} placeholder={s.patternHint} value={draft.added} onChange={e => setDraft({ ...draft, added: e.target.value })} spellCheck={false} />
							<button type="button" disabled={!draft.added.trim()} onClick={() => setDraft({ ...draft, entities: { ...draft.entities, [draft.added.trim()]: { read: true, write: false } }, added: '' })}>{s.addPattern}</button>
						</span>
						<label>{s.reason}<input aria-label={s.reason} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
						<span className="dg-form-actions">
							<span className="dg-spacer" />
							{name && <button type="button" onClick={() => setDraft(undefined)}>{t.cancel}</button>}
							<button type="submit" className="dg-primary" disabled={busy || !draft.name.trim() || !Object.keys(draft.entities).length}>{s.save}</button>
						</span>
					</>
				)}
			</form>
			{permission && !editing && <SourceOf item={permission} />}
			{name && <ChangesOf client={client} keyOf={`permission:${qualified(schema, name)}`} refresh={refresh} />}
		</div>
	)
}
