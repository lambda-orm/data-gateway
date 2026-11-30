import { AdminRoleConfig, AuthorizationConfig, ContextKeyConfig, RoleConfig, SchemaAuthorizationConfig, UserConfig, UserKeyConfig } from '../config/dataGatewayConfig'
import { GATEWAY_ACTIONS, OLD_ACTIONS, Permission, SCHEMA_ACTIONS } from './permission'
import { isAdminRole, isOwner, splitRole, VIEW_ROLE } from './names'
import { EVERY_STAGE } from './roles'

/**
 * How the YAML (authorization) and the administration say the roles and the users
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

const ROLE_KEYS = ['stages', 'actions', 'maxRows', 'approval']

/** actions of a list that are of the kind of role (the others: where they go) */
const readActions = (raw: unknown, at: string, issues: string[], allowed: readonly Permission[], otherwise: string): Permission[] => {
	const actions: Permission[] = []
	if (raw === undefined) return actions
	if (!Array.isArray(raw)) { issues.push(`${at} must be a list of ${allowed.join(', ')}`); return actions }
	for (const action of raw) {
		// * every action of the kind of role; <prefix>.* those that start so (config.*, stage.*)
		if (typeof action === 'string' && (action === '*' || action.endsWith('.*'))) {
			const prefix = action.slice(0, -1)
			const all = allowed.filter(a => action === '*' || a.startsWith(prefix))
			if (!all.length) issues.push(`${at}: "${action}" names none of ${allowed.join(', ')}`)
			for (const a of all) if (!actions.includes(a)) actions.push(a)
			continue
		}
		if (action === 'read' || action === 'write') issues.push(`${at}: ${action} is given by the role of λORM (infrastructure.views[].roles of the lambdaORM.yaml)`)
		else if (OLD_ACTIONS[action]) issues.push(`${at}: ${action} is now ${OLD_ACTIONS[action]}`)
		else if ([...GATEWAY_ACTIONS, ...SCHEMA_ACTIONS].includes(action) && !allowed.includes(action)) issues.push(`${at}: ${action} is ${otherwise}`)
		else if (!allowed.includes(action)) issues.push(`${at}: "${action}" is not one of ${allowed.join(', ')}`)
		else if (!actions.includes(action)) actions.push(action)
	}
	return actions
}

/** A role of the administration: { actions } (roles, observability, persist, schema.admin, session.admin) */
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
/** What a role said before (docs/ROLE_SCOPES.md, and before the roles of λORM): where each thing goes now */
const OLD_ROLE_KEYS: Record<string, string> = {
	permissions: 'what a role reads and writes is of its role of λORM (infrastructure.views[].roles of the lambdaORM.yaml): the key of the role is its name there (view.role)',
	views: 'the view is part of the role: its key is the name of the role of λORM (view.role), and a user has it as <schema>.<view>.<role>',
	view: 'the view is part of the role: its key is the name of the role of λORM (view.role), and a user has it as <schema>.<view>.<role>',
	schemas: 'a role is of the schema it is in (orm.schemas[].authorization.roles)',
	scope: 'the permissions of a role count in its stages',
	locked: 'everything can be changed from the administration (with the action roles)'
}

/** What the gateway adds to a role of λORM of a schema: { stages, actions, maxRows, approval } */
export const readRole = (raw: unknown, at: string, issues: string[]): RoleConfig | undefined => {
	const before = issues.length
	if (!isObject(raw)) { issues.push(`${at} must be { stages, actions, maxRows, approval }`); return undefined }
	for (const [key, where] of Object.entries(OLD_ROLE_KEYS)) if (raw[key] !== undefined) issues.push(`${at}.${key}: ${where}`)
	unknownKeys(raw, [...ROLE_KEYS, ...Object.keys(OLD_ROLE_KEYS)], at, issues)
	const stages = names(raw.stages, `${at}.stages`, issues, false)
	const actions = readActions(raw.actions, `${at}.actions`, issues, SCHEMA_ACTIONS, 'of a role of the administration (authorization.roles)')
	const role: RoleConfig = { ...(stages ? { stages } : {}), actions }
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

const USER_KEYS = ['roles', 'context', 'password', 'keys']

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
 * <schema>.<view>[.<role>]: some prefix, a dot, and a role of λORM (the schema is known later: splitRole); or a
 * wildcard: <schema>.<view>.* (every role of the view), <schema>.* (every view and role of the schema)
 */
const SCHEMA_ROLE = /^.+\.([A-Za-z_][A-Za-z0-9_-]{0,199}|\*)$/

/**
 * A user: { roles, context, password, keys }. stored: of the state of the gateway (its keys may be kept as their
 * hash); in the YAML a password or a key without its value (a variable not given) stops the gateway.
 */
export const readUser = (raw: unknown, at: string, issues: string[], stored = false): UserConfig | undefined => {
	const before = issues.length
	if (!isObject(raw)) { issues.push(`${at} must be { roles, context, password, keys }`); return undefined }
	for (const key of ['views', 'view']) {
		if (raw[key] !== undefined) issues.push(`${at}.${key}: the view is part of the role of each schema: roles: [<schema>.<view>.<role>] (ilusor.crm.company, northwind.default)`)
	}
	unknownKeys(raw, [...USER_KEYS, 'views', 'view'], at, issues)
	const roles = names(raw.roles, `${at}.roles`, issues, false) ?? []
	for (const role of roles) {
		if (isAdminRole(role) ? !NAME.test(role) : !SCHEMA_ROLE.test(role)) issues.push(`${at}.roles: "${role}" is not <schema>.<view>.<role>, <schema>.<view>.*, <schema>.* nor a role of the administration`)
	}
	const user: UserConfig = { roles }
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
		if (!pattern.test(name)) { issues.push(`${at}: "${name}" is not a name (${pattern === NAME ? 'letters, digits and _ . : @ -' : 'a role of λORM: view.role, or a view'})`); continue }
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

const readContextKey = (raw: unknown, at: string, issues: string[]): ContextKeyConfig | undefined => {
	const before = issues.length
	if (!isObject(raw)) { issues.push(`${at} must be { query, ttl }`); return undefined }
	unknownKeys(raw, ['query', 'ttl'], at, issues)
	if (typeof raw.query !== 'string' || !raw.query.trim()) issues.push(`${at}.query must be the query that says whether the value is of who calls (with value and context)`)
	const ttl = raw.ttl === undefined ? 60 : Number(raw.ttl)
	if (!Number.isInteger(ttl) || ttl < 0) issues.push(`${at}.ttl must be the seconds its answer is kept (an integer, 0 or more)`)
	return issues.length > before ? undefined : { query: String(raw.query).trim(), ttl }
}

/** orm.schemas[].authorization: { roles (by role of λORM), context } */
export const readSchemaAuthorization = (raw: unknown, at: string, issues: string[]): SchemaAuthorizationConfig | undefined => {
	if (raw === undefined || raw === null) return undefined
	if (!isObject(raw)) { issues.push(`${at} must be an object: { roles, context }`); return undefined }
	if (raw.permissions !== undefined) issues.push(`${at}.permissions: what a role reads and writes is of its role of λORM (infrastructure.views[].roles of the lambdaORM.yaml)`)
	unknownKeys(raw, ['roles', 'context', 'permissions'], at, issues)
	const owners = isObject(raw.roles) ? Object.keys(raw.roles).filter(isOwner) : []
	for (const owner of owners) issues.push(`${at}.roles.${owner}: default (default.owner) is the role of every schema, with everything (it is not configured)`)
	const roles = readSection(isObject(raw.roles) ? Object.fromEntries(Object.entries(raw.roles).filter(([n]) => !isOwner(n))) : raw.roles, `${at}.roles`, issues, readRole, VIEW_ROLE)
	for (const [name, role] of Object.entries(roles)) {
		if (role.stages?.includes(EVERY_STAGE) && role.stages.length > 1) issues.push(`${at}.roles.${name}.stages: '*' is every stage already`)
	}
	const context = readSection(raw.context, `${at}.context`, issues, readContextKey, /^[A-Za-z_][A-Za-z0-9_]*$/)
	return { roles, context }
}

/**
 * What the users say of the rest: their roles of schemas the gateway has, a key of one user only. issues stop the
 * gateway; warnings are said (a role may come from the state of the gateway).
 */
export const crossCheck = (authorization: AuthorizationConfig, schemas: Record<string, SchemaAuthorizationConfig | undefined> | undefined, issues: string[], warnings: string[], complete = true): void => {
	const paths = Object.keys(schemas ?? {})
	for (const [name, user] of Object.entries(authorization.users)) {
		const missing = user.roles.filter(role => isAdminRole(role) && !authorization.roles[role])
		if (missing.length) warnings.push(`the user "${name}" has the roles ${missing.join(', ')}, which the configuration doesn't have (they may come from the state of the gateway)`)
		if (!schemas || !complete) continue
		for (const role of user.roles.filter(r => !isAdminRole(r))) {
			if (!splitRole(role, paths)) warnings.push(`the user "${name}" has the role ${role}, of a schema orm.schemas doesn't have`)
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
