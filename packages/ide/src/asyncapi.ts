type Json = Record<string, any>

const UNIQUE = 'x-parser-unique-object-id'
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null

/** What a reference of the document (#/channels/schema) points at */
const at = (document: Json, ref: string): unknown =>
	ref.slice(2).split('/').map(part => decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~')).reduce<any>((node, key) => node?.[key], document)

/**
 * An AsyncAPI document as its parser leaves it for its viewer: each reference in its place, and what the viewer finds
 * the channels, the operations, the messages and the schemas by. The parser itself doesn't run in the IDE: it validates
 * with Ajv, which compiles code, and the Content-Security-Policy doesn't let any be compiled. A reference that would
 * go round for ever, or to another document, stays as it is.
 */
export const readyAsyncApi = (source: Json): Json => {
	const document: Json = structuredClone(source)
	const name = (objects: unknown) => { if (isObject(objects)) for (const [key, value] of Object.entries(objects)) if (isObject(value) && !value.$ref) value[UNIQUE] ??= key }
	for (const channels of [document.channels, document.components?.channels]) {
		name(channels)
		if (isObject(channels)) for (const channel of Object.values(channels)) name((channel as Json)?.messages)
	}
	name(document.operations)
	name(document.components?.operations)
	name(document.components?.messages)
	for (const [key, schema] of Object.entries(document.components?.schemas ?? {})) if (isObject(schema)) schema['x-parser-schema-id'] ??= key

	const done = new Map<Json, unknown>()
	const resolve = (node: unknown, open: string[]): unknown => {
		if (!isObject(node)) return node
		if (typeof node.$ref === 'string') {
			if (!node.$ref.startsWith('#/') || open.includes(node.$ref)) return node
			const target = at(document, node.$ref)
			return target === undefined ? node : resolve(target, [...open, node.$ref])
		}
		if (done.has(node)) return done.get(node)
		const out: Json = Array.isArray(node) ? [] : {}
		for (const [key, value] of Object.entries(node)) out[key] = resolve(value, open)
		done.set(node, out)
		return out
	}
	return { ...resolve(document, []) as Json, 'x-parser-spec-parsed': true, 'x-parser-api-version': 3 }
}
