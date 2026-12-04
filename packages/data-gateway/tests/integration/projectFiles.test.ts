// The file of a project of the application (λORM ≥ 6, application.projects[].file): read and written by the
// administration with config.read / config.write (as the lambdaORM.yaml), only the ones the lambdaORM.yaml declares, and the schema reloads
// when one changes (its queries are the ones of the new file): the runtime with its monitor of the workspaces, as the
// image runs. SQLjs in memory: no database needed.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { startSupervisor } from '../../src/lib/infrastructure/build/main'
import { YamlFileConfigSource } from '../../src/lib/infrastructure/output/config/yamlFileConfigSource'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { call, freePort, login } from '../helpers/net'

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const project = (queries: string[]) => `# the queries of the CRM
name: Crm
content:
${queries.map(q => `  - name: ${q}
    type: query
    body: Customers.filter(p => p.name == name)
`).join('')}`

describe('the files of the projects (application.projects[].file)', () => {
	let supervisor: Awaited<ReturnType<typeof startSupervisor>>
	let base: string
	let api: string
	let workspace: string
	const ADMIN: Record<string, string> = {}
	const url = '/admin/workspaces/crm/project-file?file=projects/crm.yaml'

	beforeAll(async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-gateway-projects-'))
		workspace = path.join(root, 'crm')
		fs.mkdirSync(path.join(workspace, 'projects'), { recursive: true })
		fs.writeFileSync(path.join(workspace, 'lambdaORM.yaml'), `domain:
  entities:
    - name: Customers
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: name, type: string, length: 80 }
infrastructure:
  mappings: [ { name: main } ]
  sources: [ { name: main, dialect: SQLjs, mapping: main, connection: ':memory:' } ]
  stages: [ { name: default, sources: [ { name: main } ] } ]
# the application of the CRM
application:
  projects:
    - { name: Crm, file: projects/crm.yaml }
    - name: Inline
      content: []
`)
		fs.writeFileSync(path.join(workspace, 'projects', 'crm.yaml'), project(['byName']))
		fs.writeFileSync(path.join(workspace, 'secret.yaml'), 'name: nope\n')
		const port = await freePort()
		const http = await freePort()
		const file = path.join(root, 'data-gateway.config.yaml')
		fs.writeFileSync(file, `
orm:
  workspacePath: ${root}
  schemas:
    - path: crm
  watch: { enabled: true, intervalMs: 200, debounceMs: 50 }
logger: { level: error }
audit: { enabled: false }
rateLimit: { max: 0 }
runtime:
  checkConnections: false
  heartbeat: { intervalMs: 200, timeoutMs: 3000 }
authorization:
  users:
    admin: { roles: [ crm.default ], keys: [ { name: admin, value: admin-key } ] }
authentication:
  adapter: local
  type: apikey
transports:
  http: { port: ${http}, host: 127.0.0.1 }
  management: { port: ${port}, host: 127.0.0.1 }
`)
		supervisor = await startSupervisor({ source: new YamlFileConfigSource(file, {}), bootLogger: new ConsoleLogger('error') })
		base = `http://127.0.0.1:${port}`
		api = `http://127.0.0.1:${http}`
		for (let i = 0; i < 100 && (await call(api, '/schemas').catch(() => ({ body: [] }))).body?.[0]?.status !== 'ready'; i++) await sleep(100)
		Object.assign(ADMIN, await login(base, { 'X-Api-Key': 'admin-key' }))
	}, 60000)
	afterAll(() => supervisor?.stop())

	test('read: its text and version, with config.read; only a file the lambdaORM.yaml declares', async () => {
		const read = await call(base, url, { headers: ADMIN })
		expect(read.status).toBe(200)
		expect(read.body).toMatchObject({ path: 'projects/crm.yaml', project: 'Crm', text: expect.stringContaining('# the queries of the CRM'), version: expect.any(String) })
		expect((await call(base, '/admin/workspaces/crm/project-file?file=secret.yaml', { headers: ADMIN })).status).toBe(404)
		expect((await call(base, '/admin/workspaces/crm/project-file?file=../crm/lambdaORM.yaml', { headers: ADMIN })).status).toBe(404)
	})

	test('write: with the version read, its name kept; the schema reloads with the queries of the new file', async () => {
		const read = await call(base, url, { headers: ADMIN })
		expect((await call(base, url, { method: 'PUT', body: { text: project(['byName']) }, headers: ADMIN })).status).toBe(428)
		expect((await call(base, url, { method: 'PUT', body: { text: 'name: Other\n', version: read.body.version }, headers: ADMIN })).status).toBe(400)
		const written = await call(base, url, { method: 'PUT', body: { text: project(['byName', 'others']), version: read.body.version }, headers: ADMIN })
		expect(written.status).toBe(200)
		expect(fs.readFileSync(path.join(workspace, 'projects', 'crm.yaml'), 'utf8')).toContain('name: others')
		// the version read is not the one now
		expect((await call(base, url, { method: 'PUT', body: { text: project(['byName']), version: read.body.version }, headers: ADMIN })).status).toBe(412)
		// the monitor sees the file of the project: the schema reloads with its queries
		let names: string[] = []
		for (let i = 0; i < 100 && !names.includes('others'); i++) {
			await sleep(100)
			const listed = await call(api, '/crm/queries', { headers: { 'X-Api-Key': 'admin-key' } })
			names = Array.isArray(listed.body) ? listed.body.map((q: any) => q.name) : []
		}
		// a query without a signature is global: called by its name
		expect(names).toEqual(expect.arrayContaining(['byName', 'others']))
	}, 30000)

	test('a new project: its file and its reference in the lambdaORM.yaml (its comments kept); one twice is a conflict', async () => {
		const created = await call(base, '/admin/workspaces/crm/projects', { body: { name: 'Sales', description: 'the sales' }, headers: ADMIN })
		expect(created.status).toBe(201)
		expect(created.body).toMatchObject({ name: 'Sales', file: 'projects/Sales.yaml' })
		expect(fs.readFileSync(path.join(workspace, 'projects', 'Sales.yaml'), 'utf8')).toMatch(/name: Sales[\s\S]*content: \[\]/)
		const schema = fs.readFileSync(path.join(workspace, 'lambdaORM.yaml'), 'utf8')
		expect(schema).toContain('# the application of the CRM')
		expect(schema).toMatch(/name: Sales[\s\S]*file: projects\/Sales.yaml/)
		expect((await call(base, '/admin/workspaces/crm/projects', { body: { name: 'Sales' }, headers: ADMIN })).status).toBe(409)
		// an application written empty: its projects are its first key
		const schemaFile = path.join(workspace, 'lambdaORM.yaml')
		const kept = fs.readFileSync(schemaFile, 'utf8')
		fs.writeFileSync(schemaFile, kept.replace(/application:[\s\S]*$/, 'application:\n'))
		expect((await call(base, '/admin/workspaces/crm/projects', { body: { name: 'Empty' }, headers: ADMIN })).status).toBe(201)
		expect(fs.readFileSync(schemaFile, 'utf8')).toMatch(/application:\s+projects:\s+- name: Empty/)
		fs.writeFileSync(schemaFile, kept)
		expect((await call(base, '/admin/workspaces/crm/projects', { body: { name: 'not a name' }, headers: ADMIN })).status).toBe(400)
	})

	test('an element: in the file of the project or in a folder of it, its name once in the project; in a project written in the lambdaORM.yaml, there', async () => {
		const add = (body: unknown) => call(base, '/admin/workspaces/crm/project-elements', { body, headers: ADMIN })
		expect((await add({ project: 'Sales', element: { name: 'Orders', type: 'folder', content: [] } })).status).toBe(201)
		expect((await add({ project: 'Sales', folders: ['Orders'], element: { name: 'latest', type: 'query', body: 'Customers.page(1, 10)' } })).status).toBe(201)
		expect((await add({ project: 'Sales', element: { name: 'started', type: 'task', on: 'start', expression: 'console("sales")' } })).status).toBe(201)
		// a function without a test: λORM wouldn't load it
		expect((await add({ project: 'Sales', element: { name: 'distance', type: 'expressionFunction', signature: 'distance(a:number, b:number):number', body: 'b - a', tests: [] } })).status).toBe(400)
		// a global function with the name of one of 3xpr: the schema would not start with it, it is not saved
		const clash = await add({ project: 'Sales', element: { name: 'distance', type: 'expressionFunction', signature: 'distance(a:number, b:number):number', body: 'b - a', tests: [{ name: 'apart', execute: 'distance(1, 3)', expected: 2 }] } })
		expect([clash.status, clash.body.message]).toEqual([422, expect.stringContaining('3xpr has a function with that name')])
		expect((await add({ project: 'Sales', element: { name: 'distance', type: 'expressionFunction', signature: 'geo.distance(a:number, b:number):number', body: 'b - a', tests: [{ name: 'apart', execute: 'geo.distance(1, 3)', expected: 2 }] } })).status).toBe(201)
		const sales: any = (await import('yaml')).parse(fs.readFileSync(path.join(workspace, 'projects', 'Sales.yaml'), 'utf8'))
		expect(sales.content.map((e: any) => [e.name, e.type])).toEqual([['Orders', 'folder'], ['started', 'task'], ['distance', 'expressionFunction']])
		expect(sales.content[0].content).toEqual([{ name: 'latest', type: 'query', body: 'Customers.page(1, 10)' }])
		// a name is once in the project, folders included; what its type needs; a folder that is not there
		expect((await add({ project: 'Sales', element: { name: 'latest', type: 'query', body: 'Customers' } })).status).toBe(409)
		expect((await add({ project: 'Sales', element: { name: 'empty', type: 'query' } })).status).toBe(400)
		expect((await add({ project: 'Sales', folders: ['Nope'], element: { name: 'x', type: 'query', body: 'Customers' } })).status).toBe(404)
		expect((await add({ project: 'Nope', element: { name: 'x', type: 'query', body: 'Customers' } })).status).toBe(404)
		// changed: with the one read; another read before is a conflict; its type stays
		const put = (body: unknown) => call(base, '/admin/workspaces/crm/project-elements', { method: 'PUT', body, headers: ADMIN })
		const latest = { name: 'latest', type: 'query', body: 'Customers.page(1, 10)' }
		expect((await put({ project: 'Sales', folders: ['Orders'], element: { ...latest, body: 'Customers.page(1, 20)', description: 'the latest' }, expected: latest })).status).toBe(200)
		expect((await (await import('yaml')).parse(fs.readFileSync(path.join(workspace, 'projects', 'Sales.yaml'), 'utf8'))).content[0].content[0]).toEqual({ name: 'latest', type: 'query', body: 'Customers.page(1, 20)', description: 'the latest' })
		expect((await put({ project: 'Sales', folders: ['Orders'], element: latest, expected: latest })).status).toBe(412)
		expect((await put({ project: 'Sales', folders: ['Orders'], element: { name: 'latest', type: 'task', on: 'start', expression: 'x' } })).status).toBe(400)
		expect((await put({ project: 'Sales', element: { name: 'nope', type: 'query', body: 'Customers' } })).status).toBe(404)
		// a project written in the lambdaORM.yaml: its element goes there
		expect((await add({ project: 'Inline', element: { name: 'all', type: 'query', body: 'Customers' } })).status).toBe(201)
		expect(fs.readFileSync(path.join(workspace, 'lambdaORM.yaml'), 'utf8')).toMatch(/name: Inline[\s\S]*name: all[\s\S]*body: Customers/)
		// the schema reloads with them
		let names: string[] = []
		for (let i = 0; i < 100 && !(names.includes('latest') && names.includes('all')); i++) {
			await sleep(100)
			const listed = await call(api, '/crm/queries', { headers: { 'X-Api-Key': 'admin-key' } })
			names = Array.isArray(listed.body) ? listed.body.map((q: any) => q.name) : []
		}
		expect(names).toEqual(expect.arrayContaining(['latest', 'all']))
		// the tests of a function, run from the administration (application.write): by its name (or its namespace, or its project), its results by dialect
		const tested = await call(base, '/admin/workspaces/crm/function-tests', { body: { functions: ['geo.distance'] }, headers: ADMIN })
		expect(tested.status).toBe(200)
		expect(tested.body).toEqual([expect.objectContaining({ function: 'geo.distance', passed: true, tests: [expect.objectContaining({ name: 'apart', passed: true, result: 2 })] })])
		expect((await call(base, '/admin/workspaces/crm/function-tests', { body: { functions: ['Nope'] }, headers: ADMIN })).status).toBe(400)
	}, 30000)

	test('a function is saved only if its tests pass: one that fails is not added (its file as it was); one that passes, with its results', async () => {
		const file = path.join(workspace, 'projects', 'Sales.yaml')
		const kept = fs.readFileSync(file, 'utf8')
		const add = (body: unknown) => call(base, '/admin/workspaces/crm/project-elements', { body, headers: ADMIN })
		const twice = { name: 'twice', type: 'expressionFunction', signature: 'Sales.twice(a:number):number', body: 'a * 2' }
		const failed = await add({ project: 'Sales', element: { ...twice, tests: [{ name: 'four', execute: 'twice(2)', expected: 4 }] } })
		expect(failed.status).toBe(422)
		expect(failed.body).toMatchObject({ error: 'FunctionTestsError', message: expect.stringContaining('Sales.twice was not saved'), details: { tests: [expect.objectContaining({ function: 'Sales.twice', passed: false })] } })
		expect(fs.readFileSync(file, 'utf8')).toBe(kept)
		const saved = await add({ project: 'Sales', element: { ...twice, tests: [{ name: 'four', execute: 'Sales.twice(2)', expected: 4 }] } })
		expect(saved.status).toBe(201)
		expect(saved.body).toMatchObject({ project: 'Sales', file: 'projects/Sales.yaml', tests: [expect.objectContaining({ function: 'Sales.twice', passed: true })] })
		expect(fs.readFileSync(file, 'utf8')).toContain('name: twice')
		// changed so that it fails: it stays as it was
		const put = (body: unknown) => call(base, '/admin/workspaces/crm/project-elements', { method: 'PUT', body, headers: ADMIN })
		const current = { ...twice, tests: [{ name: 'four', execute: 'Sales.twice(2)', expected: 4 }] }
		const broken = await put({ project: 'Sales', element: { ...current, body: 'a * 3' }, expected: current })
		expect(broken.status).toBe(422)
		expect(fs.readFileSync(file, 'utf8')).toContain('body: a * 2')
		// a script too (λORM ≥ 7): its tests run in a transaction that rolls back
		const script = { name: 'double', type: 'script', signature: 'Sales.double(a:number):number', body: 'return a * 2' }
		const wrong = await add({ project: 'Sales', element: { ...script, tests: [{ name: 'five', data: { a: 2 }, expected: 5 }] } })
		expect(wrong.status).toBe(422)
		expect(wrong.body).toMatchObject({ error: 'FunctionTestsError', details: { tests: [expect.objectContaining({ function: 'Sales.double', dialect: 'script', passed: false })] } })
		expect(fs.readFileSync(file, 'utf8')).not.toContain('name: double')
		const right = await add({ project: 'Sales', element: { ...script, tests: [{ name: 'four', data: { a: 2 }, expected: 4 }] } })
		expect(right.status).toBe(201)
		expect(right.body.tests).toEqual([expect.objectContaining({ function: 'Sales.double', dialect: 'script', passed: true })])
	}, 60000)

	test('an element renamed (its signature and the calls of its tests too) or removed; a name taken, one changed since it was read', async () => {
		const file = path.join(workspace, 'projects', 'Sales.yaml')
		const url = '/admin/workspaces/crm/project-elements'
		const read = (await import('yaml')).parse(fs.readFileSync(file, 'utf8'))
		const twice = read.content.find((e: any) => e.name === 'twice')
		expect((await call(base, `${url}/rename`, { body: { project: 'Sales', name: 'twice', to: 'double' }, headers: ADMIN })).status).toBe(409)
		expect((await call(base, `${url}/rename`, { body: { project: 'Sales', name: 'twice', to: 'twofold', expected: { ...twice, body: 'a * 5' } }, headers: ADMIN })).status).toBe(412)
		const renamed = await call(base, `${url}/rename`, { body: { project: 'Sales', name: 'twice', to: 'twofold', expected: twice }, headers: ADMIN })
		expect(renamed.status).toBe(200)
		// its tests run by its new name
		expect(renamed.body).toMatchObject({ project: 'Sales', element: 'twofold', called: 'Sales.twofold', tests: [expect.objectContaining({ function: 'Sales.twofold', passed: true })] })
		const text = fs.readFileSync(file, 'utf8')
		expect(text).toContain('Sales.twofold(a:number):number')
		expect(text).toContain('Sales.twofold(2)')
		expect(text).not.toContain('name: twice')
		const removed = await call(base, url, { method: 'DELETE', body: { project: 'Sales', name: 'twofold' }, headers: ADMIN })
		expect(removed.status).toBe(200)
		expect(fs.readFileSync(file, 'utf8')).not.toContain('twofold')
		expect((await call(base, url, { method: 'DELETE', body: { project: 'Sales', name: 'twofold' }, headers: ADMIN })).status).toBe(404)
		// a change the schema doesn't start with is put back: a global function renamed to a function of 3xpr
		expect((await call(base, url, { body: { project: 'Sales', element: { name: 'gap', type: 'expressionFunction', signature: 'gap(a:number, b:number):number', body: 'b - a', tests: [{ name: 'two', execute: 'gap(1, 3)', expected: 2 }] } }, headers: ADMIN })).status).toBe(201)
		const kept = fs.readFileSync(file, 'utf8')
		const clash = await call(base, `${url}/rename`, { body: { project: 'Sales', name: 'gap', to: 'concat' }, headers: ADMIN })
		expect([clash.status, clash.body.message]).toEqual([422, expect.stringContaining('gap (to concat) was not renamed: the schema did not start with it')])
		expect(fs.readFileSync(file, 'utf8')).toBe(kept)
	}, 60000)
})
