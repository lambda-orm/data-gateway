// The authorization (docs/DATA_GATEWAY_AUTHORIZATION.md) in a real gateway: λORM on SQLite with a view, two stages and an
// entity with its children; users with views and roles of the schema (and of the administration), keys and passwords;
// over REST each query checked entity by entity in the stage of the request, a schema without a view refused, a pattern of
// entities; /whoami and /admin/me say what each one may; users, roles and permissions changed from the administration
// apply at once.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Orm } from '@lambdaorm/lib'
import { startGateway } from '../../src/lib/infrastructure/build/main'
import { YamlFileConfigSource } from '../../src/lib/infrastructure/output/config/yamlFileConfigSource'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { RunningGateway } from '../../src/lib/infrastructure/build/dataGatewayBuilder'
import { call, freePort, login } from '../helpers/net'

let gateway: RunningGateway
let base: string
let admin: string
let dir: string
const key = (k: string) => ({ 'X-Api-Key': k })

beforeAll(async () => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-authorization-'))
	const workspace = path.join(dir, 'shop')
	fs.mkdirSync(workspace)
	fs.writeFileSync(path.join(workspace, 'lambdaORM.yaml'), `domain:
  entities:
    - name: Customers
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: name, type: string, length: 80, required: true }
        - { name: phone, type: string, length: 40 }
    - name: Orders
      primaryKey: [id]
      properties:
        - { name: id, type: integer, required: true }
        - { name: customerId, type: integer, required: true }
      relations:
        - { name: customer, from: customerId, entity: Customers, to: id, target: orders }
    - name: Orders.details
      primaryKey: [orderId, productId]
      properties:
        - { name: orderId, type: integer, required: true }
        - { name: productId, type: integer, required: true }
        - { name: quantity, type: integer }
      relations:
        - { name: order, from: orderId, entity: Orders, to: id, target: details }
infrastructure:
  views:
    - name: default
    - name: support
      entities:
        - name: Customers
          properties:
            - { name: phone, exclude: true }
  mappings:
    - name: default
  sources:
    - { name: main, dialect: SQLjs, mapping: default, connection: '${path.join(dir, 'shop.sqlite')}' }
  stages:
    - name: default
      sources: [{ name: main }]
    - name: reporting
      sources: [{ name: main }]
`)
	const port = await freePort()
	const management = await freePort()
	const file = path.join(dir, 'data-gateway.config.yaml')
	fs.writeFileSync(file, `
orm:
  workspacePath: ${dir}
  schemas:
    - path: shop
      authorization:
        permissions:
          ventas:
            Orders: { read: true, write: true, relations: true }
            Customers: { read: true }
          lectura: { '*': { read: true } }
          clientes: { 'cust*': { read: true } }
        roles:
          seller: { stages: [ default ], permissions: [ ventas ] }
          reporter: { stages: [ reporting ], permissions: [ lectura ], maxRows: 5 }
          customers: { stages: [ default ], permissions: [ clientes ] }
logger: { level: error }
rateLimit: { max: 0 }
authorization:
  roles:
    admin: { actions: [ roles, observability, persist ] }
  users:
    carla: { views: [ shop.support ], roles: [ shop.seller ], keys: [ { name: carla, value: carla-key } ] }
    ana: { views: [ shop.default ], roles: [ shop.reporter ], password: ana-pass, keys: [ { name: ana, value: ana-key } ] }
    eve: { views: [ shop.default ], roles: [ shop.customers ], keys: [ { name: eve, value: eve-key } ] }
    nobody: { views: [ sales.default ], roles: [ shop.seller ], keys: [ { name: nobody, value: nobody-key } ] }
    boss: { views: [ shop.default ], roles: [ admin, shop.owner ], context: { tenant: acme }, keys: [ { name: boss, value: boss-key } ] }
authentication:
  methods:
    - { adapter: local, type: apikey }
    - { adapter: local, type: basic }
transports:
  http: { port: ${port}, host: 127.0.0.1 }
  management: { port: ${management}, host: 127.0.0.1 }
`)
	// the tables and some rows, before the gateway opens the file (sql.js reads it when it starts)
	const orm = new Orm()
	await orm.init(path.join(workspace, 'lambdaORM.yaml'))
	await orm.stage.push({ stage: 'default' }).execute()
	await orm.execute('Customers.insert()', { id: 1, name: 'Alfreds', phone: '030-007' }, { stage: 'default' })
	await orm.end()
	gateway = await startGateway({ source: new YamlFileConfigSource(file, {}), bootLogger: new ConsoleLogger('error') })
	base = `http://127.0.0.1:${port}/shop`
	admin = `http://127.0.0.1:${management}`
}, 60000)
afterAll(async () => {
	await gateway?.stop()
	fs.rmSync(dir, { recursive: true, force: true })
})

const execute = (k: string, query: string, options?: object, data?: object) => call(base, '/execute', { body: { query, ...(data ? { data } : {}), ...(options ? { options } : {}) }, headers: key(k) })

test('a query, entity by entity: the entity of each sentence and its includes; relations gives the children', async () => {
	// write Orders and its children (relations: Orders.details)
	const order = await execute('carla-key', 'Orders.insert().include(p => p.details)', {}, { id: 1, customerId: 1, details: [{ productId: 7, quantity: 2 }] })
	expect(order.status).toBe(200)
	expect((await execute('carla-key', 'Orders.filter(p => p.id == 1).include(p => [p.details, p.customer])')).body).toMatchObject([{ id: 1, details: [{ productId: 7 }], customer: { name: 'Alfreds' } }])
	// Customers only to read: 403 with all that is missing, nothing written
	expect(await execute('carla-key', 'Customers.update(p => ({ name: n })).filter(p => p.id == 1)', {}, { n: 'x' })).toMatchObject({ status: 403, body: { message: '"carla" may not write Customers (stage default)' } })
	// an entity only navigated is not checked (the accepted gap): it needs no read of Customers here
	expect((await execute('carla-key', 'Orders.filter(p => p.customer.name == "Alfreds").map(p => p.id)')).status).toBe(200)
	// its view: support, without the phone
	expect((await execute('carla-key', 'Customers.map(p => p.name)')).body).toEqual([{ name: 'Alfreds' }])
	expect((await execute('carla-key', 'Customers.map(p => p.phone)')).status).toBeGreaterThanOrEqual(400)
	// the client never chooses the view
	expect((await execute('carla-key', 'Customers.map(p => p.phone)', { view: 'default' })).status).toBeGreaterThanOrEqual(400)
})

test('the stage: only among those of its roles; in each, the permissions of the roles of that stage', async () => {
	// reporter: only reporting, its default; to read, at most 5 rows
	expect((await execute('ana-key', 'Customers.map(p => p.name)')).body).toEqual([{ name: 'Alfreds' }])
	expect((await execute('ana-key', 'Customers.update(p => ({ name: n })).filter(p => p.id == 1)', {}, { n: 'x' })).status).toBe(403)
	expect((await execute('ana-key', 'Customers.map(p => p.name)', { stage: 'default' })).status).toBe(403)
	expect((await execute('carla-key', 'Orders.map(p => p.id)', { stage: 'reporting' })).status).toBe(403)
	const whoami = await call(base, '/whoami', { headers: key('ana-key') })
	expect(whoami.body).toMatchObject({ name: 'ana', view: 'default', stage: 'reporting', stages: ['reporting'], roles: ['shop.reporter'], permissions: ['read'], access: { '*': { read: true, write: false } }, maxRows: 5 })
})

test('without a view of the schema, nothing there; a pattern of entities; the owner, everything', async () => {
	expect(await execute('nobody-key', 'Orders.map(p => p.id)')).toMatchObject({ status: 403, body: { message: '"nobody" has no view of the schema "shop"' } })
	// cust*: Customers to read, nothing else
	expect((await execute('eve-key', 'Customers.map(p => p.name)')).status).toBe(200)
	expect((await execute('eve-key', 'Orders.map(p => p.id)')).status).toBe(403)
	// what describes the schema: only what it may read or write
	expect((await call(base, '/entities', { headers: key('eve-key') })).body.map((e: any) => e.name)).toEqual(['Customers'])
	expect((await call(base, '/entities', { headers: key('carla-key') })).body.map((e: any) => e.name).sort()).toEqual(['Customers', 'Orders', 'Orders.details'])
	expect((await execute('boss-key', 'Customers.update(p => ({ phone: n })).filter(p => p.id == 1)', { stage: 'reporting' }, { n: '030-008' })).status).toBe(200)
	// a password of a user of the YAML
	const basic = { Authorization: 'Basic ' + Buffer.from('ana:ana-pass').toString('base64') }
	expect((await call(base, '/whoami', { headers: basic })).body).toMatchObject({ name: 'ana' })
})

test('the administration: users, roles and permissions; a change applies at once; a key shown once; never a secret', async () => {
	expect((await call(admin, '/admin/users', { headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const session = await login(admin, key('boss-key'))
	const users = await call(admin, '/admin/users', { headers: session })
	expect(users.body).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'ana', source: 'yaml', config: { views: ['shop.default'], roles: ['shop.reporter'], password: true, keys: ['ana'] } })]))
	expect(JSON.stringify(users.body)).not.toMatch(/-key|ana-pass/)
	// a permission and a role of the schema, and a new user with them
	expect((await call(admin, '/admin/schemas/shop/permissions/pedidos', { method: 'PUT', body: { config: { Orders: { read: true } } }, headers: session })).status).toBe(200)
	expect((await call(admin, '/admin/schemas/shop/roles/auditor', { method: 'PUT', body: { config: { stages: ['default'], permissions: ['pedidos'] }, reason: 'the audit' }, headers: session })).status).toBe(200)
	expect((await call(admin, '/admin/users/dora', { method: 'PUT', body: { config: { views: ['shop.default'], roles: ['shop.auditor'] } }, headers: session })).status).toBe(200)
	const created = await call(admin, '/admin/users/dora/keys', { method: 'POST', body: { name: 'ci' }, headers: session })
	expect(created.body).toMatchObject({ name: 'ci', value: expect.stringMatching(/^dgk_/) })
	expect((await execute(created.body.value, 'Orders.map(p => p.id)')).body).toEqual([{ id: 1 }])
	expect((await execute(created.body.value, 'Customers.map(p => p.id)')).status).toBe(403)
	// the roles of a schema: its owner first
	expect((await call(admin, '/admin/schemas/shop/roles', { headers: session })).body.map((r: any) => r.role)).toEqual(['owner', 'auditor', 'customers', 'reporter', 'seller'])
	// a role of the YAML removed stays removed; back to the YAML
	expect((await call(admin, '/admin/schemas/shop/roles/customers', { method: 'DELETE', headers: session })).status).toBe(200)
	expect((await execute('eve-key', 'Customers.map(p => p.name)')).status).toBe(403)
	expect((await call(admin, '/admin/schemas/shop/roles/customers/revert', { method: 'POST', body: {}, headers: session })).status).toBe(200)
	expect((await execute('eve-key', 'Customers.map(p => p.name)')).status).toBe(200)
	// nobody gives itself what it doesn't have: boss has no sessionAdmin
	expect((await call(admin, '/admin/roles/admin', { method: 'PUT', body: { config: { actions: ['roles', 'observability', 'persist', 'sessionAdmin'] } }, headers: session })).status).toBe(403)
	const changes = await call(admin, '/admin/changes', { headers: session })
	expect(changes.body.map((c: any) => c.key)).toEqual(expect.arrayContaining(['user:dora', 'role:shop.auditor', 'permission:shop.pedidos']))
	expect(JSON.stringify(changes.body)).not.toMatch(/dgk_|scrypt/)
	// kept in the SQLite of the volume, next to the sessions
	expect(fs.existsSync(path.join(dir, '.data-gateway', 'state.sqlite'))).toBe(true)
})

test('me: any credential, about itself: its view and its roles by schema, those of the administration', async () => {
	const me = await call(admin, '/admin/me', { headers: await login(admin, key('carla-key')) })
	expect(me.body).toEqual({
		name: 'carla', via: 'apikey', permissions: [], roles: [],
		schemas: [{ path: 'shop', view: 'support', roles: [{ name: 'seller', stages: ['default'], actions: [], permissions: { ventas: { Orders: { read: true, write: true, relations: true }, Customers: { read: true, write: false } } } }] }]
	})
	expect((await call(admin, '/admin/me', { headers: await login(admin, key('boss-key')) })).body).toMatchObject({ permissions: ['roles', 'observability', 'persist'], roles: [{ name: 'admin', actions: ['roles', 'observability', 'persist'] }], context: { tenant: 'acme' } })
})

test('scopes and access: the views, stages and entities of each schema; the methods, never a secret', async () => {
	expect((await call(admin, '/admin/scopes', { headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const session = await login(admin, key('boss-key'))
	expect((await call(admin, '/admin/scopes', { headers: session })).body).toEqual([{ path: 'shop', views: ['default', 'support'], stages: ['default', 'reporting'], entities: ['Customers', 'Orders', 'Orders.details'] }])
	const access = await call(admin, '/admin/access', { headers: session })
	expect(access.body.authentications[0]).toMatchObject({ where: { level: 'global' }, adapter: 'methods', methods: [{ adapter: 'local', type: 'apikey' }, { adapter: 'local', type: 'basic' }] })
	expect(access.body.gatewayActions).toEqual(['roles', 'observability', 'persist', 'schemaAdmin', 'sessionAdmin'])
})

test('the observability: over the YAML, kept in the state, with the permission observability; back to the YAML', async () => {
	expect((await call(admin, '/admin/observability', { headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const session = await login(admin, key('boss-key'))
	expect((await call(admin, '/admin/observability', { headers: session })).body).toEqual({ prometheus: true })
	expect((await call(admin, '/admin/observability', { method: 'PUT', body: { config: { exporter: { endpoint: 'http://x', headers: 'Authorization=t' } } }, headers: session })).status).toBe(400)
	const saved = await call(admin, '/admin/observability', { method: 'PUT', body: { config: { metrics: { enabled: true }, explore: { grafana: 'https://grafana.example.com', loki: 'logs' } }, reason: 'to Grafana' }, headers: session })
	expect(saved.status).toBe(200)
	expect(saved.body).toMatchObject({ override: { metrics: { enabled: true } }, effective: { explore: { loki: 'logs' } }, updatedBy: 'boss' })
	// kept: a gateway that starts again applies it
	expect((await call(admin, '/admin/observability', { headers: session })).body.override).toEqual({ metrics: { enabled: true }, explore: { grafana: 'https://grafana.example.com', loki: 'logs' } })
	expect((await call(admin, '/admin/observability', { method: 'DELETE', headers: session })).body).toEqual({ prometheus: true })
	expect((await call(admin, '/admin/observability', { method: 'DELETE', headers: session })).status).toBe(404)
	// the changes of the authorization are only theirs
	expect((await call(admin, '/admin/changes', { headers: session })).body.every((c: any) => c.area === 'roles')).toBe(true)
})

test('state: where the gateway keeps it and its schema, with the permission roles', async () => {
	expect((await call(admin, '/admin/state', { headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const state = await call(admin, '/admin/state', { headers: await login(admin, key('boss-key')) })
	expect(state.body).toMatchObject({ kind: 'sqlite', dialect: 'SQLite', managedBy: 'node:sqlite', available: true })
	expect(state.body.schema).toContain('name: Sessions')
})

// last: it moves the state of this gateway
test('persist: another database, the state copied there with λORM and written in persist.yaml; back to the YAML', async () => {
	expect((await call(admin, '/admin/persist/connection', { method: 'PUT', body: { dialect: 'SQLite', connection: { file: 'x' } }, headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const session = await login(admin, key('boss-key'))
	const moved = path.join(dir, 'moved', 'state.sqlite')
	const answer = await call(admin, '/admin/persist/connection', { method: 'PUT', body: { dialect: 'SQLite', connection: { file: moved }, reason: 'to another disk' }, headers: session })
	expect(answer.status).toBe(200)
	expect(answer.body.rows).toBeGreaterThan(0)
	expect(answer.body.where).toBe(`SQLite ${moved}`)
	expect(fs.existsSync(moved)).toBe(true)
	expect(fs.readFileSync(path.join(dir, '.data-gateway', 'persist.yaml'), 'utf8')).toContain(moved)
	// back to the YAML: the SQLite of the volume, the one it had kept aside
	expect((await call(admin, '/admin/persist', { method: 'DELETE', headers: session })).status).toBe(200)
	expect(fs.existsSync(path.join(dir, '.data-gateway', 'persist.yaml'))).toBe(false)
	expect(fs.readdirSync(path.join(dir, '.data-gateway')).some(f => f.startsWith('state.sqlite.bak-'))).toBe(true)
})
