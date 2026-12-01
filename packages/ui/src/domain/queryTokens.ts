/** A part of a query of λORM to color apart in its editor: a function (count, upper…) or a parameter (a variable of its data) */
export interface QueryToken {
	kind: 'function' | 'parameter'
	/** 1-based, as the editor counts */
	line: number
	startColumn: number
	endColumn: number
}

const WORD = /[A-Za-z_$][\w$]*/g
const KEYWORDS = new Set(['true', 'false', 'null', 'undefined', 'new', 'return', 'if', 'else', 'let', 'const', 'var', 'in', 'of', 'typeof', 'this'])

/**
 * The functions and the parameters of a query: a function is a name called that doesn't follow a dot (`count(`,
 * `upper(`; `.filter(` is a clause); a parameter is a free name: not after a dot, not called, not an entity, not a
 * parameter of an arrow (`p` of `p => …`), nor a keyword. Strings and comments are skipped.
 */
export const queryTokens = (query: string, entities: string[]): QueryToken[] => {
	const known = new Set(entities.flatMap(e => [e, e.split('.')[0]]))
	// the parameters of the arrows: p of `p =>`, a and b of `(a, b) =>`
	const bound = new Set<string>()
	for (const m of query.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) bound.add(m[1])
	for (const m of query.matchAll(/\(([^()]*)\)\s*=>/g)) for (const p of m[1].split(',')) if (p.trim()) bound.add(p.trim())
	const tokens: QueryToken[] = []
	const lines = query.split('\n')
	lines.forEach((text, index) => {
		// strings and comments out, the columns kept
		const plain = text.replace(/\/\/.*$/, s => ' '.repeat(s.length)).replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, s => ' '.repeat(s.length))
		for (const m of plain.matchAll(WORD)) {
			const name = m[0]
			const at = m.index ?? 0
			const before = plain.slice(0, at).trimEnd()
			if (before.endsWith('.') || KEYWORDS.has(name) || /^\d/.test(name)) continue
			const after = plain.slice(at + name.length)
			const called = /^\s*\(/.test(after)
			if (/^\s*=>/.test(after) || /^\s*:/.test(after)) continue
			const kind = called ? 'function' : known.has(name) || bound.has(name) ? undefined : 'parameter'
			if (kind) tokens.push({ kind, line: index + 1, startColumn: at + 1, endColumn: at + name.length + 1 })
		}
	})
	return tokens
}
