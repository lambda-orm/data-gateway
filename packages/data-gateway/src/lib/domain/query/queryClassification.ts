import { Metadata } from '@lambdaorm/base'
import { QueryNeeds } from '../auth/access'

/** What a query does, read from its metadata tree: every sentence is a node with classtype "Sentence" and name = action. */
export interface QueryClassification {
	/** Actions of every sentence, the root one first (select, insert, update, delete, upsert, merge, bulkInsert, …) */
	actions: string[]
	/** Entities the sentences act on */
	entities: string[]
	/** True when any sentence is not a select, or when no sentence could be found (treated as a write, to be safe) */
	writes: boolean
	/**
	 * By entity, what the query does with it (docs/DATA_GATEWAY_AUTHORIZATION.md §6): the entity of a select (and of its
	 * includes) is read, that of any other sentence written. An entity only navigated in a filter or a map is not here.
	 */
	needs: QueryNeeds
}

const SENTENCE = 'Sentence'

export const classifyQuery = (metadata: Metadata): QueryClassification => {
	const actions: string[] = []
	const entities: string[] = []
	const needs: QueryNeeds = {}
	const walk = (node: Metadata | undefined): void => {
		if (!node) return
		if (node.classtype === SENTENCE) {
			actions.push(node.name)
			if (node.entity && !entities.includes(node.entity)) entities.push(node.entity)
			if (node.entity) needs[node.entity] = { ...needs[node.entity], [node.name === 'select' ? 'read' : 'write']: true }
		}
		for (const child of node.children || []) walk(child)
	}
	walk(metadata)
	const writes = actions.length === 0 || actions.some(action => action !== 'select')
	return { actions: [...new Set(actions)], entities, writes, needs }
}
