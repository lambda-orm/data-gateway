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
 *
 * With `{ transport: 'mcp' }` its methods go through the tools of the MCP of management (`POST {basePath}/admin/mcp`)
 * and answer what they answer over REST; the sessions (login, logout, …) stay on REST, `request` is not on MCP, and the
 * tools that write are there only when the gateway has `mcp.adminWrites: true`.
 */
import { GatewayError, GatewayErrorInfo, TransportName, errorCode } from './errors'
import { rpcBody, rpcError, ToolResult, toolValue } from './transports/mcp'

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

/** How the admin client reaches management: its REST API (by default) or its MCP (the tools of /admin/mcp) */
export type AdminTransport = 'rest' | 'mcp'

/** A tool of the MCP of management, as tools/list gives it */
export interface AdminTool {
	name: string
	title?: string
	description?: string
	inputSchema: { type: 'object', properties?: Record<string, unknown>, required?: string[] }
	annotations?: Record<string, unknown>
}

export interface AdminOptions {
	/** 'rest' (by default) or 'mcp': the methods that have a tool go through the MCP of management */
	transport?: AdminTransport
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

/** the answer of a tool missing because the gateway doesn't offer the tools that write */
const WRITES_OFF = /mcp\.adminWrites/

export class AdminClient {
	private session?: string
	private readonly timeoutMs: number
	private readonly headers: Record<string, string>
	private readonly mcp: boolean
	private next = 1

	constructor (private readonly base: string, options: AdminOptions = {}) {
		this.session = options.session
		this.timeoutMs = options.timeoutMs ?? 30000
		this.headers = options.headers ?? {}
		this.mcp = options.transport === 'mcp'
	}

	/** the token of the session open, if any */
	public get token (): string | undefined { return this.session }

	/** how its methods reach management: 'rest' or 'mcp' */
	public get transport (): AdminTransport { return this.mcp ? 'mcp' : 'rest' }

	private get transportName (): TransportName { return this.mcp ? 'mcp+http' : 'http' }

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
	public me (): Promise<any> { return this.via('me', 'admin_me', {}, () => this.call('me', 'GET', '/admin/me')) }

	/** another route of /admin (REST: not on mcp, where callTool calls any tool) */
	public request<T = any> (method: string, path: string, body?: unknown): Promise<T> {
		if (this.mcp) return Promise.reject(this.notOnMcp('request'))
		return this.call(`${method} ${path}`, method, path, body)
	}

	// ─── the MCP of management (on both transports) ────────────────────────────────────────────────────────────────

	/** the tools of the MCP of management (those that write only with mcp.adminWrites) */
	public async tools (): Promise<AdminTool[]> {
		const result = await this.rpc<{ tools?: AdminTool[] }>('tools', 'tools/list', {})
		return result?.tools ?? []
	}

	/** calls a tool of the MCP of management by its name: its value, or a GatewayError */
	public callTool<T = any> (name: string, args: Record<string, unknown> = {}): Promise<T> { return this.tool<T>(name, name, args) }

	// ─── workspaces and their lambdaORM.yaml ───────────────────────────────────────────────────────────────────────

	public workspaces (): Promise<any[]> { return this.via('workspaces', 'admin_workspaces', {}, () => this.call('workspaces', 'GET', '/admin/workspaces')) }
	public createWorkspace (w: NewWorkspace): Promise<Created> {
		return this.via('createWorkspace', 'admin_workspace_create', { ...w }, () => this.call('createWorkspace', 'POST', '/admin/workspaces', w))
	}

	public async removeWorkspace (schema: string, confirm: string): Promise<string> {
		return (await this.via<{ trash: string }>('removeWorkspace', 'admin_workspace_remove', { schema, confirm },
			() => this.call('removeWorkspace', 'DELETE', `${workspace(schema)}?confirm=${encodeURIComponent(confirm)}`))).trash
	}

	public readSchema (schema: string): Promise<SchemaFile> {
		return this.via('readSchema', 'admin_schema_get', { schema }, () => this.call('readSchema', 'GET', `${workspace(schema)}/schema`))
	}

	/** writes the lambdaORM.yaml if it is still the version read; a 412 brings in details the version and the text there */
	public async writeSchema (schema: string, text: string, ifVersion: string): Promise<string> {
		return (await this.via<{ version: string }>('writeSchema', 'admin_schema_put', { schema, text, version: ifVersion },
			() => this.call('writeSchema', 'PUT', `${workspace(schema)}/schema`, { text, version: ifVersion }))).version
	}

	public validate (text: string): Promise<any> { return this.via('validate', 'admin_validate', { text }, () => this.call('validate', 'POST', '/admin/validate', { text })) }
	public patchSchema (schema: string, patch: Patch): Promise<any> {
		return this.via('patchSchema', 'admin_schema_patch', { schema, ...patch }, () => this.call('patchSchema', 'PATCH', `${workspace(schema)}/schema`, patch))
	}

	public references (schema: string, at: string[]): Promise<any> {
		return this.via('references', 'admin_references', { schema, at }, () => this.call('references', 'POST', `${workspace(schema)}/references`, { at }))
	}

	public variables (schema: string): Promise<any> {
		return this.via('variables', 'admin_variables', { schema }, () => this.call('variables', 'GET', `${workspace(schema)}/variables`))
	}

	public setVariables (schema: string, set: Record<string, string> = {}, remove: string[] = []): Promise<any> {
		return this.via('setVariables', 'admin_variables_set', { schema, set, remove }, () => this.call('setVariables', 'PUT', `${workspace(schema)}/variables`, { set, remove }))
	}

	// ─── the commands of λORM on a stage, as jobs ──────────────────────────────────────────────────────────────────

	/** the stages, what this session may run and the job running */
	public commands (schema: string): Promise<any> {
		return this.via('commands', 'admin_commands', { schema }, () => this.call('commands', 'GET', `${workspace(schema)}/commands`))
	}

	/** what push, drop, import, migrate, seed, pull, introspect or incorporate would do, and the id to run exactly that */
	public preview (schema: string, command: string, request: CommandRequest = {}): Promise<Preview> {
		return this.via('preview', 'admin_command_preview', { ...request, schema, command },
			() => this.call('preview', 'POST', `${workspace(schema)}/commands/${encodeURIComponent(command)}/preview`, request))
	}

	/** starts a command: the job started (version answers at once: its result is the answer) */
	public async run (schema: string, command: string, request: RunRequest = {}): Promise<Job> {
		const answer = await this.via<any>('run', 'admin_command_run', { ...request, schema, command },
			() => this.call('run', 'POST', `${workspace(schema)}/commands/${encodeURIComponent(command)}`, request))
		return answer?.id ? answer : { id: '', schema, command, status: 'done', credential: '', startedAt: '', result: answer }
	}

	public jobs (schema: string): Promise<Job[]> { return this.via('jobs', 'admin_jobs', { schema }, () => this.call('jobs', 'GET', `${workspace(schema)}/jobs`)) }
	public job (schema: string, id: string): Promise<Job> {
		return this.via('job', 'admin_job', { schema, id }, () => this.call('job', 'GET', `${workspace(schema)}/jobs/${encodeURIComponent(id)}`))
	}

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
			throw new GatewayError({ code: errorCode(job.error?.status), errorName: job.error?.name, status: job.error?.status, message: job.error?.message ?? `${command} failed`, transport: this.transportName, operation: command, details: { job: job.id } })
		}
		return job
	}

	// ─── the code of a schema, and what its databases have ─────────────────────────────────────────────────────────

	public async build (schema: string, request: BuildRequest = {}): Promise<Built> {
		if (!this.mcp) return this.call('build', 'POST', `${workspace(schema)}/build`, request)
		// the tool always gives the text of the files: without content they go as over REST, without it
		const { content, ...asked } = request
		const built = await this.tool<Built>('build', 'admin_build', { ...asked, schema })
		if (!content && Array.isArray(built?.files)) built.files = built.files.map(file => { const rest = { ...file }; delete rest.content; return rest })
		return built
	}

	/** what λORM reads of the databases of a source (none: every source of the stage) in a stage (none: the first) */
	public structure (schema: string, source?: string, stage?: string): Promise<any> {
		const route = source ? `${workspace(schema)}/sources/${encodeURIComponent(source)}/structure` : `${workspace(schema)}/structure`
		return this.via('structure', 'admin_structure', { schema, source, stage }, () => this.call('structure', 'GET', stage ? `${route}?stage=${encodeURIComponent(stage)}` : route))
	}

	// ─── the request ───────────────────────────────────────────────────────────────────────────────────────────────

	/** over MCP the tool with its arguments, over REST the route */
	private via<T> (operation: string, tool: string, args: Record<string, unknown>, rest: () => Promise<T>): Promise<T> {
		return this.mcp ? this.tool<T>(operation, tool, args) : rest()
	}

	private notOnMcp (operation: string): GatewayError {
		return new GatewayError({ code: 'unsupported', message: `${operation} is not available on mcp: the MCP of management has no tool for it`, transport: 'mcp+http', operation })
	}

	private async tool<T> (operation: string, name: string, args: Record<string, unknown>): Promise<T> {
		const result = await this.rpc<ToolResult>(operation, 'tools/call', { name, arguments: JSON.parse(JSON.stringify(args)) })
		try {
			return toolValue('mcp+http', result, true) as T
		} catch (error) {
			throw error instanceof GatewayError ? this.named(error, operation) : error
		}
	}

	/** a GatewayError of a tool with the operation of the client (and a 501 unsupported, as over REST) */
	private named (error: GatewayError, operation: string): GatewayError {
		const info: GatewayErrorInfo = { ...error, message: error.message, operation }
		if (error.status === 501) info.code = 'unsupported'
		return new GatewayError(info)
	}

	/** one JSON-RPC request to the MCP of management (stateless: no initialize needed) */
	private async rpc<T> (operation: string, method: string, params: unknown): Promise<T> {
		const path = '/admin/mcp'
		const transport: TransportName = 'mcp+http'
		const headers: Record<string, string> = { ...this.headers, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
		if (this.session) headers[SESSION_HEADER] = this.session
		let response: Response
		try {
			response = await fetch(this.base + path, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: this.next++, method, params }), signal: AbortSignal.timeout(this.timeoutMs) })
		} catch (error: any) {
			const timeout = error?.name === 'TimeoutError'
			throw new GatewayError({ code: timeout ? 'timeout' : 'transport', message: `POST ${this.base}${path}: ${error?.message ?? error}`, transport, operation })
		}
		const text = await response.text()
		let message: any
		try { message = JSON.parse(rpcBody(text, response.headers.get('content-type') ?? '') ?? '') } catch { /* not JSON-RPC */ }
		if (message?.jsonrpc !== '2.0') {
			// rejected before the MCP server (no session, a credential that is not valid): an error as over REST
			if (!response.ok) throw this.httpError(response, text, operation, transport)
			throw new GatewayError({ code: 'transport', message: `POST ${path} answered something that is not JSON-RPC`, transport, operation })
		}
		if (message.error) {
			const error = message.error as { code: number, message: string }
			if (/^unknown tool/.test(error.message)) {
				const writesOff = WRITES_OFF.test(error.message)
				throw new GatewayError({
					code: writesOff ? 'forbidden' : 'not_found',
					errorName: 'McpError',
					message: writesOff ? `${error.message}: the gateway offers the tools that write only with mcp.adminWrites: true` : error.message,
					transport,
					operation
				})
			}
			throw this.named(rpcError(transport, error), operation)
		}
		return message.result as T
	}

	private httpError (response: Response, text: string, operation: string, transport: TransportName): GatewayError {
		let payload: { error?: string, message?: string, details?: unknown } = {}
		try { payload = JSON.parse(text) } catch { /* a text */ }
		return new GatewayError({
			code: response.status === 501 ? 'unsupported' : errorCode(response.status),
			errorName: payload.error,
			status: response.status,
			message: payload.message || text.trim() || response.statusText,
			details: payload.details,
			transport,
			operation
		})
	}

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
		throw this.httpError(response, text, operation, 'http')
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
