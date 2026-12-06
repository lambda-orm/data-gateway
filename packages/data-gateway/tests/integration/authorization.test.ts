// The authorization (docs/DATA_GATEWAY_AUTHORIZATION.md) in a real gateway: λORM on SQLite with two views and their roles
// (one with filters of its rows by the context), two stages and an entity with its children; users with a role of the
// schema (a role of λORM: <schema>.<view>.<role>) and of the administration, keys and passwords; over REST each query in
// its role (its entities, rows and properties), its stage, its context (a key the client chooses, checked); a schema
// without a role refused; /whoami and /admin/me say what each one may; users and roles changed from the administration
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
        - { name: tenant, type: string, length: 20 }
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
    - name: shop
      entities:
        - { name: "*" }
      roles:
        - name: reporter
          entities:
            - { name: "*", read: true }
        # the customers of its tenant, which it reads and writes; their orders, only read
        - name: tenant
          entities:
            - { name: Customers, readExp: 'tenant == context.tenant', write: true }
            - { name: Orders, read: true }
        # the orders of one customer, the one the client chooses (context.customerId)
        - name: customer
          entities:
            - { name: Orders, readExp: 'customerId == context.customerId' }
        - name: auditor
          entities:
            - { name: Orders, read: true }
    # the customers without their phone
    - name: support
      entities:
        - name: Customers
          properties:
            - { name: "*" }
            - { name: phone, exclude: true }
        - { name: Orders, childs: true }
      roles:
        - name: seller
          entities:
            - { name: Orders, read: true, write: true }
            - { name: Orders.details, read: true, write: true }
            - { name: Customers, read: true }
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
        roles:
          support.seller: { stages: [ default ] }
          shop.reporter: { stages: [ reporting ], maxRows: 5 }
        context:
          customerId:
            query: 'Customers.filter(p => p.id == value && p.tenant == context.tenant).map(p => p.id)'
logger: { level: error }
rateLimit: { max: 0 }
authorization:
  roles:
    admin: { actions: [ roles, observability, persist ] }
  users:
    carla: { roles: [ shop.support.seller ], keys: [ { name: carla, value: carla-key } ] }
    ana: { roles: [ shop.shop.reporter ], password: ana-pass, keys: [ { name: ana, value: ana-key } ] }
    tom: { roles: [ shop.shop.tenant ], context: { tenant: acme }, keys: [ { name: tom, value: tom-key } ] }
    cleo: { roles: [ shop.shop.customer ], context: { tenant: acme }, keys: [ { name: cleo, value: cleo-key } ] }
    nobody: { roles: [ sales.default ], keys: [ { name: nobody, value: nobody-key } ] }
    wrong: { roles: [ shop.shop.nobody ], keys: [ { name: wrong, value: wrong-key } ] }
    boss: { roles: [ admin, shop.default ], context: { tenant: acme }, keys: [ { name: boss, value: boss-key } ] }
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
	await orm.execute('Customers.bulkInsert()', [{ id: 1, name: 'Alfreds', phone: '030-007', tenant: 'acme' }, { id: 2, name: 'Bólido', phone: '091-555', tenant: 'other' }], { stage: 'default' })
	await orm.execute('Orders.bulkInsert()', [{ id: 10, customerId: 1 }, { id: 11, customerId: 2 }], { stage: 'default' })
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

test('a query in its role: the entity of each sentence and its includes, the properties of its view', async () => {
	// write Orders and its children
	const order = await execute('carla-key', 'Orders.insert().include(p => p.details)', {}, { id: 1, customerId: 1, details: [{ productId: 7, quantity: 2 }] })
	expect(order.status).toBe(200)
	expect((await execute('carla-key', 'Orders.filter(p => p.id == 1).include(p => [p.details, p.customer])')).body).toMatchObject([{ id: 1, details: [{ productId: 7 }], customer: { name: 'Alfreds' } }])
	// Customers only to read: 403 before λORM, nothing written
	expect(await execute('carla-key', 'Customers.update(p => ({ name: n })).filter(p => p.id == 1)', {}, { n: 'x' })).toMatchObject({ status: 403, body: { message: '"carla" may not write Customers (support.seller, stage default)' } })
	// an entity navigated in a filter: its role reads it
	expect((await execute('carla-key', 'Orders.filter(p => p.customer.name == "Alfreds").map(p => p.id)')).status).toBe(200)
	// its view: support, without the phone
	expect((await execute('carla-key', 'Customers.filter(p => p.id == 1).map(p => p.name)')).body).toEqual([{ name: 'Alfreds' }])
	expect((await execute('carla-key', 'Customers.map(p => p.phone)')).status).toBeGreaterThanOrEqual(400)
	// the client never chooses the view
	expect((await execute('carla-key', 'Customers.map(p => p.phone)', { view: 'default' })).status).toBeGreaterThanOrEqual(400)
})

test('the stage: only among those of its role; its limit of rows', async () => {
	// reporter: only reporting, its default; to read, at most 5 rows
	expect((await execute('ana-key', 'Customers.filter(p => p.id == 1).map(p => p.name)')).body).toEqual([{ name: 'Alfreds' }])
	expect((await execute('ana-key', 'Customers.update(p => ({ name: n })).filter(p => p.id == 1)', {}, { n: 'x' })).status).toBe(403)
	expect((await execute('ana-key', 'Customers.map(p => p.name)', { stage: 'default' })).status).toBe(403)
	expect((await execute('carla-key', 'Orders.map(p => p.id)', { stage: 'reporting' })).status).toBe(403)
	// λORM ≥ 7.1 (PF8): every read keeps to the maxRows (its role's, or fewer if the client asks): one row more is 422
	expect((await execute('ana-key', 'Customers.map(p => p.name)', { maxRows: 2 })).status).toBe(200)
	expect(await execute('ana-key', 'Customers.map(p => p.name)', { maxRows: 1 })).toMatchObject({ status: 422, body: { error: 'TooManyRowsError' } })
	expect((await execute('ana-key', 'Customers.map(p => p.name).page(1, 1)', { maxRows: 1 })).body).toHaveLength(1)
	const whoami = await call(base, '/whoami', { headers: key('ana-key') })
	expect(whoami.body).toMatchObject({ name: 'ana', view: 'shop.reporter', stage: 'reporting', stages: ['reporting'], roles: ['shop.shop.reporter'], permissions: ['read'], access: { Customers: { read: true, write: false } }, maxRows: 5 })
})

test('the rows of its role: its readExp with the context of its identity; out of its writeExp, 403', async () => {
	expect((await execute('tom-key', 'Customers.map(p => p.name)')).body).toEqual([{ name: 'Alfreds' }])
	// its rows, in the plan: λORM adds the filter of the role to the sentence
	expect(JSON.stringify((await call(base, '/plan', { body: { query: 'Customers.map(p => p.name)' }, headers: key('tom-key') })).body)).toMatch(/tenant/)
	// its own row: written
	expect((await execute('tom-key', 'Customers.update(p => ({ phone: n })).filter(p => p.id == 1)', {}, { n: '030-009' })).body).toBe(1)
	// a row of another: an update by its key that leaves no row, with a parameter or a literal (λORM ≥ 5: both by key)
	expect(await execute('tom-key', 'Customers.update(p => ({ phone: n })).filter(p => p.id == id)', {}, { id: 2, n: 'x' })).toMatchObject({ status: 403, body: { error: 'AuthorizationError', details: { view: 'shop', role: 'tenant', entity: 'Customers', action: 'write' } } })
	expect(await execute('tom-key', 'Customers.update(p => ({ phone: n })).filter(p => p.id == 2)', {}, { n: 'x' })).toMatchObject({ status: 403, body: { error: 'AuthorizationError', details: { view: 'shop', role: 'tenant', entity: 'Customers', action: 'write' } } })
	// not by key (another filter): no row, no error
	expect((await execute('tom-key', 'Customers.update(p => ({ phone: n })).filter(p => p.name == "nobody")', {}, { n: 'x' })).body).toBe(0)
	// an insert out of its writeExp: nothing written
	expect(await execute('tom-key', 'Customers.insert()', {}, { id: 3, name: 'Chop-suey', tenant: 'other' })).toMatchObject({ status: 403, body: { error: 'AuthorizationError' } })
	expect((await execute('boss-key', 'Customers.filter(p => p.id == 3).map(p => p.id)')).body).toEqual([])
	// an upsert with a filter of its writes
	expect(await execute('tom-key', 'Customers.upsert()', {}, { id: 1, name: 'Alfreds', tenant: 'acme' })).toMatchObject({ status: 403, body: { error: 'AuthorizationError' } })
	// an entity out of its role
	expect((await execute('tom-key', 'Orders.details.map(p => p.quantity)')).status).toBe(403)
	expect((await call(base, '/entities', { headers: key('tom-key') })).body.map((e: any) => e.name).sort()).toEqual(['Customers', 'Orders'])
	// the client doesn't choose its context: tenant is of its identity
	expect((await execute('tom-key', 'Customers.map(p => p.name)', { context: { tenant: 'other' } })).body).toEqual([{ name: 'Alfreds' }])
})

test('the context the client chooses: a key the schema declares, checked against its identity', async () => {
	const orders = await execute('cleo-key', 'Orders.map(p => p.customerId)', { context: { customerId: 1 } })
	expect(orders.status).toBe(200)
	expect(orders.body.length).toBeGreaterThan(0)
	expect(orders.body.every((o: any) => o.customerId === 1)).toBe(true)
	// a customer of another tenant
	expect(await execute('cleo-key', 'Orders.map(p => p.id)', { context: { customerId: 2 } })).toMatchObject({ status: 403, body: { error: 'ForbiddenError', message: '"cleo" may not use the context customerId = 2' } })
	// without it, the context its role needs
	expect(await execute('cleo-key', 'Orders.map(p => p.id)')).toMatchObject({ status: 400, body: { error: 'ContextError' } })
})

test('without a role of the schema, nothing there; a role λORM doesn\'t have, 403; default, everything', async () => {
	expect(await execute('nobody-key', 'Orders.map(p => p.id)')).toMatchObject({ status: 403, body: { message: '"nobody" has no role of the schema "shop"' } })
	expect(await execute('wrong-key', 'Orders.map(p => p.id)')).toMatchObject({ status: 403, body: { error: 'ViewError' } })
	expect((await execute('boss-key', 'Customers.update(p => ({ phone: n })).filter(p => p.id == 2)', { stage: 'reporting' }, { n: '091-556' })).body).toBe(1)
	// a password of a user of the YAML
	const basic = { Authorization: 'Basic ' + Buffer.from('ana:ana-pass').toString('base64') }
	expect((await call(base, '/whoami', { headers: basic })).body).toMatchObject({ name: 'ana' })
})

test('the administration: users and what the gateway adds to the roles; a change applies at once; a key shown once', async () => {
	expect((await call(admin, '/admin/users', { headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const session = await login(admin, key('boss-key'))
	const users = await call(admin, '/admin/users', { headers: session })
	expect(users.body).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'ana', source: 'yaml', config: { roles: ['shop.shop.reporter'], password: true, keys: ['ana'] } })]))
	expect(JSON.stringify(users.body)).not.toMatch(/-key|ana-pass/)
	// a role of λORM with an entry of the gateway, and a new user with it
	expect((await call(admin, '/admin/schemas/shop/roles/shop.auditor', { method: 'PUT', body: { config: { stages: ['default'] }, reason: 'the audit' }, headers: session })).status).toBe(200)
	expect((await call(admin, '/admin/users/dora', { method: 'PUT', body: { config: { roles: ['shop.shop.auditor'] } }, headers: session })).status).toBe(200)
	// several roles of a schema: it works with the first (by name) unless it chooses another
	expect((await call(admin, '/admin/users/dora', { method: 'PUT', body: { config: { roles: ['shop.shop.auditor', 'shop.shop.reporter'] } }, headers: session })).status).toBe(200)
	const created = await call(admin, '/admin/users/dora/keys', { method: 'POST', body: { name: 'ci' }, headers: session })
	expect(created.body).toMatchObject({ name: 'ci', value: expect.stringMatching(/^dgk_/) })
	expect((await execute(created.body.value, 'Orders.filter(p => p.id == 10).map(p => p.id)')).body).toEqual([{ id: 10 }])
	expect((await execute(created.body.value, 'Customers.map(p => p.id)')).status).toBe(403)
	// the roles of a schema: default first
	expect((await call(admin, '/admin/schemas/shop/roles', { headers: session })).body.map((r: any) => r.role)).toEqual(['default', 'shop.auditor', 'shop.reporter', 'support.seller'])
	// an entry of the YAML removed stays removed (the reporter, in the stage of the schema); back to the YAML
	expect((await call(admin, '/admin/schemas/shop/roles/shop.reporter', { method: 'DELETE', headers: session })).status).toBe(200)
	expect((await execute('ana-key', 'Customers.filter(p => p.id == 1).map(p => p.id)', { stage: 'default' })).status).toBe(200)
	expect((await call(admin, '/admin/schemas/shop/roles/shop.reporter/revert', { method: 'POST', body: {}, headers: session })).status).toBe(200)
	expect((await execute('ana-key', 'Customers.map(p => p.id)', { stage: 'default' })).status).toBe(403)
	// nobody gives itself what it doesn't have: boss has no session.admin
	expect((await call(admin, '/admin/roles/admin', { method: 'PUT', body: { config: { actions: ['roles', 'observability', 'persist', 'session.admin'] } }, headers: session })).status).toBe(403)
	const changes = await call(admin, '/admin/changes', { headers: session })
	expect(changes.body.map((c: any) => c.key)).toEqual(expect.arrayContaining(['user:dora', 'role:shop.shop.auditor']))
	expect(JSON.stringify(changes.body)).not.toMatch(/dgk_|scrypt/)
	// kept in the SQLite of the volume, next to the sessions
	expect(fs.existsSync(path.join(dir, '.data-gateway', 'state.sqlite'))).toBe(true)
})

test('wildcards: <schema>.<view>.* every role of the view, <schema>.* every view and role (default.owner too)', async () => {
	const session = await login(admin, key('boss-key'))
	const keyOf = async (name: string, roles: string[], context?: Record<string, unknown>) => {
		expect((await call(admin, `/admin/users/${name}`, { method: 'PUT', body: { config: { roles, ...(context ? { context } : {}) } }, headers: session })).status).toBe(200)
		return (await call(admin, `/admin/users/${name}/keys`, { method: 'POST', body: { name: 'ci' }, headers: session })).body.value as string
	}
	const wendy = await keyOf('wendy', ['shop.shop.*'], { tenant: 'acme' })
	const views = (await call(base, '/whoami', { headers: key(wendy) })).body.views as string[]
	expect(views).toEqual(expect.arrayContaining(['shop.reporter', 'shop.tenant']))
	expect(views.every(v => v.startsWith('shop.'))).toBe(true)
	// each one with what the gateway adds to it: the reporter, in its stage
	expect((await call(base, '/whoami', { headers: key(wendy) })).body).toMatchObject({ view: views[0] })
	expect((await execute(wendy, 'Customers.map(p => p.id)', { view: 'shop.tenant' })).body).toEqual([{ id: 1 }])
	// her session chooses one the wildcard names
	const mine = await login(admin, key(wendy))
	expect((await call(admin, '/sessions/current/schemas/shop', { method: 'PUT', body: { view: 'shop.tenant' }, headers: mine })).status).toBe(200)
	expect((await call(admin, '/sessions/current/schemas/shop', { method: 'PUT', body: { view: 'support.seller' }, headers: mine })).status).toBe(403)
	// every view and role of the schema: default.owner and the other views too
	const all = await keyOf('walt', ['shop.*'])
	expect((await call(base, '/whoami', { headers: key(all) })).body.views).toEqual(expect.arrayContaining(['default.owner', 'shop.reporter', 'support.seller']))
	expect((await execute(all, 'Customers.map(p => ({ n: count(1) }))', { view: 'default.owner' })).body).toEqual([{ n: 2 }])
})

test('several roles of a schema: the first by name, the one a request asks for, the one its session chose', async () => {
	const session = await login(admin, key('boss-key'))
	// lena: two roles of shop; she works with the first by name (shop.reporter) unless she chooses
	expect((await call(admin, '/admin/users/lena', { method: 'PUT', body: { config: { roles: ['shop.shop.tenant', 'shop.shop.reporter'], context: { tenant: 'acme' } } }, headers: session })).status).toBe(200)
	const lena = (await call(admin, '/admin/users/lena/keys', { method: 'POST', body: { name: 'ci' }, headers: session })).body.value
	const who = await call(base, '/whoami', { headers: key(lena) })
	expect(who.body).toMatchObject({ view: 'shop.reporter', views: ['shop.reporter', 'shop.tenant'], stage: 'reporting' })
	// a request asks for one of hers (options.view); one she doesn't have changes nothing
	expect((await execute(lena, 'Customers.map(p => p.id)', { view: 'shop.tenant' })).body).toEqual([{ id: 1 }])
	expect((await execute(lena, 'Customers.map(p => ({ n: count(1) }))', { view: 'shop.customer' })).body).toEqual([{ n: 2 }])
	// her session of management chooses one for that schema, and its stage
	const mine = await login(admin, key(lena))
	expect((await call(admin, '/sessions/current/schemas/shop', { method: 'PUT', body: { view: 'shop.customer' }, headers: mine })).status).toBe(403)
	expect((await call(admin, '/sessions/current/schemas/shop', { method: 'PUT', body: { view: 'shop.tenant', stage: 'default' }, headers: mine })).body).toEqual({ choices: { shop: { view: 'shop.tenant', stage: 'default' } } })
	expect((await call(admin, '/shop/whoami', { headers: mine })).body).toMatchObject({ view: 'shop.tenant', stage: 'default' })
	expect((await call(admin, '/shop/execute', { body: { query: 'Customers.map(p => p.id)' }, headers: mine })).body).toEqual([{ id: 1 }])
	// forgotten: its first again
	await call(admin, '/sessions/current/schemas/shop', { method: 'PUT', body: {}, headers: mine })
	expect((await call(admin, '/shop/whoami', { headers: mine })).body).toMatchObject({ view: 'shop.reporter', stage: 'reporting' })
})

test('me: any credential, about itself: its role by schema, those of the administration', async () => {
	const me = await call(admin, '/admin/me', { headers: await login(admin, key('carla-key')) })
	expect(me.body).toEqual({
		name: 'carla', via: 'apikey', permissions: [], roles: [],
		schemas: [{ path: 'shop', roles: [{ name: 'support.seller', stages: ['default'], actions: [] }] }]
	})
	expect((await call(admin, '/admin/me', { headers: await login(admin, key('boss-key')) })).body).toMatchObject({ permissions: ['roles', 'observability', 'persist'], roles: [{ name: 'admin', actions: ['roles', 'observability', 'persist'] }], context: { tenant: 'acme' } })
})

test('scopes and access: the roles of λORM, stages and entities of each schema; the methods, never a secret', async () => {
	expect((await call(admin, '/admin/scopes', { headers: await login(admin, key('ana-key')) })).status).toBe(403)
	const session = await login(admin, key('boss-key'))
	expect((await call(admin, '/admin/scopes', { headers: session })).body).toEqual([{ path: 'shop', roles: ['default', 'shop.reporter', 'shop.tenant', 'shop.customer', 'shop.auditor', 'support.seller'], stages: ['default', 'reporting'], entities: ['Customers', 'Orders', 'Orders.details'] }])
	const access = await call(admin, '/admin/access', { headers: session })
	expect(access.body.authentications[0]).toMatchObject({ where: { level: 'global' }, adapter: 'methods', methods: [{ adapter: 'local', type: 'apikey' }, { adapter: 'local', type: 'basic' }] })
	expect(access.body.gatewayActions).toEqual(['roles', 'observability', 'persist', 'schema.admin', 'session.admin'])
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
