import { AuditPort, ClockPort, LoggerPort } from '../ports/output/supportPorts'
import { SessionSecretsPort, SessionStorePort } from '../ports/output/sessionPorts'
import { endOf, listed, ListedSession, SchemaChoice, Session, SessionClient, SessionEnd, SessionSettings } from '../../domain/session/session'
import { Principal, principal as principalOf } from '../../domain/auth/principal'
import { forbidden, GatewayError, notFound } from '../../domain/errors/gatewayError'
import { SessionAuditEntry } from '../../domain/audit/auditEntry'
import { Listeners } from '../runtime/listeners'
import { wildcardMatches } from '../../domain/auth/names'

/** lastSeenAt is written at most this often per session, not on every request */
const TOUCH_EVERY_MS = 60000
/** an ended session stays this long (listed as such to nobody, kept for its 401 with the reason), then it is removed */
const KEEP_ENDED_MS = 24 * 3600000
/** a session is connected if some replica saw its WebSocket of events this recently (they say it every 15 s) */
const CONNECTED_WITHIN_MS = 45000
/** session.expiring: this long before the end of its lifetime */
export const EXPIRING_NOTICE_MS = 2 * 60000

export interface Login {
	session: Session
	/** the secret: given once, here; only its hash is kept */
	token: string
	idleTimeoutMs: number
}

/** What a valid session gives a request: who it is, and the session itself */
export interface Authenticated {
	principal: Principal
	session: Session
}

const sessionError = (end: SessionEnd): GatewayError => {
	switch (end.reason) {
	case 'revoked':
		return new GatewayError(401, 'SessionRevokedError', end.by === 'limit'
			? `the session was closed at ${end.at}: its credential went over sessions.maxPerCredential; log in again`
			: `the session was revoked${end.by ? ` by "${end.by}"` : ''} at ${end.at}; log in again`)
	case 'idle':
		return new GatewayError(401, 'SessionExpiredError', `the session expired at ${end.at}: no request within sessions.idleTimeout; log in again`)
	default:
		return new GatewayError(401, 'SessionExpiredError', `the session expired at ${end.at}: sessions.maxLifetime, or the token it logged in with; log in again`)
	}
}

export const sessionRequired = (): GatewayError =>
	new GatewayError(401, 'SessionRequiredError', 'management needs a session: log in with POST /sessions and send its token in X-Data-Gateway-Session')

/**
 * The sessions of management (docs/DATA_GATEWAY_SESSIONS_PLAN.md): log in with a credential, authenticate a request by
 * its token, list them (one's own; all with session.admin) and revoke them. Every login, logout, expiry and revocation
 * leaves an audit line, never with the token.
 */
export class SessionService {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly settings: SessionSettings,
		private readonly store: SessionStorePort,
		private readonly secrets: SessionSecretsPort,
		private readonly clock: ClockPort,
		private readonly logger: LoggerPort,
		private readonly audit?: AuditPort
	) {
		this.replica = secrets.id()
	}

	/** this replica, in the presence it tells (session_connections) */
	private readonly replica: string

	/**
	 * who a session is now (docs/DATA_GATEWAY_AUTHORIZATION.md §2): the roles and the actions of its user as
	 * the catalog has them (they change from the administration); undefined, the user is no longer there
	 */
	public currentOf?: (principal: Principal) => Principal | undefined

	/** the roles of λORM (view.role) a principal has in a schema: what it may choose there (docs/DATA_GATEWAY_AUTHORIZATION.md §4) */
	public rolesIn?: (principal: Principal, schema: string) => string[]

	/** a session that can't be used any more, ended in this replica (logout, revoked, limit): its WebSocket closes now */
	public readonly ended = new Listeners<{ id: string, error: GatewayError }>()

	public get idleTimeoutMs (): number { return this.settings.idleTimeoutMs }

	/** A credential already validated by the authenticator of management becomes a session */
	public async login (principal: Principal, client: SessionClient | undefined, ip: string | undefined): Promise<Login> {
		const now = this.clock.now()
		const at = now.toISOString()
		await this.store.purge(new Date(now.getTime() - KEEP_ENDED_MS).toISOString())
		if (this.settings.maxPerCredential > 0) {
			// over the limit, the oldest sessions of that credential go (not the new login)
			const live = (await this.store.active(principal.name)).filter(s => !endOf(s, now, this.settings))
				.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
			for (const old of live.slice(0, Math.max(0, live.length - this.settings.maxPerCredential + 1))) {
				await this.store.revoke(old.id, 'limit', at)
				this.write({ credential: old.credential, operation: 'sessionRevoked', session: old.id, by: 'limit', result: 'ok' })
				this.ended.emit({ id: old.id, error: sessionError({ reason: 'revoked', by: 'limit', at }) })
			}
		}
		const token = this.secrets.token()
		const session: Session = {
			id: this.secrets.id(),
			credential: principal.name,
			permissions: [...principal.permissions],
			createdAt: at,
			lastSeenAt: at,
			// not beyond the credential it logged in with (the exp of a token)
			expiresAt: new Date(Math.min(now.getTime() + this.settings.maxLifetimeMs, principal.expiresAt ?? Infinity)).toISOString(),
			...(principal.context ? { context: principal.context } : {}),
			...(principal.via ? { via: principal.via } : {}),
			...(principal.roles ? { roles: [...principal.roles] } : {}),
			...(ip ? { ip } : {}),
			...(client && Object.keys(client).length ? { client } : {})
		}
		await this.store.create(session, this.secrets.hash(token))
		this.write({ credential: principal.name, operation: 'login', session: session.id, ip, result: 'ok' })
		this.logger.info(`[data-gateway] management: "${principal.name}" logged in (session ${session.id}${ip ? `, ${ip}` : ''})`)
		return { session, token, idleTimeoutMs: this.settings.idleTimeoutMs }
	}

	/** A login whose credential was refused: audited, without the credential's secret */
	public rejected (reason: string, ip: string | undefined): void {
		this.write({ credential: '-', operation: 'loginRejected', ip, reason, result: 'error' })
	}

	/** The session of a token, valid now; else the 401 that says why. Renews its inactivity (at most once a minute). */
	public async authenticate (token: string | undefined, ip: string | undefined): Promise<Authenticated> {
		if (!token) throw sessionRequired()
		const session = await this.store.byTokenHash(this.secrets.hash(token))
		if (!session) throw sessionRequired()
		const now = this.clock.now()
		const error = await this.settle(session, now, ip)
		if (error) throw error
		if (now.getTime() - Date.parse(session.lastSeenAt) >= TOUCH_EVERY_MS || (ip && ip !== session.ip)) {
			const at = now.toISOString()
			await this.store.touch(session.id, at, ip)
			session.lastSeenAt = at
			if (ip) session.ip = ip
		}
		const who = principalOf(session.credential, session.permissions)
		const kept: Principal = { ...who, ...(session.context ? { context: session.context } : {}), ...(session.via ? { via: session.via as Principal['via'] } : {}), ...(session.roles ? { roles: session.roles } : {}), ...(session.choices ? { choices: session.choices } : {}) }
		// a user removed: its sessions end with it
		const current = this.currentOf ? this.currentOf(kept) : kept
		if (!current) throw sessionRequired()
		return { principal: current, session }
	}

	/** Why a session can't be used now (and, the first time it is seen expired, its audit line), or undefined */
	private async settle (session: Session, now: Date, ip?: string): Promise<GatewayError | undefined> {
		const end = endOf(session, now, this.settings)
		if (!end) return undefined
		if (end.reason !== 'revoked' && !session.revokedAt) {
			// it ended now: once, its audit line, and it is kept as revoked by its expiry so it isn't counted again
			await this.store.revoke(session.id, `expired:${end.reason}`, end.at)
			this.write({ credential: session.credential, operation: 'sessionExpired', session: session.id, reason: end.reason, ip, result: 'ok' })
		}
		return sessionError(end.reason === 'revoked' && session.revokedBy?.startsWith('expired:')
			? { reason: session.revokedBy.slice('expired:'.length) as 'idle' | 'lifetime', at: session.revokedAt! }
			: end)
	}

	/** Of the sessions of the sockets of this replica, the ones that ended (in any replica) and why: they are closed */
	public async check (ids: string[]): Promise<{ id: string, error: GatewayError }[]> {
		const now = this.clock.now()
		const ended: { id: string, error: GatewayError }[] = []
		for (const id of ids) {
			const session = await this.store.byId(id)
			const error = session ? await this.settle(session, now) : sessionRequired()
			if (error) ended.push({ id, error })
		}
		return ended
	}

	/** How long until session.expiring (its lifetime ends in EXPIRING_NOTICE_MS); 0 if it is already due */
	public expiringInMs (session: Session): number {
		return Math.max(0, Date.parse(session.expiresAt) - EXPIRING_NOTICE_MS - this.clock.now().getTime())
	}

	/** The sessions with a WebSocket of events open in this replica, said to the others (every 15 s, and on a change) */
	public async presence (ids: string[]): Promise<void> {
		await this.store.markConnected(this.replica, ids, this.clock.now().toISOString())
	}

	/**
	 * What the session works with in a schema (docs/DATA_GATEWAY_AUTHORIZATION.md §4): one of its roles of λORM there
	 * (view.role; another, 403) and a stage, which the schema checks against that role when it is used. Without a view,
	 * what it had chosen is forgotten: the first of its roles, by name.
	 */
	public async choose (auth: Authenticated, schema: string, choice: { view?: unknown, stage?: unknown }): Promise<Record<string, SchemaChoice>> {
		const text = (value: unknown, key: string): string | undefined => {
			if (value === undefined || value === null || value === '') return undefined
			if (typeof value !== 'string' || value.length > 200) throw new GatewayError(400, 'ValidationError', `${key} is a name`)
			return value
		}
		const view = text(choice?.view, 'view')
		const stage = text(choice?.stage, 'stage')
		if (view && this.rolesIn) {
			const roles = this.rolesIn(auth.principal, schema)
			const same = (a: string, b: string) => a === b || (['default', 'default.owner'].includes(a) && ['default', 'default.owner'].includes(b))
			// a wildcard (crm.*, *) names the roles of the view, or every one; the schema knows them
			if (!roles.some(r => same(r, view) || wildcardMatches(r, view))) {
				throw new GatewayError(403, 'ForbiddenError', `"${auth.principal.name}" has no role ${view} in the schema "${schema || '/'}" (${roles.join(', ') || 'none'})`)
			}
		}
		const current = (await this.store.byId(auth.session.id))?.choices ?? auth.session.choices ?? {}
		const choices = { ...current }
		if (view || stage) choices[schema] = { ...(view ? { view } : {}), ...(stage ? { stage } : {}) }
		else delete choices[schema]
		await this.store.setChoices(auth.session.id, choices)
		auth.session.choices = choices
		return choices
	}

	/** What the IDE is looking at (session.activity); orientative, not audit */
	public async activity (id: string, activity: { schema?: string, tab?: string }): Promise<void> {
		const text = (value: unknown) => typeof value === 'string' && value ? value.slice(0, 200) : undefined
		const clean = { schema: text(activity?.schema), tab: text(activity?.tab) }
		await this.store.setActivity(id, Object.fromEntries(Object.entries(clean).filter(([, v]) => v !== undefined)))
	}

	private async connectedIds (): Promise<Set<string>> {
		return await this.store.connectedSince(new Date(this.clock.now().getTime() - CONNECTED_WITHIN_MS).toISOString())
	}

	public async current (auth: Authenticated): Promise<ListedSession> {
		return listed(await this.store.byId(auth.session.id) ?? auth.session, auth.session.id, (await this.connectedIds()).has(auth.session.id))
	}

	public async logout (auth: Authenticated): Promise<void> {
		const at = this.clock.now().toISOString()
		await this.store.revoke(auth.session.id, auth.session.credential, at)
		this.write({ credential: auth.session.credential, operation: 'logout', session: auth.session.id, result: 'ok' })
		this.ended.emit({ id: auth.session.id, error: sessionError({ reason: 'revoked', by: auth.session.credential, at }) })
	}

	/** One's own sessions; with all, every credential's (session.admin). Only the ones that can still be used. */
	public async list (auth: Authenticated, all: boolean): Promise<ListedSession[]> {
		if (all) this.require(auth, 'session.admin')
		const now = this.clock.now()
		const connected = await this.connectedIds()
		return (await this.store.active(all ? undefined : auth.session.credential))
			.filter(s => !endOf(s, now, this.settings))
			.sort((a, b) => a.credential.localeCompare(b.credential) || b.lastSeenAt.localeCompare(a.lastSeenAt))
			.map(s => listed(s, auth.session.id, connected.has(s.id)))
	}

	/** Revokes a session: one's own credential's, or any with session.admin */
	public async revoke (auth: Authenticated, id: string): Promise<void> {
		const session = await this.store.byId(id)
		if (!session || session.revokedAt) throw notFound(`there is no session "${id}" (it may have ended already)`)
		if (session.credential !== auth.session.credential) this.require(auth, 'session.admin')
		await this.end(session, auth.session.credential)
	}

	/** Revokes every session of a credential (but the caller's own with exceptCurrent): its own, or any with session.admin */
	public async revokeCredential (auth: Authenticated, credential: string, exceptCurrent: boolean): Promise<{ revoked: number }> {
		if (credential !== auth.session.credential) this.require(auth, 'session.admin')
		const now = this.clock.now()
		const sessions = (await this.store.active(credential))
			.filter(s => !endOf(s, now, this.settings))
			.filter(s => !(exceptCurrent && s.id === auth.session.id))
		for (const session of sessions) await this.end(session, auth.session.credential)
		return { revoked: sessions.length }
	}

	/** Sessions that can be used now: for the metrics */
	public async count (): Promise<{ active: number, connected: number }> {
		const now = this.clock.now()
		const live = (await this.store.active()).filter(s => !endOf(s, now, this.settings))
		const connected = await this.connectedIds()
		return { active: live.length, connected: live.filter(s => connected.has(s.id)).length }
	}

	private async end (session: Session, by: string): Promise<void> {
		const at = this.clock.now().toISOString()
		await this.store.revoke(session.id, by, at)
		this.ended.emit({ id: session.id, error: sessionError({ reason: 'revoked', by, at }) })
		this.write({ credential: session.credential, operation: 'sessionRevoked', session: session.id, by, result: 'ok' })
		this.logger.info(`[data-gateway] management: session ${session.id} of "${session.credential}" revoked by "${by}"`)
	}

	private require (auth: Authenticated, permission: 'session.admin'): void {
		if (!auth.principal.permissions.has(permission)) throw forbidden(auth.principal.name, permission)
	}

	private write (fields: Omit<SessionAuditEntry, 'type' | 'time' | 'transport'>): void {
		if (!this.audit) return
		const entry: SessionAuditEntry = { type: 'audit', time: this.clock.now().toISOString(), transport: 'management', ...fields }
		if (entry.ip === undefined) delete entry.ip
		this.audit.write(entry)
	}
}
