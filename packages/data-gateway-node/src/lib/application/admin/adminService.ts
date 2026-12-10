import { Permission, SECTION_PERMISSIONS, SECTION_READS } from '../../domain/auth/permission'
import { SchemaActionsPort } from '../auth/authorizationCatalog'
import { principal, Principal } from '../../domain/auth/principal'
import {
	FOLDER_FILE, WORKBENCH, WorkbenchItem, workbenchContent, workbenchFolderOf, workbenchItemOf, workbenchKindOf, workbenchPlaces
} from '../../domain/admin/workbench'
import { badRequest, forbidden, GatewayError, notFound } from '../../domain/errors/gatewayError'
import { SchemaState } from '../../domain/runtime/policies'
import { normalizeSchemaPath, schemaPathIssues, schemaPathsIssues } from '../../domain/runtime/schemaPath'
import { applyPatch, elementAt, PatchError, referencesOf, sameValue, SchemaPatch } from '../../domain/admin/schemaPatch'
import { jsonDiff } from '../../domain/admin/jsonPatch'
import { SchemaChange, ulid, validateApplication } from '@lambdaorm/base'
import { lineDiff } from '../../domain/admin/lineDiff'
import { contentPathOf, elementNamesOf, elementProblem, isAppName, isWorkspaceConfigFile, projectFilesOf, renamedElement } from '../../domain/admin/projectFiles'
import { dotEnvNames, editDotEnv, schemaVariables, VARIABLE_NAME } from '../../domain/admin/dotEnv'
import { EXPRESSION_CONTEXTS, ExpressionVariable } from '../../domain/admin/expressions'
import { StageRouting, stageRoutingOf } from '../../domain/admin/stageRouting'
import { CodeGeneratorPort, ExpressionLanguage, ExpressionLanguagePort, SchemaHistoryFilter, SchemaHistoryPort, SchemaIssue, SessionStatePort, SchemaValidatorPort, VersionConflict, WorkspaceStorePort, YamlPort } from '../ports/output/adminPorts'
import { ClockPort, LoggerPort } from '../ports/output/supportPorts'

export const SCHEMA_FILE = 'lambdaORM.yaml'

/** A schema the gateway serves now, with the folder of its workspace */
export interface AdministeredSchema {
	path: string
	workspace: string
}

export interface AdminOptions {
	/** orm.workspacePath: where new workspaces are created (none: they can't be) */
	root?: string
	/** authentication none and admin.allowAnonymous: the anonymous caller administers */
	anonymousAdmin: boolean
	maxFileBytes: number
}

export interface WorkspaceSummary extends SchemaState {
	/** the version of its lambdaORM.yaml */
	version?: string
}

/** What a new workspace starts with */
export type WorkspaceTemplate = 'empty'

/** the state of the UI of a credential: its tabs with their drafts */
const SESSION_MAX_BYTES = 2 * 1024 * 1024

const EMPTY_SCHEMA = `# A schema of λORM: https://lambda-orm.github.io/wiki/schema/SchemaDefinition/
domain:
  entities: []
  enums: []
infrastructure:
  mappings:
    - name: default
  sources: []
  stages:
    - name: default
      sources: []
`

export const preconditionFailed = (message: string, details: unknown): GatewayError =>
	Object.assign(new GatewayError(412, 'PreconditionFailedError', message), { details })

export const invalidSchema = (issues: SchemaIssue[]): GatewayError =>
	Object.assign(new GatewayError(422, 'SchemaValidationError', `the schema is not valid: ${issues.filter(i => i.severity === 'error').map(i => i.line ? `line ${i.line}: ${i.message}` : i.message).join('; ')}`), { details: { issues } })

/**
 * The administration of the workspaces (docs/DATA_GATEWAY_ADMIN_PLAN.md §2.2, phase 2): the workspaces, the
 * lambdaORM.yaml of each with its version, its validation, and what is saved in them (workbench/). It only writes files:
 * the monitor of the workspaces (orm.watch) sees them and adds, reloads or removes the schema.
 *
 * Concurrency: every read answers the version of what it read and every write says which version it changes; another
 * version is a 412 with what there is now. Writes to one workspace go one at a time (a lock in the volume).
 */
export class AdminService {
	// eslint-disable-next-line no-useless-constructor
	constructor (
		private readonly options: AdminOptions,
		private readonly schemas: () => AdministeredSchema[],
		private readonly states: () => SchemaState[],
		private readonly store: WorkspaceStorePort,
		private readonly validator: SchemaValidatorPort,
		private readonly yaml: YamlPort,
		private readonly clock: ClockPort,
		private readonly logger: LoggerPort,
		/** the code of a domain for a language (build) */
		private readonly code: CodeGeneratorPort = { files: () => [] },
		/** the expressions of a schema (3xpr): the condition of a source of a stage */
		private readonly expressions?: ExpressionLanguagePort,
		/** where the UI of each credential was (its tabs, drafts, what is unfolded) */
		private readonly sessions?: SessionStatePort,
		/** the history of the changes of each schema (schema.change), and their announcement to the IDEs */
		private readonly history?: SchemaHistoryPort
	) {}

	/** The state of the UI of the credential that asks: only its own, whatever its permissions */
	public async session (principal: Principal): Promise<{ state: unknown, updatedAt: string } | { state: null }> {
		if (!this.sessions) throw notFound('the state of the UI is not kept (it needs orm.workspacePath)')
		return (await this.sessions.read(principal.name)) ?? { state: null }
	}

	public async saveSession (principal: Principal, body: any): Promise<{ updatedAt: string }> {
		if (!this.sessions) throw notFound('the state of the UI is not kept (it needs orm.workspacePath)')
		const state = body?.state
		if (state === null) {
			await this.sessions.remove(principal.name)
			return { updatedAt: this.clock.now().toISOString() }
		}
		if (!state || typeof state !== 'object' || Array.isArray(state)) throw badRequest('ValidationError', 'state is an object (what the UI keeps), or null to forget it')
		if (JSON.stringify(state).length > SESSION_MAX_BYTES) throw new GatewayError(413, 'PayloadTooLarge', `the state of the UI is at most ${SESSION_MAX_BYTES} bytes`)
		const at = this.clock.now().toISOString()
		await this.sessions.write(principal.name, state, at)
		return { updatedAt: at }
	}

	/** The language of the expressions and the variables of each kind of expression (stageSource) */
	public expressionLanguage (principal: Principal): ExpressionLanguage & { contexts: Record<string, ExpressionVariable[]> } {
		this.requireAny(principal, SECTION_READS)
		if (!this.expressions) throw notFound('the expressions are not available')
		return { ...this.expressions.language(), contexts: EXPRESSION_CONTEXTS }
	}

	/** Whether an expression is right: it parses, and uses only the variables of its context */
	public checkExpression (principal: Principal, body: any): { valid: boolean, error?: string, variables: string[], unknown: string[] } {
		this.requireAny(principal, SECTION_READS)
		if (!this.expressions) throw notFound('the expressions are not available')
		if (typeof body?.expression !== 'string') throw badRequest('ValidationError', 'expression is required')
		const context = body.context ?? 'stageSource'
		const variables = EXPRESSION_CONTEXTS[context]
		if (!variables) throw badRequest('ValidationError', `context is one of ${Object.keys(EXPRESSION_CONTEXTS).join(', ')}`)
		if (!body.expression.trim()) return { valid: true, variables: [], unknown: [] }
		const checked = this.expressions.check(body.expression)
		const known = new Set(variables.map(v => v.name))
		const unknown = checked.variables.filter(v => !known.has(v))
		return { valid: !checked.error && unknown.length === 0, ...checked, unknown }
	}

	/**
	 * Where the entities of a stage go: each source of the stage, in order, with its condition and the entities that
	 * live in it (their table by its mapping), evaluated as λORM routes a sentence (the stage diagram of the UI)
	 */
	public async stageRouting (principal: Principal, path: string, stage: string): Promise<StageRouting> {
		this.require(principal, 'infrastructure.read', path)
		if (!this.expressions) throw notFound('the expressions are not available')
		const file = await this.store.read(this.workspaceOf(path), SCHEMA_FILE)
		if (!file) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
		const expressions = this.expressions
		const routing = stageRoutingOf(this.yaml.parse(file.text), stage, (expression, data) => expressions.evaluate(expression, { ...data }))
		if (!routing) throw notFound(`schema "${path}" has no stage "${stage}"`)
		return routing
	}

	// ─── permissions ─────────────────────────────────────────────────────────

	/** what a principal may do in each schema (its roles there): the actions of a workspace are of its schema */
	public actions?: SchemaActionsPort

	/** a schema created: who created it gets a role of it with everything (docs/DATA_GATEWAY_AUTHORIZATION.md §3.3) */
	public onCreated?: (principal: Principal, path: string) => Promise<void>

	/** in a schema: the actions of its roles there; without one, of its roles of any schema */
	private in (principal: Principal, path?: string): Principal {
		if (!this.actions) return principal
		return path === undefined ? this.actions.everywhere(principal) : this.actions.inSchema(principal, path)
	}

	private require (principal: Principal, permission: Permission, path?: string): void {
		if (this.in(principal, path).permissions.has(permission)) return
		if (this.options.anonymousAdmin && principal.name === 'anonymous') return
		throw forbidden(principal.name, permission)
	}

	/** one of some permissions (the read of some section of the schema); else 403 naming the first */
	private requireAny (principal: Principal, permissions: readonly Permission[], path?: string): void {
		const who = this.in(principal, path)
		if (permissions.some(p => who.permissions.has(p))) return
		if (this.options.anonymousAdmin && principal.name === 'anonymous') return
		throw forbidden(principal.name, permissions[0])
	}

	private has (principal: Principal, permission: Permission, path?: string): boolean {
		return this.in(principal, path).permissions.has(permission) || (!!this.options.anonymousAdmin && principal.name === 'anonymous')
	}

	/** the permission to write (or read) an element of the schema: its section (domain, infrastructure, application), else config */
	private sectionOf (at: readonly string[], access: 'read' | 'write'): Permission {
		const section = ['domain', 'infrastructure', 'application'].includes(at[0]) ? at[0] : 'config'
		return `${section}.${access}` as Permission
	}

	/** of a file of the workspace, the section it is in: data/ is the state, src/ the source code */
	private async requireFile (principal: Principal, path: string, workspace: string, relative: string, access: 'read' | 'write' = 'read'): Promise<void> {
		const roots = await this.fileRoots(workspace)
		const inSrc = relative === roots.src || relative.startsWith(`${roots.src}/`)
		this.require(principal, (inSrc ? `sourceCode.${access}` : 'state.read') as Permission, path)
	}

	/** What the credential may do here: the UI shows the actions with it */
	public can (principal: Principal, path?: string): Record<string, boolean> {
		const who = this.in(principal, path)
		const has = (permission: Permission) => who.permissions.has(permission) || (this.options.anonymousAdmin && principal.name === 'anonymous')
		// the sections of the schema, to read and to write (a write gives its read: withImplied)
		const sections = Object.fromEntries(SECTION_PERMISSIONS.map(p => [p.replace(/\.(\w)/, (_, c: string) => c.toUpperCase()), has(p)]))
		return {
			...sections,
			schemaRead: SECTION_READS.some(has),
			schemaAdmin: has('schema.admin') && this.options.root !== undefined,
			workbenchRead: has('read') || has('workbench.write'),
			workbenchWrite: has('workbench.write')
		}
	}

	private audit (principal: Principal, action: string, target: string): void {
		this.logger.info(`[data-gateway] admin: "${principal.name}" ${action} ${target}`)
	}

	/**
	 * A schema.change of the administration in the history of the schema: who (the actor of the session: credential,
	 * session, IDE, IP), what and when. A history that can't be written doesn't undo the change: it is logged.
	 */
	private async changed (principal: Principal, path: string, workspace: string, change: Pick<SchemaChange, 'kind'> & Partial<SchemaChange>): Promise<void> {
		if (!this.history) return
		const event: SchemaChange = {
			id: ulid(),
			time: this.clock.now().toISOString(),
			schema: path,
			version: {},
			actor: principal.actor ?? { credential: principal.name },
			result: 'ok',
			...change
		}
		for (const key of Object.keys(event) as (keyof SchemaChange)[]) if (event[key] === undefined) delete event[key]
		try {
			await this.history.record(path, workspace, event)
		} catch (error: any) {
			this.logger.warn(`[data-gateway] the history of "${path || '/'}" was not written: ${error?.message ?? error}`)
		}
	}

	/**
	 * The history of a schema (docs/OBSERVABILITY.md §5.3), the newest first: what the IDEs, the CLI and the gateway
	 * changed in it, with who and the diff.
	 */
	public async changes (principal: Principal, path: string, query: { since?: unknown, target?: unknown, kind?: unknown, limit?: unknown, cursor?: unknown }): Promise<{ items: SchemaChange[], nextCursor?: string }> {
		this.require(principal, 'config.read', path)
		if (!this.history) return { items: [] }
		const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined
		const limit = query.limit === undefined ? 50 : Number(query.limit)
		if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw badRequest('ValidationError', 'limit is from 1 to 500')
		const since = text(query.since)
		if (since && Number.isNaN(Date.parse(since))) throw badRequest('ValidationError', 'since is an ISO time')
		const filter: SchemaHistoryFilter = { since, target: text(query.target), kind: text(query.kind), limit, cursor: text(query.cursor) }
		return this.history.read(this.workspaceOf(path), filter)
	}

	/**
	 * Who changed an element last (for the 412 of a form: "<credential> changed it at <time>"): the newest change of the
	 * history on it, on what holds it or inside it, or a write of the whole file
	 */
	private async changedBy (workspace: string, target?: string): Promise<{ credential?: string, client?: string, time: string, kind: string, target?: string } | undefined> {
		if (!this.history) return undefined
		try {
			const { items } = await this.history.read(workspace, { limit: 100 })
			const touches = (other?: string) => !target || !other || other.startsWith(target) || target.startsWith(other)
			const last = items.find(p => p.kind === 'schema.write' || p.kind === 'schema.file' || (p.kind === 'schema.patch' && touches(p.target)))
			return last ? { credential: last.actor?.credential, client: last.actor?.client, time: last.time, kind: last.kind, target: last.target } : undefined
		} catch {
			return undefined
		}
	}

	/** the JSON Patch between two texts of the lambdaORM.yaml; none if one doesn't parse */
	private diffOf (before: string, after: string) {
		try {
			return jsonDiff(this.yaml.parse(before), this.yaml.parse(after))
		} catch {
			return undefined
		}
	}

	private workspaceOf (path: string): string {
		const schema = this.schemas().find(s => s.path === path)
		if (!schema) throw notFound(`no schema "${path || '/'}" (the schemas are at /schemas)`)
		return schema.workspace
	}

	// ─── workspaces ──────────────────────────────────────────────────────────

	public async workspaces (principal: Principal): Promise<WorkspaceSummary[]> {
		this.requireAny(principal, SECTION_READS)
		const states = new Map(this.states().map(s => [s.path, s]))
		// the workspaces of the schemas where its roles read the schema
		return Promise.all(this.schemas().filter(s => this.can(principal, s.path).schemaRead).map(async s => {
			const file = await this.store.read(s.workspace, SCHEMA_FILE).catch(() => undefined)
			const state = states.get(s.path) ?? { path: s.path, status: 'starting' as const, since: this.clock.now().toISOString(), restarts: 0 }
			return { ...state, version: file?.version }
		}))
	}

	/** A new workspace under orm.workspacePath; the monitor starts its schema */
	public async create (principal: Principal, request: { path?: unknown, template?: unknown, copyOf?: unknown, name?: unknown, description?: unknown }): Promise<{ path: string, version: string }> {
		this.require(principal, 'schema.admin')
		if (this.options.root === undefined) throw new GatewayError(409, 'ConflictError', 'new workspaces need orm.workspacePath')
		if (typeof request.path !== 'string') throw badRequest('ValidationError', 'path is required (the route of the new schema, like iot/v1)')
		const path = normalizeSchemaPath(request.path)
		const issues = [...schemaPathIssues(path), ...(path === '' ? ['a new schema needs a route (the root is for a gateway with one schema)'] : [])]
		const existing = this.schemas().map(s => s.path)
		issues.push(...schemaPathsIssues([...existing, path]).filter(i => !schemaPathsIssues(existing).includes(i)))
		if (issues.length) throw badRequest('ValidationError', issues.join('; '))
		let text = EMPTY_SCHEMA
		if (request.copyOf !== undefined) {
			if (typeof request.copyOf !== 'string') throw badRequest('ValidationError', 'copyOf is the route of a schema')
			const source = await this.store.read(this.workspaceOf(normalizeSchemaPath(request.copyOf)), SCHEMA_FILE)
			if (!source) throw notFound(`schema "${request.copyOf}" has no ${SCHEMA_FILE}`)
			text = source.text
		} else if (request.template !== undefined && request.template !== 'empty') {
			throw badRequest('ValidationError', `unknown template "${String(request.template)}" (empty)`)
		}
		// what the schema is, for people: on top of a new file, or over those of the copied one
		const about = Object.fromEntries((['name', 'description'] as const)
			.filter(k => typeof request[k] === 'string' && (request[k] as string).trim())
			.map(k => [k, (request[k] as string).trim()]))
		if (Object.keys(about).length) {
			const parsed = (this.yaml.parse(text) ?? {}) as Record<string, unknown>
			if (Object.keys(about).some(k => k in parsed)) {
				text = this.yaml.merge(text, { ...parsed, ...about })
			} else {
				const lines = text.split('\n')
				let top = 0
				while (top < lines.length && lines[top].startsWith('#')) top++
				text = [...lines.slice(0, top), this.yaml.stringify(about).trimEnd(), ...lines.slice(top)].join('\n')
			}
		}
		const dir = this.store.folderOf(this.options.root, path)
		try {
			await this.store.create(dir, { [SCHEMA_FILE]: text, [`${WORKBENCH}/${FOLDER_FILE}`]: '' })
		} catch (error: any) {
			if (error?.code === 'EEXIST') throw new GatewayError(409, 'ConflictError', `the folder of "${path}" already exists`)
			throw error
		}
		this.audit(principal, 'created', path)
		if (this.onCreated) {
			await this.onCreated(principal, path).catch(error => this.logger.warn(`[data-gateway] the role of the new schema "${path}" was not given to "${principal.name}": ${error?.message ?? error}`))
		}
		const file = await this.store.read(dir, SCHEMA_FILE)
		return { path, version: file!.version }
	}

	/** Moves the workspace to .trash (nothing is deleted); confirm repeats its route */
	public async remove (principal: Principal, path: string, confirm: unknown): Promise<{ path: string, trash: string }> {
		this.require(principal, 'schema.admin', path)
		const workspace = this.workspaceOf(path)
		if (confirm !== path) throw badRequest('ValidationError', `to remove "${path}", confirm with its route (?confirm=${encodeURIComponent(path)})`)
		if (this.options.root === undefined) throw new GatewayError(409, 'ConflictError', 'only the workspaces under orm.workspacePath can be removed from here')
		const trash = await this.store.withLock(workspace, () => this.store.trash(this.options.root!, workspace))
		this.audit(principal, 'removed', `${path} (to ${trash})`)
		return { path, trash }
	}

	// ─── the schema ──────────────────────────────────────────────────────────

	/**
	 * What each schema served has, as its lambdaORM.yaml names it (docs/DATA_GATEWAY_AUTHORIZATION.md §8): its roles of
	 * λORM (view.role, a view without roles, default: what a user may be given there), its stages and entities. Who asks
	 * is checked by the caller (the action roles); a schema whose file can't be read, none.
	 */
	public async scopes (): Promise<{ path: string, roles: string[], stages: string[], entities: string[] }[]> {
		const names = (list: unknown): string[] => Array.isArray(list) ? list.map((x: any) => x?.name).filter((n: unknown): n is string => typeof n === 'string' && !!n) : []
		return Promise.all(this.schemas().map(async s => {
			const file = await this.store.read(s.workspace, SCHEMA_FILE).catch(() => undefined)
			let doc: any
			try { doc = file ? this.yaml.parse(file.text) : undefined } catch { doc = undefined }
			const views: any[] = Array.isArray(doc?.infrastructure?.views) ? doc.infrastructure.views : []
			// a view with roles, by view.role (its roles are what a query names); one without, by its name
			const roles = views.filter(v => typeof v?.name === 'string' && v.name && v.name !== 'default')
				.flatMap(v => { const own = names(v.roles); return own.length ? own.map(r => `${v.name}.${r}`) : [v.name] })
			const entities = (Array.isArray(doc?.domain?.entities) ? doc.domain.entities : []).filter((e: any) => !e?.abstract).map((e: any) => e?.name).filter((n: unknown): n is string => typeof n === 'string' && !!n)
			return { path: s.path, roles: ['default', ...roles], stages: names(doc?.infrastructure?.stages), entities }
		}))
	}

	/**
	 * The lambdaORM.yaml: all of it with config.read; else the sections it may read (domain, infrastructure,
	 * application), without the rest (its forms, its tree)
	 */
	public async readSchema (principal: Principal, path: string): Promise<{ text: string, version: string }> {
		this.requireAny(principal, SECTION_READS, path)
		const file = await this.store.read(this.workspaceOf(path), SCHEMA_FILE)
		if (!file) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
		if (this.has(principal, 'config.read', path)) return { text: file.text, version: file.version }
		const doc = (this.yaml.parse(file.text) ?? {}) as Record<string, unknown>
		const shown = Object.fromEntries(['domain', 'infrastructure', 'application']
			.filter(section => doc[section] !== undefined && this.has(principal, `${section}.read` as Permission, path))
			.map(section => [section, doc[section]]))
		return { text: Object.keys(shown).length ? this.yaml.stringify(shown) : '{}\n', version: file.version }
	}

	public async validate (principal: Principal, text: unknown): Promise<{ valid: boolean, issues: SchemaIssue[] }> {
		this.require(principal, 'config.read')
		if (typeof text !== 'string') throw badRequest('ValidationError', 'text is required (the lambdaORM.yaml)')
		const issues = await this.validator.validate(text)
		return { valid: !issues.some(i => i.severity === 'error'), issues }
	}

	/**
	 * The file of a project of the application (λORM ≥ 6, application.projects[].file): only one the lambdaORM.yaml
	 * declares, inside the workspace, in YAML or JSON. With config.read, as the lambdaORM.yaml.
	 */
	public async readProjectFile (principal: Principal, path: string, file: unknown): Promise<{ path: string, project: string, text: string, version: string }> {
		this.require(principal, 'config.read', path)
		const workspace = this.workspaceOf(path)
		const project = await this.projectFile(workspace, path, file)
		const read = await this.store.read(workspace, project.file)
		if (!read) throw notFound(`${project.file}, the file of the project ${project.name}, is not in "${path || '/'}"`)
		return { path: project.file, project: project.name, text: read.text, version: read.version }
	}

	/**
	 * Replaces the file of a project if it is still the version read (ifMatch); it must be YAML (or JSON) with the name
	 * of its project. The schema is reloaded by the monitor (it watches the files of the projects too); what λORM finds
	 * wrong in it, the schema says when it loads.
	 */
	public async writeProjectFile (principal: Principal, path: string, file: unknown, text: unknown, ifMatch: string | undefined): Promise<{ path: string, version: string }> {
		this.require(principal, 'config.write', path)
		if (typeof text !== 'string') throw badRequest('ValidationError', 'text is required (the file of the project)')
		if (!ifMatch) throw new GatewayError(428, 'PreconditionRequiredError', 'say which version it changes: If-Match with the version read')
		if (Buffer.byteLength(text) > this.options.maxFileBytes) throw new GatewayError(413, 'PayloadTooLargeError', `the file is larger than admin.maxFileBytes (${this.options.maxFileBytes})`)
		const workspace = this.workspaceOf(path)
		const project = await this.projectFile(workspace, path, file)
		let content: any
		try { content = this.yaml.parse(text) } catch (error: any) { throw badRequest('ValidationError', `${project.file} is not YAML: ${error?.message ?? error}`) }
		if (content?.name !== project.name) throw badRequest('ValidationError', `${project.file} is the project ${project.name}: its name must be ${project.name}`)
		let before: string | undefined
		const version = await this.store.withLock(workspace, async () => {
			try {
				before = (await this.store.read(workspace, project.file))?.text
				return await this.store.write(workspace, project.file, text, ifMatch)
			} catch (error) {
				if (error instanceof VersionConflict) {
					const current = await this.store.read(workspace, project.file)
					throw preconditionFailed(`${project.file} of "${path}" changed since it was read`, { version: current?.version, text: current?.text, changedBy: await this.changedBy(workspace, project.file) })
				}
				throw error
			}
		})
		this.audit(principal, 'wrote', `${path}/${project.file}`)
		await this.changed(principal, path, workspace, {
			kind: 'schema.write',
			target: project.file,
			diff: before === undefined ? undefined : this.diffOf(before, text),
			version: { before: ifMatch.slice(0, 16), after: version.slice(0, 16) }
		})
		return { path: project.file, version }
	}

	/**
	 * A new project of the application (λORM ≥ 6) in its own file: the file (name: <project>, content: []) and its
	 * reference in application.projects of the lambdaORM.yaml (projects/<name>.yaml by default). With application.write.
	 */
	public async createProject (principal: Principal, path: string, request: { name?: unknown, file?: unknown, description?: unknown }): Promise<{ name: string, file: string, version: string }> {
		this.require(principal, 'application.write', path)
		const name = request.name
		if (!isAppName(name)) throw badRequest('ValidationError', 'name is the one of the project: an identifier (letters, digits, _)')
		const file = typeof request.file === 'string' && request.file.trim() ? request.file.trim().replace(/^\.\//, '') : `projects/${name}.yaml`
		if (!isWorkspaceConfigFile(file)) throw badRequest('ValidationError', `"${file}" is not a file of the workspace in YAML or JSON (relative, without ..)`)
		const description = typeof request.description === 'string' && request.description.trim() ? request.description.trim() : undefined
		const workspace = this.workspaceOf(path)
		return this.store.withLock(workspace, async () => {
			const schema = await this.store.read(workspace, SCHEMA_FILE)
			if (!schema) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
			const before = this.yaml.parse(schema.text) as any
			const projects: any[] = Array.isArray(before?.application?.projects) ? before.application.projects : []
			if (projects.some(p => p?.name === name)) throw new GatewayError(409, 'ConflictError', `the application of "${path || '/'}" already has the project ${name}`)
			if (projects.some(p => typeof p?.file === 'string' && p.file.replace(/^\.\//, '') === file) || await this.store.read(workspace, file)) {
				throw new GatewayError(409, 'ConflictError', `${file} is already a file of "${path || '/'}": give the project another file`)
			}
			await this.store.write(workspace, file, this.yaml.stringify({ name, ...(description ? { description } : {}), content: [] }))
			// application: written empty (null) or not there: its projects are its first key
			const base = structuredClone(before ?? {})
			if (!base.application || typeof base.application !== 'object' || Array.isArray(base.application)) base.application = {}
			const after = applyPatch(base, { op: 'add', at: ['application', 'projects'], value: { name, file } }).schema
			const text = this.yaml.merge(schema.text, after)
			const version = await this.store.write(workspace, SCHEMA_FILE, text, schema.version)
			this.audit(principal, `created the project ${name} (${file}) in`, `${path}/${SCHEMA_FILE}`)
			await this.changed(principal, path, workspace, {
				kind: 'schema.patch',
				target: `application/projects/${name}`,
				op: 'add',
				after: { name, file },
				diff: jsonDiff(before, after),
				version: { before: schema.version.slice(0, 16), after: version.slice(0, 16) }
			})
			return { name, file, version }
		})
	}

	/**
	 * Adds an element (a folder, a query, a listener, a task or a function) to a project, or to a folder of it
	 * (folders: their names from the project down): in the file of the project, or in the lambdaORM.yaml when the project
	 * is written there. Its name is once in the project. With application.write; the comments of the file stay.
	 */
	public async addProjectElement (principal: Principal, path: string, request: { project?: unknown, folders?: unknown, element?: unknown }): Promise<{ project: string, file: string, version: string }> {
		const { project, file, version } = await this.saveProjectElement(principal, path, request, 'add')
		return { project, file, version }
	}

	/**
	 * Replaces an element of a project (by its name, in its folder) with what it is now, if it is still the one read
	 * (expected: 412 with the current one when not); its name and its type stay.
	 */
	public async updateProjectElement (principal: Principal, path: string, request: { project?: unknown, folders?: unknown, element?: unknown, expected?: unknown }): Promise<{ project: string, file: string, version: string }> {
		const { project, file, version } = await this.saveProjectElement(principal, path, request, 'set')
		return { project, file, version }
	}

	/**
	 * Adds (add) or replaces (set) an element of a project: what addProjectElement and updateProjectElement do, and the
	 * text the file had before (previous), to put it back with restoreProjectFile when the new one fails its tests
	 */
	public async saveProjectElement (principal: Principal, path: string, request: { project?: unknown, folders?: unknown, element?: unknown, expected?: unknown }, op: 'add' | 'set'): Promise<{ project: string, file: string, version: string, previous: string }> {
		this.require(principal, 'application.write', path)
		if (!isAppName(request.project)) throw badRequest('ValidationError', 'project is the name of a project of the application')
		const folders = request.folders === undefined ? [] : request.folders
		if (!Array.isArray(folders) || !folders.every(isAppName)) throw badRequest('ValidationError', 'folders are the names of the folders, from the project down')
		const problem = elementProblem(request.element)
		if (problem) throw badRequest('ValidationError', problem)
		const element = request.element as Record<string, unknown>
		const project = request.project
		const workspace = this.workspaceOf(path)
		return this.store.withLock(workspace, async () => {
			const schema = await this.store.read(workspace, SCHEMA_FILE)
			if (!schema) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
			const doc = this.yaml.parse(schema.text) as any
			const ref = (Array.isArray(doc?.application?.projects) ? doc.application.projects : []).find((p: any) => p?.name === project)
			if (!ref) throw notFound(`the application of "${path || '/'}" has no project ${project}`)
			const own = projectFilesOf(doc).find(p => p.name === project)
			if (typeof ref.file === 'string' && !own) throw badRequest('ValidationError', `the file of the project ${project} (${ref.file}) is not a file of the workspace`)
			// where it is: the file of the project, or the project as the lambdaORM.yaml has it
			const file = own?.file ?? SCHEMA_FILE
			const read = own ? await this.store.read(workspace, own.file) : schema
			if (!read) throw notFound(`${file}, the file of the project ${project}, is not in "${path || '/'}"`)
			const before = own ? this.yaml.parse(read.text) as any : doc
			const projectContent = own ? before?.content : ref.content
			const inFolder = ['content', ...(folders as string[]).flatMap(f => [f, 'content'])]
			const list = own ? contentPathOf(folders as string[]) : ['application', 'projects', project, ...contentPathOf(folders as string[])]
			if (op === 'add' && (elementNamesOf(projectContent).includes(element.name as string) || (element.type === 'folder' && folders.length === 0 && (Array.isArray(projectContent) ? projectContent : []).some((e: any) => e?.name === element.name)))) {
				throw new GatewayError(409, 'ConflictError', `the project ${project} already has ${element.name}`)
			}
			if (op === 'set') {
				const current = elementAt({ content: projectContent } as any, [...inFolder, element.name as string])?.value as any
				if (!current) throw notFound(`the project ${project} has no ${[...(folders as string[]), element.name].join(' / ')}`)
				if (current.type !== element.type) throw badRequest('ValidationError', `${element.name} is a ${current.type}: its type stays`)
			}
			let after: unknown
			try {
				after = applyPatch(structuredClone(before ?? {}), op === 'add'
					? { op: 'add', at: list, value: element }
					: { op: 'set', at: [...list, element.name as string], value: element, ...(request.expected !== undefined ? { expected: request.expected } : {}) }).schema
			} catch (error) {
				if (error instanceof PatchError) {
					if (error.kind === 'conflict') throw preconditionFailed(`${element.name} of the project ${project} changed since it was read`, { current: error.current, version: read.version })
					throw error.kind === 'notFound' ? notFound(`the project ${project} has no folder ${(folders as string[]).join(' / ')}`) : badRequest('ValidationError', error.message)
				}
				throw error
			}
			const text = this.yaml.merge(read.text, after)
			const version = await this.store.write(workspace, file, text, read.version)
			this.audit(principal, `${op === 'add' ? 'added' : 'changed'} ${element.type} ${element.name} ${op === 'add' ? 'to' : 'of'} the project ${project} in`, `${path}/${file}`)
			await this.changed(principal, path, workspace, {
				kind: 'schema.patch',
				target: [`application/projects/${project}`, ...(folders as string[]), element.name as string].join('/'),
				op,
				...(op === 'set' ? { before: request.expected } : {}),
				after: element,
				diff: jsonDiff(before, after),
				version: { before: read.version.slice(0, 16), after: version.slice(0, 16) }
			})
			return { project, file, version, previous: read.text }
		})
	}

	/**
	 * Renames (rename: to) or removes (remove) an element of a project, if it is still the one read (expected: 412 with
	 * the current one when not). A renamed query, script or function takes the new name in its signature too (its
	 * namespace kept) and in the calls of its own tests; a folder is removed with what it has. With application.write;
	 * the text the file had before (previous), to put it back when the schema doesn't start without it.
	 */
	public async changeProjectElement (principal: Principal, path: string, request: { project?: unknown, folders?: unknown, name?: unknown, to?: unknown, expected?: unknown }, op: 'rename' | 'remove'): Promise<{ project: string, file: string, version: string, previous: string, element: Record<string, any>, called?: string }> {
		this.require(principal, 'application.write', path)
		if (!isAppName(request.project)) throw badRequest('ValidationError', 'project is the name of a project of the application')
		const folders = request.folders === undefined ? [] : request.folders
		if (!Array.isArray(folders) || !folders.every(isAppName)) throw badRequest('ValidationError', 'folders are the names of the folders, from the project down')
		if (!isAppName(request.name)) throw badRequest('ValidationError', 'name is the name of the element')
		if (op === 'rename' && !isAppName(request.to)) throw badRequest('ValidationError', 'to is the new name: an identifier (letters, digits, _)')
		const project = request.project
		const name = request.name
		const workspace = this.workspaceOf(path)
		return this.store.withLock(workspace, async () => {
			const schema = await this.store.read(workspace, SCHEMA_FILE)
			if (!schema) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
			const doc = this.yaml.parse(schema.text) as any
			const ref = (Array.isArray(doc?.application?.projects) ? doc.application.projects : []).find((p: any) => p?.name === project)
			if (!ref) throw notFound(`the application of "${path || '/'}" has no project ${project}`)
			const own = projectFilesOf(doc).find(p => p.name === project)
			if (typeof ref.file === 'string' && !own) throw badRequest('ValidationError', `the file of the project ${project} (${ref.file}) is not a file of the workspace`)
			const file = own?.file ?? SCHEMA_FILE
			const read = own ? await this.store.read(workspace, own.file) : schema
			if (!read) throw notFound(`${file}, the file of the project ${project}, is not in "${path || '/'}"`)
			const before = own ? this.yaml.parse(read.text) as any : doc
			const projectContent = own ? before?.content : ref.content
			const inFolder = ['content', ...(folders as string[]).flatMap(f => [f, 'content'])]
			const list = own ? contentPathOf(folders as string[]) : ['application', 'projects', project, ...contentPathOf(folders as string[])]
			const current = elementAt({ content: projectContent } as any, [...inFolder, name])?.value as any
			if (!current) throw notFound(`the project ${project} has no ${[...(folders as string[]), name].join(' / ')}`)
			if (request.expected !== undefined && !sameValue(current, request.expected)) {
				throw preconditionFailed(`${name} of the project ${project} changed since it was read`, { current, version: read.version })
			}
			const to = request.to as string
			if (op === 'rename' && to !== name && (elementNamesOf(projectContent).includes(to) || (Array.isArray(projectContent) ? projectContent : []).some((e: any) => e?.name === to))) {
				throw new GatewayError(409, 'ConflictError', `the project ${project} already has ${to}`)
			}
			const renamed = op === 'rename' ? renamedElement(current, to) : undefined
			let after: any = structuredClone(before ?? {})
			try {
				if (op === 'remove') after = applyPatch(after, { op: 'remove', at: [...list, name] }).schema
				else if (to !== name || JSON.stringify(renamed!.element) !== JSON.stringify(current)) {
					after = applyPatch(after, { op: 'rename', at: [...list, name], to }).schema
					after = applyPatch(after, { op: 'set', at: [...list, to], value: renamed!.element }).schema
				}
			} catch (error) {
				if (error instanceof PatchError) throw error.kind === 'notFound' ? notFound(error.message) : badRequest('ValidationError', error.message)
				throw error
			}
			const text = this.yaml.merge(read.text, after)
			const version = await this.store.write(workspace, file, text, read.version)
			this.audit(principal, op === 'rename' ? `renamed ${current.type} ${name} to ${to} in the project ${project} of` : `removed ${current.type} ${name} from the project ${project} of`, `${path}/${file}`)
			await this.changed(principal, path, workspace, {
				kind: 'schema.patch',
				target: [`application/projects/${project}`, ...(folders as string[]), name].join('/'),
				op: op === 'rename' ? 'rename' : 'remove',
				before: current,
				...(op === 'rename' ? { after: renamed!.element } : {}),
				diff: jsonDiff(before, after),
				version: { before: read.version.slice(0, 16), after: version.slice(0, 16) }
			})
			return { project, file, version, previous: read.text, element: renamed?.element ?? current, ...(renamed?.to ? { called: renamed.to } : {}) }
		})
	}

	/**
	 * A file of a project (or the lambdaORM.yaml) back to the text it had, if it is still the version written (a function
	 * that failed its tests leaves: docs/DATA_GATEWAY.md). With application.write.
	 */
	public async restoreProjectFile (principal: Principal, path: string, file: string, text: string, version: string): Promise<{ version: string }> {
		this.require(principal, 'application.write', path)
		const workspace = this.workspaceOf(path)
		return this.store.withLock(workspace, async () => {
			const written = await this.store.write(workspace, file, text, version)
			this.audit(principal, 'restored, its function failed its tests,', `${path}/${file}`)
			return { version: written }
		})
	}

	/** a file of a project the lambdaORM.yaml of the workspace declares */
	private async projectFile (workspace: string, path: string, file: unknown): Promise<{ name: string, file: string }> {
		if (typeof file !== 'string' || !file.trim()) throw badRequest('ValidationError', 'file is required (the file of a project, as application.projects[].file says it)')
		const schema = await this.store.read(workspace, SCHEMA_FILE)
		let doc: unknown
		try { doc = this.yaml.parse(schema?.text ?? '') } catch { doc = undefined }
		const wanted = file.replace(/^\.\//, '')
		const found = projectFilesOf(doc).find(p => p.file === wanted)
		if (!found) throw notFound(`"${file}" is not the file of a project of "${path || '/'}" (application.projects[].file of its ${SCHEMA_FILE})`)
		return found
	}

	/**
	 * Replaces the lambdaORM.yaml if it is still the version read (ifMatch) and the new one is valid; the schema is
	 * reloaded by the monitor (blue-green). 412 with the current text when another changed it.
	 */
	public async writeSchema (principal: Principal, path: string, text: unknown, ifMatch: string | undefined): Promise<{ version: string, issues: SchemaIssue[] }> {
		this.require(principal, 'config.write', path)
		if (typeof text !== 'string') throw badRequest('ValidationError', 'text is required (the lambdaORM.yaml)')
		if (!ifMatch) throw new GatewayError(428, 'PreconditionRequiredError', 'say which version it changes: If-Match with the version read')
		if (Buffer.byteLength(text) > this.options.maxFileBytes) throw new GatewayError(413, 'PayloadTooLargeError', `the file is larger than admin.maxFileBytes (${this.options.maxFileBytes})`)
		const workspace = this.workspaceOf(path)
		const issues = await this.validator.validate(text)
		if (issues.some(i => i.severity === 'error')) throw invalidSchema(issues)
		let before: string | undefined
		const version = await this.store.withLock(workspace, async () => {
			try {
				before = (await this.store.read(workspace, SCHEMA_FILE))?.text
				return await this.store.write(workspace, SCHEMA_FILE, text, ifMatch)
			} catch (error) {
				if (error instanceof VersionConflict) {
					const current = await this.store.read(workspace, SCHEMA_FILE)
					throw preconditionFailed(`${SCHEMA_FILE} of "${path}" changed since it was read`, { version: current?.version, text: current?.text, changedBy: await this.changedBy(workspace) })
				}
				throw error
			}
		})
		this.audit(principal, 'wrote', `${path}/${SCHEMA_FILE}`)
		await this.changed(principal, path, workspace, {
			kind: 'schema.write',
			diff: before === undefined ? undefined : this.diffOf(before, text),
			version: { before: ifMatch.slice(0, 16), after: version.slice(0, 16) }
		})
		return { version, issues }
	}

	/**
	 * One change of one element (a form): applied on the lambdaORM.yaml as it is now, if that element is still as the
	 * form read it (another element changed meanwhile doesn't matter), written keeping the comments and the rest of the
	 * file, and only if the schema stays valid.
	 */
	public async patchSchema (principal: Principal, path: string, patch: SchemaPatch): Promise<{ version: string, references: string[], added: number, removed: number, issues: SchemaIssue[] }> {
		// its section: an entity domain.write, a view or a source infrastructure.write, name or description config.write
		this.require(principal, this.sectionOf(Array.isArray(patch?.at) ? patch.at : [], 'write'), path)
		const workspace = this.workspaceOf(path)
		return this.store.withLock(workspace, async () => {
			const file = await this.store.read(workspace, SCHEMA_FILE)
			if (!file) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
			let changed: { schema: unknown, references: string[] }
			const before = this.yaml.parse(file.text)
			try {
				changed = applyPatch(structuredClone(before), patch)
			} catch (error) {
				if (!(error instanceof PatchError)) throw error
				if (error.kind === 'conflict') throw preconditionFailed(error.message, { current: error.current, version: file.version, changedBy: await this.changedBy(workspace, patch.at.join('/')) })
				throw error.kind === 'notFound' ? notFound(error.message) : badRequest('ValidationError', error.message)
			}
			const text = this.yaml.merge(file.text, changed.schema)
			const issues = await this.validator.validate(text)
			if (issues.some(i => i.severity === 'error')) throw invalidSchema(issues)
			const version = await this.store.write(workspace, SCHEMA_FILE, text, file.version)
			const diff = lineDiff(file.text, text)
			this.audit(principal, `${patch.op} ${patch.at.join('/')}${patch.to ? ` to ${patch.to}` : ''} in`, `${path}/${SCHEMA_FILE}`)
			// the element before and after, as written (variables unsolved), and the diff of the schema
			const renamed = patch.op === 'rename' && patch.to ? [...patch.at.slice(0, -1), patch.to] : patch.at
			await this.changed(principal, path, workspace, {
				kind: 'schema.patch',
				target: patch.at.join('/'),
				op: patch.op,
				before: patch.op === 'add' ? undefined : elementAt(before as any, patch.at)?.value,
				after: patch.op === 'remove' ? undefined : elementAt(changed.schema as any, renamed)?.value,
				diff: jsonDiff(before, changed.schema),
				version: { before: file.version.slice(0, 16), after: version.slice(0, 16) }
			})
			return { version, references: changed.references, added: diff.added, removed: diff.removed, issues }
		})
	}

	/** Who uses an element: what to warn about before removing it */
	public async references (principal: Principal, path: string, at: unknown): Promise<{ references: string[] }> {
		if (!Array.isArray(at) || at.some(s => typeof s !== 'string')) throw badRequest('ValidationError', 'at is the path of names of the element')
		this.require(principal, this.sectionOf(at, 'read'), path)
		const file = await this.store.read(this.workspaceOf(path), SCHEMA_FILE)
		if (!file) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
		return { references: referencesOf(this.yaml.parse(file.text), at as string[]) }
	}

	// ─── build ───────────────────────────────────────────────────────────────

	/**
	 * The code of the domain for a language (as `lambdaorm build`): model.ts and a repository per entity, under the src
	 * and domain paths of the schema (infrastructure.paths, src/domain by default). With write, in the workspace: the
	 * model rewritten, a repository only when it is not there (it is the user's once written). Packages are not
	 * installed: that is for the project that uses the code.
	 */
	public async build (principal: Principal, path: string, request: { language?: unknown, write?: unknown, model?: unknown, repositories?: unknown }, domain: unknown): Promise<{ language: string, files: { path: string, content: string, written?: 'created' | 'updated' | 'kept' }[] }> {
		this.require(principal, 'sourceCode.write', path)
		const language = request.language ?? 'node'
		if (language !== 'node') throw badRequest('ValidationError', 'language is node (client-node generated code for @lambdaorm/client, which no longer exists)')
		const workspace = this.workspaceOf(path)
		const base = await this.codeFolderOf(workspace, language as string)
		const generated = this.code.files(language, domain, { model: request.model !== false, repositories: request.repositories !== false })
		const files: { path: string, content: string, written?: 'created' | 'updated' | 'kept' }[] = generated.map(g => ({ path: `${base}/${g.file}`, content: g.content }))
		if (request.write === true) {
			await this.store.withLock(workspace, async () => {
				for (const f of files) {
					const existing = await this.store.read(workspace, f.path)
					if (existing && !f.path.endsWith('/model.ts')) { f.written = 'kept'; continue }
					await this.store.write(workspace, f.path, f.content)
					f.written = existing ? 'updated' : 'created'
				}
			})
			this.audit(principal, `built ${language} code (${files.filter(f => f.written !== 'kept').length} files) in`, `${path}/${base}`)
			await this.changed(principal, path, workspace, { kind: 'code.build', target: base })
		}
		return { language: language as string, files }
	}

	/** where the code of a language goes: the src and domain paths of the schema (infrastructure.paths), src/<language>/domain by default */
	private async codeFolderOf (workspace: string, language: string): Promise<string> {
		const file = await this.store.read(workspace, SCHEMA_FILE)
		let paths: any = {}
		try { paths = (this.yaml.parse(file?.text ?? '') as any)?.infrastructure?.paths ?? {} } catch { /* the defaults */ }
		// each language in a folder of its own under src/: node, and the ones to come
		return `${paths.src || 'src'}/${language}/${paths.domain || 'domain'}`.replace(/\/+/g, '/')
	}

	/**
	 * model.ts in step with the domain of the schema served (admin.model): by the gateway, when a new version of the schema
	 * starts. update rewrites the one there when it changed; create also writes it when it isn't there. The repositories
	 * are not touched (they are the user's once written). What it did, or nothing.
	 */
	public async refreshModel (path: string, domain: unknown, mode: 'update' | 'create'): Promise<{ path: string, written: 'created' | 'updated' } | undefined> {
		const workspace = this.workspaceOf(path)
		const base = await this.codeFolderOf(workspace, 'node')
		const model = this.code.files('node', domain, { model: true, repositories: false }).find(f => f.file.endsWith('model.ts'))
		if (!model) return undefined
		const target = `${base}/${model.file}`
		const written = await this.store.withLock(workspace, async () => {
			const existing = await this.store.read(workspace, target)
			if (existing ? existing.text === model.content : mode !== 'create') return undefined
			await this.store.write(workspace, target, model.content)
			return existing ? 'updated' as const : 'created' as const
		})
		if (!written) return undefined
		const gateway = principal('data-gateway', [])
		this.audit(gateway, `${written} the node model of the schema in`, `${path}/${target}`)
		await this.changed(gateway, path, workspace, { kind: 'code.build', target: base })
		return { path: target, written }
	}

	// ─── projects of the application (λORM ≥ 6) ──────────────────────────────

	/** the projects of application.projects of the lambdaORM.yaml as written, and the schema itself */
	private async projectRefs (workspace: string, path: string): Promise<{ schema: any, projects: { name: string, file?: string, content?: unknown }[] }> {
		const file = await this.store.read(workspace, SCHEMA_FILE)
		if (!file) throw notFound(`schema "${path}" has no ${SCHEMA_FILE}`)
		const schema = (this.yaml.parse(file.text) ?? {}) as any
		const projects = Array.isArray(schema?.application?.projects) ? schema.application.projects.filter((p: any) => p && typeof p.name === 'string') : []
		return { schema, projects }
	}

	/** the file of a project in the workspace: relative, inside it, not hidden; a project written in the schema has none */
	private fileOfProject (project: { name: string, file?: string }): string {
		if (typeof project.file !== 'string' || !project.file) throw badRequest('ValidationError', `the project ${project.name} is written in ${SCHEMA_FILE}: edit it there`)
		const relative = project.file.replace(/\\/g, '/').replace(/^\.\//, '')
		if (/^https?:\/\//.test(relative) || relative.startsWith('/') || relative.split('/').some(p => p === '..' || p.startsWith('.'))) {
			throw new GatewayError(403, 'ForbiddenError', `the file of the project ${project.name} (${project.file}) is not in the workspace`)
		}
		return relative
	}

	/** The projects of the application (λORM's docs/info/APPLICATION.md): each with its file, or written in the schema */
	public async projects (principal: Principal, path: string): Promise<{ projects: { name: string, file?: string, inline: boolean }[] }> {
		this.require(principal, 'config.read', path)
		const { projects } = await this.projectRefs(this.workspaceOf(path), path)
		return { projects: projects.map(p => ({ name: p.name, ...(typeof p.file === 'string' ? { file: p.file } : {}), inline: typeof p.file !== 'string' })) }
	}

	/** The text of the file of a project, with its version (to write it back) */
	public async projectContent (principal: Principal, path: string, name: unknown): Promise<{ name: string, file: string, text: string, version: string }> {
		this.require(principal, 'config.read', path)
		const workspace = this.workspaceOf(path)
		const { projects } = await this.projectRefs(workspace, path)
		const project = projects.find(p => p.name === name)
		if (!project) throw notFound(`no project "${String(name)}" in ${SCHEMA_FILE} of "${path || '/'}"`)
		const file = this.fileOfProject(project)
		const read = await this.store.read(workspace, file)
		if (!read) throw notFound(`${file}, the file of the project ${project.name}, is not in the workspace`)
		return { name: project.name, file, text: read.text, version: read.version }
	}

	/**
	 * Replaces the file of a project if it is still the version read (ifMatch) and its content is a valid project (as λORM
	 * checks it when it loads); the schema is reloaded by the monitor, as with its lambdaORM.yaml.
	 */
	public async writeProject (principal: Principal, path: string, name: unknown, text: unknown, ifMatch: string | undefined): Promise<{ version: string }> {
		this.require(principal, 'config.write', path)
		if (typeof text !== 'string') throw badRequest('ValidationError', 'text is required (the file of the project)')
		if (!ifMatch) throw new GatewayError(428, 'PreconditionRequiredError', 'say which version it changes: If-Match with the version read')
		if (Buffer.byteLength(text) > this.options.maxFileBytes) throw new GatewayError(413, 'PayloadTooLargeError', `the file is larger than admin.maxFileBytes (${this.options.maxFileBytes})`)
		const workspace = this.workspaceOf(path)
		const { schema, projects } = await this.projectRefs(workspace, path)
		const project = projects.find(p => p.name === name)
		if (!project) throw notFound(`no project "${String(name)}" in ${SCHEMA_FILE} of "${path || '/'}"`)
		const file = this.fileOfProject(project)
		let content: any
		try {
			content = this.yaml.parse(text)
		} catch (error: any) {
			throw invalidSchema([{ severity: 'error', message: error?.message ?? String(error) }])
		}
		if (!content || typeof content !== 'object' || Array.isArray(content)) throw invalidSchema([{ severity: 'error', message: 'a project is an object (name, description, content)' }])
		if (content.name !== undefined && content.name !== project.name) throw invalidSchema([{ severity: 'error', message: `the file is the one of the project ${content.name}, not ${project.name}` }])
		const names = (list: unknown) => Array.isArray(list) ? list.map((p: any) => p?.name).filter((n: unknown) => typeof n === 'string') : []
		const errors = validateApplication({ ...schema, application: { projects: [{ name: project.name, content: content.content ?? [] }] } }, {
			entities: [...names(schema?.domain?.entities), ...names(schema?.domain?.abstracts)],
			enums: names(schema?.domain?.enums),
			views: ['default', ...names(schema?.infrastructure?.views)]
		})
		if (errors.length) throw invalidSchema(errors.map(message => ({ severity: 'error' as const, message })))
		let before: string | undefined
		const version = await this.store.withLock(workspace, async () => {
			try {
				before = (await this.store.read(workspace, file))?.text
				return await this.store.write(workspace, file, text, ifMatch)
			} catch (error) {
				if (error instanceof VersionConflict) {
					const current = await this.store.read(workspace, file)
					throw preconditionFailed(`${file} of "${path}" changed since it was read`, { version: current?.version, text: current?.text, changedBy: await this.changedBy(workspace, file) })
				}
				throw error
			}
		})
		this.audit(principal, 'wrote', `${path}/${file}`)
		await this.changed(principal, path, workspace, { kind: 'schema.file', target: file, diff: before === undefined ? undefined : this.diffOf(before, text) })
		return { version }
	}

	// ─── files (data/, src/) ─────────────────────────────────────────────────

	/** The folders of a workspace whose files can be seen: its data and its code (infrastructure.paths, data and src by default) */
	private async fileRoots (workspace: string): Promise<{ data: string, src: string, model: string }> {
		const file = await this.store.read(workspace, SCHEMA_FILE)
		let paths: any = {}
		try { paths = (this.yaml.parse(file?.text ?? '') as any)?.infrastructure?.paths ?? {} } catch { /* the defaults */ }
		const clean = (p: unknown, fallback: string) => (typeof p === 'string' && p.trim() ? p.trim() : fallback).replace(/^\.?\/+|\/+$/g, '')
		const src = clean(paths.src, 'src')
		return { data: clean(paths.data, 'data'), src, model: `${src}/${clean(paths.domain, 'domain')}` }
	}

	/** A path a person may read: inside data/ or src/, never the .env, the state of λORM or a hidden file */
	private async readable (workspace: string, path: unknown): Promise<string> {
		if (typeof path !== 'string' || !path.trim()) throw badRequest('ValidationError', 'path is required (data/… or src/…)')
		const relative = path.replace(/\\/g, '/').replace(/^\/+/, '')
		const roots = await this.fileRoots(workspace)
		const parts = relative.split('/')
		if (parts.some(p => p === '..' || p.startsWith('.'))) throw badRequest('ValidationError', `"${path}" is not a file that can be read`)
		if (![roots.data, roots.src].some(root => relative === root || relative.startsWith(`${root}/`))) {
			throw new GatewayError(403, 'ForbiddenError', `only the files of ${roots.data}/ and ${roots.src}/ can be read here`)
		}
		return relative
	}

	/** The files under a folder of data/ or src/ (recursive), and where the data, code and model folders are */
	public async files (principal: Principal, path: string, dir: unknown): Promise<{ roots: { data: string, src: string, model: string }, files: { path: string, dir: boolean, modified: string }[] }> {
		this.requireAny(principal, ['state.read', 'sourceCode.read'], path)
		const workspace = this.workspaceOf(path)
		const roots = await this.fileRoots(workspace)
		const folder = await this.readable(workspace, dir ?? roots.data)
		await this.requireFile(principal, path, workspace, folder)
		return { roots, files: await this.store.list(workspace, folder) }
	}

	/** The text of a file of data/ or src/ (an export, a script, the code of build) */
	/**
	 * The files of a folder of data/ or src/, as they are in the workspace (the code of a language, with its repositories
	 * as edited): its name and its files, relative to the folder, to be zipped
	 */
	public async folderFiles (principal: Principal, path: string, dir: unknown): Promise<{ name: string, files: { path: string, content: string }[] }> {
		this.requireAny(principal, ['state.read', 'sourceCode.read'], path)
		const workspace = this.workspaceOf(path)
		const folder = await this.readable(workspace, dir)
		await this.requireFile(principal, path, workspace, folder)
		const listed = (await this.store.list(workspace, folder)).filter(f => !f.dir)
		const files: { path: string, content: string }[] = []
		for (const f of listed) {
			const file = await this.store.read(workspace, f.path)
			if (file) files.push({ path: f.path.slice(folder.length + 1), content: file.text })
		}
		return { name: folder.split('/').pop() || folder, files }
	}

	/**
	 * A folder of the source code taken out of the workspace (the code of a language under src/, with its repositories):
	 * nothing else can be removed so
	 */
	public async removeCode (principal: Principal, path: string, dir: unknown): Promise<{ removed: string }> {
		this.require(principal, 'sourceCode.write', path)
		const workspace = this.workspaceOf(path)
		const roots = await this.fileRoots(workspace)
		const folder = await this.readable(workspace, dir)
		if (!folder.startsWith(`${roots.src}/`)) throw new GatewayError(403, 'ForbiddenError', `only a folder of ${roots.src}/ can be removed here`)
		const listed = await this.store.list(workspace, folder)
		if (!listed.length) throw notFound(`"${folder}" is not in the workspace of "${path}"`)
		await this.store.withLock(workspace, () => this.store.remove(workspace, folder))
		this.audit(principal, `removed the code ${folder} of`, path)
		await this.changed(principal, path, workspace, { kind: 'code.remove', target: folder })
		return { removed: folder }
	}

	public async fileContent (principal: Principal, path: string, file: unknown): Promise<{ path: string, text: string, version: string, modified: string }> {
		this.requireAny(principal, ['state.read', 'sourceCode.read'], path)
		const workspace = this.workspaceOf(path)
		const relative = await this.readable(workspace, file)
		await this.requireFile(principal, path, workspace, relative)
		const read = await this.store.read(workspace, relative)
		if (!read) throw notFound(`${relative} is not a file of "${path || '/'}"`)
		if (Buffer.byteLength(read.text) > this.options.maxFileBytes) throw new GatewayError(413, 'PayloadTooLargeError', `${relative} is larger than admin.maxFileBytes: download it from the volume`)
		return { path: relative, ...read }
	}

	// ─── connections (.env) ──────────────────────────────────────────────────

	/**
	 * The variables of a workspace: the ones its lambdaORM.yaml names (${NAME}) and the ones its .env defines, each with
	 * whether the .env defines it and the sources that use it. Never a value: they are secrets. A variable may also come
	 * from orm.schemas[].env or the environment of the gateway (runtime.env.passthrough): `defined` is only the .env.
	 */
	public async variables (principal: Principal, path: string): Promise<{ variables: { name: string, defined: boolean, usedBy: string[], used: boolean }[] }> {
		this.require(principal, 'infrastructure.read', path)
		const workspace = this.workspaceOf(path)
		const [schemaFile, envFile] = await Promise.all([this.store.read(workspace, SCHEMA_FILE), this.store.read(workspace, '.env')])
		let schema: unknown
		try { schema = this.yaml.parse(schemaFile?.text ?? '') } catch { schema = undefined }
		const used = schemaVariables(schema, schemaFile?.text ?? '')
		const defined = new Set(dotEnvNames(envFile?.text ?? ''))
		const names = [...new Set([...used.keys(), ...defined])].sort()
		return { variables: names.map(name => ({ name, defined: defined.has(name), usedBy: used.get(name) ?? [], used: used.has(name) })) }
	}

	/** Sets and removes variables of the .env, keeping the rest of it; the monitor reloads the schema with them */
	public async setVariables (principal: Principal, path: string, request: { set?: unknown, remove?: unknown }): Promise<{ variables: { name: string, defined: boolean, usedBy: string[], used: boolean }[] }> {
		this.require(principal, 'infrastructure.write', path)
		const set = request.set ?? {}
		const remove = request.remove ?? []
		if (typeof set !== 'object' || Array.isArray(set) || Object.values(set).some(v => typeof v !== 'string')) throw badRequest('ValidationError', 'set is { NAME: "value" }')
		if (!Array.isArray(remove) || remove.some(v => typeof v !== 'string')) throw badRequest('ValidationError', 'remove is a list of names')
		const bad = [...Object.keys(set), ...remove].filter(n => !VARIABLE_NAME.test(n))
		if (bad.length) throw badRequest('ValidationError', `not names of variables: ${bad.join(', ')}`)
		const workspace = this.workspaceOf(path)
		await this.store.withLock(workspace, async () => {
			const current = await this.store.read(workspace, '.env')
			let text: string
			try {
				text = editDotEnv(current?.text ?? '', set as Record<string, string>, remove as string[])
			} catch (error: any) {
				throw badRequest('ValidationError', error?.message ?? String(error))
			}
			await this.store.write(workspace, '.env', text, current?.version ?? null)
		})
		// the names, never the values
		this.audit(principal, `set ${Object.keys(set).join(', ') || '-'} and removed ${remove.join(', ') || '-'} in`, `${path}/.env`)
		// the names, never the values
		await this.changed(principal, path, workspace, { kind: 'env.set', target: [...Object.keys(set), ...remove].join(',') })
		return this.variables(principal, path).catch(() => ({ variables: [] }))
	}

	// ─── workbench ───────────────────────────────────────────────────────────

	/** What is saved in every workspace (or in one), and a version of the whole to ask again only if it changed */
	public async workbench (principal: Principal, path?: string): Promise<{ version: string, items: WorkbenchItem[], problems?: WorkbenchProblem[] }> {
		if (!this.can(principal, path).workbenchRead) throw forbidden(principal.name, 'read')
		const schemas = path === undefined ? this.schemas().filter(s => this.can(principal, s.path).workbenchRead) : [{ path, workspace: this.workspaceOf(path) }]
		const read = await Promise.all(schemas.map(s => this.read(s.path, s.workspace)))
		const items = read.flatMap(r => r.items)
		const problems = read.flatMap(r => r.problems)
		return { version: versionOfAll(items, problems), items, ...(problems.length ? { problems } : {}) }
	}

	private async itemsOf (schema: string, workspace: string): Promise<WorkbenchItem[]> {
		return (await this.read(schema, workspace)).items
	}

	/**
	 * The items of a workspace. A file that isn't valid YAML (written by hand) is not an item: it is a problem, so that
	 * nothing saved from the UI replaces what it holds.
	 */
	private async read (schema: string, workspace: string): Promise<{ items: WorkbenchItem[], problems: WorkbenchProblem[], files: Set<string> }> {
		const entries = await this.store.list(workspace, WORKBENCH)
		const folders = new Map<string, WorkbenchItem>()
		const items: WorkbenchItem[] = []
		const problems: WorkbenchProblem[] = []
		const files = new Set(entries.map(e => e.path.toLowerCase()))
		let current = ''
		const parse = (text: string): unknown => {
			try {
				return this.yaml.parse(text)
			} catch (error: any) {
				problems.push({ schema, file: current, message: String(error?.message ?? error).split('\n')[0] })
				return PARSE_FAILED
			}
		}
		// the folders first, from the top: a folder's id is in its .folder.yaml
		for (const entry of entries.filter(e => e.dir).sort((a, b) => a.path.length - b.path.length)) {
			const meta = await this.store.read(workspace, `${entry.path}/${FOLDER_FILE}`)
			const parent = folders.get(entry.path.slice(0, entry.path.lastIndexOf('/')))
			current = `${entry.path}/${FOLDER_FILE}`
			const content = meta ? parse(meta.text) : undefined
			const folder = workbenchFolderOf(schema, entry.path, content === PARSE_FAILED ? undefined : content, parent?.id, meta?.version ?? '', entry.modified)
			folders.set(entry.path, folder)
			items.push(folder)
		}
		for (const entry of entries.filter(e => !e.dir)) {
			const name = entry.path.split('/').pop()!
			if (!workbenchKindOf(name)) continue
			const file = await this.store.read(workspace, entry.path)
			if (!file) continue
			const parent = folders.get(entry.path.slice(0, entry.path.lastIndexOf('/')))
			current = entry.path
			const content = parse(file.text)
			if (content === PARSE_FAILED) continue
			const item = workbenchItemOf(schema, entry.path, content, parent?.id, file.version, file.modified)
			if (item) items.push(item)
		}
		return { items, problems, files }
	}

	/**
	 * Saves items (new, changed, moved or renamed). Each one that existed says the version it changes; another
	 * version is a 412 with the ids that changed. A folder moved takes what it holds.
	 */
	public async putItems (principal: Principal, request: { items?: unknown }): Promise<{ items: { id: string, version: string }[] }> {
		this.require(principal, 'workbench.write')
		if (!Array.isArray(request.items)) throw badRequest('ValidationError', 'items is a list')
		const incoming = request.items as WorkbenchItem[]
		const bySchema = new Map<string, WorkbenchItem[]>()
		for (const item of incoming) {
			if (!item || typeof item.id !== 'string' || typeof item.schema !== 'string' || typeof item.name !== 'string' || !['folder', 'query', 'diagram', 'panel'].includes(item.kind)) {
				throw badRequest('ValidationError', 'every item has an id, a kind (folder, query, diagram), a schema and a name')
			}
			this.require(principal, 'workbench.write', item.schema)
			if (!bySchema.has(item.schema)) bySchema.set(item.schema, [])
			bySchema.get(item.schema)!.push(item)
		}
		const saved: { id: string, version: string }[] = []
		for (const [schema, items] of bySchema) {
			const workspace = this.workspaceOf(schema)
			await this.store.withLock(workspace, async () => {
				const { items: current, files } = await this.read(schema, workspace)
				const currentById = new Map(current.map(i => [i.id, i]))
				const changed = items.filter(i => currentById.has(i.id) && i.version !== undefined && currentById.get(i.id)!.version !== i.version)
				if (changed.length) throw preconditionFailed(`${changed.map(i => `"${i.name}"`).join(', ')} changed since they were read`, { ids: changed.map(i => i.id) })
				const created = items.filter(i => !currentById.has(i.id) && i.version !== undefined && i.version !== '')
				if (created.length) throw preconditionFailed(`${created.map(i => `"${i.name}"`).join(', ')} no longer exist`, { ids: created.map(i => i.id) })
				// the places of everything as it will be: the ones that stay, and the ones saved
				const next = new Map(current.map(i => [i.id, i]))
				for (const item of items) next.set(item.id, item)
				const { places, issues } = workbenchPlaces([...next.values()])
				if (issues.length) throw badRequest('ValidationError', issues.join('; '))
				const oldPlaces = workbenchPlaces(current).places
				// a place taken by a file that is not this item (one that can't be read, or written by hand meanwhile)
				const owned = new Set([...oldPlaces.values()].map(p => p.toLowerCase()))
				const taken = items.filter(i => i.kind !== 'folder' && files.has(places.get(i.id)!.toLowerCase()) && !owned.has(places.get(i.id)!.toLowerCase()))
				if (taken.length) throw new GatewayError(409, 'ConflictError', `${taken.map(i => places.get(i.id)).join(', ')} already exists and is not that item (fix or rename the file)`)
				// the folders first (the shallowest first: a moved folder takes what is inside)
				const ordered = [...items].sort((a, b) => (a.kind === 'folder' ? 0 : 1) - (b.kind === 'folder' ? 0 : 1) || (places.get(a.id)!.length - places.get(b.id)!.length))
				for (const item of ordered) {
					const place = places.get(item.id)!
					const old = oldPlaces.get(item.id)
					// where it is now: its old place, under the new place of a folder already moved
					const now = old === undefined ? undefined : this.relocated(old, oldPlaces, places, ordered, item.id)
					const text = this.yaml.stringify({ ...workbenchContent(item), updatedAt: item.updatedAt ?? this.clock.now().toISOString() })
					if (Buffer.byteLength(text) > this.options.maxFileBytes) throw new GatewayError(413, 'PayloadTooLargeError', `"${item.name}" is larger than admin.maxFileBytes`)
					if (now !== undefined && now !== place) await this.store.move(workspace, now, place)
					if (item.kind === 'folder') {
						await this.store.mkdir(workspace, place)
						saved.push({ id: item.id, version: await this.store.write(workspace, `${place}/${FOLDER_FILE}`, text) })
					} else {
						saved.push({ id: item.id, version: await this.store.write(workspace, place, text) })
					}
				}
			})
			this.audit(principal, 'saved', `${items.length} item(s) in ${schema || '/'}/${WORKBENCH}`)
		}
		return { items: saved }
	}

	/** The old place of an item, once the folders that were moved before it in this save are where they go */
	private relocated (old: string, oldPlaces: Map<string, string>, places: Map<string, string>, ordered: WorkbenchItem[], id: string): string {
		let now = old
		for (const folder of ordered) {
			if (folder.id === id) break
			if (folder.kind !== 'folder') continue
			const from = oldPlaces.get(folder.id)
			const to = places.get(folder.id)
			if (from && to && from !== to && now.startsWith(from + '/')) now = to + now.slice(from.length)
		}
		return now
	}

	/** Deletes items (a folder with what it holds) */
	public async removeItems (principal: Principal, request: { ids?: unknown }): Promise<{ removed: string[] }> {
		this.require(principal, 'workbench.write')
		if (!Array.isArray(request.ids) || request.ids.some(id => typeof id !== 'string')) throw badRequest('ValidationError', 'ids is a list of ids')
		const ids = new Set(request.ids as string[])
		const removed: string[] = []
		for (const schema of this.schemas()) {
			// only in the schemas where its roles save in the workbench
			if (!this.can(principal, schema.path).workbenchWrite) continue
			await this.store.withLock(schema.workspace, async () => {
				const current = await this.itemsOf(schema.path, schema.workspace)
				const { places } = workbenchPlaces(current)
				// the deepest first: a folder removed after what it held is not removed twice
				const targets = current.filter(i => ids.has(i.id)).sort((a, b) => places.get(b.id)!.length - places.get(a.id)!.length)
				for (const item of targets) {
					await this.store.remove(schema.workspace, places.get(item.id)!)
					removed.push(item.id)
				}
			})
		}
		return { removed }
	}
}

/** A file of workbench/ that is not an item: what is wrong with it */
export interface WorkbenchProblem {
	schema: string
	file: string
	message: string
}

const PARSE_FAILED = Symbol('parse failed')

/** One version for a set of items: it changes when any of them changes */
const versionOfAll = (items: WorkbenchItem[], problems: WorkbenchProblem[] = []): string => {
	let hash = 0
	const keys = [...items.map(i => `${i.schema}\0${i.id}\0${i.version}\0${i.parentId ?? ''}\0${i.name}`), ...problems.map(p => `!${p.schema}\0${p.file}\0${p.message}`)]
	for (const text of keys.sort()) {
		for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0
	}
	return `${items.length}-${(hash >>> 0).toString(16)}`
}
