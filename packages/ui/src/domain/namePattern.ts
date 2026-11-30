/**
 * A name typed to find or to filter, with * for any text (case*: those that start with case, *case*: those that contain
 * it, *case: those that end with it); without *, those that contain it. Case is not minded.
 */
export const namePattern = (text: string): ((name: string) => boolean) => {
	const q = text.trim().toLowerCase()
	if (!q || q === '*') return () => true
	if (!q.includes('*')) return name => name.toLowerCase().includes(q)
	const re = new RegExp(`^${q.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)
	return name => re.test(name.toLowerCase())
}
export const isNamePattern = (text: string) => text.includes('*')
