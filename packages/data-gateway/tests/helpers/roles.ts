// The users and the roles of a test (docs/DATA_GATEWAY_AUTHORIZATION.md): the only place a credential gets what it may do.
import { AuthorizationCatalog, RoleGrantsPort } from '../../src/lib/application/auth/authorizationCatalog'
import { AdminRoleConfig, PermissionConfig, RoleConfig, SchemaAuthorizationConfig, UserConfig } from '../../src/lib/domain/config/dataGatewayConfig'
import { GATEWAY_ACTIONS, Permission } from '../../src/lib/domain/auth/permission'
import { qualify } from '../../src/lib/domain/auth/names'
import { NodeSecrets } from '../../src/lib/infrastructure/output/auth/secrets'

/** A catalog of a test: its users, its roles of the administration and, by schema, its permissions and roles */
export const catalogOf = (config: {
	users?: Record<string, UserConfig>
	roles?: Record<string, AdminRoleConfig>
	schemas?: Record<string, Partial<SchemaAuthorizationConfig>>
} = {}): AuthorizationCatalog => new AuthorizationCatalog({
	authorization: { roles: config.roles ?? {}, users: config.users ?? {} },
	orm: { schemas: Object.entries(config.schemas ?? {}).map(([path, a]) => ({ path, authorization: { permissions: a.permissions ?? {}, roles: a.roles ?? {} } })) } as any
}, new NodeSecrets())

/** A credential of a test as it was before the users: what it may do, said by itself */
export interface OwnCredential {
	name: string
	value?: string
	username?: string
	password?: string
	permissions: Permission[]
	/** its view in every schema of the test (none: default, the domain) */
	view?: string
	approval?: 'writes'
	context?: Record<string, string | number | boolean>
	/** its stages (none: every stage) */
	stages?: string[]
}

/**
 * Each credential a user of its own name (basic: of its username) with a role of its own name in each schema of the test
 * (paths): read and write on every entity as its permissions say, the rest of them its actions; those of the gateway, a
 * role of the administration of its name. The users and the roles together: the catalog.
 */
export const ownRoles = (list: OwnCredential[], paths: string[] = ['']): { users: AuthorizationCatalog, roles: AuthorizationCatalog } => {
	const users: Record<string, UserConfig> = {}
	const admin: Record<string, AdminRoleConfig> = {}
	const schemas: Record<string, { permissions: Record<string, PermissionConfig>, roles: Record<string, RoleConfig> }> = Object.fromEntries(paths.map(p => [p, { permissions: {}, roles: {} }]))
	for (const c of list) {
		const role = c.name.replace(/[^A-Za-z0-9_-]/g, '_')
		const read = c.permissions.includes('read')
		const write = c.permissions.includes('write')
		const gateway = c.permissions.filter(p => GATEWAY_ACTIONS.includes(p))
		const actions = c.permissions.filter(p => p !== 'read' && p !== 'write' && !GATEWAY_ACTIONS.includes(p))
		for (const path of paths) {
			if (read || write) schemas[path].permissions[role] = { '*': { read, write } }
			if (read || write || actions.length) {
				schemas[path].roles[role] = { stages: c.stages ?? ['*'], permissions: read || write ? [role] : [], actions, ...(c.approval ? { approval: c.approval } : {}) }
			}
		}
		if (gateway.length) admin[role] = { actions: gateway }
		users[c.username ?? c.name] = {
			views: paths.map(p => qualify(p, c.view ?? 'default')),
			roles: [...(gateway.length ? [role] : []), ...paths.filter(p => schemas[p].roles[role]).map(p => qualify(p, role))],
			...(c.context ? { context: c.context } : {}),
			...(c.password !== undefined ? { password: c.password } : {}),
			...(c.value !== undefined ? { keys: [{ name: c.name, value: c.value }] } : {})
		}
	}
	const catalog = catalogOf({ users, roles: admin, schemas })
	return { users: catalog, roles: catalog }
}

/** A directory of schemas (inline or the edge router) that looks the roles up in the catalog */
export const withGrants = <T extends { grants?: RoleGrantsPort }>(directory: T, roles: RoleGrantsPort): T => {
	directory.grants = roles
	return directory
}
