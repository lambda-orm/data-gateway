/**
 * The files of the projects of a schema (λORM ≥ 6, its docs/info/APPLICATION.md): `application.projects: [{ name, file }]`,
 * each file relative to the folder of the lambdaORM.yaml. Only the ones in that folder (no `..`, no absolute path, no
 * URL) and in YAML or JSON are files of the workspace: the gateway reads, writes and watches those.
 */
export interface ProjectFile {
	/** the name of the project */
	name: string
	/** relative to the workspace, with / */
	file: string
}

/** a path of the workspace: relative, without .. nor hidden folders, YAML or JSON */
export const isWorkspaceConfigFile = (file: string): boolean => {
	if (!file || /^[a-z][a-z0-9+.-]*:/i.test(file) || file.startsWith('/') || file.includes('\\')) return false
	const parts = file.split('/')
	return !parts.some(p => p === '' || p === '.' || p === '..' || p.startsWith('.')) && /\.(ya?ml|json)$/i.test(file)
}

/** the projects of a schema written in their own file, as the workspace has them */
export const projectFilesOf = (schema: unknown): ProjectFile[] => {
	const projects = (schema as any)?.application?.projects
	if (!Array.isArray(projects)) return []
	return projects
		.filter((p: any) => typeof p?.name === 'string' && typeof p?.file === 'string')
		.map((p: any) => ({ name: p.name as string, file: (p.file as string).replace(/^\.\//, '') }))
		.filter(p => isWorkspaceConfigFile(p.file))
}

/** The kinds of element of a project (λORM's AppElementType) */
export const APP_ELEMENT_TYPES = ['folder', 'query', 'script', 'listener', 'task', 'expressionFunction', 'dialectFunction', 'transformationFunction'] as const
export type AppElementKind = typeof APP_ELEMENT_TYPES[number]

/** a name of a project or of an element: an identifier (of the name it is called by: [namespace.]name, or <project>.<name> for a listener or a task) */
export const isAppName = (name: unknown): name is string => typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)

/** the names of the elements of a project, the ones in its folders too: a name is once in a project */
export const elementNamesOf = (content: unknown): string[] =>
	(Array.isArray(content) ? content : []).flatMap((e: any) => [
		...(e?.type !== 'folder' && typeof e?.name === 'string' ? [e.name] : []),
		...(e?.type === 'folder' ? elementNamesOf(e.content) : [])
	])

/** the path of names of the content of a folder of a project: [content, Customers, content] */
export const contentPathOf = (folders: string[]): string[] => ['content', ...folders.flatMap(f => [f, 'content'])]

/** why an element can't be added to a project: its type, its name, what its type needs; undefined when it can */
export const elementProblem = (element: unknown): string | undefined => {
	const e = element as Record<string, unknown> | undefined
	if (!e || typeof e !== 'object' || Array.isArray(e)) return 'element is an object: { name, type, … }'
	if (!isAppName(e.name)) return 'the name of an element is an identifier (letters, digits, _)'
	if (!APP_ELEMENT_TYPES.includes(e.type as AppElementKind)) return `the type of an element is one of ${APP_ELEMENT_TYPES.join(', ')}`
	const text = (key: string) => typeof e[key] === 'string' && (e[key] as string).trim() !== ''
	// a function is blocked until its tests pass: λORM wants at least one ({ name, execute, expected })
	const tested = () => Array.isArray(e.tests) && e.tests.length > 0 && e.tests.every((t: any) => typeof t?.name === 'string' && typeof t?.execute === 'string' && t.execute.trim() !== '' && t.expected !== undefined)
	const testsNeeded = 'a function has at least one test: tests: [{ name, execute, expected }]'
	switch (e.type as AppElementKind) {
	case 'query': return text('body') ? undefined : 'a query has its body (the query)'
	case 'task': return ['start', 'end'].includes(e.on as string) && text('expression') ? undefined : 'a task has on (start or end) and its expression'
	case 'listener': return Array.isArray(e.on) && e.on.length > 0 ? undefined : 'a listener has on: the kinds of sentence it listens to (insert, update…)'
	case 'script': return !(text('signature') && text('body'))
		? 'a script has its signature and its body (a script of 3xpr with orm.execute)'
		: Array.isArray(e.tests) && e.tests.length > 0 && e.tests.every((t: any) => typeof t?.name === 'string' && t.expected !== undefined && (t.data === undefined || (typeof t.data === 'object' && !Array.isArray(t.data))))
			? undefined
			: 'a script has at least one test: tests: [{ name, data, expected }] (run in a transaction that rolls back)'
	case 'expressionFunction':
	case 'transformationFunction': return !(text('signature') && text('body')) ? 'a function has its signature and its body' : tested() ? undefined : testsNeeded
	case 'dialectFunction': return !(text('signature') && !!e.dialects && typeof e.dialects === 'object') ? 'a dialect function has its signature and its dialects (base and a template by dialect)' : tested() ? undefined : testsNeeded
	default: return undefined
	}
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** the name a query, a script or a function is called by (λORM ≥ 7): [namespace.]name, as its signature says it */
const callNameOf = (element: Record<string, any>): string | undefined => {
	if (!['query', 'script', 'expressionFunction', 'dialectFunction', 'transformationFunction'].includes(element?.type)) return undefined
	const found = typeof element.signature === 'string' ? /^\s*(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)\s*\(/.exec(element.signature) : null
	return found ? (found[1] ? `${found[1]}.${found[2]}` : found[2]) : element.name
}

/**
 * An element with another name: the name of its signature too (its namespace kept), and the calls of its own tests by
 * the name it had (geo.distance(…) → geo.span(…)). What other elements call it by is not changed: the schema says it
 * when it reloads.
 */
export const renamedElement = (element: Record<string, any>, to: string): { element: Record<string, any>, from?: string, to?: string } => {
	const from = callNameOf(element)
	const renamed: Record<string, any> = { ...element, name: to }
	if (typeof element.signature === 'string') {
		renamed.signature = element.signature.replace(new RegExp(`^(\\s*(?:[A-Za-z_]\\w*\\.)?)${escapeRegExp(element.name)}(\\s*\\()`), `$1${to}$2`)
	}
	const next = callNameOf(renamed)
	if (from && next && from !== next && Array.isArray(element.tests)) {
		const call = new RegExp(`(?<![\\w.])${escapeRegExp(from)}(\\s*\\()`, 'g')
		renamed.tests = element.tests.map((test: any) => typeof test?.execute === 'string' ? { ...test, execute: test.execute.replace(call, `${next}$1`) } : test)
	}
	return { element: renamed, ...(from ? { from } : {}), ...(next ? { to: next } : {}) }
}
