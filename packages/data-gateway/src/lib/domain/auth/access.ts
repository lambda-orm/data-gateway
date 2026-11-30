/** How a query uses an entity: select reads it; insert, update, delete, bulkInsert, upsert, merge… write it */
export type Usage = 'read' | 'write'

/** What a principal may do with one entity */
export interface EntityAccess { read: boolean, write: boolean }

/**
 * By entity, what a principal may do with it (docs/DATA_GATEWAY_AUTHORIZATION.md §4): what its role of λORM reads and
 * writes (ViewAccess). '*': every entity of the schema.
 */
export type AccessMap = Record<string, EntityAccess>

export const EVERY_ENTITY = '*'

/** A name of an access map may be a pattern: '*' every entity (customer*, *detail: those that match, without the case) */
export const isPattern = (name: string): boolean => name.includes('*')

const patterns = new Map<string, RegExp>()
export const matches = (pattern: string, entity: string): boolean => {
	if (!isPattern(pattern)) return pattern === entity
	let regex = patterns.get(pattern)
	if (!regex) {
		regex = new RegExp(`^${pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i')
		patterns.set(pattern, regex)
	}
	return regex.test(entity)
}

/** Every entity, to read and to write (adapter none, a principal of its own) */
export const FULL_ACCESS: AccessMap = { [EVERY_ENTITY]: { read: true, write: true } }

/** What λORM says a role of a view may do (ViewAccess.entities): undefined, everything */
export interface RoleAccess {
	entities?: Record<string, { read: boolean, write: boolean }>
}

/** The access of a role of λORM: by entity, its read and write; without entities (it may do everything), FULL_ACCESS */
export const accessOfRole = (role: RoleAccess | undefined): AccessMap => {
	if (!role?.entities) return FULL_ACCESS
	return Object.fromEntries(Object.entries(role.entities).map(([entity, a]) => [entity, { read: a.read === true, write: a.write === true }]))
}

/** what it may do with an entity: its name, or a pattern that matches it */
export const canUse = (access: AccessMap, entity: string, usage: Usage): boolean =>
	access[entity]?.[usage] === true || Object.entries(access).some(([name, a]) => a[usage] === true && isPattern(name) && matches(name, entity))

/** Some entity may be read (or written): what read and write mean for the operations that are not a query */
export const anyAccess = (access: AccessMap, usage: Usage): boolean => Object.values(access).some(a => a[usage])

/** What a query needs: by entity, read and / or write */
export type QueryNeeds = Record<string, { read?: boolean, write?: boolean }>

/** What of a query its access doesn't give: "write Orders", "read Customers" (in the order of the query) */
export const missingAccess = (access: AccessMap, needs: QueryNeeds): string[] => {
	const missing: string[] = []
	for (const [entity, need] of Object.entries(needs)) {
		for (const usage of ['write', 'read'] as const) {
			if (need[usage] && !canUse(access, entity, usage)) missing.push(`${usage} ${entity}`)
		}
	}
	return missing
}
