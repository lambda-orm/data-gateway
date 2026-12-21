/**
 * The fields a saved diagram hides, by entity: a box shows every field of its entity but these. Kept as the hidden
 * ones, so a property added to the model later is shown; an entity without hidden fields is not in the map, and a
 * diagram that hides none has no map (undefined).
 */
export type HiddenFields = Record<string, string[]>

const normalized = (hidden: HiddenFields): HiddenFields | undefined => {
	const entries = Object.entries(hidden).filter(([, fields]) => fields.length > 0)
	return entries.length ? Object.fromEntries(entries) : undefined
}

/** The properties of an entity its box shows */
export const shownProperties = <P extends { name: string }>(properties: P[] | undefined, hidden: string[] | undefined): P[] =>
	!hidden?.length ? properties ?? [] : (properties ?? []).filter(p => !hidden.includes(p.name))

/** A field of an entity shown or hidden */
export const showField = (hidden: HiddenFields | undefined, entity: string, field: string, shown: boolean): HiddenFields | undefined => {
	const current = hidden?.[entity] ?? []
	const fields = shown ? current.filter(f => f !== field) : current.includes(field) ? current : [...current, field]
	return normalized({ ...(hidden ?? {}), [entity]: fields })
}

/** Every field of an entity shown (none hidden), or every one hidden */
export const showAllFields = (hidden: HiddenFields | undefined, entity: string, fields: string[], shown: boolean): HiddenFields | undefined =>
	normalized({ ...(hidden ?? {}), [entity]: shown ? [] : [...fields] })

/** Only the entities still in the diagram */
export const hiddenFieldsIn = (hidden: HiddenFields | undefined, entities: string[]): HiddenFields | undefined =>
	hidden ? normalized(Object.fromEntries(Object.entries(hidden).filter(([entity]) => entities.includes(entity)))) : undefined

/** The hidden fields of a saved diagram as read from its file: a map of lists of names, else none (an older diagram) */
export const hiddenFieldsOf = (raw: unknown): HiddenFields | undefined => {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
	const entries = Object.entries(raw as Record<string, unknown>)
		.map(([entity, fields]) => [entity, Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string') : []] as const)
	return normalized(Object.fromEntries(entries))
}

/** The order of the fields of an entity where they are listed: by name (the default), or as its entity (or its mapping) declares them */
export type FieldOrder = 'alphabetical' | 'declared'

/** The order of the fields of a saved diagram as read from its file: the one it says, else none (the default) */
export const fieldOrderOf = (raw: unknown): FieldOrder | undefined => raw === 'alphabetical' || raw === 'declared' ? raw : undefined

/**
 * The properties of an entity in the order chosen: by name (the default), or as declared. The rows that aren't a
 * property (the wizard's: =column, ·filter, ·sort, ·page) stay after them, as they were.
 */
export const orderedProperties = <P extends { name: string }>(properties: P[] | undefined, order: FieldOrder | undefined): P[] => {
	const list = properties ?? []
	if (order === 'declared') return list
	const isProperty = (p: P) => !/^[=·]/.test(p.name)
	return [
		...list.filter(isProperty).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })),
		...list.filter(p => !isProperty(p))
	]
}
