import { forbidden, GatewayError } from '../errors/gatewayError'
import { canUse, missingAccess, QueryNeeds, Usage } from './access'
import { Permission } from './permission'
import { Principal } from './principal'

export type Operation =
	| 'plan' | 'metadata' | 'model' | 'parameters' | 'constraints'
	| 'execute' | 'executeScript' | 'executeQueued'
	| 'schema' | 'stageExists' | 'stageExport' | 'stageImport'
	/** the commands of the workspaces (admin): fetch reads, push and drop change the databases */
	| 'stageFetch' | 'stagePush' | 'stageDrop'
	/** pull: changes the schema with the structure of the databases */
	| 'stagePull'

/**
 * The permissions an operation needs. `writes` (from the query classification) matters for execute and
 * executeQueued: a query that writes needs `write` on top of `read` / `queue`.
 */
export const requiredPermissions = (operation: Operation, writes = false): Permission[] => {
	switch (operation) {
	case 'execute':
		return writes ? ['write'] : ['read']
	case 'executeQueued':
		return writes ? ['queue', 'write'] : ['queue']
	case 'executeScript':
		return ['script']
	case 'stageExport':
		return ['stage.export']
	case 'stageImport':
		return ['stage.import']
	case 'stagePush':
	case 'stageDrop':
		return ['ddl']
	case 'stagePull':
		return ['config.write']
	default:
		return ['read']
	}
}

/** (crm.company, stage default): its role of λORM and its stage */
const where = (principal: Principal): string => {
	const parts = [principal.view && principal.view !== 'default' ? principal.view : '', principal.stage ? `stage ${principal.stage}` : ''].filter(Boolean)
	return parts.length ? ` (${parts.join(', ')})` : ''
}

/** Throws 403 (ForbiddenError) naming the first permission the principal lacks. */
export const authorize = (principal: Principal, operation: Operation, writes = false): void => {
	for (const permission of requiredPermissions(operation, writes)) {
		if (!principal.permissions.has(permission)) {
			throw forbidden(principal.name, permission)
		}
	}
}

/**
 * A query, entity by entity (docs/DATA_GATEWAY_AUTHORIZATION.md §6): first the action of its operation (queue), then
 * what it does with each sentence against what its role of λORM reads and writes; 403 with all that is missing (λORM
 * checks the rest when it builds the sentence). A principal without access by entity (a test, adapter none) has it for
 * every entity by its permissions read and write.
 */
export const authorizeQuery = (principal: Principal, operation: 'execute' | 'executeQueued' | 'plan', query: { writes: boolean, needs: QueryNeeds }): void => {
	if (operation === 'executeQueued' && !principal.permissions.has('queue')) throw forbidden(principal.name, 'queue')
	if (!principal.access) {
		for (const permission of query.writes ? ['write'] as const : ['read'] as const) {
			if (!principal.permissions.has(permission)) throw forbidden(principal.name, permission)
		}
		return
	}
	const missing = missingAccess(principal.access, query.needs)
	// a query whose sentences could not be read is a write of nothing known: it needs some write
	if (!Object.keys(query.needs).length && query.writes && !principal.permissions.has('write')) missing.push('write')
	if (missing.length) {
		throw new GatewayError(403, 'ForbiddenError', `"${principal.name}" may not ${missing.join(', ')}${where(principal)}`)
	}
}

/** One entity: to read it (a subscription to its writes, a file of a row) or to write it (the file of a property) */
export const authorizeEntity = (principal: Principal, entity: string, usage: Usage): void => {
	if (!principal.access) {
		if (!principal.permissions.has(usage)) throw forbidden(principal.name, usage)
		return
	}
	if (!canUse(principal.access, entity, usage)) {
		throw new GatewayError(403, 'ForbiddenError', `"${principal.name}" may not ${usage} ${entity}${where(principal)}`)
	}
}
