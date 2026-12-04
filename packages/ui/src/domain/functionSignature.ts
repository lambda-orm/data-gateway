import type { CompletionItem } from '../components/CodeEditor'
import { DomainInfo } from './diagram'

/** The types of λORM a parameter or a result can have (besides an entity or an enum of the domain) */
export const PRIMITIVE_TYPES = ['string', 'integer', 'decimal', 'number', 'boolean', 'date', 'dateTime', 'time', 'json', 'any']

/** The dialects a dialect function can have a template for: the ones that solve functions (not Http, Grpc) */
export const FUNCTION_DIALECTS = ['PostgreSQL', 'MySQL', 'MariaDB', 'SqlServer', 'Oracle', 'MongoDB', 'SQLjs']

export interface SignatureParam { name: string, type: string }
/** namespace: the one it is called with (geo of geo.distance); none, global (λORM ≥ 7) */
export interface Signature { name: string, namespace?: string, params: SignatureParam[], returnType?: string }

/** [namespace.]name(param:type, …):type, as λORM reads it; undefined when it isn't one */
export const parseSignature = (text: string): Signature | undefined => {
	const found = /^\s*(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?::\s*([A-Za-z_][\w.]*(?:\[\])?))?\s*$/.exec(text)
	if (!found) return undefined
	const params: SignatureParam[] = []
	for (const part of found[3].split(',').map(p => p.trim()).filter(Boolean)) {
		const param = /^([A-Za-z_]\w*)\s*:\s*([A-Za-z_][\w.]*(?:\[\])?)$/.exec(part)
		if (!param) return undefined
		params.push({ name: param[1], type: param[2] })
	}
	return { name: found[2], ...(found[1] ? { namespace: found[1] } : {}), params, ...(found[4] ? { returnType: found[4] } : {}) }
}

/**
 * The name a query, a script or a function is called by (λORM ≥ 7): the one its signature says, [namespace.]name; without
 * a signature (a query), its name, global
 */
export const callNameOf = (signature: string | undefined, name: string): string => {
	const parsed = signature ? parseSignature(signature) : undefined
	return parsed ? (parsed.namespace ? `${parsed.namespace}.${parsed.name}` : parsed.name) : name
}

/** what a signature can name as a type: λORM's, then the entities, the abstract entities and the enums of the domain */
export const typesOf = (domain: DomainInfo | undefined): { name: string, kind: 'primitive' | 'entity' | 'abstract' | 'enum' }[] => [
	...PRIMITIVE_TYPES.map(name => ({ name, kind: 'primitive' as const })),
	...(domain?.entities ?? []).map(e => ({ name: e.name, kind: 'entity' as const })),
	...(domain?.abstracts ?? []).map(e => ({ name: e.name, kind: 'abstract' as const })),
	...(domain?.enums ?? []).map(e => ({ name: e.name, kind: 'enum' as const }))
]

/**
 * The suggestions of a signature at a column: after `:` (of a parameter or of the result) the types; an empty one, the
 * whole form with the name of the function
 */
export const signatureCompletions = (line: string, column: number, domain: DomainInfo | undefined, name?: string): CompletionItem[] => {
	const before = line.slice(0, column - 1)
	if (/:\s*[A-Za-z_]*$/.test(before)) {
		return typesOf(domain).map(t => ({ label: t.name, kind: t.kind === 'primitive' ? 'value' as const : 'constant' as const, insertText: t.name, detail: t.kind }))
	}
	if (!line.trim()) return [{ label: `${name ?? 'name'}(param:type):type`, kind: 'key', insertText: `${name ?? 'name'}(\${1:param}:\${2:string}):\${3:string}`, snippet: true, detail: 'signature' }]
	return []
}

/**
 * What a function can use of its parameters: each one, and of one that is an entity (or an abstract entity) of the
 * domain its properties (p.firstName) and its relations (p.customer)
 */
export const parameterPathsOf = (signature: Signature | undefined, domain: DomainInfo | undefined): string[] =>
	(signature?.params ?? []).flatMap(p => {
		const type = p.type.replace(/\[\]$/, '')
		const entity = [...(domain?.entities ?? []), ...(domain?.abstracts ?? [])].find(e => e.name === type)
		return [p.name, ...(entity ? [...(entity.properties ?? []).map(x => `${p.name}.${x.name}`), ...(entity.relations ?? []).map(r => `${p.name}.${r.name}`)] : [])]
	})

/**
 * A path of the expression of a function (person.foo) whose parameter is an entity or an abstract entity of the domain
 * (person:PersonName) and the property isn't one of it: what the type is and what it has. Undefined when it is one, or
 * when the parameter isn't of one of them
 */
export const propertyProblemOf = (path: string, signature: Signature | undefined, domain: DomainInfo | undefined): { property: string, type: string, names: string[] } | undefined => {
	const [root, property, ...rest] = path.split('.')
	if (property === undefined) return undefined
	const param = signature?.params.find(p => p.name === root)
	if (!param) return undefined
	const type = param.type.replace(/\[\]$/, '')
	const entity = [...(domain?.entities ?? []), ...(domain?.abstracts ?? [])].find(e => e.name === type)
	if (!entity) return undefined
	const names = [...(entity.properties ?? []).map(p => p.name), ...(entity.relations ?? []).map(r => r.name)]
	if (names.includes(property)) return undefined
	return { property: [property, ...rest].join('.'), type, names }
}

/** The suggestions of the template of a dialect: {param} and {param.path} where the value of a parameter goes */
export const templateCompletions = (line: string, column: number, paths: string[]): CompletionItem[] => {
	const before = line.slice(0, column - 1)
	const open = /\{([\w.]*)$/.exec(before)
	return paths.map(p => ({
		label: `{${p}}`,
		kind: 'variable' as const,
		// after a { just typed: the rest of it
		insertText: open ? `${p}}` : `{${p}}`,
		detail: 'parameter'
	}))
}
