// The administration of a gateway (management), with a fake gateway: no network, no Docker.
import { apiKey, basic, createAdmin, GatewayError, SESSION_HEADER } from '../../src/lib'

const answer = (status: number, body?: unknown) =>
	new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let requests: { url: string, init: RequestInit }[]
const fakeFetch = (...answers: Response[]) => {
	requests = []
	jest.spyOn(global, 'fetch').mockImplementation(async (url: any, init: any) => { requests.push({ url: String(url), init }); return answers.shift()! })
}
afterEach(() => jest.restoreAllMocks())
const header = (i: number, name: string) => (requests[i].init.headers as Record<string, string>)[name]
const body = (i: number) => JSON.parse(String(requests[i].init.body))
const error = async (promise: Promise<unknown>): Promise<GatewayError> => {
	try { await promise } catch (e) { return e as GatewayError }
	throw new Error('it did not fail')
}

describe('admin', () => {
	test('the URL of management: http(s), never with a credential', () => {
		expect(() => createAdmin('ws://gw:9292')).toThrow(GatewayError)
		expect(() => createAdmin('http://u:p@gw:9292')).toThrow('never part of the URL')
		expect(() => createAdmin('http://gw:9292/')).not.toThrow()
	})

	test('a session: the credential only for the login, then its token', async () => {
		fakeFetch(answer(201, { id: 's1', token: 'tok', credential: 'lab', permissions: [], createdAt: '', expiresAt: '', idleTimeoutMs: 1 }), answer(200, { name: 'lab' }), answer(204))
		const admin = createAdmin('http://gw:9292/')
		expect((await admin.login(apiKey('k'))).token).toBe('tok')
		expect(requests[0].url).toBe('http://gw:9292/sessions')
		expect(header(0, 'X-Api-Key')).toBe('k')
		expect(header(0, SESSION_HEADER)).toBeUndefined()
		expect(body(0)).toEqual({ client: { app: 'client-node' } })
		await admin.me()
		expect(header(1, SESSION_HEADER)).toBe('tok')
		await admin.logout()
		expect(requests[2].init.method).toBe('DELETE')
		expect(admin.token).toBeUndefined()
		expect(basic('u', 'p').value).toBe('Basic dTpw')
	})

	test('the routes of a workspace: the root is ~, a route is escaped', async () => {
		fakeFetch(answer(200, { text: 'a: 1', version: 'v1' }), answer(200, { version: 'v2' }))
		const admin = createAdmin('http://gw:9292', { session: 's' })
		await admin.readSchema('')
		expect(requests[0].url).toBe('http://gw:9292/admin/workspaces/~/schema')
		expect(await admin.writeSchema('iot/v1', 'a: 2', 'v1')).toBe('v2')
		expect(requests[1].url).toBe('http://gw:9292/admin/workspaces/iot%2Fv1/schema')
		expect(body(1)).toEqual({ text: 'a: 2', version: 'v1' })
	})

	test('an error: its code, its name and its details (a 412 is a conflict)', async () => {
		fakeFetch(answer(412, { error: 'PreconditionFailedError', message: 'changed', details: { version: 'v3' } }), answer(501, { error: 'NotImplemented', message: 'no' }))
		const admin = createAdmin('http://gw:9292', { session: 's' })
		const e = await error(admin.writeSchema('lab', 'x', 'v1'))
		expect([e.code, e.errorName, e.status, e.details]).toEqual(['conflict', 'PreconditionFailedError', 412, { version: 'v3' }])
		expect((await error(admin.workspaces())).code).toBe('unsupported')
	})

	test('a command from its start to its end: preview, run, the job until it finishes', async () => {
		fakeFetch(
			answer(200, { previewId: 'p1', command: 'push', stage: 'default', expiresAt: '' }),
			answer(202, { id: 'j1', status: 'running' }),
			answer(200, { id: 'j1', status: 'running' }),
			answer(200, { id: 'j1', status: 'done', result: [{ description: 'create table A' }] })
		)
		const admin = createAdmin('http://gw:9292', { session: 's' })
		const job = await admin.command('lab', 'push', { stage: 'default', allowDestructive: true })
		expect(job.result).toEqual([{ description: 'create table A' }])
		expect(requests[0].url).toBe('http://gw:9292/admin/workspaces/lab/commands/push/preview')
		expect(body(0)).toEqual({ stage: 'default' })
		expect(body(1)).toEqual({ previewId: 'p1', allowDestructive: true })
	})

	test('a command that fails: a GatewayError with what the job says', async () => {
		fakeFetch(answer(202, { id: 'j2', status: 'running' }), answer(200, { id: 'j2', status: 'failed', error: { name: 'SchemaError', message: 'no migrations', status: 400 } }))
		const e = await error(createAdmin('http://gw:9292', { session: 's' }).command('lab', 'migrations'))
		expect([e.code, e.errorName, e.message]).toEqual(['invalid', 'SchemaError', 'no migrations'])
	})

	test('version answers at once, and the structure of a source or of the stage', async () => {
		fakeFetch(answer(200, { version: '9.1.1', schema: 'lab' }), answer(200, { mappings: [] }), answer(200, { mappings: [] }))
		const admin = createAdmin('http://gw:9292', { session: 's' })
		expect((await admin.run('lab', 'version')).result).toEqual({ version: '9.1.1', schema: 'lab' })
		await admin.structure('lab', 'main', 'dev')
		expect(requests[1].url).toBe('http://gw:9292/admin/workspaces/lab/sources/main/structure?stage=dev')
		await admin.structure('lab')
		expect(requests[2].url).toBe('http://gw:9292/admin/workspaces/lab/structure')
	})
})

// The same client over the MCP of management: each method the tool of /admin/mcp, its answer what REST answers
const tool = (value: unknown) => answer(200, { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false } })
const toolError = (structured: Record<string, unknown>) =>
	answer(200, { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: `${structured.error}: ${structured.message}` }], structuredContent: structured, isError: true } })
const rpcFailure = (code: number, message: string) => answer(200, { jsonrpc: '2.0', id: 1, error: { code, message } })
const called = (i: number) => { const b = body(i); return [b.method, b.params?.name, b.params?.arguments] }

describe('admin over mcp', () => {
	const mcp = () => createAdmin('http://gw:9292/', { session: 'tok', transport: 'mcp' })

	test('a method is its tool, with the session, and answers what REST answers', async () => {
		fakeFetch(tool({ text: 'a: 1', version: 'v1' }), tool({ version: 'v2' }), tool({ trash: '.trash/iot' }), tool([{ path: 'lab' }]))
		const admin = mcp()
		expect(admin.transport).toBe('mcp')
		expect(await admin.readSchema('')).toEqual({ text: 'a: 1', version: 'v1' })
		expect(requests[0].url).toBe('http://gw:9292/admin/mcp')
		expect(requests[0].init.method).toBe('POST')
		expect(header(0, SESSION_HEADER)).toBe('tok')
		expect(called(0)).toEqual(['tools/call', 'admin_schema_get', { schema: '' }])
		expect(await admin.writeSchema('iot/v1', 'a: 2', 'v1')).toBe('v2')
		expect(called(1)).toEqual(['tools/call', 'admin_schema_put', { schema: 'iot/v1', text: 'a: 2', version: 'v1' }])
		expect(await admin.removeWorkspace('iot', 'iot')).toBe('.trash/iot')
		expect(called(2)).toEqual(['tools/call', 'admin_workspace_remove', { schema: 'iot', confirm: 'iot' }])
		expect(await admin.workspaces()).toEqual([{ path: 'lab' }])
		expect(called(3)).toEqual(['tools/call', 'admin_workspaces', {}])
		expect(requests).toHaveLength(4) // stateless: no initialize
	})

	test('a command: preview, run and its job, each a tool', async () => {
		fakeFetch(
			tool({ previewId: 'p1', command: 'push', stage: 'default', expiresAt: '' }),
			tool({ id: 'j1', status: 'running' }),
			tool({ id: 'j1', status: 'done', result: [{ description: 'create table A' }] })
		)
		const job = await mcp().command('lab', 'push', { stage: 'default', allowDestructive: true })
		expect(job.result).toEqual([{ description: 'create table A' }])
		expect(called(0)).toEqual(['tools/call', 'admin_command_preview', { schema: 'lab', command: 'push', stage: 'default' }])
		expect(called(1)).toEqual(['tools/call', 'admin_command_run', { schema: 'lab', command: 'push', previewId: 'p1', allowDestructive: true }])
		expect(called(2)).toEqual(['tools/call', 'admin_job', { schema: 'lab', id: 'j1' }])
	})

	test('build: the text of the files only when asked, as over REST; structure and patch', async () => {
		const files = [{ path: 'model.ts', bytes: 3, content: 'abc' }]
		fakeFetch(tool({ language: 'node', base: 'src', files }), tool({ language: 'node', base: 'src', files }), tool({ mappings: [] }), tool({ version: 'v3' }))
		const admin = mcp()
		expect((await admin.build('lab', { language: 'node' })).files).toEqual([{ path: 'model.ts', bytes: 3 }])
		expect(called(0)).toEqual(['tools/call', 'admin_build', { schema: 'lab', language: 'node' }])
		expect((await admin.build('lab', { content: true })).files).toEqual(files)
		await admin.structure('lab', 'main', 'dev')
		expect(called(2)).toEqual(['tools/call', 'admin_structure', { schema: 'lab', source: 'main', stage: 'dev' }])
		await admin.patchSchema('lab', { op: 'rename', at: ['domain', 'entities', 'A'], to: 'B' })
		expect(called(3)).toEqual(['tools/call', 'admin_schema_patch', { schema: 'lab', op: 'rename', at: ['domain', 'entities', 'A'], to: 'B' }])
	})

	test('an error of a tool: its code, name, status and details, with the operation', async () => {
		fakeFetch(toolError({ error: 'PreconditionFailedError', status: 412, message: 'changed', details: { version: 'v3' } }), toolError({ error: 'NotFoundError', status: 404, message: 'no schema x' }))
		const admin = mcp()
		const e = await error(admin.writeSchema('lab', 'x', 'v1'))
		expect([e.code, e.errorName, e.status, e.details, e.message, e.operation, e.transport]).toEqual(['conflict', 'PreconditionFailedError', 412, { version: 'v3' }, 'changed', 'writeSchema', 'mcp+http'])
		expect((await error(admin.readSchema('x'))).code).toBe('not_found')
	})

	test('a tool that writes without mcp.adminWrites: forbidden, naming mcp.adminWrites', async () => {
		fakeFetch(
			rpcFailure(-32602, 'unknown tool "admin_schema_put" (the tools that write need mcp.adminWrites)'),
			toolError({ error: 'ForbiddenError', status: 403, message: 'admin_build writes in the workspace only with mcp.adminWrites' }),
			rpcFailure(-32602, 'unknown tool "admin_nothing"')
		)
		const admin = mcp()
		const e = await error(admin.writeSchema('lab', 'x', 'v1'))
		expect([e.code, e.operation]).toEqual(['forbidden', 'writeSchema'])
		expect(e.message).toContain('mcp.adminWrites')
		const b = await error(admin.build('lab', { write: true }))
		expect([b.code, b.status]).toEqual(['forbidden', 403])
		expect(b.message).toContain('mcp.adminWrites')
		expect((await error(admin.callTool('admin_nothing'))).code).toBe('not_found')
	})

	test('rejected before the MCP server: an error as over REST', async () => {
		fakeFetch(answer(401, { error: 'UnauthorizedError', message: 'no session' }))
		const e = await error(mcp().me())
		expect([e.code, e.errorName, e.operation]).toEqual(['unauthorized', 'UnauthorizedError', 'me'])
	})

	test('the sessions stay on REST; request has no tool: unsupported', async () => {
		fakeFetch(answer(201, { id: 's1', token: 'tok2', credential: 'lab', permissions: [], createdAt: '', expiresAt: '', idleTimeoutMs: 1 }), answer(200, []), tool({ name: 'lab' }))
		const admin = createAdmin('http://gw:9292', { transport: 'mcp' })
		await admin.login(apiKey('k'))
		expect(requests[0].url).toBe('http://gw:9292/sessions')
		await admin.sessions()
		expect(requests[1].url).toBe('http://gw:9292/sessions')
		await admin.me()
		expect(header(2, SESSION_HEADER)).toBe('tok2')
		const e = await error(admin.request('GET', '/admin/workbench'))
		expect([e.code, e.operation]).toEqual(['unsupported', 'request'])
		expect(e.message).toBe('request is not available on mcp: the MCP of management has no tool for it')
		expect(requests).toHaveLength(3)
	})

	test('tools() and callTool() on both transports, always on /admin/mcp', async () => {
		const list = [{ name: 'admin_me', description: 'Who am I', inputSchema: { type: 'object', properties: {}, required: [] } }]
		fakeFetch(answer(200, { jsonrpc: '2.0', id: 1, result: { tools: list } }), tool({ errors: [] }))
		const admin = createAdmin('http://gw:9292', { session: 's' })
		expect(admin.transport).toBe('rest')
		expect(await admin.tools()).toEqual(list)
		expect(requests[0].url).toBe('http://gw:9292/admin/mcp')
		expect(body(0).method).toBe('tools/list')
		expect(await admin.callTool('admin_validate', { text: 'a: 1' })).toEqual({ errors: [] })
		expect(called(1)).toEqual(['tools/call', 'admin_validate', { text: 'a: 1' }])
	})

	test('an answer as an event of a stream', async () => {
		const message = { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"name":"lab"}' }], isError: false } }
		fakeFetch(new Response(`event: message\ndata: ${JSON.stringify(message)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } }))
		expect(await mcp().me()).toEqual({ name: 'lab' })
	})
})
