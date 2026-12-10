/** What the state of the gateway keeps of the authorization (docs/DATA_GATEWAY_AUTHORIZATION.md §8) */
export type AccessKind = 'user' | 'role'

/**
 * A user or a role kept in the state of the gateway: new, or what replaces one of the YAML (config null: removed,
 * though the YAML has it). The name of a role of a schema is <schema>.<view>.<role> (what the gateway adds to that role
 * of λORM); a role without a dot is of the administration.
 */
export interface StoredAccessItem {
	kind: AccessKind
	name: string
	config: unknown | null
	updatedAt: string
	updatedBy: string
}

/** What the administration changes in the state: the authorization (users, roles, permissions), the settings of the gateway (its observability) */
export type ConfigArea = 'roles' | 'observability'

/** A setting of the gateway kept in the state (its observability): it replaces what the YAML says of it */
export interface StoredSetting {
	key: ConfigArea
	value: unknown
	updatedAt: string
	updatedBy: string
}

/** A change of the configuration kept in the state (docs/GATEWAY_STATE.md §4): who, when, before and after */
export interface ConfigChange {
	id: string
	area: ConfigArea
	/** user:<name>, role:<name>, permission:<name>, or the setting */
	key: string
	before?: unknown
	after?: unknown
	by: string
	at: string
	reason?: string
}

/**
 * The users, the roles and the permissions of the state, their changes and the version of each area
 * (docs/GATEWAY_STATE.md §3): a SQLite of the volume or a database through λORM; every replica that uses the same one
 * sees the same.
 */
export interface AccessStorePort {
	items (): Promise<StoredAccessItem[]>
	/** saves (or replaces) an item, with its change, and moves the version of the roles */
	put (item: StoredAccessItem, change: ConfigChange): Promise<void>
	/** removes an item (back to the YAML), with its change; false when there was none */
	remove (kind: AccessKind, name: string, change: ConfigChange): Promise<boolean>
	changes (limit: number): Promise<ConfigChange[]>
	/** the version of the authorization: it moves with every change */
	version (): Promise<number>
}

/** The settings of the gateway kept in the state (docs/GATEWAY_STATE.md §3), with their changes and their version */
export interface SettingStorePort {
	setting (key: ConfigArea): Promise<StoredSetting | undefined>
	/** saves (or replaces) a setting, with its change, and moves the version of its area */
	putSetting (setting: StoredSetting, change: ConfigChange): Promise<void>
	/** removes a setting (back to the YAML), with its change; false when there was none */
	removeSetting (key: ConfigArea, change: ConfigChange): Promise<boolean>
	/** the version of an area: it moves with every change of it */
	areaVersion (area: ConfigArea): Promise<number>
}
