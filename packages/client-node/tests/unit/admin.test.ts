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
