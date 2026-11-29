import { EntityAccessConfig } from '../config/dataGatewayConfig'

/** How a query uses an entity: select reads it; insert, update, delete, bulkInsert, upsert, merge… write it */
export type Usage = 'read' | 'write'

/** What a principal may do with one entity */
export interface EntityAccess { read: boolean, write: boolean }

/**
 * By entity, what a principal may do with it in the stage of its request (docs/DATA_GATEWAY_AUTHORIZATION.md §4): the
 * sum of the permissions of its roles in that stage. '*': every entity of the schema; customer*, *detail, *stage*: those
 * that match.
 */
export type AccessMap = Record<string, EntityAccess>

export const EVERY_ENTITY = '*'

/**
 * An entity of a permission may be a pattern (docs/DATA_GATEWAY_AUTHORIZATION.md §3.2): '*' every entity, customer* the
 * ones that start with customer, *detail those that end with it, *stage* those that have it; without caring for the case
 */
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

/**
 * The sum of the entities of some permissions: an entity gets read if one gives it, write if one gives it; with
 * relations, its children too (its oneToMany relations, one level). An entity named and inherited adds both.
 */
export const accessOf = (permissions: readonly Record<string, EntityAccessConfig>[], childrenOf: (entity: string) => string[], entities: () => string[] = () => []): AccessMap => {
	const access: AccessMap = {}
	const give = (entity: string, read: boolean, write: boolean) => {
		const current = access[entity] ?? { read: false, write: false }
		access[entity] = { read: current.read || read, write: current.write || write }
	}
	for (const granted of permissions) {
		for (const [entity, config] of Object.entries(granted)) {
			give(entity, config.read, config.write)
			if (config.relations && entity !== EVERY_ENTITY) {
				// a pattern: the children of each entity it matches
				for (const parent of isPattern(entity) ? entities().filter(e => matches(entity, e)) : [entity]) {
					for (const child of childrenOf(parent)) give(child, config.read, config.write)
				}
			}
		}
	}
	return access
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
