import { AdminRoleConfig, DataGatewayConfig, PermissionConfig, RoleConfig, UserConfig } from '../../domain/config/dataGatewayConfig'
import { EVERY_STAGE, RoleGrant } from '../../domain/auth/roles'
import { GATEWAY_ACTIONS, Permission, SCHEMA_ACTIONS } from '../../domain/auth/permission'
import { Principal } from '../../domain/auth/principal'
import { EVERY_ENTITY } from '../../domain/auth/access'
import { qualify, splitName } from '../../domain/auth/names'
import { AccessKind, StoredAccessItem } from '../ports/output/statePorts'
import { SecretsPort } from '../ports/output/supportPorts'

/** The roles of a principal as they apply in a schema (the edge puts them in the principal it sends to the schema) */
export interface RoleGrantsPort {
	grantsOf (principal: Principal, schema: string): RoleGrant[]
}

/** What a principal may do in a schema before the schema is asked (the administration of a workspace, at the edge) */
export interface SchemaActionsPort {
	/** the principal with the actions of its roles of the administration and of that schema (and read / write if they give some entity) */
	inSchema (principal: Principal, schema: string): Principal
	/** the same, with its roles of every schema (what it may do somewhere) */
	everywhere (principal: Principal): Principal
}

/** Who comes in with a key or a password, and what a token's roles give before a schema */
export interface UserLookupPort {
	byKey (value: string): { name: string, user: UserConfig, key: string } | undefined
	byPassword (name: string, password: string): { name: string, user: UserConfig } | undefined
	/** the actions of its roles of the administration */
	adminActionsOf (roles: readonly string[]): Permission[]
	/** a role the gateway has (of the administration, or <schema>.<role>) */
	hasRole (role: string): boolean
}

/** The role every schema has (docs/DATA_GATEWAY_AUTHORIZATION.md §3.3): everything, in every stage; it can't be changed */
export const OWNER = 'owner'
export const OWNER_ROLE: RoleConfig = { stages: [EVERY_STAGE], permissions: [], actions: [...SCHEMA_ACTIONS] }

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
 * The users, the roles and the permissions of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md): those of the YAML
 * (authorization and orm.schemas[].authorization) and those of the state, which replace them (or remove them). The
 * edge looks up here who a key or a password is, the roles of a principal in a schema and its actions.
 */
export class AuthorizationCatalog implements RoleGrantsPort, SchemaActionsPort, UserLookupPort {
	private readonly yaml: Record<AccessKind, Map<string, unknown>>
	private stored: StoredAccessItem[] = []
	private current: Record<AccessKind, Map<string, unknown>>

	constructor (private readonly config: Pick<DataGatewayConfig, 'authorization' | 'orm'>, private readonly secrets: SecretsPort) {
		const users = new Map<string, unknown>(Object.entries(config.authorization?.users ?? {}))
		const roles = new Map<string, unknown>(Object.entries(config.authorization?.roles ?? {}))
		const permissions = new Map<string, unknown>()
		for (const schema of config.orm?.schemas ?? []) {
			for (const [name, role] of Object.entries(schema.authorization?.roles ?? {})) roles.set(qualify(schema.path, name), role)
			for (const [name, permission] of Object.entries(schema.authorization?.permissions ?? {})) permissions.set(qualify(schema.path, name), permission)
		}
		this.yaml = { user: users, role: roles, permission: permissions }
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
		other.load(items)
		return other
	}

	public storedItems (): StoredAccessItem[] {
		return this.stored
	}

	private merge (): Record<AccessKind, Map<string, unknown>> {
		const merged = { user: new Map(this.yaml.user), role: new Map(this.yaml.role), permission: new Map(this.yaml.permission) }
		for (const item of this.stored) {
			if (item.config === null) merged[item.kind].delete(item.name)
			else merged[item.kind].set(item.name, item.config)
		}
		return merged
	}

	public list<T> (kind: AccessKind): ListedItem<T>[] {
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
	/** a role of a schema (<schema>.<role>) */
	public schemaRole (name: string): RoleConfig | undefined {
		const q = splitName(name)
		if (!q) return undefined
		return q.name === OWNER ? OWNER_ROLE : this.current.role.get(name) as RoleConfig | undefined
	}
	/** a role of the administration (a name without a dot) */
	public adminRole (name: string): AdminRoleConfig | undefined { return splitName(name) ? undefined : this.current.role.get(name) as AdminRoleConfig | undefined }
	public permission (name: string): PermissionConfig | undefined { return this.current.permission.get(name) as PermissionConfig | undefined }

	public hasRole (role: string): boolean {
		return this.current.role.has(role) || splitName(role)?.name === OWNER
	}

	/**
	 * The user of a key: every key of every user compared (in constant time, matched or not, to keep the time even); a key
	 * of the YAML by its value, one of the state by its hash
	 */
	public byKey (value: string): { name: string, user: UserConfig, key: string } | undefined {
		if (!value) return undefined
		const hash = this.secrets.hashKey(value)
		let found: { name: string, user: UserConfig, key: string } | undefined
		for (const [name, raw] of this.current.user) {
			const user = raw as UserConfig
			for (const key of user.keys ?? []) {
				const matches = key.hash ? this.secrets.equals(hash, key.hash) : this.secrets.equals(value, key.value ?? '')
				if (matches && !found) found = { name, user, key: key.name }
			}
		}
		return found
	}

	public byPassword (name: string, password: string): { name: string, user: UserConfig } | undefined {
		const user = this.user(name)
		// a user without a password (or that doesn't exist) is still compared: the time doesn't say which
		const ok = this.secrets.verifyPassword(password, user?.password ?? 'scrypt$AAAA$AAAA')
		return user?.password && ok ? { name, user } : undefined
	}

	public adminActionsOf (roles: readonly string[]): Permission[] {
		return [...new Set(roles.flatMap(r => this.adminRole(r)?.actions ?? []))].filter(a => GATEWAY_ACTIONS.includes(a))
	}

	/** a role of a schema as it applies there: its stages, its actions and the entities of its permissions */
	public grantOf (role: string): RoleGrant | undefined {
		const q = splitName(role)
		const config = this.schemaRole(role)
		if (!q || !config) return undefined
		return {
			role,
			stages: [...config.stages],
			actions: [...config.actions],
			// the owner: every entity, to read and to write
			entities: q.name === OWNER
				? [{ [EVERY_ENTITY]: { read: true, write: true } }]
				: config.permissions.map(p => this.permission(qualify(q.schema, p))).filter((p): p is PermissionConfig => p !== undefined),
			...(config.maxRows !== undefined ? { maxRows: config.maxRows } : {}),
			...(config.approval ? { approval: config.approval } : {})
		}
	}

	public grantsOf (principal: Principal, schema: string): RoleGrant[] {
		return grantsFor(principal, roles => roles
			.filter(r => splitName(r)?.schema === schema)
			.map(r => this.grantOf(r))
			.filter((g): g is RoleGrant => g !== undefined))
	}

	/**
	 * A principal of a user of the gateway (a key, a password) as the catalog has it now: its views, its roles, its context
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
			views: [...user.views],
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
 * test): its permissions, in every stage and every entity.
 */
export const grantsFor = (principal: Principal, of: (roles: readonly string[]) => RoleGrant[]): RoleGrant[] => {
	if (principal.grants) return [...principal.grants]
	if (principal.roles) return of(principal.roles)
	return [ownGrant(principal)]
}

export const ownGrant = (principal: Principal): RoleGrant => {
	const read = principal.permissions.has('read')
	const write = principal.permissions.has('write')
	return {
		role: principal.name,
		stages: [EVERY_STAGE],
		actions: [...principal.permissions].filter(p => p !== 'read' && p !== 'write'),
		entities: read || write ? [{ [EVERY_ENTITY]: { read, write } }] : [],
		...(principal.approval ? { approval: principal.approval } : {})
	}
}

/** A principal with what it may do in a schema whatever the stage: its actions there, and read / write if it may some */
export const inSchemaOf = (principal: Principal, grants: RoleGrant[]): Principal => {
	const permissions = new Set(principal.permissions)
	for (const grant of grants) {
		for (const action of grant.actions) permissions.add(action)
		for (const entities of grant.entities) {
			for (const access of Object.values(entities)) {
				if (access.read) permissions.add('read')
				if (access.write) permissions.add('write')
			}
		}
	}
	return { ...principal, permissions }
}

/**
 * The principal the edge sends to a schema: its roles there (the facade of the schema chooses the stage with them) and,
 * until it does, what they give whatever the stage
 */
export const grantedIn = (principal: Principal, grants: RoleGrant[]): Principal => ({ ...inSchemaOf(principal, grants), grants })
