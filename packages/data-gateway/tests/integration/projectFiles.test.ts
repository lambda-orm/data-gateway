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
application:
  projects:
    - { name: Crm, file: projects/crm.yaml }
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
		for (let i = 0; i < 100 && !names.includes('Crm.others'); i++) {
			await sleep(100)
			const listed = await call(api, '/crm/queries', { headers: { 'X-Api-Key': 'admin-key' } })
			names = Array.isArray(listed.body) ? listed.body.map((q: any) => q.name) : []
		}
		expect(names).toEqual(expect.arrayContaining(['Crm.byName', 'Crm.others']))
	}, 30000)
})
