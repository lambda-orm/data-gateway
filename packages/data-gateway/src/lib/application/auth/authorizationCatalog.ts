import { AdminRoleConfig, DataGatewayConfig, RoleConfig, UserConfig } from '../../domain/config/dataGatewayConfig'
import { EVERY_STAGE, RoleGrant } from '../../domain/auth/roles'
import { GATEWAY_ACTIONS, Permission, SCHEMA_ACTIONS, withImplied } from '../../domain/auth/permission'
import { Principal } from '../../domain/auth/principal'
import { isAdminRole, isOwner, isWildcard, qualify, splitRole, wildcardMatches } from '../../domain/auth/names'
import { EVERY_ENTITY } from '../../domain/auth/access'
import { AccessKind, StoredAccessItem } from '../ports/output/statePorts'
import { SecretsPort } from '../ports/output/supportPorts'

/** The role of a principal in a schema (the edge puts it in the principal it sends to the schema): none, one or, a mistake of a token, two */
export interface RoleGrantsPort {
	grantsOf (principal: Principal, schema: string): RoleGrant[]
}

/** What a principal may do in a schema before the schema is asked (the administration of a workspace, at the edge) */
export interface SchemaActionsPort {
	/** the principal with the actions of its roles of the administration and of its role of that schema */
	inSchema (principal: Principal, schema: string): Principal
	/** the same, with its roles of every schema (what it may do somewhere) */
	everywhere (principal: Principal): Principal
}

/** Who comes in with a key or a password, and what a token's roles give before a schema */
export interface UserLookupPort {
	byKey (value: string): { name: string, user: UserConfig, key: string } | undefined
	byPassword (name: string, password: string): Promise<{ name: string, user: UserConfig } | undefined>
	/** the actions of its roles of the administration */
	adminActionsOf (roles: readonly string[]): Permission[]
	/** a role the gateway has (of the administration, or of a schema it has: <schema>.<view>.<role>) */
	hasRole (role: string): boolean
}

/** how long a password verified is not verified again, and how many are kept */
const VERIFIED_TTL_MS = 60000
const VERIFIED_MAX = 1000

/** default.owner of λORM, the role every schema has (docs/DATA_GATEWAY_AUTHORIZATION.md §3.2): everything, in every stage; it can't be changed */
export const OWNER_ROLE: RoleConfig = { stages: [EVERY_STAGE], actions: [...SCHEMA_ACTIONS] }

/** A role of λORM without an entry: the stage of the schema, no action */
export const PLAIN_ROLE: RoleConfig = { actions: [] }

/** Where an item comes from: the YAML, the state (new, or replacing one of the YAML) */
export interface ListedItem<T> {
	name: string
	/** what applies; undefined: removed from the administration though the YAML has it */
	config?: T
	source: 'yaml' | 'state'
	/** the YAML has it (a change of the state replaces it; removing that change goes back to it) */
	inYaml: boolean
	/** the state removed it */
	removed?: boolean
	updatedAt?: string
	updatedBy?: string
}

/**
 * The users and the roles of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md): those of the YAML (authorization and
 * orm.schemas[].authorization) and those of the state, which replace them (or remove them). The edge looks up here who
 * a key or a password is, the role of a principal in a schema and its actions.
 */
export class AuthorizationCatalog implements RoleGrantsPort, SchemaActionsPort, UserLookupPort {
	private readonly yaml: Record<AccessKind, Map<string, unknown>>
	private stored: StoredAccessItem[] = []
	private current: Record<AccessKind, Map<string, unknown>>
	/** the keys of the users by their hash, rebuilt when the users change (PERFORMANCE.md PF11) */
	private keyIndex: { of: Map<string, unknown>, byHash: Map<string, { name: string, user: UserConfig, key: string, value?: string, hash?: string }[]> } | undefined
	/** the passwords verified a moment ago (by a hash of user, password and what is kept): only the right ones */
	private readonly verified = new Map<string, number>()

	/**
	 * the paths of the schemas the gateway serves (those of a workspace too): the longest that is a prefix of a name is
	 * its schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.1); by default, those of orm.schemas
	 */
	public schemaPaths: () => string[]

	constructor (private readonly config: Pick<DataGatewayConfig, 'authorization' | 'orm'>, private readonly secrets: SecretsPort) {
		const users = new Map<string, unknown>(Object.entries(config.authorization?.users ?? {}))
		const roles = new Map<string, unknown>(Object.entries(config.authorization?.roles ?? {}))
		for (const schema of config.orm?.schemas ?? []) {
			for (const [name, role] of Object.entries(schema.authorization?.roles ?? {})) roles.set(qualify(schema.path, name), role)
		}
		const paths = (config.orm?.schemas ?? []).map(s => s.path)
		this.schemaPaths = () => paths
		this.yaml = { user: users, role: roles }
		this.current = this.merge()
	}

	/** the items of the state (loaded at the start, and again when they change) */
	public load (items: StoredAccessItem[]): void {
		this.stored = items
		this.current = this.merge()
	}

	/** the same YAML with other items of the state: what a change would leave */
	public withItems (items: StoredAccessItem[]): AuthorizationCatalog {
		const other = new AuthorizationCatalog(this.config, this.secrets)
		other.schemaPaths = this.schemaPaths
		other.load(items)
		return other
	}

	public storedItems (): StoredAccessItem[] {
		return this.stored
	}

	private merge (): Record<AccessKind, Map<string, unknown>> {
		const merged = { user: new Map(this.yaml.user), role: new Map(this.yaml.role) }
		for (const item of this.stored) {
			// a kind of before (the permissions of the gateway): nothing now
			if (!(item.kind in merged)) continue
			if (item.config === null) merged[item.kind].delete(item.name)
			else merged[item.kind].set(item.name, item.config)
		}
		return merged
	}

	public list<T> (kind: AccessKind): ListedItem<T>[] {
		if (!(kind in this.yaml)) return []
		const names = [...new Set([...this.yaml[kind].keys(), ...this.stored.filter(i => i.kind === kind).map(i => i.name)])].sort()
		return names.map(name => {
			const stored = this.stored.find(i => i.kind === kind && i.name === name)
			const inYaml = this.yaml[kind].has(name)
			const config = this.current[kind].get(name) as T | undefined
			return {
				name,
				...(config !== undefined ? { config } : {}),
				source: stored ? 'state' as const : 'yaml' as const,
				inYaml,
				...(stored && stored.config === null ? { removed: true } : {}),
				...(stored ? { updatedAt: stored.updatedAt, updatedBy: stored.updatedBy } : {})
			}
		})
	}

	public yamlOf (kind: AccessKind, name: string): unknown {
		return this.yaml[kind].get(name)
	}

	public user (name: string): UserConfig | undefined { return this.current.user.get(name) as UserConfig | undefined }

	/** a name of a role of a schema: its schema and its role of λORM (undefined: of the administration, or of no schema) */
	public splitRole (name: string): { schema: string, name: string } | undefined {
		return isAdminRole(name) ? undefined : splitRole(name, this.schemaPaths())
	}

	/**
	 * What the gateway adds to a role of λORM of a schema (<schema>.<view>.<role>): its entry, else the one of its view
	 * (<schema>.<view>), else none (the stage of the schema, no action); default.owner, everything
	 */
	public schemaRole (name: string): RoleConfig | undefined {
		const q = this.splitRole(name)
		if (!q) return undefined
		if (isOwner(q.name)) return OWNER_ROLE
		const own = this.current.role.get(qualify(q.schema, q.name)) as RoleConfig | undefined
		if (own) return own
		const view = q.name.includes('.') ? this.current.role.get(qualify(q.schema, q.name.split('.')[0])) as RoleConfig | undefined : undefined
		return view ?? PLAIN_ROLE
	}

	/** a role of the administration (a name without a dot) */
	public adminRole (name: string): AdminRoleConfig | undefined { return isAdminRole(name) ? this.current.role.get(name) as AdminRoleConfig | undefined : undefined }

	/** an entry of the gateway for a role of λORM (<schema>.<view>.<role> or <schema>.<view>) as it is kept */
	public roleEntry (name: string): RoleConfig | undefined { return isAdminRole(name) ? undefined : this.current.role.get(name) as RoleConfig | undefined }

	public hasRole (role: string): boolean {
		return isAdminRole(role) ? this.current.role.has(role) : this.splitRole(role) !== undefined
	}

	/**
	 * The user of a key: by the hash of the key, in an index of every key of every user (a key of the YAML by the hash
	 * of its value, one of the state by its hash); the one found compared in constant time
	 */
	public byKey (value: string): { name: string, user: UserConfig, key: string } | undefined {
		if (!value) return undefined
		const hash = this.secrets.hashKey(value)
		for (const candidate of this.keysByHash().get(hash) ?? []) {
			const matches = candidate.hash ? this.secrets.equals(hash, candidate.hash) : this.secrets.equals(value, candidate.value ?? '')
			if (matches) return { name: candidate.name, user: candidate.user, key: candidate.key }
		}
		return undefined
	}

	private keysByHash () {
		const users = this.current.user
		if (this.keyIndex?.of === users) return this.keyIndex.byHash
		const byHash = new Map<string, { name: string, user: UserConfig, key: string, value?: string, hash?: string }[]>()
		for (const [name, raw] of users) {
			const user = raw as UserConfig
			for (const key of user.keys ?? []) {
				const indexed = key.hash ?? (key.value ? this.secrets.hashKey(key.value) : undefined)
				if (!indexed) continue
				if (!byHash.has(indexed)) byHash.set(indexed, [])
				byHash.get(indexed)!.push({ name, user, key: key.name, value: key.value, hash: key.hash })
			}
		}
		this.keyIndex = { of: users, byHash }
		return byHash
	}

	/**
	 * A user by its password. scrypt is slow on purpose (~50 ms): a password verified a moment ago (VERIFIED_TTL_MS)
	 * is not verified again, by a hash of the user, the password and what is kept (a new password is another key).
	 * A wrong one always pays scrypt.
	 */
	public async byPassword (name: string, password: string): Promise<{ name: string, user: UserConfig } | undefined> {
		const user = this.user(name)
		const kept = user?.password ?? 'scrypt$AAAA$AAAA'
		const id = this.secrets.hashKey(`${name}\u0000${password}\u0000${kept}`)
		const now = Date.now()
		if (user?.password && (this.verified.get(id) ?? 0) > now) return { name, user }
		// a user without a password (or that doesn't exist) is still compared: the time doesn't say which
		const ok = await this.secrets.verifyPassword(password, kept)
		if (!user?.password || !ok) return undefined
		if (this.verified.size >= VERIFIED_MAX) {
			for (const [key, expires] of this.verified) if (expires <= now) this.verified.delete(key)
			if (this.verified.size >= VERIFIED_MAX) this.verified.delete(this.verified.keys().next().value!)
		}
		this.verified.set(id, now + VERIFIED_TTL_MS)
		return { name, user }
	}

	public adminActionsOf (roles: readonly string[]): Permission[] {
		return [...new Set(roles.flatMap(r => this.adminRole(r)?.actions ?? []))].filter(a => GATEWAY_ACTIONS.includes(a))
	}

	/** a role of a schema as it applies there: its role of λORM, and its stages, its actions, its limits */
	public grantOf (role: string): RoleGrant | undefined {
		const q = this.splitRole(role)
		if (q && isWildcard(q.name)) return this.wildcardGrant(role, q.schema, q.name)
		const config = this.schemaRole(role)
		if (!q || !config) return undefined
		return {
			role,
			view: isOwner(q.name) ? 'default' : q.name,
			stages: [...(config.stages ?? [])],
			actions: [...config.actions],
			...(config.maxRows !== undefined ? { maxRows: config.maxRows } : {}),
			...(config.approval ? { approval: config.approval } : {})
		}
	}

	/**
	 * A wildcard of a schema (<schema>.crm.*, <schema>.*): the entries of the configuration it matches go with it (the
	 * schema turns it into its roles, expandGrants); here, for what the edge decides, what all of them give together
	 * (with *, default.owner: everything)
	 */
	private wildcardGrant (role: string, schema: string, wildcard: string): RoleGrant {
		const prefix = qualify(schema, '')
		const entries: Record<string, RoleConfig> = {}
		for (const [name, config] of this.current.role) {
			if (isAdminRole(name) || !name.startsWith(prefix) || splitRole(name, this.schemaPaths())?.schema !== schema) continue
			const local = name.slice(prefix.length)
			if (wildcardMatches(wildcard, local)) entries[local] = config as RoleConfig
		}
		const all = [...Object.values(entries), PLAIN_ROLE, ...(wildcard === '*' ? [OWNER_ROLE] : [])]
		const plain = (c: RoleConfig) => ({ ...(c.stages ? { stages: [...c.stages] } : {}), actions: [...c.actions], ...(c.maxRows !== undefined ? { maxRows: c.maxRows } : {}), ...(c.approval ? { approval: c.approval } : {}) })
		return {
			role,
			view: wildcard,
			stages: [...new Set(all.flatMap(c => c.stages ?? []))],
			actions: [...new Set(all.flatMap(c => c.actions))],
			wildcard: Object.fromEntries(Object.entries(entries).map(([k, c]) => [k, plain(c)]))
		}
	}

	/** its roles of λORM in a schema, by the name of the role (the first, the one it works with when it doesn't choose) */
	public grantsOf (principal: Principal, schema: string): RoleGrant[] {
		return grantsFor(principal, roles => roles
			.filter(r => this.splitRole(r)?.schema === schema)
			.map(r => this.grantOf(r))
			.filter((g): g is RoleGrant => g !== undefined)
			.sort((a, b) => fullView(a.view).localeCompare(fullView(b.view))))
	}

	/**
	 * A principal of a user of the gateway (a key, a password) as the catalog has it now: its roles, its context
	 * and the actions of its roles of the administration; undefined, the user was removed. One of a token stays as it is.
	 */
	public currentOf (principal: Principal): Principal | undefined {
		if (principal.via === 'jwt' || principal.via === undefined || principal.roles === undefined) return principal
		const user = this.user(principal.name)
		if (!user) return undefined
		return {
			...principal,
			permissions: new Set(this.adminActionsOf(user.roles)),
			roles: [...user.roles],
			...(user.context ? { context: { ...user.context } } : {})
		}
	}

	public inSchema (principal: Principal, schema: string): Principal {
		return inSchemaOf(principal, this.grantsOf(principal, schema))
	}

	public everywhere (principal: Principal): Principal {
		return inSchemaOf(principal, grantsFor(principal, roles => roles.map(r => this.grantOf(r)).filter((g): g is RoleGrant => g !== undefined)))
	}
}

/**
 * The grants of a principal: those of its roles, or one of its own (the anonymous of adapter none, a principal made by a
 * test): its permissions, in every stage, with the role of λORM of the schema (default by default).
 */
export const grantsFor = (principal: Principal, of: (roles: readonly string[]) => RoleGrant[], view = 'default'): RoleGrant[] => {
	if (principal.grants) return [...principal.grants]
	if (principal.roles) return of(principal.roles)
	return [ownGrant(principal, principal.view ?? view)]
}

export const ownGrant = (principal: Principal, view = 'default'): RoleGrant => {
	const read = principal.permissions.has('read')
	const write = principal.permissions.has('write')
	return {
		role: principal.name,
		view,
		stages: [EVERY_STAGE],
		actions: [...principal.permissions].filter(p => p !== 'read' && p !== 'write'),
		...(principal.approval ? { approval: principal.approval } : {}),
		// its permissions say what it reads and writes (its role of λORM, when the schema has one for it, filters too)
		access: { [EVERY_ENTITY]: { read, write } }
	}
}

/**
 * A principal with what it may do in a schema whatever the stage: the actions of its role there, and read (it sees the
 * domain of its role of λORM; what it reads and writes, entity by entity, the schema says once it is asked)
 */
export const inSchemaOf = (principal: Principal, grants: RoleGrant[]): Principal => {
	const permissions = new Set(principal.permissions)
	for (const grant of grants) for (const action of withImplied(grant.actions)) permissions.add(action)
	if (grants.length) permissions.add('read')
	return { ...principal, permissions }
}

/**
 * The principal the edge sends to a schema: its roles there and what it chose there (a session); the facade of the
 * schema chooses with them its role and its stage, and until it does, what they give whatever the stage
 */
export const grantedIn = (principal: Principal, grants: RoleGrant[], schema?: string): Principal => {
	const choice = schema !== undefined ? principal.choices?.[schema] : undefined
	return { ...inSchemaOf(principal, grants), grants, ...(choice ? { choice } : {}) }
}

/** the name of a role of λORM as λORM lists it: default is default.owner */
export const fullView = (view: string): string => view === 'default' ? 'default.owner' : view
