import type { ManagementClient } from './management'

/*
 * The users and the roles of a gateway as it says them: what its tree shows and what its pages (security.tsx, loaded when
 * one is opened) read.
 */

export interface Listed<T> { name: string, config?: T, source: 'yaml' | 'state', inYaml: boolean, agent?: boolean, removed?: boolean, updatedAt?: string, updatedBy?: string }
export interface ShownUser { roles: string[], context?: Record<string, string | number | boolean>, password: boolean, keys: string[] }

/** what the gateway adds to a role of λORM: none of its stages, the stage of the schema */
export interface SchemaRole { stages?: string[], actions: string[], maxRows?: number, maxTotalRows?: number, maxBytes?: number, maxQueriesPerMinute?: number, timeout?: number, approval?: 'writes' }

export interface AdminRole { actions: string[] }
export type ListedRole = Listed<SchemaRole | AdminRole> & { schema?: string, role: string, builtIn?: boolean }
/** a schema: its roles of λORM (view.role, a view, default), its stages and its entities */
export interface Scope { path: string, roles: string[], stages: string[], entities: string[] }

/** what the tree of a connection shows of its security */
export interface SecurityIndex {
	users: string[]
	adminRoles: string[]
	/** by the path of each schema: its roles of λORM and the entries of the gateway (default first) */
	schemas: Record<string, { roles: string[] }>
}

/** a route in one segment: iot%2Fv1; ~ the root */
export const segment = (schema: string) => schema === '' ? '~' : encodeURIComponent(schema)

export const failed = async (response: Response) => (await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`

export const read = async <T, >(client: ManagementClient, path: string): Promise<T> => {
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
