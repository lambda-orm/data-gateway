import React, { useCallback, useEffect, useState } from 'react'
import { Check, Minus, ShieldPlus, UserPlus } from 'lucide-react'
import { PageTools, useItemActions } from './pageBar'
import { ManagementClient } from './management'
import { usePrefs } from './shared'
import { SecurityTexts, securityTextsOf } from './securityTexts'
import { describePermission } from './permissions'

/*
 * The security of a gateway in the IDE (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1): its users (a role of λORM by schema),
 * its roles of the administration and its actions, the methods of authentication; by schema, what the gateway adds to
 * its roles of λORM (stages, actions, limits). What the YAML says and what the administration changed are shown
 * together; a change applies at once.
 */

// ─── what the gateway says ──────────────────────────────────────────────────

interface Listed<T> { name: string, config?: T, source: 'yaml' | 'state', inYaml: boolean, agent?: boolean, removed?: boolean, updatedAt?: string, updatedBy?: string }
interface ShownUser { roles: string[], context?: Record<string, string | number | boolean>, password: boolean, keys: string[] }
/** what the gateway adds to a role of λORM: none of its stages, the stage of the schema */
interface SchemaRole { stages?: string[], actions: string[], maxRows?: number, maxTotalRows?: number, maxBytes?: number, maxQueriesPerMinute?: number, timeout?: number, approval?: 'writes' }

/** the limits of a role as they are written in its form: a size as 1MB, a time as 10s; empty, no limit */
interface LimitsDraft { maxRows: string, maxTotalRows: string, maxBytes: string, maxQueriesPerMinute: string, timeout: string }
const LIMITS = ['maxRows', 'maxTotalRows', 'maxBytes', 'maxQueriesPerMinute', 'timeout'] as const
/** the largest unit that says it exactly */
const inUnits = (value: number, units: [string, number][]): string => {
	const [unit, size] = units.find(([, n]) => value % n === 0) ?? ['', 1]
	return `${value / size}${unit}`
}
const sizeText = (bytes: number): string => inUnits(bytes, [['GB', 1024 ** 3], ['MB', 1024 ** 2], ['KB', 1024]])
const timeText = (ms: number): string => inUnits(ms, [['h', 3_600_000], ['m', 60_000], ['s', 1000], ['ms', 1]])
const limitText = (key: typeof LIMITS[number], value?: number): string => !value ? '' : key === 'maxBytes' ? sizeText(value) : key === 'timeout' ? timeText(value) : String(value)
const limitsOf = (config?: SchemaRole): LimitsDraft => Object.fromEntries(LIMITS.map(k => [k, limitText(k, config?.[k])])) as unknown as LimitsDraft
const LIMIT_EXAMPLES: LimitsDraft = { maxRows: '1000', maxTotalRows: '10000', maxBytes: '1MB', maxQueriesPerMinute: '100', timeout: '10s' }
/** the limits of a role in one line of the list */
const limitsShown = (c: SchemaRole | undefined, s: SecurityTexts): string => [
	c?.maxRows && `${s.maxRows}: ${c.maxRows}`,
	c?.maxTotalRows && `${s.maxTotalRows}: ${c.maxTotalRows}`,
	c?.maxBytes && sizeText(c.maxBytes),
	c?.maxQueriesPerMinute && fill(s.perMinute, { count: String(c.maxQueriesPerMinute) }),
	c?.timeout && timeText(c.timeout)
].filter(Boolean).join(' · ') || '—'
interface AdminRole { actions: string[] }
type ListedRole = Listed<SchemaRole | AdminRole> & { schema?: string, role: string, builtIn?: boolean }
/** a schema: its roles of λORM (view.role, a view, default), its stages and its entities */
interface Scope { path: string, roles: string[], stages: string[], entities: string[] }
interface McpTool { name: string, server: 'schema' | 'management', title: string, permissions: string[], writes: boolean, requires: string[] }
interface AccessInfo { gatewayActions: string[], schemaActions: string[], tools?: McpTool[], toolsByPermission?: Record<string, string[]> }
interface Change { id: string, key: string, by: string, at: string, reason?: string, after?: unknown }

/** what the tree of a connection shows of its security */
export interface SecurityIndex {
	users: string[]
	adminRoles: string[]
	/** by the path of each schema: its roles of λORM and the entries of the gateway (default first) */
	schemas: Record<string, { roles: string[] }>
}

/** a route in one segment: iot%2Fv1; ~ the root */
const segment = (schema: string) => schema === '' ? '~' : encodeURIComponent(schema)
const qualified = (schema: string, name: string) => `${schema === '' ? '/' : schema}.${name}`
/** <schema>.<view>.<role>: the schema the longest of the paths that is a prefix, the rest a role of λORM; the root is / */
const splitIn = (name: string, paths: string[]): { schema: string, name: string } | undefined => {
	let found: { schema: string, name: string } | undefined
	for (const path of new Set(['', ...paths])) {
		const prefix = `${path === '' ? '/' : path}.`
		if (!name.startsWith(prefix)) continue
		const rest = name.slice(prefix.length)
		// view.role, a view, or a wildcard: view.* (every role of the view), * (every view and role of the schema)
		if (!/^([A-Za-z_][\w-]*(\.([A-Za-z_][\w-]*|\*))?|\*)$/.test(rest)) continue
		if (!found || path.length > found.schema.length) found = { schema: path, name: rest }
	}
	return found
}
/** the wildcards a user may have in a schema: * (every view and role) and <view>.* for each view that has roles */
const wildcardsOf = (roles: string[]): string[] => ['*', ...new Set(roles.filter(r => r.includes('.') && !r.startsWith('default.')).map(r => `${r.split('.')[0]}.*`))]
/** a role of the administration: without a dot */
const isAdminRole = (name: string) => !name.includes('.')
const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
const failed = async (response: Response) => (await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`

const read = async <T, >(client: ManagementClient, path: string): Promise<T> => {
	const response = await client.fetch(`${client.base}${path}`)
	if (!response.ok) throw new Error(await failed(response))
	return response.json()
}

/** the users and the roles of a gateway, for its tree (with the action roles) */
export const loadSecurity = async (client: ManagementClient): Promise<SecurityIndex> => {
	const [users, roles, scopes] = await Promise.all([
		read<Listed<ShownUser>[]>(client, '/admin/users'),
		read<ListedRole[]>(client, '/admin/roles'),
		read<Scope[]>(client, '/admin/scopes')
	])
	const schemas = Object.fromEntries(await Promise.all(scopes.map(async s => {
		const schemaRoles = await read<ListedRole[]>(client, `/admin/schemas/${segment(s.path)}/roles`).catch(() => [])
		return [s.path, { roles: [...new Set([...schemaRoles.map(r => r.role), ...s.roles])] as string[] }] as [string, { roles: string[] }]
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

/** what the administration changed of an item of the YAML can be left */
const revertible = (item?: Listed<unknown>) => item?.source === 'state' && item.inYaml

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
			{[item.agent ? s.fromAgents : item.inYaml ? s.fromConfig : undefined, item.source === 'state' ? `${s.fromState}${item.updatedBy ? ` · ${fill(s.changedBy, { name: item.updatedBy, time: when(item.updatedAt!) })}` : ''}` : undefined].filter(Boolean).join(' · ')}
		</span>
	)
}

/** the changes of one item (user:ana, role:shop.crm.company) */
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

const toggled = (list: string[], x: string, on: boolean) => on ? [...new Set([...list, x])] : list.filter(y => y !== x)

// ─── users ──────────────────────────────────────────────────────────────────

/** Users: each with its roles (one by schema, and of the administration), whether it has a password and its keys */
export const UsersPage: React.FC<{ client: ManagementClient, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const users = useAdmin<Listed<ShownUser>[]>(client, '/admin/users', refresh)
	return (
		<div className="dg-pane">
			<h2>{s.users}</h2>
			<PageTools tools={[{ label: s.addUser, icon: UserPlus, run: onAdd }]} />
			<p className="dg-muted">{s.usersNote}</p>
			{users.error && <div className="dg-error" role="alert">{users.error}</div>}
			<div className="dg-table-scroll"><table className="dg-table">
				<thead><tr><th>{s.userName}</th><th>{s.roles}</th><th>{s.password}</th><th>{s.keys}</th><th /></tr></thead>
				<tbody>
					{(users.value ?? []).map(u => (
						<tr key={u.name} aria-label={u.name} className={u.removed ? 'dg-muted' : undefined}>
							<td><button type="button" className="dg-link" onClick={() => onOpen(u.name)}><strong>{u.name}</strong></button></td>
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
	/** by schema, its role of λORM ('' none) */
	/** by schema, its roles of λORM (view.role) */
	schemaRoles: Record<string, string[]>
	/** its roles of the administration */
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
 * A user: its role in each schema (one, among the roles of λORM of the schema), its roles of the administration, its
 * context, its password and its keys. A new key is shown once.
 */
export const UserPage: React.FC<{ client: ManagementClient, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, name, refresh, onSaved, onRemoved }) => {
	const s = useSecurityTexts()
	const { t } = usePrefs()
	const users = useAdmin<Listed<ShownUser>[]>(client, '/admin/users', refresh)
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const scopes = useAdmin<Scope[]>(client, '/admin/scopes', refresh)
	const known = (scopes.value ?? []).map(x => x.path)
	const user = users.value?.find(u => u.name === name)
	const [draft, setDraft] = useState<UserDraft>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const [newKey, setNewKey] = useState('')
	const [created, setCreated] = useState<{ name: string, value: string }>()
	const paths = [...new Set(known)]
	/** its roles of λORM in a schema, of a list of names, by name (the first, the one it works with unless it chooses) */
	const rolesIn = (path: string, list: string[]) => list.map(r => isAdminRole(r) ? undefined : splitIn(r, known)).filter(q => q?.schema === path).map(q => q!.name).sort()
	const startEditing = () => {
		const c = user?.config
		setDraft({
			name: name ?? '',
			schemaRoles: Object.fromEntries(paths.map(p => [p, rolesIn(p, c?.roles ?? [])])),
			roles: (c?.roles ?? []).filter(isAdminRole),
			context: contextText(c?.context),
			password: '',
			noPassword: false,
			keys: [...(c?.keys ?? [])],
			reason: ''
		})
		setError(undefined)
	}
	useEffect(() => { if (!name && scopes.value && !draft) startEditing() }, [name, scopes.value])
	const save = async (): Promise<boolean> => {
		if (!draft?.name.trim()) return false
		setBusy(true)
		try {
			const context = contextOf(draft.context)
			const config = {
				// its roles of the administration, its role in each schema, and those of schemas it doesn't serve now
				roles: [...draft.roles, ...Object.entries(draft.schemaRoles).flatMap(([p, list]) => list.map(v => qualified(p, v))), ...(user?.config?.roles ?? []).filter(r => !isAdminRole(r) && !splitIn(r, known))],
				...(context ? { context } : {}),
				...(draft.noPassword ? { password: null } : draft.password ? { password: draft.password } : {}),
				...(name ? { keys: draft.keys } : {})
			}
			const problem = await send(client, 'PUT', `/admin/users/${encodeURIComponent(draft.name.trim())}`, { config, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) })
			if (problem) { setError(problem); return false }
			setDraft(undefined)
			setError(undefined)
			onSaved(draft.name.trim())
			return true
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
	const bar = useItemActions({
		name: `${s.userName}: ${name ?? ''}`,
		draft,
		busy,
		valid: !!draft?.name.trim(),
		onSave: save,
		...(name
			? {
					onCancel: () => { setDraft(undefined); setError(undefined) },
					...(user && !user.removed ? { onEdit: startEditing, onRemove: () => { void act('DELETE', `/admin/users/${encodeURIComponent(name)}`, () => { users.reload(); onRemoved() }) } } : {}),
					...(revertible(user) ? { onRevert: () => { void act('POST', `/admin/users/${encodeURIComponent(name)}/revert`, () => { users.reload(); onSaved(name) }) } } : {})
				}
			: {})
	})
	if (name && users.value && !user) return <div className="dg-pane"><h2>{s.userName}: {name}</h2><p className="dg-muted">{s.gone}</p></div>
	const adminRoles = (roles.value ?? []).filter(r => !r.removed).map(r => r.role)
	const c = user?.config
	const rolesOf = (path: string) => (scopes.value ?? []).find(x => x.path === path)?.roles ?? []

	const details = c && (
		<>
			<section className="dg-card">
				<h3>{s.rolesBySchema}</h3>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{t.schema}</th><th>{s.roleName}</th></tr></thead>
					<tbody>
						{paths.map(p => {
							const its = rolesIn(p, c.roles)
							return (
								<tr key={p} aria-label={p || '/'}>
									<td><strong>{p || '/'}</strong></td>
									<td>{its.length ? its.join(', ') : <span className="dg-muted">{s.noRole}</span>}</td>
								</tr>
							)
						})}
					</tbody>
				</table></div>
			</section>
			<section className="dg-card">
				<dl className="dg-facts">
					<dt>{s.adminRoles}</dt><dd>{c.roles.filter(isAdminRole).join(', ') || '—'}</dd>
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
		<form className="dg-form" onSubmit={e => { e.preventDefault(); void save() }} aria-label={s.save}>
			{!name && <label>{s.userName}<input aria-label={s.userName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} spellCheck={false} autoFocus /></label>}
			<fieldset>
				<legend>{s.rolesBySchema}</legend>
				<span className="dg-muted">{s.rolesBySchemaHint}</span>
				{paths.map(p => (
					<div key={p} className="dg-schema-scope" aria-label={p || '/'}>
						<strong>{p || '/'}</strong>
						<div>
							{[...new Set([...rolesOf(p), ...wildcardsOf(rolesOf(p)), ...(draft.schemaRoles[p] ?? [])])].sort().map(v => (
								<label key={v} className="dg-check">
									<input type="checkbox" aria-label={`${p || '/'} ${v}`} checked={(draft.schemaRoles[p] ?? []).includes(v)}
										onChange={e => setDraft({ ...draft, schemaRoles: { ...draft.schemaRoles, [p]: toggled(draft.schemaRoles[p] ?? [], v, e.target.checked).sort() } })} /> {v}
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
			{/* Enter saves too */}
			<button type="submit" hidden disabled={busy || !draft.name.trim()} />
		</form>
	)

	return (
		<div className="dg-pane">
			<h2>{name ? `${s.userName}: ${name}` : s.newUser}</h2>
			{bar}
			{(error ?? users.error ?? scopes.error) && <div className="dg-error" role="alert">{error ?? users.error ?? scopes.error}</div>}
			{user?.removed && <p className="dg-muted">{s.removedNote}</p>}
			{draft ? form : details}
			{name && <ChangesOf client={client} keyOf={`user:${name}`} refresh={refresh} />}
		</div>
	)
}

// ─── roles of the administration ────────────────────────────────────────────

/** The roles of the administration: by role, its actions (those of the gateway) */
/** A new key of a user, chosen here: its value is shown only once */
export const NewKeyPage: React.FC<{ client: ManagementClient, users: string[], onCreated: () => void }> = ({ client, users, onCreated }) => {
	const s = useSecurityTexts()
	const [chosen, setChosen] = useState('')
	const [name, setName] = useState('')
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const [created, setCreated] = useState<{ user: string, name: string, value: string }>()
	const user = users.includes(chosen) ? chosen : users[0] ?? ''
	const create = async () => {
		if (!user || !name.trim() || busy) return
		setBusy(true)
		setError(undefined)
		try {
			const response = await client.fetch(`${client.base}/admin/users/${encodeURIComponent(user)}/keys`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim() }) })
			if (!response.ok) { setError(await failed(response)); return }
			setCreated({ user, ...await response.json() })
			setName('')
			onCreated()
		} catch (e: any) { setError(e?.message ?? String(e)) } finally { setBusy(false) }
	}
	return (
		<div className="dg-pane">
			<h2>{s.newKey}</h2>
			<form className="dg-form" aria-label={s.newKey} onSubmit={e => { e.preventDefault(); void create() }}>
				<label>{s.userName}
					<select aria-label={s.userName} value={user} onChange={e => setChosen(e.target.value)}>{users.map(u => <option key={u} value={u}>{u}</option>)}</select>
				</label>
				<label>{s.keyName}<input aria-label={s.keyName} value={name} onChange={e => setName(e.target.value)} spellCheck={false} autoFocus /></label>
				<div className="dg-form-actions"><button type="submit" className="dg-primary" disabled={busy || !user || !name.trim()}>{s.createKey}</button></div>
			</form>
			{error && <div className="dg-error" role="alert">{error}</div>}
			{created && <p role="status">{created.user} · <strong>{created.name}</strong>: <code className="dg-secret">{created.value}</code> · <span className="dg-muted">{s.keyCreated}</span></p>}
		</div>
	)
}

export const AdminRolesPage: React.FC<{ client: ManagementClient, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const actions = access.value?.gatewayActions ?? []
	return (
		<div className="dg-pane">
			<h2>{s.adminRoles}</h2>
			<PageTools tools={[{ label: s.addRole, icon: ShieldPlus, run: onAdd }]} />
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
	const { locale } = usePrefs()
	const roles = useAdmin<ListedRole[]>(client, '/admin/roles', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const role = roles.value?.find(r => r.name === name)
	const [draft, setDraft] = useState<{ name: string, actions: string[], reason: string }>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const startEditing = () => { setDraft({ name: name ?? '', actions: [...((role?.config as AdminRole | undefined)?.actions ?? [])], reason: '' }); setError(undefined) }
	useEffect(() => { if (!name && !draft) startEditing() }, [name])
	const act = async (method: 'PUT' | 'DELETE' | 'POST', path: string, body: unknown, after: () => void): Promise<boolean> => {
		setBusy(true)
		try {
			const problem = await send(client, method, path, body)
			if (problem) setError(problem)
			else { setError(undefined); after() }
			return !problem
		} finally { setBusy(false) }
	}
	const save = async (): Promise<boolean> => !!draft?.name.trim() && draft.actions.length > 0 &&
		act('PUT', `/admin/roles/${encodeURIComponent(draft.name.trim())}`, { config: { actions: draft.actions }, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) }, () => { setDraft(undefined); onSaved(draft.name.trim()) })
	const bar = useItemActions({
		name: `${s.roleName}: ${name ?? ''}`,
		draft,
		busy,
		valid: !!draft?.name.trim() && draft.actions.length > 0,
		onSave: save,
		...(name
			? {
					onCancel: () => { setDraft(undefined); setError(undefined) },
					...(role && !role.removed ? { onEdit: startEditing, onRemove: () => { void act('DELETE', `/admin/roles/${encodeURIComponent(name)}`, undefined, onRemoved) } } : {}),
					...(revertible(role) ? { onRevert: () => { void act('POST', `/admin/roles/${encodeURIComponent(name)}/revert`, {}, () => onSaved(name)) } } : {})
				}
			: {})
	})
	if (name && roles.value && !role) return <div className="dg-pane"><h2>{s.roleName}: {name}</h2><p className="dg-muted">{s.gone}</p></div>
	const actions = access.value?.gatewayActions ?? []
	const current = (role?.config as AdminRole | undefined)?.actions ?? []
	return (
		<div className="dg-pane">
			<h2>{name ? `${s.adminRoles}: ${name}` : s.newRole}</h2>
			{bar}
			{(error ?? roles.error) && <div className="dg-error" role="alert">{error ?? roles.error}</div>}
			{role?.removed && <p className="dg-muted">{s.removedNote}</p>}
			{draft
				? (
					<form className="dg-form" aria-label={s.save} onSubmit={e => { e.preventDefault(); void save() }}>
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
						<button type="submit" hidden disabled={busy || !draft.name.trim() || !draft.actions.length} />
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
	const toolsOf = (a: string) => access.value?.toolsByPermission?.[a] ?? []
	const toolList = (names: string[]) => names.length ? <span className="dg-wrap">{names.map((n, i) => <React.Fragment key={n}>{i > 0 && ' '}<code>{n}</code></React.Fragment>)}</span> : '—'
	const dataActions = ['read', 'write']
	return (
		<div className="dg-pane">
			<h2>{s.actions}</h2>
			<p className="dg-muted">{s.actionsNote}</p>
			{(roles.error ?? access.error) && <div className="dg-error" role="alert">{roles.error ?? access.error}</div>}
			<section className="dg-card">
				<h3>{s.gatewayActions}</h3>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{s.actions}</th><th /><th>{s.whoHasIt}</th><th>{s.tools}</th></tr></thead>
					<tbody>{(access.value?.gatewayActions ?? []).map(a => <tr key={a}><td><code>{a}</code></td><td className="dg-wrap">{describePermission(a, locale)}</td><td>{holders(a).join(', ') || '—'}</td><td>{toolList(toolsOf(a))}</td></tr>)}</tbody>
				</table></div>
			</section>
			<section className="dg-card">
				<h3>{s.schemaActions}</h3>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{s.actions}</th><th /><th>{s.tools}</th></tr></thead>
					<tbody>{[...dataActions, ...(access.value?.schemaActions ?? [])].map(a => <tr key={a}><td><code>{a}</code></td><td className="dg-wrap">{describePermission(a, locale)}</td><td>{toolList(toolsOf(a))}</td></tr>)}</tbody>
				</table></div>
			</section>
			{access.value?.tools && <section className="dg-card">
				<h3>{s.tools}</h3>
				<p className="dg-muted">{s.toolsNote}</p>
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{s.tools}</th><th>{s.server}</th><th>{s.permissions}</th><th>{s.requires}</th></tr></thead>
					<tbody>{access.value.tools.map(t => <tr key={`${t.server}:${t.name}`}>
						<td><code>{t.name}</code>{t.writes && ' ✎'}<div className="dg-muted">{t.title}</div></td>
						<td>{t.server}</td>
						<td>{t.permissions.length ? toolList(t.permissions) : s.anyCredential}</td>
						<td className="dg-wrap">{t.requires.join(', ') || '—'}</td>
					</tr>)}</tbody>
				</table></div>
			</section>}
		</div>
	)
}

// ─── roles of a schema ──────────────────────────────────────────────────────

/**
 * The roles of a schema: those of λORM (its lambdaORM.yaml) and what the gateway adds to them; default first. A role
 * without an entry works in the stage of the schema, without actions.
 */
export const SchemaRolesPage: React.FC<{ client: ManagementClient, schema: string, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, schema, refresh, onOpen, onAdd }) => {
	const s = useSecurityTexts()
	const roles = useAdmin<ListedRole[]>(client, `/admin/schemas/${segment(schema)}/roles`, refresh)
	const scopes = useAdmin<Scope[]>(client, '/admin/scopes', refresh)
	const entries = new Set((roles.value ?? []).map(r => r.role))
	const plain = ((scopes.value ?? []).find(x => x.path === schema)?.roles ?? []).filter(r => !entries.has(r) && !entries.has(r.split('.')[0]))
	// the roles of the agents the gateway gives read through the view agents of the lambdaORM.yaml: without it, nothing
	const lambdaRoles = (scopes.value ?? []).find(x => x.path === schema)?.roles
	const withoutView = lambdaRoles !== undefined && (roles.value ?? []).some(r => r.agent) && !lambdaRoles.some(r => r.startsWith('agents.'))
	const [viewBusy, setViewBusy] = useState(false)
	const [viewError, setViewError] = useState<string>()
	const addView = async () => {
		setViewBusy(true)
		try {
			const error = await send(client, 'POST', `/admin/workspaces/${segment(schema)}/agents-view`)
			setViewError(error)
			if (!error) { scopes.reload(); roles.reload() }
		} finally { setViewBusy(false) }
	}
	return (
		<div className="dg-pane">
			<h2>{s.roles} · {schema || '/'}</h2>
			<PageTools tools={[{ label: s.addRole, icon: ShieldPlus, run: onAdd }]} />
			<p className="dg-muted">{fill(s.rolesNote, { schema: schema || '/' })}</p>
			{(roles.error ?? scopes.error) && <div className="dg-error" role="alert">{roles.error ?? scopes.error}</div>}
			{withoutView && (
				<section className="dg-card" aria-label={s.agentsView}>
					<div className="dg-card-head"><h3>{s.agentsView}</h3><span className="dg-spacer" /><button type="button" disabled={viewBusy} onClick={() => { void addView() }}>{s.addAgentsView}</button></div>
					<p className="dg-muted">{s.agentsViewNote}</p>
					{viewError && <div className="dg-error" role="alert">{viewError}</div>}
				</section>
			)}
			<div className="dg-table-scroll"><table className="dg-table">
				<thead><tr><th>{s.roleName}</th><th>{s.stages}</th><th>{s.actions}</th><th>{s.limits}</th><th /></tr></thead>
				<tbody>
					{(roles.value ?? []).map(r => {
						const c = r.config as SchemaRole | undefined
						return (
							<tr key={r.name} aria-label={r.role} className={r.removed ? 'dg-muted' : undefined}>
								<td><button type="button" className="dg-link" onClick={() => onOpen(r.role)}><strong>{r.role}</strong></button></td>
								<td>{c?.stages?.length ? c.stages.map(x => x === '*' ? s.everyStage : x).join(', ') : s.schemaStage}</td>
								<td className="dg-wrap">{c?.actions.join(', ') || '—'}</td>
								<td>{limitsShown(c, s)}</td>
								<td>{r.builtIn ? <span className="dg-chip">default.owner</span> : r.removed ? <span className="dg-chip">{s.remove}</span> : <SourceOf item={r} />}</td>
							</tr>
						)
					})}
				</tbody>
			</table></div>
			{plain.length > 0 && (
				<section className="dg-card">
					<h3>{s.plainRoles}</h3>
					<p className="dg-muted">{s.plainRolesNote}</p>
					<ul className="dg-list">{plain.map(r => <li key={r}><button type="button" className="dg-link" onClick={() => onOpen(r)}>{r}</button></li>)}</ul>
				</section>
			)}
		</div>
	)
}

/**
 * What the gateway adds to a role of λORM of a schema (or to a view, for each of its roles without an entry): its stages,
 * its actions, its limits; default only shown. What the role reads and writes is of its lambdaORM.yaml.
 */
export const SchemaRolePage: React.FC<{ client: ManagementClient, schema: string, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, schema, name, refresh, onSaved, onRemoved }) => {
	const s = useSecurityTexts()
	const { locale } = usePrefs()
	const base = `/admin/schemas/${segment(schema)}`
	const roles = useAdmin<ListedRole[]>(client, `${base}/roles`, refresh)
	const scopes = useAdmin<Scope[]>(client, '/admin/scopes', refresh)
	const access = useAdmin<AccessInfo>(client, '/admin/access', refresh)
	const role = roles.value?.find(r => r.role === name)
	const config = role?.config as SchemaRole | undefined
	const [draft, setDraft] = useState<{ name: string, stages: string[], actions: string[], approval?: 'writes', limits: LimitsDraft, reason: string }>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	const startEditing = () => {
		setDraft({ name: name ?? '', stages: [...(config?.stages ?? [])], actions: [...(config?.actions ?? [])], limits: limitsOf(config), ...(config?.approval ? { approval: config.approval } : {}), reason: '' })
		setError(undefined)
	}
	useEffect(() => { if (!name && !draft) startEditing() }, [name])
	const act = async (method: 'PUT' | 'DELETE' | 'POST', path: string, body: unknown, after: () => void): Promise<boolean> => {
		setBusy(true)
		try {
			const problem = await send(client, method, path, body)
			if (problem) setError(problem)
			else { setError(undefined); after() }
			return !problem
		} finally { setBusy(false) }
	}
	const scope = (scopes.value ?? []).find(x => x.path === schema)
	// a role of λORM without an entry: not listed by the gateway, but there
	const known = !!name && !!scope?.roles.includes(name)
	const save = async (): Promise<boolean> => {
		if (!draft?.name.trim()) return false
		const body = { ...(draft.stages.length ? { stages: draft.stages } : {}), actions: draft.actions, ...Object.fromEntries(LIMITS.filter(k => draft.limits[k].trim()).map(k => [k, draft.limits[k].trim()])), ...(draft.approval ? { approval: 'writes' } : {}) }
		return act('PUT', `${base}/roles/${encodeURIComponent(draft.name.trim())}`, { config: body, ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}) }, () => { setDraft(undefined); onSaved(draft.name.trim()) })
	}
	const bar = useItemActions({
		name: `${s.roleName}: ${qualified(schema, name ?? '')}`,
		draft,
		busy,
		valid: !!draft?.name.trim(),
		...(role?.builtIn ? {} : { onSave: save }),
		...(name && !role?.builtIn
			? {
					onCancel: () => { setDraft(undefined); setError(undefined) },
					// a role of λORM without an entry of the gateway is edited (its entry is made), not removed
					...((role ? !role.removed : known) ? { onEdit: startEditing } : {}),
					...(role && !role.removed ? { onRemove: () => { void act('DELETE', `${base}/roles/${encodeURIComponent(name)}`, undefined, onRemoved) } } : {}),
					...(revertible(role) ? { onRevert: () => { void act('POST', `${base}/roles/${encodeURIComponent(name)}/revert`, {}, () => onSaved(name)) } } : {})
				}
			: {})
	})
	if (name && roles.value && !role && !known) return <div className="dg-pane"><h2>{s.roleName}: {qualified(schema, name)}</h2><p className="dg-muted">{s.gone}</p></div>
	const stages = [...new Set(['*', ...(scope?.stages ?? []), ...(draft?.stages ?? [])])]
	// the roles of λORM of the schema, and its views with roles (an entry for each of their roles)
	const candidates = [...new Set([...(scope?.roles ?? []).filter(r => r !== 'default'), ...(scope?.roles ?? []).filter(r => r.includes('.')).map(r => r.split('.')[0])])].sort()
	const actions = access.value?.schemaActions ?? []
	return (
		<div className="dg-pane">
			<h2>{name ? `${s.roleName}: ${qualified(schema, name)}` : `${s.newRole} · ${schema || '/'}`}</h2>
			{bar}
			<p className="dg-muted">{s.roleOfOrmNote}</p>
			{(error ?? roles.error) && <div className="dg-error" role="alert">{error ?? roles.error}</div>}
			{role?.builtIn && <p className="dg-muted">{s.owner}</p>}
			{role?.removed && <p className="dg-muted">{s.removedNote}</p>}
			{draft
				? (
					<form className="dg-form" aria-label={s.save} onSubmit={e => { e.preventDefault(); void save() }}>
						{!name && (
							<label>{s.roleName}
								<select aria-label={s.roleName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} autoFocus>
									<option value="">—</option>
									{candidates.map(r => <option key={r} value={r}>{r}</option>)}
								</select>
							</label>
						)}
						<fieldset><legend>{s.stages}</legend>
							<span className="dg-muted">{s.stagesHint}</span>
							{stages.map(x => <label key={x} className="dg-check"><input type="checkbox" checked={draft.stages.includes(x)} onChange={e => setDraft({ ...draft, stages: toggled(draft.stages, x, e.target.checked) })} /> {x === '*' ? s.everyStage : x}</label>)}
						</fieldset>
						<fieldset className="dg-permission-boxes"><legend>{s.actions}</legend>
							{actions.map(a => <label key={a} className="dg-check" title={describePermission(a, locale)}><input type="checkbox" checked={draft.actions.includes(a)} onChange={e => setDraft({ ...draft, actions: toggled(draft.actions, a, e.target.checked) })} /> <code>{a}</code></label>)}
						</fieldset>
						<fieldset><legend>{s.limits}</legend>
							<span className="dg-muted">{s.limitsNote}</span>
							{LIMITS.map(k => <label key={k}>{s[k]}<input aria-label={s[k]} placeholder={LIMIT_EXAMPLES[k]} value={draft.limits[k]} onChange={e => setDraft({ ...draft, limits: { ...draft.limits, [k]: e.target.value } })} /></label>)}
						</fieldset>
						<label className="dg-check"><input type="checkbox" checked={draft.approval === 'writes'} onChange={e => setDraft({ ...draft, approval: e.target.checked ? 'writes' : undefined })} /> {s.approval}</label>
						<label>{s.reason}<input aria-label={s.reason} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
						<button type="submit" hidden disabled={busy || !draft.name.trim()} />
					</form>
					)
				: (
					<section className="dg-card">
						<dl className="dg-facts">
							<dt>{s.stages}</dt><dd>{config?.stages?.length ? config.stages.map(x => x === '*' ? s.everyStage : x).join(', ') : s.schemaStage}</dd>
							<dt>{s.actions}</dt><dd className="dg-wrap">{config?.actions.join(', ') || '—'}</dd>
							{LIMITS.map(k => <React.Fragment key={k}><dt>{s[k]}</dt><dd>{limitText(k, config?.[k]) || '—'}</dd></React.Fragment>)}
							<dt>{s.approval}</dt><dd><Granted on={config?.approval === 'writes'} label={s.approval} /></dd>
						</dl>
						{role && !role.builtIn && <SourceOf item={role} />}
					</section>
					)}
			{name && !role?.builtIn && <ChangesOf client={client} keyOf={`role:${qualified(schema, name)}`} refresh={refresh} />}
		</div>
	)
}
