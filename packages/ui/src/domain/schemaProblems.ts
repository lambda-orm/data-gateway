/**
 * Where a schema that didn't start has its problem, as λORM says it (base 5.1, schema/application/services/appProjects):
 * `Invalid application: <project>.<name>: …; <project>/<folder>/<name>: …; the project <project> …`. What isn't of an
 * element of a project stays with the schema.
 */
export interface SchemaProblem {
	message: string
	/** of the application: its project, and of an element its name (and the folders λORM gives) */
	project?: string
	folders?: string[]
	name?: string
}

const ID = '[A-Za-z_][A-Za-z0-9_]*'

const problemOf = (text: string): SchemaProblem => {
	const message = text.trim()
	let found = new RegExp(`^the project (${ID})\\b`).exec(message)
	if (found) return { message, project: found[1] }
	found = new RegExp(`^(${ID})\\.(${ID})(?::|\\s)`).exec(message)
	if (found) return { message, project: found[1], name: found[2] }
	found = new RegExp(`^(${ID}(?:/${ID})*)/(${ID}|\\?):`).exec(message)
	if (found) {
		const [project, ...folders] = found[1].split('/')
		return { message, project, ...(folders.length ? { folders } : {}), ...(found[2] !== '?' ? { name: found[2] } : {}) }
	}
	return { message }
}

/** the problems of a reason: one by each of what λORM found */
export const schemaProblemsOf = (reason: string | undefined): SchemaProblem[] => {
	if (!reason) return []
	const application = /^Invalid application:\s*/.exec(reason)
	if (!application) return [{ message: reason }]
	return reason.slice(application[0].length).split(/;\s+/).filter(Boolean).map(problemOf)
}

/** the problems of an element of a project (its name, in any folder) */
export const problemsOfElement = (problems: SchemaProblem[], project: string, name: string): SchemaProblem[] =>
	problems.filter(p => p.project === project && p.name === name)

/** the problems of a project, its elements' included */
export const problemsOfProject = (problems: SchemaProblem[], project: string): SchemaProblem[] => problems.filter(p => p.project === project)

/** the part of the form of a function a problem is about: a dialect, its signature, its tests, its body */
export const fieldOfProblem = (message: string): { field: 'dialect', dialect: string } | { field: 'signature' | 'tests' | 'body' | 'dialects' } | undefined => {
	const dialect = /the (\w+) of the dialects|the template of (\w+)|: (\w+) is neither base/.exec(message)
	if (dialect) return { field: 'dialect', dialect: dialect[1] ?? dialect[2] ?? dialect[3] }
	if (/needs dialects/.test(message)) return { field: 'dialects' }
	if (/signature|parameter|the types|transformation/.test(message)) return { field: 'signature' }
	if (/test|tolerance/.test(message)) return { field: 'tests' }
	if (/has no body/.test(message)) return { field: 'body' }
	return undefined
}
