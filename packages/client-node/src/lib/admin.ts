/**
 * The administration of a Data Gateway, on its management port (docs/CLI.md of the gateway): its sessions, the
 * workspaces of its schemas and their lambdaORM.yaml, the commands of λORM on a stage (push, pull, introspect…) as
 * jobs, and the code of a schema. The same API as the package admin of the Go client (what dgw uses).
 *
 * ```ts
 * const admin = createAdmin('http://localhost:9292')
 * await admin.login(apiKey(process.env.LAB_API_KEY!))
 * const preview = await admin.preview('lab', 'push')
 * const job = await admin.waitJob('lab', (await admin.run('lab', 'push', { previewId: preview.previewId })).id)
 * await admin.logout()
 * ```
 */
import { GatewayError, errorCode } from './errors'

/** The header of a session of management */
export const SESSION_HEADER = 'X-Data-Gateway-Session'

/** How a login proves who it is: a header and its value (never kept: only the token of the session is) */
export interface Credential { header: string, value: string }

export const basic = (user: string, password: string): Credential =>
	({ header: 'Authorization', value: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` })
export const apiKey = (key: string, header = 'X-Api-Key'): Credential => ({ header, value: key })
export const bearer = (token: string): Credential => ({ header: 'Authorization', value: `Bearer ${token}` })

/** Who opens a session, for the list of sessions (`session list` of dgw, the IDE) */
export interface ClientInfo { app?: string, version?: string, kind?: string }

export interface Login {
	id: string
	token: string
	credential: string
	permissions: string[]
	createdAt: string
	expiresAt: string
	idleTimeoutMs: number
}

export interface AdminOptions {
	/** a session already open (its token) */
	session?: string
	/** ms each request may take; 30 000 by default */
	timeoutMs?: number
	/** other headers of every request */
	headers?: Record<string, string>
}

/** What a new workspace starts from: the template empty, or a copy of another schema */
export interface NewWorkspace { path: string, template?: string, copyOf?: string, name?: string, description?: string }
export interface Created { path: string, version: string, status: string }
export interface SchemaFile { text: string, version: string }

/** A change of one element of the lambdaORM.yaml: `at` is its path (`['domain', 'entities', 'Products']`) */
export interface Patch { op: 'set' | 'add' | 'remove' | 'rename', at: string[], value?: unknown, to?: string, expected?: unknown }

/** What a command runs on (docs/CLI.md §3.2): see the Go client, `CommandRequest` */
export interface CommandRequest {
	stage?: string
	source?: string
	entities?: string[]
	data?: unknown
	name?: string
	version?: string
	columns?: Record<string, string[]>
	names?: Record<string, string>
	tablePrefix?: string
	keep?: boolean
}

/** What a command would do, and the id to run exactly that */
export interface Preview {
	previewId: string
	command: string
	stage: string
	expiresAt: string
	[key: string]: unknown
}

export interface RunRequest {
	previewId?: string
	stage?: string
	source?: string
	entities?: string[]
	allowDestructive?: boolean
	save?: boolean
	functions?: string[]
}

export interface Job {
	id: string
	schema: string
	command: string
	stage?: string
	source?: string
	entities?: string[]
	status: 'running' | 'done' | 'failed'
	credential: string
	startedAt: string
	finishedAt?: string
	result?: unknown
	error?: { name: string, message: string, status?: number }
	file?: string
}

export interface BuildRequest {
	language?: string
	model?: boolean
	repositories?: boolean
	view?: string
	allRoles?: boolean
	write?: boolean
	content?: boolean
}

export interface Built {
	language: string
	base: string
	files: { path: string, bytes: number, written?: string, content?: string }[]
}

const workspace = (schema: string): string => schema === '' ? '/admin/workspaces/~' : `/admin/workspaces/${encodeURIComponent(schema)}`

export class AdminClient {
	private session?: string
	private readonly timeoutMs: number
	private readonly headers: Record<string, string>

	constructor (private readonly base: string, options: AdminOptions = {}) {
		this.session = options.session
		this.timeoutMs = options.timeoutMs ?? 30000
		this.headers = options.headers ?? {}
	}

	/** the token of the session open, if any */
	public get token (): string | undefined { return this.session }

	// ─── sessions ──────────────────────────────────────────────────────────────────────────────────────────────────

	/** opens a session with a credential; the next calls go with it */
	public async login (credential: Credential, client: ClientInfo = { app: 'client-node' }): Promise<Login> {
		const login = await this.call<Login>('login', 'POST', '/sessions', { client }, credential)
		this.session = login.token
		return login
	}

	public async logout (): Promise<void> {
		await this.call('logout', 'DELETE', '/sessions/current')
		this.session = undefined
	}

	public current (): Promise<any> { return this.call('session', 'GET', '/sessions/current') }
	public sessions (all = false): Promise<any[]> { return this.call('sessions', 'GET', all ? '/sessions?all=true' : '/sessions') }
	public async revoke (id: string): Promise<void> { await this.call('revoke', 'DELETE', `/sessions/${encodeURIComponent(id)}`) }
	public async revokeCredential (credential: string, exceptCurrent = false): Promise<number> {
		const query = `?credential=${encodeURIComponent(credential)}${exceptCurrent ? '&except=current' : ''}`
		return (await this.call<{ revoked: number }>('revoke', 'DELETE', `/sessions${query}`)).revoked
	}

	/** who the session is: its roles of the administration and, by schema, its roles, stages and actions */
	public me (): Promise<any> { return this.call('me', 'GET', '/admin/me') }

	/** another route of /admin */
	public request<T = any> (method: string, path: string, body?: unknown): Promise<T> { return this.call(`${method} ${path}`, method, path, body) }

	// ─── workspaces and their lambdaORM.yaml ───────────────────────────────────────────────────────────────────────

	public workspaces (): Promise<any[]> { return this.call('workspaces', 'GET', '/admin/workspaces') }
	public createWorkspace (w: NewWorkspace): Promise<Created> { return this.call('createWorkspace', 'POST', '/admin/workspaces', w) }
	public async removeWorkspace (schema: string, confirm: string): Promise<string> {
		return (await this.call<{ trash: string }>('removeWorkspace', 'DELETE', `${workspace(schema)}?confirm=${encodeURIComponent(confirm)}`)).trash
	}

	public readSchema (schema: string): Promise<SchemaFile> { return this.call('readSchema', 'GET', `${workspace(schema)}/schema`) }
	/** writes the lambdaORM.yaml if it is still the version read; a 412 brings in details the version and the text there */
	public async writeSchema (schema: string, text: string, ifVersion: string): Promise<string> {
		return (await this.call<{ version: string }>('writeSchema', 'PUT', `${workspace(schema)}/schema`, { text, version: ifVersion })).version
	}

	public validate (text: string): Promise<any> { return this.call('validate', 'POST', '/admin/validate', { text }) }
	public patchSchema (schema: string, patch: Patch): Promise<any> { return this.call('patchSchema', 'PATCH', `${workspace(schema)}/schema`, patch) }
	public references (schema: string, at: string[]): Promise<any> { return this.call('references', 'POST', `${workspace(schema)}/references`, { at }) }
	public variables (schema: string): Promise<any> { return this.call('variables', 'GET', `${workspace(schema)}/variables`) }
	public setVariables (schema: string, set: Record<string, string> = {}, remove: string[] = []): Promise<any> {
		return this.call('setVariables', 'PUT', `${workspace(schema)}/variables`, { set, remove })
	}

	// ─── the commands of λORM on a stage, as jobs ──────────────────────────────────────────────────────────────────

	/** the stages, what this session may run and the job running */
	public commands (schema: string): Promise<any> { return this.call('commands', 'GET', `${workspace(schema)}/commands`) }

	/** what push, drop, import, migrate, seed, pull, introspect or incorporate would do, and the id to run exactly that */
	public preview (schema: string, command: string, request: CommandRequest = {}): Promise<Preview> {
		return this.call('preview', 'POST', `${workspace(schema)}/commands/${encodeURIComponent(command)}/preview`, request)
	}

	/** starts a command: the job started (version answers at once: its result is the answer) */
	public async run (schema: string, command: string, request: RunRequest = {}): Promise<Job> {
		const answer = await this.call<any>('run', 'POST', `${workspace(schema)}/commands/${encodeURIComponent(command)}`, request)
		return answer?.id ? answer : { id: '', schema, command, status: 'done', credential: '', startedAt: '', result: answer }
	}

	public jobs (schema: string): Promise<Job[]> { return this.call('jobs', 'GET', `${workspace(schema)}/jobs`) }
	public job (schema: string, id: string): Promise<Job> { return this.call('job', 'GET', `${workspace(schema)}/jobs/${encodeURIComponent(id)}`) }

	/** asks for a job until it finishes, every intervalMs (500 by default) */
	public async waitJob (schema: string, id: string, intervalMs = 500): Promise<Job> {
		for (;;) {
			const job = await this.job(schema, id)
			if (job.status !== 'running') return job
			await new Promise(resolve => setTimeout(resolve, intervalMs))
		}
	}

	/**
	 * A command of a stage from its start to its end: its preview (when it has one), its run and its job, its result
	 * when it finishes well and a GatewayError when it fails. What dgw does with --yes.
	 */
	public async command (schema: string, command: string, request: CommandRequest & Omit<RunRequest, 'previewId'> = {}): Promise<Job> {
		const { allowDestructive, save, functions, ...asked } = request
		const previewed = ['push', 'drop', 'import', 'migrate', 'seed', 'pull', 'introspect', 'incorporate'].includes(command)
		const run: RunRequest = { allowDestructive, save, functions }
		if (previewed) run.previewId = (await this.preview(schema, command, asked)).previewId
		else Object.assign(run, { stage: asked.stage, source: asked.source, entities: asked.entities })
		let job = await this.run(schema, command, run)
		if (job.status === 'running') job = await this.waitJob(schema, job.id)
		if (job.status === 'failed') {
			throw new GatewayError({ code: errorCode(job.error?.status), errorName: job.error?.name, status: job.error?.status, message: job.error?.message ?? `${command} failed`, transport: 'http', operation: command, details: { job: job.id } })
		}
		return job
	}

	// ─── the code of a schema, and what its databases have ─────────────────────────────────────────────────────────

	public build (schema: string, request: BuildRequest = {}): Promise<Built> { return this.call('build', 'POST', `${workspace(schema)}/build`, request) }

	/** what λORM reads of the databases of a source (none: every source of the stage) in a stage (none: the first) */
	public structure (schema: string, source?: string, stage?: string): Promise<any> {
		const route = source ? `${workspace(schema)}/sources/${encodeURIComponent(source)}/structure` : `${workspace(schema)}/structure`
		return this.call('structure', 'GET', stage ? `${route}?stage=${encodeURIComponent(stage)}` : route)
	}

	// ─── the request ───────────────────────────────────────────────────────────────────────────────────────────────

	private async call<T = any> (operation: string, method: string, path: string, body?: unknown, credential?: Credential): Promise<T> {
		const headers: Record<string, string> = { ...this.headers, Accept: 'application/json' }
		if (body !== undefined) headers['Content-Type'] = 'application/json'
		if (credential) headers[credential.header] = credential.value
		else if (this.session) headers[SESSION_HEADER] = this.session
		let response: Response
		try {
			response = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs) })
		} catch (error: any) {
			const timeout = error?.name === 'TimeoutError'
			throw new GatewayError({ code: timeout ? 'timeout' : 'transport', message: `${method} ${this.base}${path}: ${error?.message ?? error}`, transport: 'http', operation })
		}
		const text = await response.text()
		if (response.ok) {
			if (response.status === 204 || text.trim() === '') return undefined as T
			try { return JSON.parse(text) } catch {
				throw new GatewayError({ code: 'transport', message: `${method} ${path} answered something that is not JSON`, transport: 'http', operation })
			}
		}
		let payload: { error?: string, message?: string, details?: unknown } = {}
		try { payload = JSON.parse(text) } catch { /* a text */ }
		throw new GatewayError({
			code: response.status === 501 ? 'unsupported' : errorCode(response.status),
			errorName: payload.error,
			status: response.status,
			message: payload.message || text.trim() || response.statusText,
			details: payload.details,
			transport: 'http',
			operation
		})
	}
}

/** the client of the management of a gateway: http(s)://host:port[/basePath], never with a credential in it */
export const createAdmin = (url: string, options: AdminOptions = {}): AdminClient => {
	let parsed: URL
	try { parsed = new URL(url) } catch { throw new GatewayError({ code: 'invalid', message: `the URL of management is http(s)://host:port[/basePath], not ${url}`, transport: 'http' }) }
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new GatewayError({ code: 'invalid', message: `the URL of management is http(s)://host:port[/basePath], not ${url}`, transport: 'http' })
	}
	if (parsed.username || parsed.password || parsed.search) throw new GatewayError({ code: 'invalid', message: 'a credential is never part of the URL of management', transport: 'http' })
	return new AdminClient(url.replace(/\/+$/, ''), options)
}
