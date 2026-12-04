import { AppElement, appCallName } from '@lambdaorm/base'
import { Permission } from '../../domain/auth/permission'
import { SchemaActionsPort } from '../auth/authorizationCatalog'
import { Principal } from '../../domain/auth/principal'
import { badRequest, forbidden, GatewayError, notFound, unavailable } from '../../domain/errors/gatewayError'
import { CommandOperation } from '../../domain/runtime/channelProtocol'
import { RequestContext } from '../ports/input/dataGatewayPort'
import { ServedSchema } from '../ports/input/schemaDirectoryPort'
import { VersionConflict, WorkspaceStorePort, YamlPort } from '../ports/output/adminPorts'
import { StageScope } from '../ports/output/ormPorts'
import { lineDiff } from '../../domain/admin/lineDiff'
import { ClockPort, LoggerPort } from '../ports/output/supportPorts'
import { SCHEMA_FILE } from './adminService'

/** The commands of the CLI the gateway runs (docs/DATA_GATEWAY_ADMIN_PLAN.md §4); build comes later */
export type CommandName = 'version' | 'fetch' | 'export' | 'push' | 'drop' | 'import' | 'pull' | 'introspect' | 'incorporate' | 'migrations' | 'migrate' | 'seed' | 'test'

const COMMANDS: CommandName[] = ['version', 'fetch', 'export', 'push', 'drop', 'import', 'pull', 'introspect', 'incorporate', 'migrations', 'migrate', 'seed', 'test']

/** The ones that change the databases or the schema: they run only the preview they were shown */
const PREVIEWED: CommandName[] = ['push', 'drop', 'import', 'pull', 'introspect', 'incorporate', 'migrate', 'seed']

/** The ones that change the lambdaORM.yaml: their preview is its diff */
const CHANGE_THE_SCHEMA: CommandName[] = ['pull', 'introspect', 'incorporate']

const PERMISSION: Record<CommandName, Permission> = {
	version: 'read',
	fetch: 'read',
	// every row of the stage, whatever its role of λORM reads: an action of its own (docs/DATA_GATEWAY_AUTHORIZATION.md, decision 17)
	export: 'stage.export',
	push: 'ddl',
	drop: 'ddl',
	import: 'stage.import',
	pull: 'config.write',
	introspect: 'config.write',
	incorporate: 'config.write',
	migrations: 'read',
	migrate: 'ddl',
	seed: 'stage.import',
	// the tests of the functions of the projects: their results decide which functions can be used
	test: 'config.write'
}

/** The ones that run on some sources or entities of the stage (docs/SOURCE.md §7) */
const SCOPED: CommandName[] = ['fetch', 'push', 'drop', 'pull', 'introspect', 'incorporate']

/** What else a command needs: incorporate changes the schema, pushes it and imports */
const ALSO: Partial<Record<CommandName, Permission[]>> = { incorporate: ['ddl', 'stage.import'] }

export interface Job {
	id: string
	schema: string
	command: CommandName
	stage?: string
	/** the source it runs on (docs/SOURCE.md §7): only it, the other ones of the stage are not touched */
	source?: string
	/** the entities it runs on */
	entities?: string[]
	status: 'running' | 'done' | 'failed'
	credential: string
	startedAt: string
	finishedAt?: string
	/** what it answered (the rows of an export, the sentences run…); only in GET of one job */
	result?: unknown
	error?: { name: string, message: string, status?: number }
	/** an export saved in the workspace: where */
	file?: string
}

interface Preview {
	id: string
	schema: string
	command: CommandName
	stage: string
	/** the lambdaORM.yaml it was made with: another one, and it must be seen again */
	schemaVersion: string
	data?: unknown
	/** the lambdaORM.yaml it will write (pull, introspect, incorporate) */
	text?: string
	/** the version migrate goes back to */
	version?: string
	/** its source and entities: the run is on them */
	scope?: Scope
	/** the entities incorporate creates or changes: its push is only of them */
	entities?: string[]
	expires: number
}

/** What pull takes of the database (λORM's columns, names and tablePrefix, docs/SOURCE.md §6.2), by its names */
interface PullSelection {
	columns?: Record<string, string[]>
	names?: Record<string, string>
	tablePrefix?: string
}

/** A source of the stage and some entities, as the request names them; for pull, what it takes of them */
interface Scope {
	source?: string
	entities?: string[]
	pull?: PullSelection
}

/** The scope of λORM (QueryOptions.sources, entities; and pull's selection) for the worker */
const stageScope = (scope?: Scope): StageScope | undefined => {
	if (!scope?.source && !scope?.entities && !scope?.pull) return undefined
	return { ...(scope.source ? { sources: [scope.source] } : {}), ...(scope.entities ? { entities: scope.entities } : {}), ...scope.pull }
}

/** The scope as a preview or a job says it: its source and entities (pull's selection is in its diff) */
const shownScope = (scope?: Scope): { source?: string, entities?: string[] } =>
	({ ...(scope?.source ? { source: scope.source } : {}), ...(scope?.entities ? { entities: scope.entities } : {}) })

/** The arguments of an operation and, last, its scope when there is one */
const withScope = (args: unknown[], scope?: Scope): unknown[] => {
	const options = stageScope(scope)
	return options ? [...args, options] : args
}

export interface CommandOptions {
	anonymousAdmin: boolean
	/** how long a command may take (they create tables, export whole databases) */
	timeoutMs: number
	/** how long a preview can be confirmed */
	previewTtlMs: number
	/** jobs kept in memory per gateway (the newest) */
	keepJobs: number
	/**
	 * Waits until the schema serves the lambdaORM.yaml just written (the monitor of the workspaces reloads it): incorporate
	 * pushes and imports on the new schema. Rejects when the new version doesn't start, or when nothing reloads it.
	 */
	reloaded: (path: string, since: string | undefined) => Promise<void>
	/** when the version served now started (to see it change) */
	since: (path: string) => string | undefined
	/** whether the schemas reload when their files change (orm.watch, the process runtime): a function is tested as saved */
	reloads?: boolean
}

/** a function or a script of a project (λORM ≥ 7): its tests run when it is saved */
export const isTestedElement = (element: unknown): boolean =>
	['script', 'expressionFunction', 'dialectFunction', 'transformationFunction'].includes((element as { type?: unknown } | undefined)?.type as string)

/** the name a function or a script is called (and tested) by: the one its signature says, [namespace.]name */
export const testedNameOf = (project: unknown, element: unknown): string =>
	appCallName(element as AppElement) ?? `${String(project)}.${String((element as { name?: unknown } | undefined)?.name)}`

/** an element saved in the file of a project, and the text that file had */
export interface SavedElement { project: string, file: string, version: string, previous: string }

const isCommand = (value: string): value is CommandName => (COMMANDS as string[]).includes(value)

/** The source and the entities a request names (docs/SOURCE.md §7): only for the commands that take them */
const scopeOf = (command: CommandName, request: { source?: unknown, entities?: unknown, columns?: unknown, names?: unknown, tablePrefix?: unknown }): Scope | undefined => {
	const pull = pullSelectionOf(command, request)
	if (request.source === undefined && request.entities === undefined) return pull ? { pull } : undefined
	if (!SCOPED.includes(command)) throw badRequest('ValidationError', `${command} runs on the whole stage: no source nor entities (${SCOPED.join(', ')} take them)`)
	if (request.source !== undefined && (typeof request.source !== 'string' || !request.source)) throw badRequest('ValidationError', 'source is the name of a source of the stage')
	if (request.entities !== undefined && (!Array.isArray(request.entities) || !request.entities.length || request.entities.some(e => typeof e !== 'string' || !e))) {
		throw badRequest('ValidationError', 'entities is a list of names of entities (or of tables of the database)')
	}
	return { ...(request.source ? { source: request.source as string } : {}), ...(request.entities ? { entities: request.entities as string[] } : {}), ...(pull ? { pull } : {}) }
}

const isRecordOf = (value: unknown, valid: (v: unknown) => boolean): boolean =>
	!!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([k, v]) => !!k && valid(v))
const isName = (v: unknown): boolean => typeof v === 'string' && v.length > 0

/** columns, names and tablePrefix of a pull (λORM's, by the names of the database): only pull takes them */
const pullSelectionOf = (command: CommandName, request: { columns?: unknown, names?: unknown, tablePrefix?: unknown }): PullSelection | undefined => {
	if (request.columns === undefined && request.names === undefined && request.tablePrefix === undefined) return undefined
	if (command !== 'pull') throw badRequest('ValidationError', 'columns, names and tablePrefix are of pull')
	if (request.columns !== undefined && !isRecordOf(request.columns, v => Array.isArray(v) && v.every(isName))) {
		throw badRequest('ValidationError', 'columns is, by table, the list of its columns to take ({ customers: [tax_id] })')
	}
	if (request.names !== undefined && !isRecordOf(request.names, isName)) {
		throw badRequest('ValidationError', 'names is the name of a new entity (by its table) or property (by table.column)')
	}
	if (request.tablePrefix !== undefined && !isName(request.tablePrefix)) throw badRequest('ValidationError', 'tablePrefix is the text left out of the name of a new entity')
	return {
		...(request.columns !== undefined ? { columns: request.columns as Record<string, string[]> } : {}),
		...(request.names !== undefined ? { names: request.names as Record<string, string> } : {}),
		...(request.tablePrefix !== undefined ? { tablePrefix: request.tablePrefix as string } : {})
	}
}

/** The sentences that can lose data, of all the sources (push, migrate): what has to be allowed to run them */
const destructiveOf = (bySource: unknown): { source: string, sentence: string, reason: string }[] =>
	(Array.isArray(bySource) ? bySource : []).flatMap((s: any) => (s?.destructive ?? []).map((d: any) => ({ source: s.source, sentence: d.sentence, reason: d.reason })))

/** The rows of each entity in an export (what an import is going to write) */
export const rowsPerEntity = (data: unknown): Record<string, number> => {
	const entities = (data as any)?.entities
	if (!Array.isArray(entities)) return {}
	return Object.fromEntries(entities.map((e: any) => [e?.entity ?? e?.name ?? '?', Array.isArray(e?.rows) ? e.rows.length : 0]))
}

/**
 * The commands of a workspace as jobs (docs/DATA_GATEWAY_ADMIN_PLAN.md §4, phase 3a). They run in the worker of the
 * schema, with its λORM and its connections. One at a time per schema (another one answers 409 with the running job).
 * The ones that change the databases first show what they would do (preview: the sentences by source, the rows of
 * each entity); running them needs that previewId, still valid for the same lambdaORM.yaml.
 */
export class CommandService {
	private readonly jobs: Job[] = []
	private readonly previews = new Map<string, Preview>()
	private sequence = 0

	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly options: CommandOptions,
		private readonly schemas: () => ServedSchema[],
		private readonly store: WorkspaceStorePort,
		private readonly yaml: YamlPort,
		private readonly clock: ClockPort,
		private readonly logger: LoggerPort
	) {}

	/** what a principal may do in each schema (its roles there): the actions of a workspace are of its schema */
	public actions?: SchemaActionsPort

	private in (principal: Principal, path: string): Principal {
		return this.actions ? this.actions.inSchema(principal, path) : principal
	}

	private requireCommand (principal: Principal, command: CommandName): void {
		this.require(principal, PERMISSION[command])
		for (const permission of ALSO[command] ?? []) this.require(principal, permission)
	}

	private require (principal: Principal, permission: Permission): void {
		if (principal.permissions.has(permission)) return
		if (this.options.anonymousAdmin && principal.name === 'anonymous') return
		throw forbidden(principal.name, permission)
	}

	private has (principal: Principal, permission: Permission): boolean {
		return principal.permissions.has(permission) || (this.options.anonymousAdmin && principal.name === 'anonymous')
	}

	private served (path: string): ServedSchema & { workspace: string } {
		const schema = this.schemas().find(s => s.path === path)
		if (!schema || !schema.workspace) throw notFound(`no schema "${path || '/'}" (the schemas are at /schemas)`)
		return schema as ServedSchema & { workspace: string }
	}

	/** The worker runs it as this principal (it authorizes again); the administration of anonymous gets the permission */
	private context (principal: Principal, permission: Permission): RequestContext {
		const permissions = new Set(principal.permissions)
		if (this.has(principal, permission)) permissions.add(permission)
		// its roles too: the worker scopes it again (the stage of a command among those of its roles)
		return { principal: { ...principal, permissions }, transport: 'admin' }
	}

	private async call (path: string, principal: Principal, permission: Permission, op: CommandOperation, args: unknown[]): Promise<unknown> {
		const schema = this.served(path)
		if (!schema.commands) throw unavailable('CommandsUnavailableError', `schema "${path || '/'}" can't run commands here`)
		return schema.commands(this.context(principal, permission), op, args, this.options.timeoutMs)
	}

	private async schemaVersion (path: string): Promise<string> {
		return (await this.store.read(this.served(path).workspace, SCHEMA_FILE))?.version ?? ''
	}

	private running (path: string): Job | undefined {
		return this.jobs.find(j => j.schema === path && j.status === 'running')
	}

	/** What the panel of commands needs: the stages, what this credential may run and the job running */
	public async summary (principal: Principal, path: string): Promise<{ stages: string[], can: Record<CommandName, boolean>, running?: Job }> {
		principal = this.in(principal, path)
		this.require(principal, 'read')
		const stages = await this.call(path, principal, 'read', 'stages', []) as string[]
		const can = Object.fromEntries((Object.keys(PERMISSION) as CommandName[]).map(c => [c, [PERMISSION[c], ...(ALSO[c] ?? [])].every(p => this.has(principal, p))])) as Record<CommandName, boolean>
		const running = this.running(path)
		return { stages, can, ...(running ? { running: this.withoutResult(running) } : {}) }
	}

	/** What a command that changes the databases would do, and the id to run exactly that */
	public async preview (principal: Principal, path: string, command: string, request: { stage?: unknown, data?: unknown, name?: unknown, version?: unknown, source?: unknown, entities?: unknown, columns?: unknown, names?: unknown, tablePrefix?: unknown }): Promise<Record<string, unknown>> {
		principal = this.in(principal, path)
		if (!isCommand(command) || !PREVIEWED.includes(command)) throw badRequest('ValidationError', `${command} has no preview (${PREVIEWED.join(', ')})`)
		this.requireCommand(principal, command)
		const scope = scopeOf(command, request)
		const stages = await this.call(path, principal, 'read', 'stages', []) as string[]
		const stage = typeof request.stage === 'string' && request.stage ? request.stage : stages[0]
		if (!stages.includes(stage)) throw badRequest('ValidationError', `unknown stage "${String(request.stage)}" (${stages.join(', ')})`)
		let shown: Record<string, unknown>
		let text: string | undefined
		let data: unknown
		let version: string | undefined
		let entities: string[] | undefined
		if (CHANGE_THE_SCHEMA.includes(command)) {
			const current = await this.store.read(this.served(path).workspace, SCHEMA_FILE)
			if (!current) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
			let schema: unknown
			let sentences: unknown
			if (command === 'pull') {
				schema = await this.call(path, principal, 'read', 'pullSchema', withScope([stage], scope))
			} else {
				if (!request.data || typeof request.data !== 'object') throw badRequest('ValidationError', 'data is what to read the entities from (an object or a list of them)')
				const read = await this.call(path, principal, 'read', 'introspectSchema', withScope([stage, request.data, request.name], scope)) as { schema: unknown, data: unknown, entities: string[], sentences: unknown }
				schema = read.schema
				data = read.data
				entities = read.entities
				// the sentences of its push (incorporate pushes them; introspect leaves them for a push)
				sentences = read.sentences
			}
			text = this.yaml.merge(current.text, schema)
			shown = { diff: lineDiff(current.text, text), ...(data !== undefined ? { rows: rowsPerEntity(data) } : {}), ...(sentences !== undefined ? { sentences } : {}) }
		} else if (command === 'push') {
			const sentences = await this.call(path, principal, 'read', 'pushSentences', withScope([stage], scope))
			shown = { sentences, destructive: destructiveOf(sentences) }
		} else if (command === 'migrate') {
			if (typeof request.version !== 'string' || !request.version) throw badRequest('ValidationError', 'version is the one to go back to (yyMMddHHmmss, as the command migrations lists them)')
			version = request.version
			const sentences = await this.call(path, principal, 'read', 'migrateSentences', [stage, version])
			shown = { version, sentences, destructive: destructiveOf(sentences) }
		} else if (command === 'seed') {
			// relative to the workspace, as stages[].seed has them (λORM gives them absolute: not the paths of the server)
			const workspace = this.served(path).workspace.replace(/[\\/]+$/, '')
			const files = await this.call(path, principal, 'read', 'seedFiles', [stage]) as string[]
			shown = { files: files.map(file => file.startsWith(`${workspace}/`) || file.startsWith(`${workspace}\\`) ? file.slice(workspace.length + 1) : file) }
		}
		else if (command === 'drop') shown = { sentences: await this.call(path, principal, 'read', 'dropSentences', withScope([stage], scope)) }
		else {
			if (!request.data || typeof request.data !== 'object') throw badRequest('ValidationError', 'data is an export of a stage ({ entities: [{ entity, rows }] })')
			shown = { rows: rowsPerEntity(request.data) }
		}
		this.forgetOldPreviews()
		const preview: Preview = {
			id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
			schema: path,
			command,
			stage,
			schemaVersion: await this.schemaVersion(path),
			data: command === 'import' ? request.data : data,
			text,
			version,
			scope,
			entities,
			expires: this.clock.now().getTime() + this.options.previewTtlMs
		}
		this.previews.set(preview.id, preview)
		return { previewId: preview.id, command, stage, ...shownScope(scope), expiresAt: new Date(preview.expires).toISOString(), ...shown }
	}

	private forgetOldPreviews (): void {
		const now = this.clock.now().getTime()
		for (const [id, p] of this.previews) if (p.expires < now) this.previews.delete(id)
	}

	/**
	 * Starts a command: version answers at once; the others are a job (its id, to ask for it). A command that changes
	 * the databases runs the preview it names, if the schema didn't change since.
	 */
	public async run (principal: Principal, path: string, command: string, request: { stage?: unknown, previewId?: unknown, force?: unknown, save?: unknown, allowDestructive?: unknown, source?: unknown, entities?: unknown, functions?: unknown }): Promise<Job | Record<string, unknown>> {
		principal = this.in(principal, path)
		if (!isCommand(command)) throw notFound(`no command "${command}" (${COMMANDS.join(', ')})`)
		this.requireCommand(principal, command)
		const schema = this.served(path)
		if (command === 'version') return { ...await schema.gateway.version() as object, schema: path }
		const running = this.running(path)
		if (running) throw Object.assign(new GatewayError(409, 'BusyError', `schema "${path || '/'}" is running ${running.command} (${running.id}): one command at a time`), { details: { running: this.withoutResult(running) } })
		let stage = typeof request.stage === 'string' && request.stage ? request.stage : undefined
		let data: unknown
		let text: string | undefined
		let expected: string | undefined
		let version: string | undefined
		let entities: string[] | undefined
		// a command with a preview runs on the scope of its preview, not on one sent after it
		let scope = PREVIEWED.includes(command) ? undefined : scopeOf(command, request)
		if (PREVIEWED.includes(command)) {
			const preview = typeof request.previewId === 'string' ? this.previews.get(request.previewId) : undefined
			if (!preview || preview.schema !== path || preview.command !== command || preview.expires < this.clock.now().getTime()) {
				throw new GatewayError(409, 'PreviewRequiredError', `${command} runs what its preview showed: ask for it first (POST …/commands/${command}/preview)`)
			}
			if (preview.schemaVersion !== await this.schemaVersion(path)) {
				this.previews.delete(preview.id)
				throw new GatewayError(409, 'PreviewRequiredError', `${SCHEMA_FILE} changed since the preview: see it again`)
			}
			this.previews.delete(preview.id)
			stage = preview.stage
			data = preview.data
			text = preview.text
			version = preview.version
			expected = preview.schemaVersion
			scope = preview.scope
			entities = preview.entities
		}
		const save = request.save === true
		if (save && command === 'export') this.require(principal, 'workbench.write')
		const job: Job = {
			id: `${this.clock.now().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${++this.sequence}`,
			schema: path,
			command,
			stage,
			...shownScope(scope),
			status: 'running',
			credential: principal.name,
			startedAt: this.clock.now().toISOString()
		}
		this.jobs.unshift(job)
		this.jobs.splice(this.options.keepJobs)
		this.logger.info(`[data-gateway] admin: "${principal.name}" runs ${command}${stage ? ` ${stage}` : ''} on ${path || '/'} (${job.id})`)
		const force = request.force === true
		// what can lose data (a narrower type, a shorter length) runs only when it is allowed: else λORM refuses it (409)
		const allowDestructive = request.allowDestructive === true
		const args = command === 'import'
			? [stage, data]
			: command === 'test'
				? [stage, request.functions]
			: command === 'migrate'
				? [stage, version, allowDestructive]
				: command === 'push'
					? withScope([stage, force, allowDestructive], scope)
					: command === 'fetch' ? withScope([stage], scope) : withScope([stage, force], scope)
		const work = CHANGE_THE_SCHEMA.includes(command)
			? this.changeTheSchema(principal, schema, command, stage!, text!, expected!, data, scope, entities)
			: this.call(path, principal, PERMISSION[command], command as CommandOperation, args)
		work
			.then(async result => {
				job.result = result
				if (save && command === 'export') {
					job.file = `data/${job.stage ?? 'default'}-${job.startedAt.replace(/[:.]/g, '-')}.json`
					await this.store.write(schema.workspace, job.file, JSON.stringify(result, null, 2))
				}
				job.status = 'done'
			}, (error: any) => {
				job.status = 'failed'
				job.error = { name: error?.name ?? 'Error', message: error?.message ?? String(error), ...(Number.isInteger(error?.status) ? { status: error.status } : {}) }
			})
			.finally(() => {
				job.finishedAt = this.clock.now().toISOString()
				this.logger.info(`[data-gateway] admin: ${command} on ${path || '/'} ${job.status}${job.error ? `: ${job.error.message}` : ''} (${job.id})`)
				// the record of what was run, next to the state of λORM (without the result: it may be data)
				this.store.write(schema.workspace, `orm_state/jobs/${job.id}.json`, JSON.stringify(this.withoutResult(job), null, 2)).catch(() => undefined)
			})
		return this.withoutResult(job)
	}

	/**
	 * pull, introspect, incorporate: the lambdaORM.yaml written (only what changed, keeping its comments), if it is still
	 * the one of the preview. pull first updates the state of the stage, as λORM does; incorporate then waits for the
	 * new schema, pushes it and imports the data.
	 */
	private async changeTheSchema (principal: Principal, schema: ServedSchema & { workspace: string }, command: CommandName, stage: string, text: string, expected: string, data: unknown, scope?: Scope, entities?: string[]): Promise<unknown> {
		const path = schema.path
		let written = text
		if (command === 'pull') {
			const pulled = await this.call(path, principal, 'config.write', 'pull', withScope([stage], scope))
			const current = await this.store.read(schema.workspace, SCHEMA_FILE)
			written = this.yaml.merge(current?.text ?? text, pulled)
		}
		const before = this.options.since(path)
		const current = await this.store.read(schema.workspace, SCHEMA_FILE)
		const diff = lineDiff(current?.text ?? '', written)
		await this.store.withLock(schema.workspace, () => this.store.write(schema.workspace, SCHEMA_FILE, written, expected)).catch(error => {
			if (error instanceof VersionConflict) throw new GatewayError(409, 'PreviewRequiredError', `${SCHEMA_FILE} changed since the preview: see it again`)
			throw error
		})
		const summary = { file: SCHEMA_FILE, added: diff.added, removed: diff.removed }
		if (command !== 'incorporate') return summary
		await this.options.reloaded(path, before)
		// only the entities it creates or changes (none: nothing to push)
		const pushed = entities && !entities.length
			? []
			: await this.call(path, principal, 'ddl', 'push', withScope([stage, false, false], entities ? { ...scope, entities } : scope))
		await this.call(path, principal, 'stage.import', 'import', [stage, data])
		return { ...summary, pushed, imported: rowsPerEntity(data) }
	}

	private withoutResult (job: Job): Job {
		const rest = { ...job }
		delete rest.result
		return rest
	}

	/**
	 * The database of a source as it is (docs/SOURCE.md §8.1): its tables and views with their native types, keys,
	 * indexes and relations, read in the stage (λORM reads a source of a stage), without writing anything
	 */
	public async structure (principal: Principal, path: string, source: string, stage: unknown): Promise<Record<string, unknown>> {
		principal = this.in(principal, path)
		this.require(principal, 'infrastructure.read')
		const stages = await this.call(path, principal, 'read', 'stages', []) as string[]
		const name = typeof stage === 'string' && stage ? stage : stages[0]
		if (!stages.includes(name)) throw badRequest('ValidationError', `unknown stage "${String(stage)}" (${stages.join(', ')})`)
		const structure = await this.call(path, principal, 'read', 'sourceStructure', [name, source]) as Record<string, unknown>
		return { ...structure, stage: name, readAt: this.clock.now().toISOString() }
	}

	/**
	 * Runs the tests of functions of the projects (λORM ≥ 6): { functions: [Crm.fullName] or [Crm], all when none; stage:
	 * whose sources test the dialect functions, the first one when none }. λORM keeps the results: a function is blocked
	 * until its tests pass
	 */
	public async functionTests (principal: Principal, path: string, request: { functions?: unknown, stage?: unknown }): Promise<unknown> {
		principal = this.in(principal, path)
		this.require(principal, 'application.write')
		const reports = await this.call(path, principal, 'read', 'functionTests', [request.stage, request.functions])
		this.logger.info(`[data-gateway] admin: "${principal.name}" ran the tests of ${Array.isArray(request.functions) ? request.functions.join(', ') : 'every function'} of ${path || '/'}`)
		return reports
	}

	/**
	 * A function of a project saved only if its tests pass (λORM ≥ 6): saved, the schema reloaded with it (λORM creates
	 * it), its tests run in 3xpr and on a source of each dialect of the first stage. When the schema doesn't start or a
	 * test fails, the file of the project is put back as it was (restore) and the answer is 422 with what failed
	 * (details.tests: the reports, as function-tests gives them). A gateway that doesn't reload its schemas only saves it.
	 */
	public async savedTested (principal: Principal, path: string, name: string, save: () => Promise<SavedElement>, restore: (file: string, text: string, version: string) => Promise<unknown>): Promise<{ project: string, file: string, version: string, tests?: unknown }> {
		return this.changedChecked(principal, path, { label: name, tested: name, done: 'saved' }, save, restore)
	}

	/**
	 * A change of an element of a project that the schema must start with: written (change), the schema reloaded with it
	 * and, of a function or a script (tested: the name it is called by), its tests run. When the schema doesn't start or a
	 * test fails, the file is put back (restore) and the answer is 422: FunctionTestsError (details.tests) or
	 * SchemaStartError. Without orm.watch it is only written.
	 */
	public async changedChecked<T extends SavedElement> (principal: Principal, path: string, what: { label: string, tested?: string, done: 'saved' | 'renamed' | 'removed' }, change: () => Promise<T>, restore: (file: string, text: string, version: string) => Promise<unknown>): Promise<Omit<T, 'previous'> & { tests?: unknown }> {
		const scoped = this.in(principal, path)
		this.require(scoped, 'application.write')
		const before = this.options.since(path)
		const changed = await change()
		const { previous, ...result } = changed
		if (!this.options.reloads) return result
		const putBack = async (): Promise<void> => {
			const since = this.options.since(path)
			await restore(changed.file, previous, changed.version)
			await this.options.reloaded(path, since).catch(() => undefined)
		}
		const not = `${what.label} was not ${what.done}`
		try {
			await this.options.reloaded(path, before)
		} catch (error: any) {
			await putBack()
			const message = `${not}: the schema did not start ${what.done === 'removed' ? 'without' : 'with'} it: ${error?.message ?? String(error)}`
			throw what.tested
				? Object.assign(new GatewayError(422, 'FunctionTestsError', message), { details: { tests: [] } })
				: new GatewayError(422, 'SchemaStartError', message)
		}
		if (!what.tested) {
			this.logger.info(`[data-gateway] admin: "${principal.name}" ${what.done} ${what.label} in ${path || '/'}`)
			return result
		}
		const reports = await this.call(path, scoped, 'read', 'functionTests', [undefined, [what.tested]]) as { passed?: boolean, dialect?: string, error?: string }[]
		const failed = reports.filter(r => !r.passed)
		if (failed.length) {
			await putBack()
			throw Object.assign(new GatewayError(422, 'FunctionTestsError', `${not}: its tests failed: ${failed.map(r => `${r.dialect}: ${r.error ?? 'failed'}`).join('; ')}`), { details: { tests: reports } })
		}
		this.logger.info(`[data-gateway] admin: "${principal.name}" ${what.done} ${what.label} in ${path || '/'}: its tests passed`)
		return { ...result, tests: reports }
	}

	/** the events of the outbox of a schema by state (docs/OUTBOX_DISPATCHER.md §5): dead by default */
	public outbox (principal: Principal, path: string, status: unknown, limit: unknown): Promise<unknown> {
		principal = this.in(principal, path)
		this.require(principal, 'infrastructure.read')
		return this.call(path, principal, 'read', 'outboxList', [status ?? 'dead', limit])
	}

	/** an event of the outbox back to pending, its attempts from 0 */
	public retryOutbox (principal: Principal, path: string, id: string): Promise<unknown> {
		principal = this.in(principal, path)
		this.require(principal, 'infrastructure.read')
		this.require(principal, 'ddl')
		this.logger.info(`[data-gateway] admin: "${principal.name}" retries the event ${id} of the outbox of ${path || '/'}`)
		return this.call(path, principal, 'ddl', 'outboxRetry', [id])
	}

	/** the writes that wait for a person in a schema (docs/MUTATION_APPROVAL.md §4): pending by default */
	public approvals (principal: Principal, path: string, status: unknown, limit: unknown): Promise<unknown> {
		principal = this.in(principal, path)
		this.require(principal, 'approve')
		return this.call(path, principal, 'approve', 'approvalsList', [status ?? 'pending', limit])
	}

	/** one approved (run as who asked for it) or rejected, never by who asked for it */
	public decide (principal: Principal, path: string, id: string, decision: 'approve' | 'reject', reason?: unknown): Promise<unknown> {
		principal = this.in(principal, path)
		this.require(principal, 'approve')
		this.logger.info(`[data-gateway] admin: "${principal.name}" ${decision === 'approve' ? 'approves' : 'rejects'} the write ${id} of ${path || '/'}`)
		return this.call(path, principal, 'approve', decision, decision === 'approve' ? [id] : [id, reason])
	}

	public jobsOf (principal: Principal, path: string): Job[] {
		principal = this.in(principal, path)
		this.require(principal, 'read')
		this.served(path)
		return this.jobs.filter(j => j.schema === path).map(j => this.withoutResult(j))
	}

	public job (principal: Principal, path: string, id: string): Job {
		principal = this.in(principal, path)
		this.require(principal, 'read')
		const job = this.jobs.find(j => j.schema === path && j.id === id)
		if (!job) throw notFound(`no job "${id}" of "${path || '/'}" (the gateway keeps the last ${this.options.keepJobs})`)
		return { ...job }
	}
}
