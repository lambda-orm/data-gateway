import { Principal } from '../../domain/auth/principal'
import { ContextKeyConfig } from '../../domain/config/dataGatewayConfig'
import { badRequest, GatewayError } from '../../domain/errors/gatewayError'
import { ClockPort } from '../ports/output/supportPorts'

/** Runs the query of a key, as default.owner (no view), in the stage of the request, with the context of the identity */
export type ContextCheck = (query: string, data: { value: unknown }, options: { stage?: string, context: Record<string, unknown> }) => Promise<unknown>

/** the most answers kept: an old one goes when a new one comes */
const MAX_KEPT = 10000

/**
 * The keys of the context of λORM a client chooses in each request (docs/DATA_GATEWAY_AUTHORIZATION.md §3.6): only those
 * its schema declares (orm.schemas[].authorization.context), never one its identity has (R2), and only when its query
 * says the value is of who calls (some row); 403 if not. The answer is kept ttl seconds, by stage, user, key, value and
 * the context of the identity.
 */
export class ClientContext {
	private readonly kept = new Map<string, { ok: boolean, until: number }>()

	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly keys: () => Record<string, ContextKeyConfig>,
		private readonly check: ContextCheck,
		private readonly clock: ClockPort
	) {}

	/** whether the schema lets its clients choose a key of the context */
	public get any (): boolean {
		return Object.keys(this.keys()).length > 0
	}

	/** the principal with the keys it chose that are its own: its context is the one of its identity and those */
	public async merge (principal: Principal, asked: unknown): Promise<Principal> {
		const keys = this.keys()
		if (!asked || typeof asked !== 'object' || Array.isArray(asked) || !Object.keys(keys).length) return principal
		const identity = { ...(principal.context ?? {}) }
		const chosen: Record<string, unknown> = {}
		for (const [key, value] of Object.entries(asked as Record<string, unknown>)) {
			const config = keys[key]
			// a key the schema doesn't declare, or one its identity has: the gateway's (R2)
			if (!config || identity[key] !== undefined || value === undefined || value === null) continue
			if (!['string', 'number'].includes(typeof value) || value === '') throw badRequest('ValidationError', `the context ${key} must be a text or a number`)
			if (!await this.allowed(principal, identity, key, value, config)) {
				throw new GatewayError(403, 'ForbiddenError', `"${principal.name}" may not use the context ${key} = ${String(value)}`)
			}
			chosen[key] = value
		}
		return Object.keys(chosen).length ? { ...principal, context: { ...identity, ...chosen } } : principal
	}

	private async allowed (principal: Principal, identity: Record<string, unknown>, key: string, value: unknown, config: ContextKeyConfig): Promise<boolean> {
		const id = JSON.stringify([principal.stage ?? '', principal.name, key, value, identity])
		const now = this.clock.now().getTime()
		const known = this.kept.get(id)
		if (known && known.until > now) return known.ok
		const rows = await this.check(config.query, { value }, { ...(principal.stage ? { stage: principal.stage } : {}), context: identity })
		const ok = Array.isArray(rows) ? rows.length > 0 : rows !== undefined && rows !== null
		if (config.ttl > 0) {
			if (this.kept.size >= MAX_KEPT) this.kept.delete(this.kept.keys().next().value as string)
			this.kept.set(id, { ok, until: now + config.ttl * 1000 })
		}
		return ok
	}
}
