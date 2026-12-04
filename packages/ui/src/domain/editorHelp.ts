import type { CompletionItem } from '../components/CodeEditor'

/**
 * The help of an editor as VSCode gives it (docs of the IDE): a tooltip over a name (its signature and what it does) and,
 * while the arguments of a call are written, its parameters with the one being written marked. Both come from the
 * suggestions the editor already has: what it suggests at a place is what a name there can be.
 */

/** the name under a column (1-based) of a line: letters, digits, _ and the dots between them (geo.distance) */
export const wordAt = (line: string, column: number): { word: string, startColumn: number, endColumn: number } | undefined => {
	const at = column - 1
	const isPart = (c: string | undefined) => !!c && /[\w.]/.test(c)
	if (!isPart(line[at]) && !isPart(line[at - 1])) return undefined
	let start = at
	while (start > 0 && isPart(line[start - 1])) start--
	let end = at
	while (end < line.length && isPart(line[end])) end++
	const word = line.slice(start, end).replace(/^\.+|\.+$/g, '')
	if (!word || !/^[A-Za-z_]/.test(word)) return undefined
	const lead = line.slice(start, end).length - line.slice(start, end).replace(/^\.+/, '').length
	return { word, startColumn: start + lead + 1, endColumn: start + lead + word.length + 1 }
}

/** the suggestion a name is: the one with its label (geo.distance, or distance after a dot) */
export const itemOf = (items: CompletionItem[], word: string): CompletionItem | undefined =>
	items.find(i => i.label === word) ?? items.find(i => i.label === word.split('.').pop())

/** the tooltip of a suggestion: its signature (or its type) as code, then what it does */
export const hoverOf = (item: CompletionItem): string[] => [
	...(item.detail ? ['```\n' + (item.detail.includes('(') ? item.detail : `${item.label}: ${item.detail}`) + '\n```'] : ['```\n' + item.label + '\n```']),
	...(item.documentation ? [item.documentation] : [])
]

/**
 * The call whose arguments are being written at the end of a text: its name, the column (1-based, of its line) where the
 * name starts, and which argument (0-based: the commas before, at its depth). Strings and closed calls are skipped.
 */
export const callAt = (before: string): { name: string, line: number, column: number, argument: number } | undefined => {
	let depth = 0
	let argument = 0
	let quote: string | undefined
	// the strings first: a parenthesis or a comma inside one is not one
	const inString: boolean[] = []
	for (let i = 0; i < before.length; i++) {
		const c = before[i]
		if (quote) { inString[i] = true; if (c === quote && before[i - 1] !== '\\') quote = undefined; continue }
		if (c === '"' || c === "'" || c === '`') { quote = c; inString[i] = true; continue }
		inString[i] = false
	}
	for (let i = before.length - 1; i >= 0; i--) {
		if (inString[i]) continue
		const c = before[i]
		if (c === ')' || c === ']' || c === '}') depth++
		else if (c === '[' || c === '{') { if (depth === 0) return undefined; depth-- }
		else if (c === ',' && depth === 0) argument++
		else if (c === '(') {
			if (depth > 0) { depth--; continue }
			const name = /([A-Za-z_][\w.]*)\s*$/.exec(before.slice(0, i))
			if (!name) return undefined
			const start = i - name[0].length
			const lines = before.slice(0, start).split('\n')
			return { name: name[1], line: lines.length, column: lines[lines.length - 1].length + 1, argument }
		}
	}
	return undefined
}

/** the parameters of a signature as a suggestion says it: name(a: number, ...b: any): string → ['a: number', '...b: any'] */
export const parametersOf = (signature: string): string[] => {
	const open = signature.indexOf('(')
	if (open < 0) return []
	let depth = 0
	let close = -1
	for (let i = open; i < signature.length; i++) {
		if (signature[i] === '(') depth++
		else if (signature[i] === ')' && --depth === 0) { close = i; break }
	}
	const inside = signature.slice(open + 1, close < 0 ? undefined : close)
	const params: string[] = []
	let current = ''
	depth = 0
	for (const c of inside) {
		if (c === ',' && depth === 0) { params.push(current.trim()); current = ''; continue }
		if (c === '(' || c === '[' || c === '{' || c === '<') depth++
		if (c === ')' || c === ']' || c === '}' || c === '>') depth--
		current += c
	}
	if (current.trim()) params.push(current.trim())
	return params
}

/** which parameter an argument is: the last one when it takes many (...values) */
export const activeParameterOf = (params: string[], argument: number): number =>
	argument < params.length ? argument : params.length && params[params.length - 1].startsWith('...') ? params.length - 1 : argument
