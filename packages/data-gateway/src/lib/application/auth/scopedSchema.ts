import { Principal } from '../../domain/auth/principal'
import { chooseGrant, EVERY_STAGE, expandGrants, resolveScope, SchemaScope, stagesOf, ViewRoles } from '../../domain/auth/roles'
import { SCHEMA_ACTIONS } from '../../domain/auth/permission'
import { CommandOperation, CONTEXT_FREE_OPERATIONS, GATEWAY_OPERATIONS, MCP_OPERATIONS } from '../../domain/runtime/channelProtocol'
import { DataGatewayPort, RequestContext, ScopeInfo } from '../ports/input/dataGatewayPort'
import { McpServerPort } from '../ports/input/mcpServerPort'
import { grantsFor } from './authorizationCatalog'
import { ClientContext } from './clientContext'
import { toolError } from '../mcp/resultSerializer'

/**
 * What the client asked for: its stage (in the options of its request, or the stage of a command) and its role of λORM
 * (options.view: one of its roles in the schema)
 */
export interface Asked { stage?: string, view?: string }

const optionsOf = (raw: unknown): Record<string, unknown> => {
	if (typeof raw === 'string') {
		try { return JSON.parse(raw) ?? {} } catch { return {} }
	}
	return raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
}
const text = (value: unknown): string | undefined => typeof value === 'string' && value !== '' ? value : undefined

const askedIn = (options: unknown): Asked => {
	const o = optionsOf(options)
	return { ...(text(o.stage) ? { stage: text(o.stage) } : {}), ...(text(o.view) ? { view: text(o.view) } : {}) }
}

/** The operations of the facade whose first argument after ctx is a stage */
const STAGE_OPERATIONS = ['stageExists', 'stageExport', 'stageImport']

/** the options of the request of an operation of the facade (none for a stage operation) */
const optionsIn = (op: string, args: unknown[]): unknown => {
	if (STAGE_OPERATIONS.includes(op)) return undefined
	if (op === 'query') return (args[1] as { options?: unknown } | undefined)?.options
	return (args[0] as { options?: unknown } | undefined)?.options
}

/** what an operation of the facade asks for */
export const askedOf = (op: string, args: unknown[]): Asked => {
	if (STAGE_OPERATIONS.includes(op)) return text(args[0]) ? { stage: text(args[0]) } : {}
	return askedIn(optionsIn(op, args))
}

/** the context the client sent in the options of its request (docs/DATA_GATEWAY_AUTHORIZATION.md §3.6) */
export const contextAskedOf = (op: string, args: unknown[]): unknown => optionsOf(optionsIn(op, args)).context

/** What the facade of a schema knows to scope a request: its path, its role and stage by default, its roles of λORM */
export interface SchemaOfScope extends SchemaScope {
	/** the path of the schema ('' the root): the roles of who calls are <path>.<view>.<role> */
	path: string
	/** its views with their roles of λORM: what a wildcard of who calls (crm.*, *) names */
	views?: () => ViewRoles[]
}

/** what default.owner has: every stage and every action of the schema */
const OWNER = { stages: [EVERY_STAGE], actions: [...SCHEMA_ACTIONS] }

/**
 * The scope of the requests of a schema (docs/DATA_GATEWAY_AUTHORIZATION.md §4): the role of who calls in this schema
 * (a role of λORM; without one, 403), the stage it asked for among those of its role (or its first), its access what
 * its role of λORM reads and writes and its actions those of its role. Idempotent: a scoped principal keeps its grants.
 */
export class ScopeResolver {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly schema: () => SchemaOfScope) {}

	/** its roles here, and the one it works with: the one it asks for, the one it chose, else its first */
	private grantOf (who: Principal, schema: SchemaOfScope, asked: Asked) {
		// a wildcard (crm.*, *): the roles of the schema it names
		const grants = expandGrants(grantsFor(who, () => [], schema.view ?? 'default'), schema.views?.() ?? [], OWNER)
		return { grants, grant: chooseGrant(who.name, grants, schema.path, asked.view, who.choice?.view) }
	}

	/** the stage: the one it asks for; else the one it chose, if its role has it */
	private stageOf (who: Principal, asked: Asked, allowed: string[]): Asked {
		if (asked.stage) return asked
		const chosen = who.choice?.stage
		return chosen && allowed.includes(chosen) ? { ...asked, stage: chosen } : asked
	}

	public principal (who: Principal, asked: Asked): Principal {
		const schema = this.schema()
		const { grants, grant } = this.grantOf(who, schema, asked)
		const scope = resolveScope(who.name, grant, this.stageOf(who, asked, stagesOf(grant, schema)), schema)
		const rest: Record<string, unknown> = { ...who }
		delete rest.maxRows
		delete rest.approval
		return {
			...rest as unknown as Principal,
			grants,
			// what it works with, kept: scoped again (a use case of another), the same
			choice: { view: grant.view, stage: scope.stage },
			permissions: new Set(scope.permissions),
			access: scope.access,
			view: scope.view,
			stage: scope.stage,
			...(scope.maxRows !== undefined ? { maxRows: scope.maxRows } : {}),
			...(scope.approval ? { approval: scope.approval } : {})
		}
	}

	/** where who calls works (what it chose, or its first role and stage), and every role and stage it may choose */
	public describe (who: Principal): ScopeInfo {
		const schema = this.schema()
		const { grants, grant } = this.grantOf(who, schema, {})
		const stages = stagesOf(grant, schema)
		const scope = resolveScope(who.name, grant, this.stageOf(who, {}, stages), schema)
		const views = grants.map(g => g.view === 'default' ? 'default.owner' : g.view)
		return { view: scope.view === 'default' ? 'default.owner' : scope.view, views, stage: scope.stage, stages, permissions: scope.permissions, access: scope.access, roles: scope.roles, ...(scope.maxRows !== undefined ? { maxRows: scope.maxRows } : {}) }
	}

	public ctx (ctx: RequestContext, asked: Asked): RequestContext {
		return { ...ctx, principal: this.principal(ctx.principal, asked) }
	}
}

/**
 * The facade of a schema with the scope of each request; a stage operation without a stage gets the chosen one. With
 * keys of the context its clients choose, those it sent and are its own join the context of its identity.
 */
export const scopedGateway = (gateway: DataGatewayPort, scopes: ScopeResolver, chosen?: ClientContext): DataGatewayPort => {
	const scoped = new Map<string, unknown>()
	scoped.set('scope', async (ctx: RequestContext) => scopes.describe(ctx.principal))
	for (const op of GATEWAY_OPERATIONS) {
		if (CONTEXT_FREE_OPERATIONS.includes(op) || op === 'scope') continue
		scoped.set(op, async (ctx: RequestContext, ...args: unknown[]) => {
			let inScope = scopes.ctx(ctx, askedOf(op, args))
			if (chosen?.any) inScope = { ...inScope, principal: await chosen.merge(inScope.principal, contextAskedOf(op, args)) }
			const rest = STAGE_OPERATIONS.includes(op) ? [inScope.principal.stage, ...args.slice(1)] : args
			return (gateway as any)[op](inScope, ...rest)
		})
	}
	return new Proxy(gateway, { get: (target, key, receiver) => typeof key === 'string' && scoped.has(key) ? scoped.get(key) : Reflect.get(target, key, receiver) })
}

/**
 * The MCP server of a schema: an agent doesn't choose its stage (its role's default); the keys of the context its schema
 * lets the client choose, in the options of a tool (orm_execute…), join the context of its identity, checked (a refusal,
 * an error of the tool)
 */
export const scopedMcp = (mcp: McpServerPort, scopes: ScopeResolver, chosen?: ClientContext): McpServerPort => {
	const scoped = new Map<string, unknown>()
	for (const op of MCP_OPERATIONS) {
		scoped.set(op, async (ctx: RequestContext, ...args: unknown[]) => {
			const inScope = scopes.ctx(ctx, {})
			if (op !== 'callTool' || !chosen?.any) return (mcp as any)[op](inScope, ...args)
			const asked = optionsOf((args[1] as { options?: unknown } | undefined)?.options).context
			let principal
			try { principal = await chosen.merge(inScope.principal, asked) } catch (error) { return toolError(error) }
			return mcp.callTool({ ...inScope, principal }, args[0] as string, args[1] as Record<string, unknown> | undefined)
		})
	}
	return new Proxy(mcp, { get: (target, key, receiver) => typeof key === 'string' && scoped.has(key) ? scoped.get(key) : Reflect.get(target, key, receiver) })
}

/** The commands that take a stage as their first argument (fetch, push, migrate, export…) */
const STAGELESS_COMMANDS: CommandOperation[] = ['stages', 'outboxList', 'outboxRetry', 'introspectSchema', 'approvalsList', 'approve', 'reject']

/** The commands of a workspace: a command of a stage only in a stage of the roles of who runs it */
export const scopedCommands = <T extends { run (ctx: RequestContext, op: CommandOperation, args: unknown[]): Promise<unknown> }>(commands: T, scopes: ScopeResolver): T => {
	const run = (ctx: RequestContext, op: CommandOperation, args: unknown[]): Promise<unknown> => {
		try {
			if (STAGELESS_COMMANDS.includes(op)) return commands.run(scopes.ctx(ctx, {}), op, args)
			const inScope = scopes.ctx(ctx, text(args[0]) ? { stage: text(args[0]) } : {})
			return commands.run(inScope, op, [inScope.principal.stage, ...args.slice(1)])
		} catch (error) {
			return Promise.reject(error)
		}
	}
	return new Proxy(commands, { get: (target, key, receiver) => key === 'run' ? run : Reflect.get(target, key, receiver) })
}
