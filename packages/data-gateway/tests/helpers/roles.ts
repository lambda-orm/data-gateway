// The users and the roles of a test (docs/DATA_GATEWAY_AUTHORIZATION.md): the only place a credential gets what it may do.
import { AuthorizationCatalog, RoleGrantsPort } from '../../src/lib/application/auth/authorizationCatalog'
import { AdminRoleConfig, RoleConfig, SchemaAuthorizationConfig, UserConfig } from '../../src/lib/domain/config/dataGatewayConfig'
import { GATEWAY_ACTIONS, Permission } from '../../src/lib/domain/auth/permission'
import { AccessMap, FULL_ACCESS } from '../../src/lib/domain/auth/access'
import { qualify } from '../../src/lib/domain/auth/names'
import { NodeSecrets } from '../../src/lib/infrastructure/output/auth/secrets'

/** A catalog of a test: its users, its roles of the administration and, by schema, what the gateway adds to its roles of λORM */
export const catalogOf = (config: {
	users?: Record<string, UserConfig>
	roles?: Record<string, AdminRoleConfig>
	schemas?: Record<string, Partial<SchemaAuthorizationConfig>>
} = {}): AuthorizationCatalog => new AuthorizationCatalog({
	authorization: { roles: config.roles ?? {}, users: config.users ?? {} },
	orm: { schemas: Object.entries(config.schemas ?? {}).map(([path, a]) => ({ path, authorization: { roles: a.roles ?? {}, context: a.context ?? {} } })) } as any
}, new NodeSecrets())

/** A credential of a test as it was before the users: what it may do, said by itself */
export interface OwnCredential {
	name: string
	value?: string
	username?: string
	password?: string
	permissions: Permission[]
	approval?: 'writes'
	context?: Record<string, string | number | boolean>
	/** its stages (none: every stage) */
	stages?: string[]
}

/** what a role of λORM of a test reads and writes, by its name: <name>.rw both, <name>.r reads, <name>.n nothing */
const OWN_ROLE = /\.(rw|r|n)$/
export const TEST_ACCESS = (view: string): AccessMap => {
	const kind = OWN_ROLE.exec(view)?.[1]
	if (kind === 'rw') return { '*': { read: true, write: true } }
	if (kind === 'r') return { '*': { read: true, write: false } }
	if (kind === 'n') return {}
	return FULL_ACCESS
}

/**
 * Each credential a user of its own name (basic: of its username) with, in each schema of the test (paths), a role of λORM
 * of its own name that reads and writes as its permissions say (<name>.rw, .r, .n: TEST_ACCESS), and the rest of them its
 * actions; those of the gateway, a role of the administration of its name. The users and the roles together: the catalog.
 */
export const ownRoles = (list: OwnCredential[], paths: string[] = ['']): { users: AuthorizationCatalog, roles: AuthorizationCatalog } => {
	const users: Record<string, UserConfig> = {}
	const admin: Record<string, AdminRoleConfig> = {}
	const schemas: Record<string, { roles: Record<string, RoleConfig> }> = Object.fromEntries(paths.map(p => [p, { roles: {} }]))
	for (const c of list) {
		const role = c.name.replace(/[^A-Za-z0-9_-]/g, '_')
		const read = c.permissions.includes('read')
		const write = c.permissions.includes('write')
		const gateway = c.permissions.filter(p => GATEWAY_ACTIONS.includes(p))
		const actions = c.permissions.filter(p => p !== 'read' && p !== 'write' && !GATEWAY_ACTIONS.includes(p))
		const view = `${role}.${write ? 'rw' : read ? 'r' : 'n'}`
		const inSchemas = read || write || actions.length > 0
		for (const path of paths) {
			if (inSchemas) schemas[path].roles[view] = { stages: c.stages ?? ['*'], actions, ...(c.approval ? { approval: c.approval } : {}) }
		}
		if (gateway.length) admin[role] = { actions: gateway }
		users[c.username ?? c.name] = {
			roles: [...(gateway.length ? [role] : []), ...(inSchemas ? paths.map(p => qualify(p, view)) : [])],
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
