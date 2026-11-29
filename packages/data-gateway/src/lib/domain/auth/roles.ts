import { GatewayError } from '../errors/gatewayError'
import { EntityAccessConfig } from '../config/dataGatewayConfig'
import { Permission } from './permission'
import { AccessMap, accessOf, anyAccess } from './access'

/** In the stages of a role: every stage of the schema */
export const EVERY_STAGE = '*'

/**
 * A role as it applies in one schema (docs/DATA_GATEWAY_AUTHORIZATION.md §4): its stages, its actions and the entities
 * of its permissions of that schema (their relations not yet followed: the schema knows its children).
 */
export interface RoleGrant {
	role: string
	/** the first, the one of who doesn't choose; '*' every stage of the schema */
	stages: string[]
	actions: Permission[]
	/** by permission of the role in this schema, its entities */
	entities: Record<string, EntityAccessConfig>[]
	maxRows?: number
	approval?: 'writes'
}

/** The actions of the administration: they don't depend on the stage (the others count in the stages of their role) */
const ADMINISTRATION: Permission[] = ['schemaRead', 'schemaWrite', 'schemaAdmin', 'workbenchWrite', 'build', 'sessionAdmin', 'approve', 'roles', 'observability', 'persist']

/** What the schema says when nobody chooses (orm.schemas[].view and stage) and what it has */
export interface SchemaScope {
	/** the view of who doesn't have one (adapter none): undefined, default (the domain) */
	view?: string
	/** the stage of who doesn't choose one: undefined, the first of stages */
	stage?: string
	stages: string[]
	/** the children of an entity (its oneToMany relations): what relations: true gives too */
	childrenOf?: (entity: string) => string[]
	/** its entities: those a pattern with relations: true matches */
	entities?: () => string[]
}

/** What a request may do, once its stage is chosen */
export interface Scope {
	/** the actions of its roles there, and read / write when it may read / write some entity */
	permissions: Permission[]
	/** by entity, what it may do */
	access: AccessMap
	/** the view of λORM ('default': the domain) */
	view: string
	stage: string
	maxRows?: number
	approval?: 'writes'
	/** the roles that gave it (those of the stage) */
	roles: string[]
}

export const stagesOf = (grant: RoleGrant, schema: SchemaScope): string[] =>
	grant.stages.flatMap(s => s === EVERY_STAGE ? schema.stages : [s])

/** the one asked for, if the roles allow it; else the default of the roles (or of the schema when they don't agree) */
const chooseStage = (asked: string | undefined, lists: string[][], schemaDefault: string | undefined, principal: string): string => {
	const allowed = [...new Set(lists.flat())]
	if (asked !== undefined && asked !== '') {
		if (!allowed.includes(asked)) {
			throw new GatewayError(403, 'ForbiddenError', `"${principal}" may not use the stage "${asked}" (${allowed.join(', ') || 'none'})`)
		}
		return asked
	}
	const defaults = [...new Set(lists.filter(l => l.length).map(l => l[0]))]
	if (defaults.length === 1) return defaults[0]
	if (schemaDefault !== undefined && allowed.includes(schemaDefault)) return schemaDefault
	if (!allowed.length) throw new GatewayError(403, 'ForbiddenError', `"${principal}" has no stage of this schema`)
	throw new GatewayError(403, 'ForbiddenError', `"${principal}" must choose a stage: ${allowed.join(', ')}`)
}

/**
 * The stage of a request and what it may do there (docs/DATA_GATEWAY_AUTHORIZATION.md §4): the stage it asks for only
 * among those of its roles; its access, the sum of the permissions of the roles that have that stage; its actions,
 * theirs (those of the administration, of every role). The view is its own (of its user or its token).
 */
export const resolveScope = (principal: string, view: string | undefined, grants: RoleGrant[], asked: { stage?: string }, schema: SchemaScope): Scope => {
	const stage = chooseStage(asked.stage, grants.map(g => stagesOf(g, schema)), schema.stage ?? schema.stages[0], principal)
	const inStage = grants.filter(g => stagesOf(g, schema).includes(stage))
	const access = accessOf(inStage.flatMap(g => g.entities), schema.childrenOf ?? (() => []), schema.entities)
	const permissions = new Set<Permission>()
	for (const g of grants) {
		for (const p of g.actions) {
			if (ADMINISTRATION.includes(p) || inStage.includes(g)) permissions.add(p)
		}
	}
	if (anyAccess(access, 'read')) permissions.add('read')
	if (anyAccess(access, 'write')) permissions.add('write')
	const limits = inStage.map(g => g.maxRows)
	return {
		permissions: [...permissions],
		access,
		view: view ?? schema.view ?? 'default',
		stage,
		// a role without a limit doesn't limit; with them all limited, the largest
		...(limits.length && limits.every(l => l !== undefined) ? { maxRows: Math.max(...(limits as number[])) } : {}),
		...(inStage.some(g => g.approval === 'writes') ? { approval: 'writes' as const } : {}),
		roles: inStage.map(g => g.role)
	}
}
