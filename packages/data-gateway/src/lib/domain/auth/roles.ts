import { GatewayError } from '../errors/gatewayError'
import { Permission, withImplied } from './permission'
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
	/**
	 * a wildcard (crm.*, *): what the gateway adds to each role it may name, by view.role or view (the entries of the
	 * configuration it matches); the schema turns it into one grant for each of its roles (expandGrants)
	 */
	wildcard?: Record<string, { stages?: string[], actions: Permission[], maxRows?: number, approval?: 'writes' }>
}

/**
 * The grants of a schema with its wildcards turned into its roles of λORM (the ones the schema has, by name): each one
 * with its own entry, else the one of its view, else none (the stage of the schema, no action); default.owner, owner.
 * A role named by itself keeps its own grant.
 */
export const expandGrants = (grants: readonly RoleGrant[], views: readonly ViewRoles[], owner: { stages: string[], actions: Permission[] }): RoleGrant[] => {
	const out: RoleGrant[] = grants.filter(g => !g.wildcard)
	const has = (view: string) => out.some(g => g.view === view || (isOwnerView(g.view) && isOwnerView(view)))
	for (const w of grants.filter(g => g.wildcard)) {
		// <view>.*: the roles λORM lists for that view; *: every one of every view (default.owner too)
		const named = w.view === '*' ? views.flatMap(v => v.roles) : views.find(v => v.view === w.view.slice(0, -2))?.roles ?? []
		for (const name of named) {
			if (has(name)) continue
			const config = isOwnerView(name) ? owner : w.wildcard![name] ?? w.wildcard![name.split('.')[0]] ?? { actions: [] }
			out.push({
				role: w.role,
				view: isOwnerView(name) ? 'default' : name,
				stages: [...(config.stages ?? [])],
				actions: [...config.actions],
				...('maxRows' in config && config.maxRows !== undefined ? { maxRows: config.maxRows } : {}),
				...('approval' in config && config.approval ? { approval: config.approval } : {})
			})
		}
	}
	const full = (v: string) => v === 'default' ? 'default.owner' : v
	return out.sort((a, b) => full(a.view).localeCompare(full(b.view)))
}
const isOwnerView = (view: string) => view === 'default' || view === 'default.owner'

/** the views of a schema with their roles of λORM, as λORM lists them (getSchemaViewRoles) */
export interface ViewRoles { view: string, roles: string[] }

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

/** default and default.owner are the same role of λORM */
const sameView = (a: string, b: string): boolean => a === b || (['default', 'default.owner'].includes(a) && ['default', 'default.owner'].includes(b))

/**
 * The role it works with in a schema (docs/DATA_GATEWAY_AUTHORIZATION.md §4): the one it asks for (options.view) if it
 * is one of its roles there, else the one it chose (its session) if it still has it, else the first of them, by name. A
 * view it doesn't have changes nothing (R2: a client that sends one by default, as default); none of its own, 403.
 */
export const chooseGrant = (principal: string, grants: readonly RoleGrant[], schema: string, asked?: string, chosen?: string): RoleGrant => {
	if (!grants.length) throw new GatewayError(403, 'ForbiddenError', `"${principal}" has no role of the schema "${schema || '/'}"`)
	for (const wanted of [asked, chosen]) {
		const found = wanted ? grants.find(g => sameView(g.view, wanted)) : undefined
		if (found) return found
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
	const permissions = new Set<Permission>(withImplied(grant.actions))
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
