/**
 * A name typed to find or to filter, with * for any text (case*: those that start with case, *case*: those that contain
 * it, *case: those that end with it); without *, those that contain it. With + several, any of them (case*+order*: those
 * that start with case or with order). Case is not minded.
 */
export const namePattern = (text: string): ((name: string) => boolean) => {
	const parts = text.split('+').map(p => p.trim().toLowerCase()).filter(Boolean)
	if (!parts.length || parts.includes('*')) return () => true
	const tests = parts.map(q => {
		if (!q.includes('*')) return (name: string) => name.includes(q)
		const re = new RegExp(`^${q.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)
		return (name: string) => re.test(name)
	})
	return name => { const n = name.toLowerCase(); return tests.some(t => t(n)) }
}
/** a pattern (with * or +): it filters, besides finding */
export const isNamePattern = (text: string) => text.includes('*') || text.includes('+')
