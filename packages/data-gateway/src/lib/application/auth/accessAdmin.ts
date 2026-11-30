import { GATEWAY_ACTIONS, KNOWN_PERMISSIONS, Permission, SCHEMA_ACTIONS } from '../../domain/auth/permission'
import { Principal } from '../../domain/auth/principal'
import { AdminRoleConfig, RoleConfig, UserConfig, UserKeyConfig } from '../../domain/config/dataGatewayConfig'
import { isPasswordHash, NAME, readAdminRole, readRole, readUser } from '../../domain/auth/authorizationConfig'
import { isAdminRole, isOwner, OWNER_VIEW, qualify, VIEW_ROLE } from '../../domain/auth/names'
import { badRequest, forbidden, GatewayError, notFound } from '../../domain/errors/gatewayError'
import { ClockPort, LoggerPort, SecretsPort } from '../ports/output/supportPorts'
import { AccessKind, AccessStorePort, ConfigChange, StoredAccessItem } from '../ports/output/statePorts'
import { AuthorizationCatalog, ListedItem, OWNER_ROLE } from './authorizationCatalog'
import { AccessDescription } from './accessView'

/** Where the gateway keeps what is its own (docs/GATEWAY_STATE.md): the source, how it is read, its schema */
export interface StateDescription {
	kind: 'sqlite' | 'orm' | 'memory'
	dialect?: string
	/** without secrets */
	connection?: unknown
	file?: string
	/** in words: SQLite /workspace/.data-gateway/state.sqlite */
	where: string
	managedBy: 'node:sqlite' | 'lambdaORM' | 'memory'
	/** state.source said in the configuration (else the SQLite of the volume, or memory) */
	configured: boolean
	refreshMs: number
	required: boolean
	/** it could be read the last time */
	available: boolean
	/** the lambdaORM.yaml of the system schema of the state (its entities, its mapping, its source) */
	schema?: string
	/** its source and mapping come from the administration (.data-gateway/persist.yaml) */
	persisted: boolean
	/** its mapping can change (a database through λORM) */
	mappingEditable: boolean
}

/** The role of a schema of who asks, as the gateway adds to it (what it reads and writes is of λORM: the schema says it) */
export interface MySchemaRole {
	/** its role of λORM: view.role, a view, default */
	name: string
	/** none: the stage of the schema */
	stages: string[]
	actions: string[]
	maxRows?: number
	approval?: 'writes'
}

/** Who asks (docs/DATA_GATEWAY_AUTHORIZATION.md §8): its user, how it came in, its roles (of the administration, and one by schema) */
export interface Me {
	name: string
	via?: string
	/** the actions it has before a schema: those of its roles of the administration */
	permissions: string[]
	context?: Record<string, unknown>
	/** its roles of the administration, and those of no schema the gateway has (they give nothing) */
	roles: { name: string, actions: string[], unknown?: boolean }[]
	/** by schema: its role there (two, a mistake of a token: refused in that schema) */
	schemas: { path: string, roles: MySchemaRole[] }[]
}

/** A user as the administration shows it: never its password nor its keys, only whether it has them and their names */
export interface ShownUser {
	roles: string[]
	context?: Record<string, string | number | boolean>
	password: boolean
	keys: string[]
}

/** What a schema has, for a user or a role of it (GET /admin/scopes): its roles of λORM (view.role), stages and entities */
export interface SchemaScopeInfo { path: string, roles: string[], stages: string[], entities: string[] }

const isObject = (value: unknown): value is Record<string, any> => typeof value === 'object' && value !== null && !Array.isArray(value)

const shownUser = (user: UserConfig): ShownUser => ({
	roles: [...user.roles],
	...(user.context ? { context: { ...user.context } } : {}),
	password: !!user.password,
	keys: (user.keys ?? []).map(k => k.name)
})

/**
 * The users and the roles kept in the state of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md §8):
 * listed with those of the YAML, created, changed, removed (a removed one of the YAML stays removed), or back to the
 * YAML. With the action roles (of a role of the administration); nobody gives itself what it doesn't have, nor leaves
 * the gateway without a role that administers. Each change is recorded (who, when, before and after; never a secret)
 * and the catalog of this replica is loaded again at once; the others see it within state.refresh.
 */
export class AccessAdmin {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly store: AccessStorePort,
		private readonly catalog: AuthorizationCatalog,
		private readonly secrets: SecretsPort,
		private readonly clock: ClockPort,
		private readonly id: () => string,
		private readonly logger: LoggerPort,
		private readonly accessOf: () => AccessDescription = () => ({ permissions: KNOWN_PERMISSIONS, authentications: [] }),
		private readonly stateOf?: () => StateDescription
	) {}

	/** where the gateway keeps its state (sessions, roles, its observability) and its schema, without secrets */
	public state (who: Principal): StateDescription {
		if (!who.permissions.has('roles') && !who.permissions.has('persist')) throw forbidden(who.name, 'persist')
		if (!this.stateOf) throw notFound('this gateway says nothing of its state')
		return this.stateOf()
	}

	/** who may come in (the methods of authentication, never a secret) and every action there is */
	public access (who: Principal): AccessDescription & { gatewayActions: readonly Permission[], schemaActions: readonly Permission[] } {
		this.require(who)
		return { ...this.accessOf(), gatewayActions: GATEWAY_ACTIONS, schemaActions: SCHEMA_ACTIONS }
	}

	public require (who: Principal): void {
		if (!who.permissions.has('roles')) throw forbidden(who.name, 'roles')
	}

	/** who asks and what its roles give it, by schema: any credential, about itself */
	public me (who: Principal): Me {
		const roles = who.roles ?? []
		const schemas = new Map<string, Me['schemas'][number]>()
		const schemaOf = (path: string) => {
			if (!schemas.has(path)) schemas.set(path, { path, roles: [] })
			return schemas.get(path)!
		}
		const admin: Me['roles'] = []
		for (const name of roles) {
			if (isAdminRole(name)) {
				const role = this.catalog.adminRole(name)
				admin.push(role ? { name, actions: [...role.actions] } : { name, actions: [], unknown: true })
				continue
			}
			const q = this.catalog.splitRole(name)
			const role = this.catalog.schemaRole(name)
			if (!q || !role) { admin.push({ name, actions: [], unknown: true }); continue }
			schemaOf(q.schema).roles.push({
				name: q.name,
				stages: [...(role.stages ?? [])],
				actions: [...role.actions],
				...(role.maxRows !== undefined ? { maxRows: role.maxRows } : {}),
				...(role.approval ? { approval: role.approval } : {})
			})
		}
		return {
			name: who.name,
			...(who.via ? { via: who.via } : {}),
			permissions: [...who.permissions],
			...(who.context ? { context: who.context } : {}),
			roles: admin,
			schemas: [...schemas.values()].sort((a, b) => a.path.localeCompare(b.path))
		}
	}

	// ─── listing ─────────────────────────────────────────────────────────────

	public users (who: Principal): ListedItem<ShownUser>[] {
		this.require(who)
		return this.catalog.list<UserConfig>('user').map(item => ({ ...item, ...(item.config ? { config: shownUser(item.config) } : {}) })) as ListedItem<ShownUser>[]
	}

	/**
	 * the roles: of the administration (no schema) and what the gateway adds to the roles of λORM of each schema
	 * (<schema>.<view>.<role>, or <schema>.<view>: its role is view.role, or the view)
	 */
	public roles (who: Principal, schema?: string): (ListedItem<RoleConfig | AdminRoleConfig> & { schema?: string, role: string, builtIn?: boolean })[] {
		this.require(who)
		const listed = this.catalog.list<RoleConfig | AdminRoleConfig>('role')
			.map(item => {
				const q = this.catalog.splitRole(item.name)
				return { ...item, ...(q ? { schema: q.schema } : {}), role: q ? q.name : item.name }
			})
			.filter(item => schema === undefined || item.schema === schema)
		// default.owner of a schema: always there, never changed
		const owner = schema === undefined ? [] : [{ name: qualify(schema, OWNER_VIEW), config: OWNER_ROLE, source: 'yaml' as const, inYaml: false, schema, role: OWNER_VIEW, builtIn: true }]
		return [...owner, ...listed.filter(r => !isOwner(r.role))]
	}

	public async changes (who: Principal, limit: number): Promise<ConfigChange[]> {
		this.require(who)
		return (await this.store.changes(Math.min(Math.max(Math.trunc(limit) || 100, 1), 1000))).filter(c => c.area === 'roles')
	}

	// ─── changes ─────────────────────────────────────────────────────────────

	/**
	 * A user: { roles, context, password, keys }. password: a new one (kept as its hash; omitted, the one it had);
	 * keys: by name, those it keeps (a new one is created with createKey, its value shown once)
	 */
	public async putUser (who: Principal, name: string, body: unknown, reason?: string): Promise<ListedItem<ShownUser>> {
		this.require(who)
		if (!NAME.test(name)) throw badRequest('ValidationError', 'the name of a user: letters, digits and _ . : @ - (up to 200)')
		if (!isObject(body)) throw badRequest('ValidationError', 'a user is { roles, context, password, keys }')
		const before = this.catalog.user(name)
		const keys = this.keptKeys(before, body.keys)
		const raw: Record<string, unknown> = { ...body, ...(keys.length ? { keys } : {}) }
		if (body.keys !== undefined && !keys.length) delete raw.keys
		delete raw.password
		const user = this.valid(issues => readUser(raw, 'user', issues, true))!
		this.oneBySchema(user.roles)
		if (typeof body.password === 'string' && body.password) user.password = this.secrets.hashPassword(body.password)
		else if (body.password === null || body.password === '') delete user.password
		else if (before?.password) user.password = isPasswordHash(before.password) ? before.password : this.secrets.hashPassword(before.password)
		await this.save(who, 'user', name, user, reason, before)
		return this.users(who).find(u => u.name === name)!
	}

	/** the keys a user keeps: by name, with what it had (its hash; one of the YAML, hashed now) */
	private keptKeys (before: UserConfig | undefined, raw: unknown): UserKeyConfig[] {
		const had = before?.keys ?? []
		if (raw === undefined) return had.map(k => this.hashed(k))
		if (!Array.isArray(raw)) throw badRequest('ValidationError', 'keys: a list of the names of the keys it keeps ({ name })')
		return raw.map((entry: unknown) => {
			const keyName = typeof entry === 'string' ? entry : isObject(entry) ? String(entry.name ?? '') : ''
			const key = had.find(k => k.name === keyName)
			if (!key) throw badRequest('ValidationError', `the user has no key "${keyName}" (a new key: POST /admin/users/{name}/keys)`)
			return this.hashed(key)
		})
	}

	private hashed (key: UserKeyConfig): UserKeyConfig {
		return key.hash ? { name: key.name, hash: key.hash } : { name: key.name, hash: this.secrets.hashKey(key.value ?? '') }
	}

	/** a new API key of a user: its value, shown only now (the state keeps its hash) */
	public async createKey (who: Principal, name: string, keyName: unknown, reason?: string): Promise<{ name: string, value: string }> {
		this.require(who)
		const before = this.catalog.user(name)
		if (!before) throw notFound(`there is no user "${name}"`)
		const key = typeof keyName === 'string' ? keyName : ''
		if (!NAME.test(key)) throw badRequest('ValidationError', 'the name of a key: letters, digits and _ . : @ - (up to 200)')
		if ((before.keys ?? []).some(k => k.name === key)) throw new GatewayError(409, 'ConflictError', `the user "${name}" has a key "${key}" already`)
		const value = this.secrets.newKey()
		const user: UserConfig = { ...before, keys: [...(before.keys ?? []).map(k => this.hashed(k)), { name: key, hash: this.secrets.hashKey(value) }] }
		if (user.password && !isPasswordHash(user.password)) user.password = this.secrets.hashPassword(user.password)
		await this.save(who, 'user', name, user, reason, before)
		return { name: key, value }
	}

	/** two roles of the same schema: 400 (one by schema, docs/DATA_GATEWAY_AUTHORIZATION.md §3.4) */
	private oneBySchema (roles: string[]): void {
		const bySchema = new Map<string, string[]>()
		for (const role of roles) {
			const q = this.catalog.splitRole(role)
			if (q) bySchema.set(q.schema, [...(bySchema.get(q.schema) ?? []), q.name])
		}
		for (const [schema, list] of bySchema) {
			if (list.length > 1) throw badRequest('ValidationError', `two roles of the schema "${schema || '/'}" (${list.join(', ')}): one by schema`)
		}
	}

	/**
	 * a role: what the gateway adds to a role of λORM of a schema (<schema>.<view>.<role> or <schema>.<view>: { stages,
	 * actions, maxRows, approval }) or one of the administration (no dot: { actions })
	 */
	public async putRole (who: Principal, name: string, body: unknown, reason?: string): Promise<unknown> {
		this.require(who)
		let role: RoleConfig | AdminRoleConfig
		if (isAdminRole(name)) {
			if (!NAME.test(name)) throw badRequest('ValidationError', 'a role of the administration: letters, digits and _ : @ - (no dot)')
			role = this.valid(issues => readAdminRole(body, 'role', issues))!
		} else {
			const q = this.catalog.splitRole(name)
			if (!q || !VIEW_ROLE.test(q.name)) throw badRequest('ValidationError', 'a role of a schema: <schema>.<view>.<role> (a role of λORM of a schema of the gateway) or <schema>.<view>')
			if (isOwner(q.name)) throw badRequest('ValidationError', 'default (default.owner) is the role of every schema, with everything: it can\'t be changed')
			role = this.valid(issues => readRole(body, 'role', issues))!
		}
		await this.save(who, 'role', name, role, reason, this.current('role', name))
		return role
	}

	/**
	 * A schema created by who (docs/DATA_GATEWAY_AUTHORIZATION.md §3.2): its user gets default (default.owner) of it, if
	 * it has no role there. A token's user can't be changed here (its token says its roles).
	 */
	public async grantCreator (who: Principal, path: string): Promise<void> {
		const role = qualify(path, OWNER_VIEW)
		const user = who.via === 'jwt' ? undefined : this.catalog.user(who.name)
		if (!user) return
		if (user.roles.some(r => this.catalog.splitRole(r)?.schema === path)) return
		await this.save(who, 'user', who.name, { ...user, roles: [...user.roles, role] }, 'the schema was created', user, false)
	}

	/** removes a user or a role: of the YAML, it stays removed (revert goes back to it) */
	public async remove (who: Principal, kind: AccessKind, name: string, reason?: string): Promise<void> {
		this.require(who)
		if (kind === 'role' && isOwner(this.catalog.splitRole(name)?.name ?? '')) throw badRequest('ValidationError', 'default (default.owner) is the role of every schema: it can\'t be removed')
		const before = this.current(kind, name)
		if (before === undefined) throw notFound(`there is no ${kind} "${name}"`)
		if (this.catalog.yamlOf(kind, name) !== undefined) await this.save(who, kind, name, null, reason, before)
		else await this.revertItem(who, kind, name, reason, before)
	}

	/** back to the YAML: what the state says of it is removed (of one the YAML doesn't have, it is removed) */
	public async revert (who: Principal, kind: AccessKind, name: string, reason?: string): Promise<void> {
		this.require(who)
		if (!this.catalog.storedItems().some(i => i.kind === kind && i.name === name)) throw notFound(`the state of the gateway says nothing of the ${kind} "${name}"`)
		await this.revertItem(who, kind, name, reason, this.current(kind, name))
	}

	private current (kind: AccessKind, name: string): unknown {
		return kind === 'user' ? this.catalog.user(name) : (this.catalog.roleEntry(name) ?? this.catalog.adminRole(name))
	}

	private async revertItem (who: Principal, kind: AccessKind, name: string, reason: string | undefined, before: unknown): Promise<void> {
		const items = this.catalog.storedItems().filter(i => !(i.kind === kind && i.name === name))
		this.check(who, items)
		await this.store.remove(kind, name, this.change(who, kind, name, before, this.catalog.yamlOf(kind, name), reason))
		await this.reload()
		this.logger.info(`[data-gateway] authorization: "${who.name}" reverted the ${kind} "${name}"`)
	}

	/** checked: nobody gives itself what it doesn't have (the gateway, giving a schema to its creator, doesn't check) */
	private async save (who: Principal, kind: AccessKind, name: string, config: unknown, reason: string | undefined, before: unknown, checked = true): Promise<void> {
		const at = this.clock.now().toISOString()
		const item: StoredAccessItem = { kind, name, config, updatedAt: at, updatedBy: who.name }
		if (checked) this.check(who, [...this.catalog.storedItems().filter(i => !(i.kind === kind && i.name === name)), item])
		await this.store.put(item, this.change(who, kind, name, before, config, reason, at))
		await this.reload()
		this.logger.info(`[data-gateway] authorization: "${who.name}" ${config === null ? 'removed' : 'saved'} the ${kind} "${name}"`)
	}

	private valid<T> (read: (issues: string[]) => T | undefined): T {
		const issues: string[] = []
		const value = read(issues)
		if (issues.length || value === undefined) throw badRequest('ValidationError', issues.join('; ') || 'not valid')
		return value
	}

	/**
	 * What the change would leave: nobody gives itself what it doesn't have (an action, a stage or a role of λORM of a
	 * schema, an action of the administration), and some role of the administration still administers
	 */
	private check (who: Principal, items: StoredAccessItem[]): void {
		const before = this.capabilities(who, this.catalog)
		const after = this.catalog.withItems(items)
		// default.owner of a schema has every role of λORM, every stage and every action there
		const more = [...this.capabilities(who, after)].filter(c => !before.has(c) && !before.has(`${c.split(':')[0]}:*`))
		if (more.length) throw new GatewayError(403, 'ForbiddenError', `"${who.name}" can't give itself what it doesn't have: ${more.join(', ')}`)
		const administers = (catalog: AuthorizationCatalog) => catalog.list<AdminRoleConfig>('role').some(r => isAdminRole(r.name) && r.config?.actions?.includes('roles'))
		if (administers(this.catalog) && !administers(after)) throw new GatewayError(409, 'ConflictError', 'no role of the administration would keep the action roles')
	}

	/**
	 * what a principal may do with a catalog: admin:<action>, <schema>:action:<action>, <schema>:stage:<stage>,
	 * <schema>:role:<view.role>; <schema>:* with default.owner (everything there)
	 */
	private capabilities (who: Principal, catalog: AuthorizationCatalog): Set<string> {
		const roles = who.via === 'jwt' || !catalog.user(who.name) ? [...(who.roles ?? [])] : catalog.user(who.name)!.roles
		const own = new Set<string>()
		for (const action of catalog.adminActionsOf(roles)) own.add(`admin:${action}`)
		for (const role of roles) {
			const q = catalog.splitRole(role)
			const grant = q ? catalog.grantOf(role) : undefined
			if (!q || !grant) continue
			const schema = q.schema || '/'
			if (isOwner(q.name)) { own.add(`${schema}:*`); continue }
			own.add(`${schema}:role:${q.name}`)
			for (const action of grant.actions) own.add(`${schema}:action:${action}`)
			for (const stage of grant.stages) own.add(`${schema}:stage:${stage}`)
		}
		return own
	}

	/** a change as it is recorded: never a password nor a key */
	private change (who: Principal, kind: AccessKind, name: string, before: unknown, after: unknown, reason?: string, at = this.clock.now().toISOString()): ConfigChange {
		const shown = (value: unknown) => kind === 'user' && value ? shownUser(value as UserConfig) : value
		return {
			id: this.id(),
			area: 'roles',
			key: `${kind}:${name}`,
			...(before !== undefined ? { before: shown(before) } : {}),
			...(after !== undefined ? { after: shown(after) } : {}),
			by: who.name,
			at,
			...(reason ? { reason: String(reason).slice(0, 1000) } : {})
		}
	}

	public async reload (): Promise<void> {
		this.catalog.load(await this.store.items())
	}
}

/**
 * The users and the roles of the state in this replica: loaded at the start and again when their
 * version moves (another replica saved one), every refreshMs. Without the source, the YAML alone: said, and tried again.
 */
export class AccessRefresher {
	private timer?: ReturnType<typeof setInterval>
	private seen = -1
	public available = false

	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly store: AccessStorePort, private readonly catalog: AuthorizationCatalog, private readonly refreshMs: number, private readonly logger: LoggerPort) {}

	public async refresh (): Promise<void> {
		try {
			const version = await this.store.version()
			if (version !== this.seen) {
				this.catalog.load(await this.store.items())
				this.seen = version
			}
			if (!this.available) this.logger.info('[data-gateway] state: the authorization of the state loaded')
			this.available = true
		} catch (error: any) {
			if (this.available || this.seen === -1) this.logger.warn(`[data-gateway] state: the authorization of the state can't be read (${error?.message ?? error}): the YAML alone`)
			this.available = false
			this.seen = -2
		}
	}

	public start (): void {
		if (this.refreshMs > 0 && !this.timer) {
			this.timer = setInterval(() => { this.refresh().catch(() => undefined) }, this.refreshMs)
			this.timer.unref?.()
		}
	}

	public stop (): void {
		if (this.timer) clearInterval(this.timer)
		this.timer = undefined
	}
}
