import type { CompletionItem } from '../components/CodeEditor'
import { ExpressionLanguage } from '../application/ports'
import { expressionCompletions } from './expressionCompletion'
import { callNameOf, parseSignature, SignatureParam } from './functionSignature'
import { DomainInfo, EntityInfo } from './diagram'

/** A function of the application (λORM ≥ 7): the name it is called by, its signature and what it does */
export interface AppFunctionInfo {
	name: string
	signature: string
	description?: string
}

/** the functions of the content of a project, the ones in its folders too */
export const appFunctionsOf = (content: unknown): AppFunctionInfo[] =>
	(Array.isArray(content) ? content : []).flatMap((e: any): AppFunctionInfo[] => {
		if (e?.type === 'folder') return appFunctionsOf(e.content)
		if (typeof e?.type !== 'string' || !e.type.endsWith('Function') || typeof e.signature !== 'string' || !parseSignature(e.signature)) return []
		return [{ name: callNameOf(e.signature, e.name), signature: e.signature, ...(typeof e.description === 'string' && e.description ? { description: e.description } : {}) }]
	})

/**
 * the queries and the scripts of the projects with a signature: a script calls them by their name and gets their rows
 * (or their result), in its transaction (λORM ≥ 7.1)
 */
export const appCallsOf = (content: unknown): AppFunctionInfo[] =>
	(Array.isArray(content) ? content : []).flatMap((e: any): AppFunctionInfo[] => {
		if (e?.type === 'folder') return appCallsOf(e.content)
		if ((e?.type !== 'query' && e?.type !== 'script') || typeof e.signature !== 'string' || !parseSignature(e.signature)) return []
		return [{ name: callNameOf(e.signature, e.name), signature: e.signature, ...(typeof e.description === 'string' && e.description ? { description: e.description } : {}) }]
	})

/** a signature as the help shows it: geo.distance(a: number, b: number): number */
const shown = (f: AppFunctionInfo): string => {
	const s = parseSignature(f.signature)!
	return `${f.name}(${s.params.map(p => `${p.name}: ${p.type}`).join(', ')})${s.returnType ? `: ${s.returnType}` : ''}`
}

const item = (f: AppFunctionInfo, label: string): CompletionItem => {
	const params = parseSignature(f.signature)!.params
	return { label, kind: 'function', insertText: params.length ? `${label}($1)` : `${label}()`, snippet: params.length > 0, detail: shown(f), ...(f.description ? { documentation: f.description } : {}) }
}

/**
 * After `param.` (or `param.relation.`), when the parameter is an entity or an abstract entity of the domain: its
 * properties (with their type) and its relations (with the entity they go to). Undefined when the path is not one.
 */
const membersOf = (before: string, params: SignatureParam[], domain: DomainInfo | undefined): CompletionItem[] | undefined => {
	const path = /(?:^|[^\w.])([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\.\s*[A-Za-z_]*$/.exec(before)
	if (!path || !domain) return undefined
	const [root, ...steps] = path[1].split('.')
	const param = params.find(p => p.name === root)
	if (!param) return undefined
	const all = [...(domain.entities ?? []), ...(domain.abstracts ?? [])]
	const entityOf = (type: string): EntityInfo | undefined => all.find(e => e.name === type.replace(/\[\]$/, ''))
	let entity = entityOf(param.type)
	for (const step of steps) {
		const relation = entity?.relations?.find(r => r.name === step)
		entity = relation ? entityOf(relation.entity) : undefined
	}
	if (!entity) return undefined
	return [
		...(entity.properties ?? []).map(p => ({ label: p.name, kind: 'variable' as const, insertText: p.name, detail: (p as { type?: string }).type ?? 'string', documentation: p.inheritedFrom ? `${entity!.name} (${p.inheritedFrom})` : entity!.name })),
		...(entity.relations ?? []).map(r => ({ label: r.name, kind: 'key' as const, insertText: r.name, detail: `${r.type} ${r.entity}`, documentation: entity!.name }))
	]
}

/**
 * What to suggest in the body of a function, a script, a task or a listener (3xpr): after `param.` the properties and
 * relations of its entity (domain); after `namespace.` the functions of
 * the application in it; after another dot, the functions of 3xpr as methods; else the parameters of its signature, the
 * functions of the application by the name they are called and the functions, variables and constants of 3xpr. Their
 * signature and what they do are the help of the editor (its tooltip, the parameters of a call).
 */
export const scriptCompletions = (language: ExpressionLanguage | undefined, functions: AppFunctionInfo[], params: SignatureParam[], entities: string[], line: string, column: number, domain?: DomainInfo): CompletionItem[] => {
	const before = line.slice(0, column - 1)
	const members = membersOf(before, params, domain)
	if (members) return members
	const member = /(?:^|[^\w.])([A-Za-z_]\w*)\.\s*[A-Za-z_]*$/.exec(before)
	const inNamespace = member ? functions.filter(f => f.name.startsWith(`${member[1]}.`)) : []
	if (inNamespace.length) return inNamespace.map(f => item(f, f.name.slice(member![1].length + 1)))
	const base = expressionCompletions(language, '', entities, line, column)
	if (/\.\s*[A-Za-z_]*$/.test(before) || (before.match(/"/g) ?? []).length % 2 === 1) return base
	return [
		...params.map(p => ({ label: p.name, kind: 'variable' as const, insertText: p.name, detail: p.type })),
		...functions.map(f => item(f, f.name)),
		...base
	]
}
