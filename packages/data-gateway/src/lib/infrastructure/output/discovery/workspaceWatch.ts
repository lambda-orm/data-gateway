import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import YAML from 'yaml'
import { WorkspaceFilesPort, WorkspaceWatcherPort } from '../../../application/ports/output/workspacePorts'
import { LoggerPort } from '../../../application/ports/output/supportPorts'

/**
 * fs.watch, recursive, of each folder. Where the events don't arrive (some mounted volumes) or a folder can't be
 * watched, the scan of the monitor (orm.watch.intervalMs) still sees the changes.
 */
export class FsWorkspaceWatcher implements WorkspaceWatcherPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly logger: LoggerPort) {}

	public watch (folders: string[], onFile: (file: string) => void): () => void {
		const watchers: fs.FSWatcher[] = []
		for (const folder of folders) {
			if (!fs.existsSync(folder)) continue
			try {
				const watcher = fs.watch(folder, { recursive: true, persistent: false }, (_event, name) => {
					if (name) onFile(path.join(folder, name.toString()))
				})
				watcher.on('error', error => this.logger.warn(`[data-gateway] watching ${folder}: ${error.message} (the scan of the workspaces goes on)`))
				watchers.push(watcher)
			} catch (error: any) {
				this.logger.warn(`[data-gateway] ${folder} can't be watched: ${error?.message ?? error} (the scan of the workspaces goes on)`)
			}
		}
		return () => { for (const watcher of watchers) watcher.close() }
	}
}

const read = (file: string): Buffer | undefined => {
	try {
		return fs.readFileSync(file)
	} catch {
		return undefined
	}
}

const hashOf = (file: string): string => {
	const content = read(file)
	return content ? crypto.createHash('sha256').update(content).digest('hex') : ''
}

/**
 * The files of the projects of a lambdaORM.yaml (application.projects[].file) that are in the workspace: a change in
 * one of them reloads the schema as one of the lambdaORM.yaml does (λORM ≥ 6, its docs/info/APPLICATION.md)
 */
const projectFiles = (workspace: string, schema: Buffer): string[] => {
	let projects: unknown
	try {
		projects = (YAML.parse(schema.toString('utf8')) as any)?.application?.projects
	} catch {
		return []
	}
	if (!Array.isArray(projects)) return []
	return projects
		.map(project => project?.file)
		.filter((file): file is string => typeof file === 'string' && file !== '' && !/^https?:\/\//.test(file))
		.map(file => path.resolve(workspace, file))
}

export class FileWorkspaceFiles implements WorkspaceFilesPort {
	/** schema: the lambdaORM.yaml and the files of its projects; env: the .env */
	public fingerprint (workspace: string): { schema: string, env: string } {
		const file = read(path.join(workspace, 'lambdaORM.yaml'))
		if (!file) return { schema: '', env: hashOf(path.join(workspace, '.env')) }
		const hash = crypto.createHash('sha256').update(file)
		for (const project of projectFiles(workspace, file)) hash.update(`\0${project}\0`).update(read(project) ?? '')
		return { schema: hash.digest('hex'), env: hashOf(path.join(workspace, '.env')) }
	}

	public relative (workspace: string, file: string): string | undefined {
		const relative = path.relative(workspace, file)
		if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return undefined
		return relative.split(path.sep).join('/')
	}

	public absolute (folder: string): string {
		return path.resolve(folder)
	}
}
