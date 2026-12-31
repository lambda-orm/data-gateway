import type { MapEdge } from '@lambdaorm/ui'

/** What the dashboard of the roles reads of each connection: the views of its schemas, their roles and who has them */

/** what a role can do with an entity (or with a pattern of them), once its entries and those it extends are put together */
export interface Access {
	entity: string
	read: boolean
	write: boolean
	/** the rows it reads, and the ones it writes */
	readExp?: string
	writeExp?: string
	/** undefined: every one of the view */
	properties?: { name: string, read: boolean, write: boolean, readExp?: string }[]
}
/** what the gateway gives to a role, besides what its view does */
export interface Granted { actions?: string[], stages?: string[], [limit: string]: unknown }
export interface RoleInfo { name: string, description?: string, extends?: string, access: Access[], context: string[], granted?: Granted, users: string[] }
export interface ViewEntity { name: string, childs?: boolean, filter?: string, properties?: { name: string, exclude?: boolean, readExp?: string }[] }
export interface ViewInfo { name: string, description?: string, pii?: string, entities: ViewEntity[], roles: RoleInfo[], users: string[] }
export interface UserInfo { name: string, agent?: boolean, roles: string[] }
export interface RolesSchema {
	path: string
	status: string
	error?: string
	problem?: string
	/** its configuration can be read: what each role does is known, and not only its name */
	defined: boolean
	views: ViewInfo[]
	/** roles the gateway has for it that aren't in its views */
	loose: string[]
}
export interface RolesConnection {
	schemas: RolesSchema[]
	/** undefined: who is in can't see them (the permission roles) */
	users?: UserInfo[]
	adminRoles?: { name: string, actions: string[] }[]
	problem?: string
}

const escaped = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
const covers = (pattern: string, name: string) => pattern === name || (pattern.includes('*') && new RegExp(`^${pattern.split('*').map(escaped).join('.*')}$`).test(name))
/** the exact name first, then the longest pattern */
const weight = (pattern: string) => pattern.includes('*') ? pattern.replace(/\*/g, '').length : Infinity
const listOf = (value: unknown): any[] => Array.isArray(value) ? value.filter(v => v && typeof v === 'object') : []

/** the entries of a role in one: read and write add up; the rows and the properties, from the most specific that has them (docs/info/VIEWS_AUTHORIZATION.md §4) */
const combined = (entries: any[], entity: string): Access => {
	const own = entries.filter(e => covers(String(e.name), entity)).sort((a, b) => weight(String(b.name)) - weight(String(a.name)))
	const first = (key: string) => own.find(e => e[key] !== undefined)?.[key]
	const read = own.some(e => e.read === true || (e.readExp !== undefined && e.read !== false))
	const write = own.some(e => e.write === true || (e.writeExp !== undefined && e.write !== false))
	const properties = first('properties')
	return {
		entity,
		read,
		write,
		readExp: first('readExp'),
		writeExp: first('writeExp'),
		// one without read nor write has those of its entity
		properties: Array.isArray(properties)
			? listOf(properties).map(p => {
				const said = p.read !== undefined || p.write !== undefined || p.readExp !== undefined || p.writeExp !== undefined
				return { name: String(p.name), read: said ? p.read === true || p.readExp !== undefined : read, write: said ? p.write === true || p.writeExp !== undefined : write, readExp: p.readExp }
			})
			: undefined
	}
}

/** What a role can do, with what it takes from the one it extends */
export const accessOf = (roles: any[], name: string, before: string[] = []): Access[] => {
	const role = roles.find(r => r.name === name)
	if (!role || before.includes(name)) return []
	const parent = role.extends ? accessOf(roles, role.extends, [...before, name]) : []
	const entries = listOf(role.entities)
	const names = [...new Set([...parent.map(a => a.entity), ...entries.map(e => String(e.name))])]
	return names.map(entity => {
		const own = combined(entries, entity)
		const taken = parent.filter(a => covers(a.entity, entity)).sort((a, b) => weight(b.entity) - weight(a.entity))
		const from = <K extends 'readExp' | 'writeExp' | 'properties'>(key: K): Access[K] => own[key] ?? taken.find(a => a[key] !== undefined)?.[key]
		return { entity, read: own.read || taken.some(a => a.read), write: own.write || taken.some(a => a.write), readExp: from('readExp'), writeExp: from('writeExp'), properties: from('properties') }
	})
}

/** the values of the context that some expressions use: context.companyId */
export const contextOf = (value: unknown): string[] => [...new Set([...(JSON.stringify(value) ?? '').matchAll(/\bcontext\.([A-Za-z_]\w*)/g)].map(m => m[1]))]

/** <schema>.<view>.<role> of a user: what it has in a schema, the longest of the paths it starts with */
export const grantIn = (name: string, paths: string[]): { schema: string, role: string } | undefined => {
	const schema = paths.filter(p => name.startsWith(`${p || '/'}.`)).sort((a, b) => b.length - a.length)[0]
	return schema === undefined ? undefined : { schema, role: name.slice((schema || '/').length + 1) }
}
const OWNER = 'default.owner'
/** default is default.owner; * and view.*, every role of the schema and of the view */
const gives = (grant: string, role: string) => (grant === 'default' ? OWNER : grant) === role || (grant.includes('*') && covers(grant, role))

/**
 * The views of a schema with their roles. `views` are those of its configuration, or undefined when it can't be read:
 * then they are the ones that are known by name (view, or view.role).
 */
export const viewsOf = (path: string, paths: string[], views: unknown, names: string[], granted: { role: string, config?: Granted }[], users: UserInfo[]): { views: ViewInfo[], loose: string[] } => {
	const grants = users.flatMap(u => u.roles.map(r => ({ user: u.name, grant: grantIn(r, paths) }))).filter(g => g.grant?.schema === path)
	const usersOf = (role: string) => [...new Set(grants.filter(g => gives(g.grant!.role, role)).map(g => g.user))]
	const gatewayOf = (role: string) => granted.find(g => (g.role === 'default' ? OWNER : g.role) === role)?.config
	let found = listOf(views)
	if (views === undefined) {
		const byView = new Map<string, any>()
		for (const name of names) {
			const [view, role] = (name === 'default' ? OWNER : name).split('.')
			const at = byView.get(view) ?? { name: view, roles: [] }
			byView.set(view, at)
			if (role) at.roles.push({ name: role })
		}
		found = [...byView.values()]
	}
	// every schema has default with its role owner, written or not (known by name, only what who is in may use)
	const all = { name: '*' }
	const owner = { name: 'owner', entities: [{ ...all, read: true, write: true }] }
	if (views !== undefined && !found.some(v => v.name === 'default')) found = [{ name: 'default' }, ...found]
	found = found.map(v => v.name === 'default' && !listOf(v.roles).length ? { ...v, roles: [owner] } : v)
	const result = found.map((v): ViewInfo => {
		const roles = listOf(v.roles)
		const entities: ViewEntity[] = Array.isArray(v.entities) ? listOf(v.entities) : [all]
		return {
			name: String(v.name),
			description: v.description,
			pii: v.pii,
			entities,
			users: roles.length ? [] : usersOf(String(v.name)),
			roles: roles.map((r): RoleInfo => {
				const access = accessOf(roles, r.name)
				return { name: String(r.name), description: r.description, extends: r.extends, access, context: contextOf([access, entities]), granted: gatewayOf(`${v.name}.${r.name}`), users: usersOf(`${v.name}.${r.name}`) }
			})
		}
	})
	const known = new Set(result.flatMap(v => [v.name, ...v.roles.map(r => `${v.name}.${r.name}`)]))
	return { views: result, loose: granted.map(g => g.role).filter(r => !r.includes('*') && !known.has(r)) }
}

/** A node of the dashboard: what it is of */
export type RolesRef =
	| { kind: 'connection', connection: string }
	| { kind: 'schema', connection: string, schema: string }
	| { kind: 'view', connection: string, schema: string, view: string }
	| { kind: 'role', connection: string, schema: string, view: string, role: string }
export const ROLES_KINDS: RolesRef['kind'][] = ['connection', 'schema', 'view', 'role']
export const rolesIdOf = (ref: RolesRef): string => JSON.stringify([ref.kind, ref.connection, 'schema' in ref ? ref.schema : null, 'view' in ref ? ref.view : null, 'role' in ref ? ref.role : null])

export const rolesMapOf = (connections: { id: string }[], infos: Record<string, RolesConnection | undefined>): { refs: Map<string, RolesRef>, edges: MapEdge[] } => {
	const refs = new Map<string, RolesRef>()
	const edges: MapEdge[] = []
	const add = (ref: RolesRef, from?: string) => {
		const id = rolesIdOf(ref)
		refs.set(id, ref)
		if (from) edges.push({ source: from, target: id })
		return id
	}
	for (const { id: connection } of connections) {
		const root = add({ kind: 'connection', connection })
		for (const s of infos[connection]?.schemas ?? []) {
			const schema = add({ kind: 'schema', connection, schema: s.path }, root)
			for (const v of s.views) {
				const view = add({ kind: 'view', connection, schema: s.path, view: v.name }, schema)
				for (const r of v.roles) add({ kind: 'role', connection, schema: s.path, view: v.name, role: r.name }, view)
			}
		}
	}
	return { refs, edges }
}
