import type { DomainInfo } from './diagram'
import { callNameOf, parseSignature } from './functionSignature'
import type { QueryCall } from './lambdaCompletion'

interface Found extends QueryCall {
	body: string
	declared?: string
}

/**
 * The queries of the projects (their contents) that another query starts from, or a script calls (λORM ≥ 7.1): the ones
 * with a signature, its parameters in order. The entity of their rows: the one their signature says, else the one their
 * body starts from (an entity, or another of these queries).
 */
export const queryCallsOf = (contents: unknown[], domain: DomainInfo | undefined): QueryCall[] => {
	const found: Found[] = []
	const visit = (content: unknown): void => {
		for (const e of Array.isArray(content) ? content : []) {
			if (e?.type === 'folder') visit(e.content)
			if (e?.type !== 'query' || typeof e.signature !== 'string') continue
			const signature = parseSignature(e.signature)
			if (!signature) continue
			found.push({
				name: callNameOf(e.signature, e.name),
				params: signature.params.map(p => p.name),
				body: typeof e.body === 'string' ? e.body : '',
				...(signature.returnType ? { declared: signature.returnType } : {}),
				...(typeof e.description === 'string' && e.description ? { description: e.description } : {})
			})
		}
	}
	contents.forEach(visit)
	const entities = new Set((domain?.entities ?? []).map(e => e.name))
	const byName = new Map(found.map(q => [q.name, q]))
	const entityOf = (query: Found, seen: Set<string>): string | undefined => {
		if (query.declared) return query.declared
		const start = /^\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(\()?/.exec(query.body)
		if (!start) return undefined
		// an entity and its clauses (Customers.filter…), or a query of a project called (crm.byName(…)…)
		const first = start[1].split('.')[0]
		if (entities.has(first)) return first
		const other = start[2] ? byName.get(start[1]) : undefined
		return other && !seen.has(other.name) ? entityOf(other, new Set([...seen, query.name])) : undefined
	}
	return found.map(q => {
		const entity = entityOf(q, new Set())
		return { name: q.name, params: q.params, ...(entity ? { entity } : {}), ...(q.description ? { description: q.description } : {}) }
	})
}

/** the queries GET /{schema}/queries lists (with their signature and the entity of their rows) that can be called */
export const queryCallsFromList = (list: { name: string, signature?: string, entity?: string, description?: string }[]): QueryCall[] =>
	list.flatMap(q => {
		const signature = q.signature ? parseSignature(q.signature) : undefined
		if (!signature) return []
		return [{ name: q.name, params: signature.params.map(p => p.name), ...(q.entity ? { entity: q.entity } : {}), ...(q.description ? { description: q.description } : {}) }]
	})
