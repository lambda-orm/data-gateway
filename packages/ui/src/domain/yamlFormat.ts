import { isCollection, isScalar, isSeq, parseDocument, visit } from 'yaml'

/** a collection kept in one line when it is short and only of scalars: primaryKey: [ id ], - { name: id, type: integer } */
const SHORT = 60

/**
 * A YAML written well, as it is (its comments, its order, its values): indented by two, each key and item on its own
 * line; a short list of scalars, or a short object of scalars that is an item of a list, kept in one line. undefined when it isn't YAML: nothing to format.
 */
export const formatYaml = (text: string): string | undefined => {
	const doc = parseDocument(text, { keepSourceTokens: false })
	if (doc.errors.length) return undefined
	visit(doc, {
		// an object in one line only as an item of a list: - { name: id, type: integer }
		Map: (_key, node, path) => { node.flow = isSeq(path[path.length - 1]) && keepsFlow(node) },
		Seq: (_key, node) => { node.flow = keepsFlow(node) }
	})
	return doc.toString({ indent: 2, indentSeq: true, lineWidth: 0, flowCollectionPadding: true })
}

const keepsFlow = (node: any): boolean => {
	const items: any[] = node.items ?? []
	if (items.length === 0) return true
	const scalars = items.every(i => i && (isScalar(i) || (isScalar(i.key) && (isScalar(i.value) || i.value == null))))
	if (!scalars || items.some(i => i?.commentBefore || i?.comment || i?.value?.comment || i?.value?.commentBefore)) return false
	// its length written in one line
	const length = items.reduce((n, i) => n + String(isCollection(i) ? '' : isScalar(i) ? i.value : `${i.key?.value}: ${i.value?.value ?? ''}`).length + 2, 4)
	return length <= SHORT
}
