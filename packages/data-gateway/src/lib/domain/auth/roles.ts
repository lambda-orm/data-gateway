import { GatewayError } from '../errors/gatewayError'
import { Permission } from './permission'
import { AccessMap, anyAccess, FULL_ACCESS } from './access'

/** In the stages of a role: every stage of the schema */
export const EVERY_STAGE = '*'

/**
 * The role of a principal in one schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.2, §4): a role of λORM (its view.role,
 * what it reads and writes) and what the gateway adds to it: its stages, its actions, its limits.
 */
export interface RoleGrant {
	/** as the principal names it: <schema>.<view>.<role> (or the name of a principal of its own) */
	role: string
	/** the role of λORM, the options.view of its requests: view.role, a view without roles, default */
	view: string
	/** the first, the one of who doesn't choose; '*' every stage of the schema; none, the stage of the schema */
	stages: string[]
	actions: Permission[]
	maxRows?: number
	approval?: 'writes'
	/** a principal of its own (adapter none, a test): what it reads and writes, said by its permissions read and write */
	access?: AccessMap
}

/** What the schema says when nobody chooses (orm.schemas[].view and stage) and what it has */
export interface SchemaScope {
	/** the role of λORM of who has no roles (adapter none): undefined, default (the domain) */
	view?: string
	/** the stage of who doesn't choose one: undefined, the first of stages */
	stage?: string
	stages: string[]
	/** what a role of λORM reads and writes (its ViewAccess); none, everything */
	accessOf?: (view: string) => AccessMap
}

/** What a request may do, once its stage is chosen */
export interface Scope {
	/** the actions of its role, and read / write when it may read / write some entity */
	permissions: Permission[]
	/** by entity, what it may do (of its role of λORM) */
	access: AccessMap
	/** the role of λORM ('default': the domain) */
	view: string
	stage: string
	maxRows?: number
	approval?: 'writes'
	/** the role that gave it */
	roles: string[]
}

/** the stages of a role: '*' every one of the schema; none, the stage of the schema */
export const stagesOf = (grant: RoleGrant, schema: SchemaScope): string[] => {
	if (!grant.stages.length) {
		const stage = schema.stage ?? schema.stages[0]
		return stage === undefined ? [] : [stage]
	}
	return [...new Set(grant.stages.flatMap(s => s === EVERY_STAGE ? schema.stages : [s]))]
}

/** the one asked for, if the role allows it; else its first */
const chooseStage = (asked: string | undefined, allowed: string[], principal: string): string => {
	if (asked !== undefined && asked !== '') {
		if (!allowed.includes(asked)) {
			throw new GatewayError(403, 'ForbiddenError', `"${principal}" may not use the stage "${asked}" (${allowed.join(', ') || 'none'})`)
		}
		return asked
	}
	if (!allowed.length) throw new GatewayError(403, 'ForbiddenError', `"${principal}" has no stage of this schema`)
	return allowed[0]
}

/** Its role in a schema: one (docs/DATA_GATEWAY_AUTHORIZATION.md §3.4); none or two, 403 */
export const theGrant = (principal: string, grants: readonly RoleGrant[], schema: string): RoleGrant => {
	if (!grants.length) throw new GatewayError(403, 'ForbiddenError', `"${principal}" has no role of the schema "${schema || '/'}"`)
	if (grants.length > 1) {
		throw new GatewayError(403, 'ForbiddenError', `"${principal}" has two roles of the schema "${schema || '/'}" (${grants.map(g => g.view).join(', ')}): one by schema`)
	}
	return grants[0]
}

/**
 * The stage of a request and what it may do there (docs/DATA_GATEWAY_AUTHORIZATION.md §4): the stage it asks for only
 * among those of its role; its access, what its role of λORM reads and writes; its actions, those of its role.
 */
export const resolveScope = (principal: string, grant: RoleGrant, asked: { stage?: string }, schema: SchemaScope): Scope => {
	const stage = chooseStage(asked.stage, stagesOf(grant, schema), principal)
	const access = grant.access ?? (schema.accessOf ? schema.accessOf(grant.view) : FULL_ACCESS)
	const permissions = new Set<Permission>(grant.actions)
	if (anyAccess(access, 'read')) permissions.add('read')
	if (anyAccess(access, 'write')) permissions.add('write')
	return {
		permissions: [...permissions],
		access,
		view: grant.view,
		stage,
		...(grant.maxRows !== undefined ? { maxRows: grant.maxRows } : {}),
		...(grant.approval ? { approval: grant.approval } : {}),
		roles: [grant.role]
	}
}
