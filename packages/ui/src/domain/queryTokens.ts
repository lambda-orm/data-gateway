/**
 * A part of a query of λORM to color apart in its editor: a clause (.filter, .include, .map…), a function (count,
 * upper…) or a parameter (a variable of its data)
 */
export interface QueryToken {
	kind: 'clause' | 'function' | 'parameter'
	/** 1-based, as the editor counts */
	line: number
	startColumn: number
	endColumn: number
}

const WORD = /[A-Za-z_$][\w$]*/g
const KEYWORDS = new Set(['true', 'false', 'null', 'undefined', 'new', 'return', 'if', 'else', 'let', 'const', 'var', 'in', 'of', 'typeof', 'this'])

/**
 * The clauses, the functions and the parameters of a query: a clause is a name called after a dot (`.filter(`,
 * `.include(`), apart from a property (`p.name`); a function, a name called that doesn't follow a dot (`count(`,
 * `upper(`); a parameter, a free name: not after a dot, not called, not an entity (one of `entities`, or a name a dot
 * follows: `Products.`), not a parameter of an arrow (`p` of `p => …`), nor a keyword. Strings and comments are skipped.
 * `parameters: false` (a script, whose names are its own variables): only the clauses and the functions.
 */
export const queryTokens = (query: string, entities: string[] = [], parameters = true): QueryToken[] => {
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
			const after = plain.slice(at + name.length)
			const called = /^\s*\(/.test(after)
			// after a dot: a clause when it is called, else a property (its own color)
			if (before.endsWith('.')) {
				if (called) tokens.push({ kind: 'clause', line: index + 1, startColumn: at + 1, endColumn: at + name.length + 1 })
				continue
			}
			if (KEYWORDS.has(name) || /^\d/.test(name)) continue
			if (/^\s*=>/.test(after) || /^\s*:/.test(after)) continue
			// a name a dot follows is where the query starts (an entity), not a parameter
			const kind = called ? 'function' : !parameters || known.has(name) || bound.has(name) || /^\s*\./.test(after) ? undefined : 'parameter'
			if (kind) tokens.push({ kind, line: index + 1, startColumn: at + 1, endColumn: at + name.length + 1 })
		}
	})
	return tokens
}
