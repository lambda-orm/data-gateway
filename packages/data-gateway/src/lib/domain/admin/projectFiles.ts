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
