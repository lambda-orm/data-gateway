// The commands of one source of a stage (docs/SOURCE.md §7, λORM's QueryOptions.sources/entities): push, drop, fetch
// and pull only on it (or on some of its entities), and the structure of its database, on a real PostgreSQL with two
// sources in two databases. Needs DATA_GATEWAY_TEST_POSTGRES (see commands.test.ts); skipped without it.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Client } from 'pg'
import { startGateway } from '../../src/lib/infrastructure/build/main'
import { RunningGateway } from '../../src/lib/infrastructure/build/dataGatewayBuilder'
import { YamlFileConfigSource } from '../../src/lib/infrastructure/output/config/yamlFileConfigSource'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { call, freePort, login } from '../helpers/net'

const POSTGRES = process.env.DATA_GATEWAY_TEST_POSTGRES
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

;(POSTGRES ? describe : describe.skip)('the commands of one source (PostgreSQL, docs/SOURCE.md)', () => {
	let gateway: RunningGateway
	let base: string
	let workspace: string
	const ADMIN: Record<string, string> = {}
	const commands = '/admin/workspaces/parts/commands'
	const main = { ...JSON.parse(POSTGRES ?? '{}'), database: 'parts_main' }
	const catalog = { ...JSON.parse(POSTGRES ?? '{}'), database: 'parts_catalog' }

	/** the tables of a database */
	const tables = async (connection: object): Promise<string[]> => {
		const db = new Client(connection)
		await db.connect()
		try {
			return (await db.query('SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1')).rows.map(r => r.table_name)
		} finally { await db.end() }
	}

	const sql = async (connection: object, sentence: string) => {
		const db = new Client(connection)
		await db.connect()
		try { await db.query(sentence) } finally { await db.end() }
	}

	const finished = async (id: string) => {
		for (let i = 0; i < 200; i++) {
			const job = (await call(base, `/admin/workspaces/parts/jobs/${id}`, { headers: ADMIN })).body
			if (job.status !== 'running') return job
			await sleep(50)
		}
		throw new Error(`job ${id} did not end`)
	}

	/** a command with its preview: the preview, then the job of what it showed */
	const run = async (command: string, body: Record<string, unknown>) => {
		const preview = await call(base, `${commands}/${command}/preview`, { body, headers: ADMIN })
		expect(preview.status).toBe(200)
		const job = await finished((await call(base, `${commands}/${command}`, { body: { previewId: preview.body.previewId }, headers: ADMIN })).body.id)
		return { preview: preview.body, job }
	}

	beforeAll(async () => {
		const server = new Client(JSON.parse(POSTGRES!))
		await server.connect()
		try {
			for (const name of ['parts_main', 'parts_catalog']) {
				await server.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
				await server.query(`CREATE DATABASE ${name}`)
			}
		} finally { await server.end() }
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-gateway-source-'))
		workspace = path.join(root, 'parts')
		fs.mkdirSync(workspace)
		fs.writeFileSync(path.join(workspace, 'lambdaORM.yaml'), `# the parts
domain:
  entities:
    - name: Customers
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true, autoIncrement: true }
        - { name: name, type: string, length: 80, required: true }
    - name: Orders
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true, autoIncrement: true }
        - { name: customerId, type: integer }
      relations:
        - { name: customer, from: customerId, entity: Customers, to: id }
    - name: Products
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: title, type: string, length: 120 }
infrastructure:
  mappings:
    - name: main
      entities:
        - { name: Orders, mapping: orders, properties: [ { name: customerId, mapping: customer_id } ] }
    - name: catalog
  sources:
    - { name: main, dialect: PostgreSQL, mapping: main, connection: '${JSON.stringify(main)}' }
    - { name: catalog, dialect: PostgreSQL, mapping: catalog, connection: '${JSON.stringify(catalog)}' }
    # in no stage
    - { name: archive, dialect: PostgreSQL, mapping: main, connection: '${JSON.stringify(main)}' }
  stages:
    - name: default
      sources:
        - { name: catalog, condition: entity == "Products" }
        - name: main
`)
		const port = await freePort()
		const file = path.join(root, 'data-gateway.config.yaml')
		fs.writeFileSync(file, `
orm:
  workspacePath: ${root}
  schemas:
    - path: parts
logger: { level: error }
audit: { enabled: false }
rateLimit: { max: 0 }
authorization:
  users:
    admin: { roles: [ parts.default ], keys: [ { name: admin, value: admin-key } ] }
authentication:
  adapter: local
  type: apikey
transports:
  management: { port: ${port}, host: 127.0.0.1 }
`)
		gateway = await startGateway({ source: new YamlFileConfigSource(file, {}), bootLogger: new ConsoleLogger('error') })
		base = `http://127.0.0.1:${port}`
		Object.assign(ADMIN, await login(base, { 'X-Api-Key': 'admin-key' }))
	}, 60000)
	afterAll(() => gateway?.stop())

	test('push of one source: its sentences only, its tables only', async () => {
		const { preview, job } = await run('push', { source: 'catalog' })
		expect(preview).toMatchObject({ source: 'catalog', sentences: [{ source: 'catalog', entities: ['Products'] }] })
		expect(preview.sentences).toHaveLength(1)
		expect(job).toMatchObject({ status: 'done', source: 'catalog' })
		expect(await tables(catalog)).toContain('products')
		expect(await tables(main)).toEqual([])
	})

	test('push of some entities of a source', async () => {
		const { preview, job } = await run('push', { source: 'main', entities: ['Customers'] })
		expect(preview.sentences.flatMap((s: any) => s.entities)).toEqual(expect.arrayContaining(['Customers']))
		expect(preview.sentences.flatMap((s: any) => s.entities)).not.toContain('Orders')
		expect(job.status).toBe('done')
		expect(await tables(main)).toContain('customers')
		expect(await tables(main)).not.toContain('orders')
	})

	test('fetch of one source: what differs there, the other source not read', async () => {
		await sql(main, 'CREATE TABLE legacy_notes (code CHAR(3) PRIMARY KEY, body TEXT)')
		const job = await finished((await call(base, `${commands}/fetch`, { body: { source: 'main' }, headers: ADMIN })).body.id)
		expect(job).toMatchObject({ status: 'done', source: 'main' })
		const entities = (await call(base, `/admin/workspaces/parts/jobs/${job.id}`, { headers: ADMIN })).body.result.flatMap((m: any) => m.entities)
		const differences = Object.fromEntries(entities.map((e: any) => [e.name, e.differences]))
		expect(differences).toMatchObject({ Orders: ['missing in the database'], LegacyNotes: ['missing in the model'] })
		expect(differences.Products).toBeUndefined()
		// each difference also as data (λORM's diff): the diagram marks by property with it
		const notes = entities.find((e: any) => e.name === 'LegacyNotes')
		expect(notes.diff).toEqual([expect.objectContaining({ kind: 'entity', state: 'missing in the model' })])
	})

	test('the structure of the database of a source: its tables with their native types', async () => {
		const structure = await call(base, '/admin/workspaces/parts/sources/main/structure', { headers: ADMIN })
		expect(structure.body).toMatchObject({ source: 'main', dialect: 'PostgreSQL', mapping: 'main', dbSchema: 'public', stage: 'default', readAt: expect.any(String) })
		const notes = structure.body.entities.find((e: any) => e.mapping === 'legacy_notes')
		expect(notes).toMatchObject({ primaryKey: ['code'], properties: [{ mapping: 'code', dbType: 'bpchar', length: 3 }, { mapping: 'body', dbType: 'text' }] })
		expect(structure.body.entities.map((e: any) => e.mapping)).not.toContain('Products')
		expect((await call(base, '/admin/workspaces/parts/sources/archive/structure', { headers: ADMIN })).status).toBe(400)
		expect((await call(base, '/admin/workspaces/parts/sources/catalog/structure?stage=nope', { headers: ADMIN })).status).toBe(400)
	})

	test('pull of one source: the tables of its database into the schema, the other source not read', async () => {
		await sql(catalog, 'CREATE TABLE brands (id INTEGER PRIMARY KEY)')
		const { preview, job } = await run('pull', { source: 'main' })
		expect(JSON.stringify(preview.diff.hunks)).toMatch(/LegacyNotes/)
		expect(JSON.stringify(preview.diff.hunks)).not.toMatch(/Brands|brands/)
		expect(job.status).toBe('done')
		const yaml = fs.readFileSync(path.join(workspace, 'lambdaORM.yaml'), 'utf8')
		expect(yaml).toMatch(/^# the parts/)
		expect(yaml).toContain('LegacyNotes')
	})

	test('pull of some columns, with given names and a table prefix (the properties step, docs/SOURCE.md §6.2)', async () => {
		await sql(main, 'ALTER TABLE customers ADD COLUMN tax_id VARCHAR(20), ADD COLUMN phone VARCHAR(20); CREATE TABLE cmn_regions (id INTEGER PRIMARY KEY, label VARCHAR(40))')
		const preview = await call(base, `${commands}/pull/preview`, {
			body: { source: 'main', entities: ['customers', 'cmn_regions'], columns: { customers: ['tax_id'] }, names: { 'customers.tax_id': 'vat' }, tablePrefix: 'cmn_' },
			headers: ADMIN
		})
		expect(preview.status).toBe(200)
		expect(preview.body).not.toHaveProperty('columns')
		const added = preview.body.diff.hunks.flatMap((h: any) => h.lines).filter((l: any) => l.op === '+').map((l: any) => l.text).join('\n')
		expect(added).toMatch(/name: vat/)
		expect(added).toMatch(/name: Regions/)
		expect(added).not.toMatch(/phone/)
		// only pull takes them
		expect((await call(base, `${commands}/push/preview`, { body: { source: 'main', columns: { customers: ['tax_id'] } }, headers: ADMIN })).status).toBe(400)
		expect((await call(base, `${commands}/pull/preview`, { body: { source: 'main', columns: { customers: 'tax_id' } }, headers: ADMIN })).status).toBe(400)
	})

	test('drop of one source: its tables only', async () => {
		const { preview, job } = await run('drop', { source: 'catalog' })
		expect(JSON.stringify(preview.sentences)).toMatch(/Products/)
		expect(JSON.stringify(preview.sentences)).not.toMatch(/Customers/)
		expect(job.status).toBe('done')
		expect(await tables(catalog)).not.toContain('products')
		expect(await tables(main)).toContain('customers')
	})

	test('a source of another stage, or entities to a command that runs on the whole stage: 400', async () => {
		expect((await call(base, `${commands}/push/preview`, { body: { source: 'archive' }, headers: ADMIN })).status).toBe(400)
		expect((await call(base, `${commands}/import/preview`, { body: { source: 'main', data: { entities: [] } }, headers: ADMIN })).status).toBe(400)
	})
})
