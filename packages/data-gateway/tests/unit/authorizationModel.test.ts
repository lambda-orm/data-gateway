// The authorization (docs/DATA_GATEWAY_AUTHORIZATION.md): the access of the permissions (relations, '*', the sum), the
// scope of a request (its view in the schema, its stage among those of its roles, what they give there), the catalog
// (the YAML and the state, the roles of a principal in a schema) and its administration.
import { accessOf, missingAccess } from '../../src/lib/domain/auth/access'
import { resolveScope, RoleGrant } from '../../src/lib/domain/auth/roles'
import { qualify, splitName } from '../../src/lib/domain/auth/names'
import { principal } from '../../src/lib/domain/auth/principal'
import { askedOf, ScopeResolver } from '../../src/lib/application/auth/scopedSchema'
import { requestOptions } from '../../src/lib/application/usecases/requestOptions'
import { AccessAdmin } from '../../src/lib/application/auth/accessAdmin'
import { AuthorizationCatalog } from '../../src/lib/application/auth/authorizationCatalog'
import { describeAccess } from '../../src/lib/application/auth/accessView'
import { MemoryAccessStore } from '../../src/lib/infrastructure/output/state/stateStores'
import { NodeSecrets } from '../../src/lib/infrastructure/output/auth/secrets'
import { ApiKeyAuthenticator, BasicAuthenticator } from '../../src/lib/infrastructure/output/auth/authenticators'
import { ConfigReader } from '../../src/lib/domain/config/configReader'
import { catalogOf } from '../helpers/roles'
import { FixedClock } from '../helpers/fakes'

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined }

describe('the names: <schema>.<name>, cut at the last dot', () => {
	test('a role or a view of a schema; the root is /; without a dot, of the administration', () => {
		expect(splitName('ilusor.auditor')).toEqual({ schema: 'ilusor', name: 'auditor' })
		expect(splitName('iot/v1.auditor')).toEqual({ schema: 'iot/v1', name: 'auditor' })
		expect(splitName('v1.2.auditor')).toEqual({ schema: 'v1.2', name: 'auditor' })
		expect(splitName('/.auditor')).toEqual({ schema: '', name: 'auditor' })
		expect(splitName('admin')).toBeUndefined()
		expect(qualify('', 'auditor')).toBe('/.auditor')
		expect(qualify('iot/v1', 'default')).toBe('iot/v1.default')
	})
})

describe('the access of some permissions', () => {
	const children = (entity: string) => entity === 'Orders' ? ['Orders.details'] : []

	test('the sum: read if one gives it, write if one gives it; relations, its children (one level); \'*\' every entity', () => {
		const access = accessOf([
			{ Orders: { read: true, write: true, relations: true }, Customers: { read: true, write: false } },
			{ Customers: { read: false, write: true }, 'Orders.details': { read: true, write: false } }
		], children)
		expect(access).toEqual({
			Orders: { read: true, write: true },
			'Orders.details': { read: true, write: true },
			Customers: { read: true, write: true }
		})
		expect(missingAccess(access, { Orders: { write: true }, Products: { read: true } })).toEqual(['read Products'])
		expect(missingAccess(accessOf([{ '*': { read: true, write: false } }], children), { Anything: { read: true, write: true } })).toEqual(['write Anything'])
	})

	test('patterns: customer* starts with, *detail ends with, *stage* has it, whatever the case; relations of what they match', () => {
		const entities = () => ['Customers', 'CustomerAddresses', 'Orders', 'Orders.details', 'Stages', 'BackstageItems', 'Products']
		const access = accessOf([{ 'customer*': { read: true, write: false }, '*detail': { read: false, write: true }, '*stage*': { read: true, write: true }, 'order*': { read: true, write: false, relations: true } }], children, entities)
		const can = (entity: string, usage: 'read' | 'write') => missingAccess(access, { [entity]: { [usage]: true } }).length === 0
		expect(can('Customers', 'read')).toBe(true)
		expect(can('CustomerAddresses', 'read')).toBe(true)
		expect(can('Customers', 'write')).toBe(false)
		expect(can('Orders.details', 'write')).toBe(false)
		expect(can('OrderDetail', 'write')).toBe(true)
		expect(can('Stages', 'write')).toBe(true)
		expect(can('BackstageItems', 'write')).toBe(true)
		expect(can('Products', 'read')).toBe(false)
		// order* matches Orders: its children (Orders.details) to read too
		expect(can('Orders.details', 'read')).toBe(true)
		// a dot or a + of a name is not a pattern
		expect(missingAccess(accessOf([{ 'a.b*': { read: true, write: false } }], children), { aXbc: { read: true } })).toEqual(['read aXbc'])
	})
})

describe('the scope of a request in a schema', () => {
	const schema = { path: 'shop', view: 'public', stage: 'default', stages: ['default', 'reporting', 'staging'], childrenOf: (e: string) => e === 'Orders' ? ['Orders.details'] : [] }
	const supervisor: RoleGrant = { role: 'shop.supervisor', stages: ['default'], actions: ['approve', 'ddl'], entities: [{ Orders: { read: true, write: true, relations: true }, Customers: { read: true, write: false } }], maxRows: 100 }
	const reporter: RoleGrant = { role: 'shop.reporter', stages: ['reporting'], actions: ['script'], entities: [{ '*': { read: true, write: false } }], maxRows: 5000 }
	const admin: RoleGrant = { role: 'shop.admin', stages: ['*'], actions: ['schemaRead'], entities: [] }

	test('the stage asked for among those of its roles; else theirs by default (the schema\'s when they differ)', () => {
		expect(resolveScope('ana', 'sales', [supervisor, reporter], { stage: 'reporting' }, schema).stage).toBe('reporting')
		expect(resolveScope('ana', 'sales', [supervisor, reporter], {}, schema).stage).toBe('default')
		expect(resolveScope('ana', 'sales', [reporter], {}, schema).stage).toBe('reporting')
		expect(() => resolveScope('ana', 'sales', [supervisor, reporter], { stage: 'staging' }, schema)).toThrow(expect.objectContaining({ status: 403, message: '"ana" may not use the stage "staging" (default, reporting)' }))
		expect(() => resolveScope('ana', 'sales', [], {}, schema)).toThrow(expect.objectContaining({ status: 403, message: '"ana" has no stage of this schema' }))
		// '*': every stage of the schema
		expect(resolveScope('ana', 'sales', [admin], { stage: 'staging' }, schema).stage).toBe('staging')
	})

	test('in a stage, the access and the actions of the roles of that stage (the sum); those of the administration, always', () => {
		const inDefault = resolveScope('ana', 'sales', [supervisor, reporter, admin], {}, schema)
		expect(inDefault).toMatchObject({
			view: 'sales', stage: 'default', roles: ['shop.supervisor', 'shop.admin'],
			access: { Orders: { read: true, write: true }, 'Orders.details': { read: true, write: true }, Customers: { read: true, write: false } }
		})
		expect(inDefault.permissions.sort()).toEqual(['approve', 'ddl', 'read', 'schemaRead', 'write'])
		// a role without a limit doesn't limit
		expect(inDefault.maxRows).toBeUndefined()
		const inReporting = resolveScope('ana', 'sales', [supervisor, reporter], { stage: 'reporting' }, schema)
		expect(inReporting.access).toEqual({ '*': { read: true, write: false } })
		// ddl is of a stage: not in reporting; approve is of the workspace: in every stage
		expect(inReporting.permissions.sort()).toEqual(['approve', 'read', 'script'])
		expect(inReporting.maxRows).toBe(5000)
		// without a view of its own (adapter none): the one of the schema
		expect(resolveScope('anonymous', undefined, [admin], {}, schema).view).toBe('public')
	})

	test('the facade: its view in this schema (without one, 403); the stage asked; never the view of the client', () => {
		expect(askedOf('execute', [{ query: 'x', options: { view: 'support', stage: 'reporting' } }])).toEqual({ stage: 'reporting' })
		expect(askedOf('stageExport', ['staging'])).toEqual({ stage: 'staging' })
		const scopes = new ScopeResolver(() => schema)
		const ana = { ...principal('ana', []), views: ['shop.sales', 'other.x'], roles: ['shop.supervisor', 'shop.reporter'], grants: [supervisor, reporter] }
		const scoped = scopes.principal(ana, { stage: 'reporting' })
		expect(scoped).toMatchObject({ view: 'sales', stage: 'reporting', maxRows: 5000, access: { '*': { read: true, write: false } } })
		// idempotent: a scoped principal keeps its grants
		expect(scopes.principal(scoped, {}).stage).toBe('default')
		expect(() => scopes.principal({ ...ana, views: ['other.x'] }, {})).toThrow(expect.objectContaining({ status: 403, message: '"ana" has no view of the schema "shop"' }))
		// a principal of its own (adapter none, a test): its permissions, every stage and entity, the view of the schema
		expect(scopes.principal(principal('anonymous', ['read', 'write']), {})).toMatchObject({ view: 'public', stage: 'default', access: { '*': { read: true, write: true } } })
		expect(scopes.describe(ana)).toMatchObject({ view: 'sales', stage: 'default', views: ['sales'], stages: ['default', 'reporting'], roles: ['shop.supervisor', 'shop.reporter'] })
		const options = requestOptions({ stage: 'staging', view: 'x', allowDestructive: true, maxRows: 9000 }, { principal: scoped, transport: 'http' }, 'sales')
		expect(options).toMatchObject({ stage: 'reporting', view: 'sales', maxRows: 5000 })
		expect(options).not.toHaveProperty('allowDestructive')
	})
})

describe('the catalog', () => {
	const config = new ConfigReader().read({
		transports: { http: { port: 1 } },
		orm: {
			schemas: [
				{ path: 'shop', workspace: '/w/shop', authorization: { permissions: { ventas: { Orders: { read: true, write: true } } }, roles: { auditor: { stages: ['default'], permissions: ['ventas'], actions: ['schemaRead'] } } } },
				{ path: 'iot', workspace: '/w/iot', authorization: { permissions: { all: { '*': { read: true, write: false } } }, roles: { auditor: { stages: ['*'], permissions: ['all'] } } } }
			]
		},
		authorization: {
			roles: { admin: { actions: ['roles'] } },
			users: {
				ana: { views: ['shop.default', 'iot.default'], roles: ['shop.auditor', 'admin'], keys: [{ name: 'ana', value: 'k-ana' }] },
				bob: { views: ['shop.default'], roles: ['iot.auditor'], password: 'b' }
			}
		}
	})
	const catalogFor = () => new AuthorizationCatalog(config.config!, new NodeSecrets())

	test('the roles of a principal in a schema: those named <schema>.<role>; another schema\'s give nothing there', () => {
		expect(config.issues).toEqual([])
		const catalog = catalogFor()
		// the authenticator gives it the actions of its roles of the administration
		const ana = { ...principal('ana', ['roles']), roles: ['shop.auditor', 'admin'] }
		expect(catalog.grantsOf(ana, 'shop')).toEqual([{ role: 'shop.auditor', stages: ['default'], actions: ['schemaRead'], entities: [{ Orders: { read: true, write: true } }] }])
		expect(catalog.grantsOf(ana, 'iot')).toEqual([])
		expect(catalog.adminActionsOf(ana.roles)).toEqual(['roles'])
		// what it may do in a workspace, whatever the stage
		expect([...catalog.inSchema(ana, 'shop').permissions].sort()).toEqual(['read', 'roles', 'schemaRead', 'write'])
		expect([...catalog.inSchema(ana, 'iot').permissions]).toEqual(['roles'])
	})

	test('the administration: users, roles and permissions over the YAML; removed, reverted; never a secret in a change', async () => {
		const catalog = catalogFor()
		const store = new MemoryAccessStore()
		let n = 0
		const admin = new AccessAdmin(store, catalog, new NodeSecrets(), new FixedClock(), () => `c${++n}`, silent)
		const boss = { ...principal('boss', ['roles']), roles: ['admin'] }
		expect(() => admin.users(principal('nobody', []))).toThrow(expect.objectContaining({ status: 403 }))
		expect(admin.users(boss).map(u => [u.name, u.source, u.config])).toEqual([
			['ana', 'yaml', { views: ['shop.default', 'iot.default'], roles: ['shop.auditor', 'admin'], password: false, keys: ['ana'] }],
			['bob', 'yaml', { views: ['shop.default'], roles: ['iot.auditor'], password: true, keys: [] }]
		])
		// a new user with a password: kept as its hash, and it comes in with it
		await admin.putUser(boss, 'carla', { views: ['iot.default'], roles: ['iot.auditor'], password: 'c-pass' }, 'the new one')
		const basic = new BasicAuthenticator(catalog)
		expect((await basic.authenticate({ authorization: 'Basic ' + Buffer.from('carla:c-pass').toString('base64') })).principal?.name).toBe('carla')
		expect((catalog.user('carla')!.password ?? '').startsWith('scrypt$')).toBe(true)
		// a key: its value only now, the state keeps its hash
		const key = await admin.createKey(boss, 'carla', 'ci')
		expect(key.value).toMatch(/^dgk_/)
		expect((await new ApiKeyAuthenticator(catalog).authenticate({ 'x-api-key': key.value })).principal).toMatchObject({ name: 'carla', key: 'ci' })
		expect(JSON.stringify(await store.items())).not.toContain(key.value)
		// a user of the YAML edited keeps its key (hashed now) when it says it keeps it
		await admin.putUser(boss, 'ana', { views: ['shop.default'], roles: ['shop.auditor', 'admin'], keys: ['ana'] })
		expect((await new ApiKeyAuthenticator(catalog).authenticate({ 'x-api-key': 'k-ana' })).principal?.name).toBe('ana')
		await expect(admin.putUser(boss, 'ana', { views: [], roles: [], keys: ['nope'] })).rejects.toMatchObject({ status: 400 })
		// a role and a permission of a schema; one that names a permission the schema doesn't have, 400
		await admin.putPermission(boss, 'shop.lectura', { '*': { read: true } })
		await admin.putRole(boss, 'shop.lector', { stages: ['default'], permissions: ['lectura'] })
		await expect(admin.putRole(boss, 'shop.otro', { stages: ['default'], permissions: ['nope'] })).rejects.toMatchObject({ status: 400 })
		await expect(admin.putRole(boss, 'shop.otro', { stages: ['default'], actions: ['roles'] })).rejects.toMatchObject({ status: 400 })
		// the owner of the schema first: always there
		expect(admin.roles(boss, 'shop').map(r => r.role)).toEqual(['owner', 'auditor', 'lector'])
		// a permission a role has can't be removed
		await expect(admin.remove(boss, 'permission', 'shop.lectura')).rejects.toMatchObject({ status: 409 })
		// one of the YAML removed stays removed (bob doesn't come in); revert goes back to the YAML
		await admin.remove(boss, 'user', 'bob')
		expect(catalog.user('bob')).toBeUndefined()
		expect(admin.users(boss).find(u => u.name === 'bob')).toMatchObject({ removed: true, inYaml: true })
		await admin.revert(boss, 'user', 'bob')
		expect(catalog.user('bob')).toBeDefined()
		const changes = await admin.changes(boss, 20)
		expect(changes.map(c => c.key)).toContain('user:carla')
		expect(JSON.stringify(changes)).not.toMatch(/c-pass|scrypt|dgk_/)
	})

	test('the owner of every schema: every entity to read and to write, every stage, every action; never changed', async () => {
		const catalog = catalogFor()
		expect(catalog.grantOf('iot/v1.owner')).toEqual({ role: 'iot/v1.owner', stages: ['*'], actions: expect.arrayContaining(['script', 'ddl', 'approve', 'schemaRead', 'schemaWrite']), entities: [{ '*': { read: true, write: true } }] })
		expect(catalog.hasRole('anything.owner')).toBe(true)
		const admin = new AccessAdmin(new MemoryAccessStore(), catalog, new NodeSecrets(), new FixedClock(), () => 'c', silent)
		const boss = { ...principal('ana', ['roles']), roles: ['admin'] }
		await expect(admin.putRole(boss, 'shop.owner', { stages: ['default'], actions: ['script'] })).rejects.toMatchObject({ status: 400 })
		await expect(admin.remove(boss, 'role', 'shop.owner')).rejects.toMatchObject({ status: 400 })
		expect(new ConfigReader().read({ transports: { http: { port: 1 } }, orm: { schemas: [{ path: 'shop', workspace: '/w', authorization: { roles: { owner: { stages: ['*'], actions: ['script'] } } } }] } }).issues)
			.toEqual(['orm.schemas "shop".authorization.roles.owner: owner is the role of every schema, with everything (it is not defined)'])
		// who creates a schema gets its owner and its view default (a user of the gateway; not one of a token)
		await admin.grantCreator({ ...boss, name: 'bob', via: 'basic' }, 'iot/v2')
		expect(catalog.user('bob')).toMatchObject({ views: ['shop.default', 'iot/v2.default'], roles: ['iot.auditor', 'iot/v2.owner'] })
		await admin.grantCreator({ ...boss, name: 'ana', via: 'jwt' }, 'iot/v3')
		expect(catalog.user('ana')!.roles).not.toContain('iot/v3.owner')
		// its session sees it at once; a user removed ends its sessions
		expect(catalog.currentOf({ ...principal('bob', []), via: 'basic', roles: ['iot.auditor'], views: [] })).toMatchObject({ roles: ['iot.auditor', 'iot/v2.owner'] })
		await admin.remove({ ...boss, name: 'ana', roles: ['admin'] }, 'user', 'bob')
		expect(catalog.currentOf({ ...principal('bob', []), via: 'basic', roles: [] })).toBeUndefined()
	})

	test('nobody gives itself what it doesn\'t have; the last role that administers stays', async () => {
		const catalog = catalogFor()
		const admin = new AccessAdmin(new MemoryAccessStore(), catalog, new NodeSecrets(), new FixedClock(), () => 'c', silent)
		const boss = { ...principal('ana', ['roles']), roles: ['shop.auditor', 'admin'] }
		// to its own role: an action more
		await expect(admin.putRole(boss, 'shop.auditor', { stages: ['default'], permissions: ['ventas'], actions: ['schemaRead', 'script'] })).rejects.toMatchObject({ status: 403, message: expect.stringContaining('shop:script') })
		// to its own user: a role it doesn't have
		await expect(admin.putUser(boss, 'ana', { views: ['shop.default'], roles: ['shop.auditor', 'admin', 'iot.auditor'] })).rejects.toMatchObject({ status: 403, message: expect.stringContaining('iot:read:*') })
		// to another: fine
		await admin.putUser(boss, 'bob', { views: ['shop.default'], roles: ['shop.auditor'] })
		// the only role with the action roles
		await expect(admin.remove(boss, 'role', 'admin')).rejects.toMatchObject({ status: 409 })
	})

	test('the access: the methods of every level, never a secret; the actions there are', () => {
		const reading = new ConfigReader().read({
			transports: { http: { port: 1 } },
			authentication: { methods: [{ adapter: 'jwt', issuer: 'https://x', secret: 'a-secret-of-at-least-32-bytes-long!', principal: { name: 'preferred_username' }, context: { tenant: 'tenant_id' } }, { adapter: 'local', type: 'apikey' }] },
			orm: { schemas: [{ path: 'shop', workspace: '/w', authentication: { adapter: 'local', type: 'basic' } }] }
		})
		expect(reading.issues).toEqual([])
		const access = describeAccess(reading.config!)
		expect(access.authentications).toEqual([
			{
				where: { level: 'global' },
				adapter: 'methods',
				methods: [
					{ adapter: 'jwt', jwt: { issuer: 'https://x', audience: [], name: 'preferred_username', views: 'views', roles: 'roles', context: { tenant: 'tenant_id' } } },
					{ adapter: 'local', type: 'apikey', header: 'x-api-key' }
				]
			},
			{ where: { level: 'schema', schema: 'shop' }, adapter: 'local', type: 'basic' }
		])
		expect(JSON.stringify(access)).not.toMatch(/secret/)
		const admin = new AccessAdmin(new MemoryAccessStore(), catalogOf(), new NodeSecrets(), new FixedClock(), () => 'c', silent, () => access)
		expect(admin.access(principal('boss', ['roles']))).toMatchObject({ gatewayActions: ['roles', 'observability', 'persist', 'schemaAdmin', 'sessionAdmin'], schemaActions: expect.arrayContaining(['script', 'ddl', 'approve']) })
		expect(() => admin.access(principal('nobody', ['read']))).toThrow(expect.objectContaining({ status: 403 }))
	})
})
