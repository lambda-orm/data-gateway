import { AdminRoleConfig, AuthorizationConfig, EntityAccessConfig, PermissionConfig, RoleConfig, SchemaAuthorizationConfig, UserConfig, UserKeyConfig } from '../config/dataGatewayConfig'
import { GATEWAY_ACTIONS, Permission, SCHEMA_ACTIONS } from './permission'
import { LOCAL_NAME, splitName } from './names'
import { EVERY_STAGE } from './roles'
import { EVERY_ENTITY } from './access'

/**
 * How the YAML (authorization) and the administration say the permissions, the roles and the users
 * (docs/DATA_GATEWAY_AUTHORIZATION.md §3): read and checked here, for both.
 */

type Raw = Record<string, any>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The name of a user or a role of the administration: letters, digits and _ . : @ - (up to 200) */
export const NAME = /^[A-Za-z0-9_.:@-]{1,200}$/

const unknownKeys = (value: Raw, known: string[], at: string, issues: string[]): void => {
	const unknown = Object.keys(value).filter(k => !known.includes(k))
	if (unknown.length) issues.push(`${at}: unknown keys ${unknown.join(', ')} (${known.join(', ')})`)
}

const names = (raw: unknown, at: string, issues: string[], required: boolean): string[] | undefined => {
	if (raw === undefined && !required) return undefined
	if (!Array.isArray(raw) || (required && !raw.length) || raw.some(v => typeof v !== 'string' || !v)) {
		issues.push(`${at} must be a ${required ? 'non empty ' : ''}list of names`)
		return undefined
	}
	return [...new Set(raw.map(String))]
}

const flag = (raw: unknown, at: string, issues: string[]): boolean => {
	if (raw === undefined || raw === null) return false
	if (typeof raw === 'boolean') return raw
	if (raw === 'true' || raw === 'false') return raw === 'true'
	issues.push(`${at} must be true or false`)
	return false
}

const ENTITY_KEYS = ['read', 'write', 'relations']

/** A permission of a schema: by entity, { read, write, relations } (Orders: { read: true, write: true, relations: true }) */
export const readPermission = (raw: unknown, at: string, issues: string[]): PermissionConfig | undefined => {
	const before = issues.length
	if (!isObject(raw) || !Object.keys(raw).length) { issues.push(`${at} must say, by entity, { read, write, relations }`); return undefined }
	// before: { schema, entities }
	if (raw.schema !== undefined || raw.entities !== undefined) { issues.push(`${at}: a permission is of the schema it is in: by entity, { read, write, relations } (no schema nor entities)`); return undefined }
	const entities: PermissionConfig = {}
	for (const [entity, value] of Object.entries(raw)) {
		const key = `${at}.${entity}`
		if (!/^[A-Za-z0-9_.*-]+$/.test(entity)) { issues.push(`${at}: "${entity}" is not the name of an entity (or a pattern: customer*, *detail, *stage*)`); continue }
		if (!isObject(value)) { issues.push(`${key} must be { read, write, relations }`); continue }
		unknownKeys(value, ENTITY_KEYS, key, issues)
		const access: EntityAccessConfig = { read: flag(value.read, `${key}.read`, issues), write: flag(value.write, `${key}.write`, issues) }
		if (!access.read && !access.write) issues.push(`${key} gives nothing: read, write or both`)
		if (flag(value.relations, `${key}.relations`, issues)) {
			if (entity === EVERY_ENTITY) issues.push(`${key}.relations: '*' is every entity already`)
			else access.relations = true
		}
		entities[entity] = access
	}
	return issues.length > before ? undefined : entities
}

const ROLE_KEYS = ['stages', 'permissions', 'actions', 'maxRows', 'approval']

/** actions of a list that are of the kind of role (the others: where they go) */
const readActions = (raw: unknown, at: string, issues: string[], allowed: readonly Permission[], otherwise: string): Permission[] => {
	const actions: Permission[] = []
	if (raw === undefined) return actions
	if (!Array.isArray(raw)) { issues.push(`${at} must be a list of ${allowed.join(', ')}`); return actions }
	for (const action of raw) {
		if (action === 'read' || action === 'write') issues.push(`${at}: ${action} is given by the permissions (by entity, read and write)`)
		else if ([...GATEWAY_ACTIONS, ...SCHEMA_ACTIONS].includes(action) && !allowed.includes(action)) issues.push(`${at}: ${action} is ${otherwise}`)
		else if (!allowed.includes(action)) issues.push(`${at}: "${action}" is not one of ${allowed.join(', ')}`)
		else if (!actions.includes(action)) actions.push(action)
	}
	return actions
}

/** A role of the administration: { actions } (roles, observability, persist, schemaAdmin, sessionAdmin) */
export const readAdminRole = (raw: unknown, at: string, issues: string[]): AdminRoleConfig | undefined => {
	const before = issues.length
	if (!isObject(raw)) { issues.push(`${at} must be { actions }`); return undefined }
	for (const key of ['stages', 'permissions', 'views', 'view', 'schemas']) {
		if (raw[key] !== undefined) issues.push(`${at}.${key}: a role of the administration has only actions; the stages and the permissions are of the roles of a schema (orm.schemas[].authorization.roles)`)
	}
	unknownKeys(raw, ['actions', 'stages', 'permissions', 'views', 'view', 'schemas'], at, issues)
	const actions = readActions(raw.actions, `${at}.actions`, issues, GATEWAY_ACTIONS, 'of a role of a schema (orm.schemas[].authorization.roles)')
	if (!actions.length && issues.length === before) issues.push(`${at}.actions must be a non empty list of ${GATEWAY_ACTIONS.join(', ')}`)
	return issues.length > before ? undefined : { actions }
}
/** What a role said before 6.0 (docs/ROLE_SCOPES.md): where each thing goes now */
const OLD_ROLE_KEYS: Record<string, string> = {
	views: 'the views are of the user (authorization.users.<name>.views: <schema>.<view>) or of its token',
	view: 'the views are of the user (authorization.users.<name>.views: <schema>.<view>) or of its token',
	schemas: 'a role is of the schema it is in (orm.schemas[].authorization.roles)',
	scope: 'the permissions of a role count in its stages',
	locked: 'everything can be changed from the administration (with the action roles)'
}

/** A role of a schema: { stages, permissions, actions, maxRows, approval } */
export const readRole = (raw: unknown, at: string, issues: string[]): RoleConfig | undefined => {
	const before = issues.length
	if (!isObject(raw)) { issues.push(`${at} must be { stages, permissions, actions }`); return undefined }
	for (const [key, where] of Object.entries(OLD_ROLE_KEYS)) if (raw[key] !== undefined) issues.push(`${at}.${key}: ${where}`)
	unknownKeys(raw, [...ROLE_KEYS, ...Object.keys(OLD_ROLE_KEYS)], at, issues)
	const stages = names(raw.stages, `${at}.stages`, issues, true) ?? []
	const permissions = names(raw.permissions, `${at}.permissions`, issues, false) ?? []
	const actions = readActions(raw.actions, `${at}.actions`, issues, SCHEMA_ACTIONS, 'of a role of the administration (authorization.roles)')
	if (!permissions.length && !actions.length) issues.push(`${at} gives nothing: permissions, actions or both`)
	const role: RoleConfig = { stages, permissions, actions }
	if (raw.maxRows !== undefined) {
		if (!Number.isInteger(Number(raw.maxRows)) || Number(raw.maxRows) < 1) issues.push(`${at}.maxRows must be an integer, 1 or more`)
		else role.maxRows = Number(raw.maxRows)
	}
	if (raw.approval !== undefined && raw.approval !== null && raw.approval !== 'none') {
		if (raw.approval !== 'writes') issues.push(`${at}.approval must be none or writes`)
		else role.approval = 'writes'
	}
	return issues.length > before ? undefined : role
}

const USER_KEYS = ['views', 'roles', 'context', 'password', 'keys']

/** The hash of a password kept by the gateway: scrypt$<salt>$<hash> (base64url) */
export const isPasswordHash = (value: string): boolean => /^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/.test(value)

const readKeys = (raw: unknown, at: string, issues: string[], stored: boolean): UserKeyConfig[] | undefined => {
	if (raw === undefined) return undefined
	if (!Array.isArray(raw)) { issues.push(`${at} must be a list of { name, value }`); return undefined }
	const keys: UserKeyConfig[] = []
	raw.forEach((entry: unknown, i: number) => {
		const key = `${at}[${i}]`
		if (!isObject(entry)) { issues.push(`${key} must be { name, value }`); return }
		unknownKeys(entry, stored ? ['name', 'value', 'hash'] : ['name', 'value'], key, issues)
		const name = typeof entry.name === 'string' ? entry.name : ''
		if (!NAME.test(name)) { issues.push(`${key}.name: letters, digits and _ . : @ - (up to 200)`); return }
		if (keys.some(k => k.name === name)) { issues.push(`${key}.name "${name}" is repeated`); return }
		const value = entry.value === undefined || entry.value === null ? '' : String(entry.value)
		const hash = typeof entry.hash === 'string' ? entry.hash : ''
		// a key without its value would let in whoever sends an empty one
		if (!value && !(stored && hash)) { issues.push(`${key}.value is not defined (a variable not given?): a key without its value would leave the gateway open`); return }
		keys.push(value ? { name, value } : { name, hash })
	})
	return keys
}

const readContext = (raw: unknown, at: string, issues: string[]): Record<string, string | number | boolean> | undefined => {
	if (raw === undefined) return undefined
	if (!isObject(raw)) { issues.push(`${at} must be an object (variable: value)`); return undefined }
	const context: Record<string, string | number | boolean> = {}
	for (const [variable, value] of Object.entries(raw)) {
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) issues.push(`${at}: "${variable}" is not a name of a variable`)
		else if (!['string', 'number', 'boolean'].includes(typeof value) || value === '') issues.push(`${at}.${variable} must be a text, a number or a boolean`)
		else context[variable] = value as string | number | boolean
	}
	return Object.keys(context).length ? context : undefined
}

/**
 * A user: { view, roles, context, password, keys }. stored: of the state of the gateway (its keys may be kept as their
 * hash); in the YAML a password or a key without its value (a variable not given) stops the gateway.
 */
export const readUser = (raw: unknown, at: string, issues: string[], stored = false): UserConfig | undefined => {
	const before = issues.length
	if (!isObject(raw)) { issues.push(`${at} must be { views, roles, context, password, keys }`); return undefined }
	if (raw.view !== undefined) issues.push(`${at}.view: a user has a view by schema: views: [<schema>.<view>]`)
	unknownKeys(raw, [...USER_KEYS, 'view'], at, issues)
	const views = names(raw.views, `${at}.views`, issues, false) ?? []
	const schemas = new Set<string>()
	for (const view of views) {
		const q = splitName(view)
		if (!q || !LOCAL_NAME.test(q.name)) { issues.push(`${at}.views: "${view}" is not <schema>.<view>`); continue }
		if (schemas.has(q.schema)) issues.push(`${at}.views: two views of the schema "${q.schema || '/'}" (one by schema)`)
		schemas.add(q.schema)
	}
	const roles = names(raw.roles, `${at}.roles`, issues, false) ?? []
	for (const role of roles) {
		const q = splitName(role)
		if (q ? !LOCAL_NAME.test(q.name) : !NAME.test(role)) issues.push(`${at}.roles: "${role}" is not <schema>.<role> nor a role of the administration`)
	}
	const user: UserConfig = { views, roles }
	const context = readContext(raw.context, `${at}.context`, issues)
	if (context) user.context = context
	if (raw.password !== undefined) {
		const password = raw.password === null ? '' : String(raw.password)
		if (!password) issues.push(`${at}.password is not defined (a variable not given?): a user without its password would leave the gateway open`)
		else user.password = password
	}
	const keys = readKeys(raw.keys, `${at}.keys`, issues, stored)
	if (keys?.length) user.keys = keys
	return issues.length > before ? undefined : user
}

const readSection = <T>(raw: unknown, at: string, issues: string[], read: (value: unknown, at: string, issues: string[]) => T | undefined, pattern: RegExp): Record<string, T> => {
	const section: Record<string, T> = {}
	if (raw === undefined || raw === null) return section
	if (!isObject(raw)) { issues.push(`${at} must be an object (by name)`); return section }
	for (const [name, value] of Object.entries(raw)) {
		if (!pattern.test(name)) { issues.push(`${at}: "${name}" is not a name (${pattern === NAME ? 'letters, digits and _ . : @ -' : 'letters, digits and _ -, no dots'})`); continue }
		const item = read(value, `${at}.${name}`, issues)
		if (item) section[name] = item
	}
	return section
}

/** authorization: { roles (of the administration), users } */
export const readAuthorization = (raw: unknown, issues: string[]): AuthorizationConfig => {
	const authorization: AuthorizationConfig = { roles: {}, users: {} }
	if (raw === undefined || raw === null) return authorization
	if (!isObject(raw)) { issues.push('authorization must be an object: { roles, users }'); return authorization }
	if (raw.stages !== undefined) issues.push('authorization.stages: the stages are of each role of a schema (orm.schemas[].authorization.roles.<name>.stages)')
	if (raw.permissions !== undefined) issues.push('authorization.permissions: the permissions are of each schema (orm.schemas[].authorization.permissions)')
	unknownKeys(raw, ['roles', 'users', 'stages', 'permissions'], 'authorization', issues)
	authorization.roles = readSection(raw.roles, 'authorization.roles', issues, readAdminRole, NAME)
	authorization.users = readSection(raw.users, 'authorization.users', issues, (value, at, list) => readUser(value, at, list), NAME)
	return authorization
}

/** orm.schemas[].authorization: { permissions, roles } */
export const readSchemaAuthorization = (raw: unknown, at: string, issues: string[]): SchemaAuthorizationConfig | undefined => {
	if (raw === undefined || raw === null) return undefined
	if (!isObject(raw)) { issues.push(`${at} must be an object: { permissions, roles }`); return undefined }
	unknownKeys(raw, ['permissions', 'roles'], at, issues)
	const permissions = readSection(raw.permissions, `${at}.permissions`, issues, readPermission, LOCAL_NAME)
	if (isObject(raw.roles) && raw.roles.owner !== undefined) issues.push(`${at}.roles.owner: owner is the role of every schema, with everything (it is not defined)`)
	const roles = readSection(isObject(raw.roles) ? Object.fromEntries(Object.entries(raw.roles).filter(([n]) => n !== 'owner')) : raw.roles, `${at}.roles`, issues, readRole, LOCAL_NAME)
	for (const [name, role] of Object.entries(roles)) {
		const missing = role.permissions.filter(p => !permissions[p])
		if (missing.length) issues.push(`${at}.roles.${name}.permissions: ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not in ${at}.permissions`)
		if (role.stages.includes(EVERY_STAGE) && role.stages.length > 1) issues.push(`${at}.roles.${name}.stages: '*' is every stage already`)
	}
	return { permissions, roles }
}

/**
 * What the users say of the rest: their roles and views of schemas the gateway has, a key of one user only. issues stop
 * the gateway; warnings are said (a role may come from the state of the gateway).
 */
export const crossCheck = (authorization: AuthorizationConfig, schemas: Record<string, SchemaAuthorizationConfig | undefined> | undefined, issues: string[], warnings: string[]): void => {
	for (const [name, user] of Object.entries(authorization.users)) {
		const missing = user.roles.filter(role => {
			const q = splitName(role)
			if (!q) return !authorization.roles[role]
			// owner: the role of every schema
			return q.name !== 'owner' && schemas !== undefined && !schemas[q.schema]?.roles[q.name]
		})
		if (missing.length) warnings.push(`the user "${name}" has the roles ${missing.join(', ')}, which the configuration doesn't have (they may come from the state of the gateway)`)
		if (schemas) {
			const unknown = user.views.filter(v => !(splitName(v)!.schema in schemas))
			if (unknown.length) warnings.push(`the user "${name}" has the views ${unknown.join(', ')} of schemas orm.schemas doesn't have`)
		}
	}
	const owners = new Map<string, string>()
	for (const [name, user] of Object.entries(authorization.users)) {
		for (const key of user.keys ?? []) {
			if (!key.value) continue
			const owner = owners.get(key.value)
			if (owner) issues.push(`the users "${owner}" and "${name}" have the same key: a key is of one user`)
			else owners.set(key.value, name)
		}
	}
}
