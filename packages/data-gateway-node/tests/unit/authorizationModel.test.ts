// The authorization (docs/DATA_GATEWAY_AUTHORIZATION.md): the names (the longest schema, the role of λORM), the access of
// a role of λORM, the scope of a request (its role in the schema, its stage among those of its role, what it gives
// there), the context its client chooses, the catalog (the YAML and the state, the role of a principal in a schema) and
// its administration.
import { accessOfRole, missingAccess } from '../../src/lib/domain/auth/access'
import { expandGrants, resolveScope, RoleGrant } from '../../src/lib/domain/auth/roles'
import { isWildcard, namesIn, qualify, roleIn, splitRole, wildcardMatches } from '../../src/lib/domain/auth/names'
import { principal } from '../../src/lib/domain/auth/principal'
import { withImplied } from '../../src/lib/domain/auth/permission'
import { askedOf, contextAskedOf, ScopeResolver, scopedMcp } from '../../src/lib/application/auth/scopedSchema'
import { ClientContext } from '../../src/lib/application/auth/clientContext'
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

describe('the names: <schema>.<view>.<role>, the schema the longest known path', () => {
	test('a role of λORM of a schema; the root is /; without a dot, of the administration', () => {
		const schemas = ['ilusor', 'iot/v1', 'v1', 'v1.2']
		expect(splitRole('ilusor.crm.company', schemas)).toEqual({ schema: 'ilusor', name: 'crm.company' })
		expect(splitRole('ilusor.default', schemas)).toEqual({ schema: 'ilusor', name: 'default' })
		expect(splitRole('iot/v1.iot.customer', schemas)).toEqual({ schema: 'iot/v1', name: 'iot.customer' })
		// v1 and v1.2: the longest
		expect(splitRole('v1.2.crm.company', schemas)).toEqual({ schema: 'v1.2', name: 'crm.company' })
		expect(splitRole('v1.2.default', schemas)).toEqual({ schema: 'v1.2', name: 'default' })
		expect(splitRole('v1.crm.company', schemas)).toEqual({ schema: 'v1', name: 'crm.company' })
		expect(splitRole('/.crm.company', schemas)).toEqual({ schema: '', name: 'crm.company' })
		// of no schema, or not a role of λORM (a view and a role: one dot at most)
		expect(splitRole('nowhere.crm.company', schemas)).toBeUndefined()
		expect(splitRole('ilusor.a.b.c', schemas)).toBeUndefined()
		expect(splitRole('admin', schemas)).toBeUndefined()
		expect(roleIn('v1.2.default', 'v1', schemas)).toBeUndefined()
		expect(namesIn(['ilusor.crm.company', 'v1.2.default', 'admin'], 'ilusor', schemas)).toEqual(['crm.company'])
		expect(qualify('', 'crm.company')).toBe('/.crm.company')
		expect(qualify('iot/v1', 'default')).toBe('iot/v1.default')
	})
})

describe('wildcards: every role of a view, every role of a schema', () => {
	test('the names: <schema>.<view>.* and <schema>.*; what they match', () => {
		expect(splitRole('ilusor.catalog.*', ['ilusor'])).toEqual({ schema: 'ilusor', name: 'catalog.*' })
		expect(splitRole('ilusor.*', ['ilusor'])).toEqual({ schema: 'ilusor', name: '*' })
		expect(splitRole('ilusor.cat*', ['ilusor'])).toBeUndefined()
		expect(isWildcard('crm.*')).toBe(true)
		expect(isWildcard('crm.company')).toBe(false)
		expect(['crm', 'crm.company', 'crmx.a', 'catalog.auditor', 'default.owner'].filter(r => wildcardMatches('crm.*', r))).toEqual(['crm', 'crm.company'])
		expect(['crm.company', 'default.owner'].filter(r => wildcardMatches('*', r))).toEqual(['crm.company', 'default.owner'])
	})

	test('<view>.*: the roles λORM lists for that view, not those whose name starts so', () => {
		const wildcard: RoleGrant = { role: 'shop.crm.*', view: 'crm.*', stages: [], actions: [], wildcard: {} }
		const views = [{ view: 'crm', roles: ['crm.company'] }, { view: 'crmx', roles: ['crmx.a'] }, { view: 'default', roles: ['default.owner'] }]
		expect(expandGrants([wildcard], views, { stages: ['*'], actions: [] }).map(g => g.view)).toEqual(['crm.company'])
	})

	test('the schema turns one into its roles: each with its entry, else its view\'s, else none; owner, everything; one named stays', () => {
		const wildcard: RoleGrant = { role: 'shop.*', view: '*', stages: [], actions: [], wildcard: { 'crm.admin': { stages: ['*'], actions: ['script'] }, catalog: { stages: ['default'], actions: [] } } }
		const own: RoleGrant = { role: 'shop.crm.company', view: 'crm.company', stages: ['test'], actions: ['queue'] }
		const owner = { stages: ['*'], actions: ['ddl' as const] }
		// the views with their roles as λORM lists them (getSchemaViewRoles): a view without roles by its name
		const views = [{ view: 'catalog', roles: ['catalog.auditor'] }, { view: 'crm', roles: ['crm.admin', 'crm.company'] }, { view: 'default', roles: ['default.owner'] }, { view: 'iot', roles: ['iot'] }]
		expect(expandGrants([wildcard, own], views, owner)).toEqual([
			{ role: 'shop.*', view: 'catalog.auditor', stages: ['default'], actions: [] },
			{ role: 'shop.*', view: 'crm.admin', stages: ['*'], actions: ['script'] },
			own,
			{ role: 'shop.*', view: 'default', stages: ['*'], actions: ['ddl'] },
			{ role: 'shop.*', view: 'iot', stages: [], actions: [] }
		])
	})
})

describe('the access of a role of λORM', () => {
	test('what its ViewAccess says, entity by entity; without entities, everything', () => {
		const access = accessOfRole({ entities: { Customers: { read: true, write: true }, Orders: { read: true, write: false } } })
		expect(missingAccess(access, { Customers: { write: true }, Orders: { write: true }, Categories: { read: true } })).toEqual(['write Orders', 'read Categories'])
		expect(missingAccess(accessOfRole(undefined), { Anything: { read: true, write: true } })).toEqual([])
	})
})

describe('the scope of a request in a schema', () => {
	const access: Record<string, any> = {
		'crm.company': { Customers: { read: true, write: true } },
		'crm.auditor': { Customers: { read: true, write: false } }
	}
	const schema = { path: 'shop', view: 'public', stage: 'default', stages: ['default', 'reporting', 'staging'], accessOf: (view: string) => accessOfRole(access[view] ? { entities: access[view] } : undefined) }
	const company: RoleGrant = { role: 'shop.crm.company', view: 'crm.company', stages: ['default', 'reporting'], actions: ['approve', 'ddl'], maxRows: 100 }
	const auditor: RoleGrant = { role: 'shop.crm.auditor', view: 'crm.auditor', stages: [], actions: [] }
	const owner: RoleGrant = { role: 'shop.default', view: 'default', stages: ['*'], actions: ['config.read'] }

	test('the stage asked for among those of its role; else its first; none, the one of the schema', () => {
		expect(resolveScope('ana', company, { stage: 'reporting' }, schema).stage).toBe('reporting')
		expect(resolveScope('ana', company, {}, schema).stage).toBe('default')
		expect(() => resolveScope('ana', company, { stage: 'staging' }, schema)).toThrow(expect.objectContaining({ status: 403, message: '"ana" may not use the stage "staging" (default, reporting)' }))
		expect(resolveScope('ana', auditor, {}, schema).stage).toBe('default')
		expect(() => resolveScope('ana', auditor, { stage: 'reporting' }, schema)).toThrow(expect.objectContaining({ status: 403 }))
		// '*': every stage of the schema
		expect(resolveScope('ana', owner, { stage: 'staging' }, schema).stage).toBe('staging')
	})

	test('its access, what its role of λORM reads and writes; its actions, those of its role', () => {
		const scope = resolveScope('ana', company, {}, schema)
		expect(scope).toMatchObject({ view: 'crm.company', stage: 'default', roles: ['shop.crm.company'], access: { Customers: { read: true, write: true } }, maxRows: 100 })
		expect(scope.permissions.sort()).toEqual(['approve', 'ddl', 'read', 'write'])
		expect(resolveScope('ana', auditor, {}, schema).permissions).toEqual(['read'])
		expect(resolveScope('ana', owner, {}, schema).access).toEqual({ '*': { read: true, write: true } })
	})

	test('the facade: its roles in this schema (none, 403); the one it asks for or chose, else its first; the stage asked', () => {
		expect(askedOf('execute', [{ query: 'x', options: { view: 'support', stage: 'reporting' } }])).toEqual({ stage: 'reporting', view: 'support' })
		expect(askedOf('stageExport', ['staging'])).toEqual({ stage: 'staging' })
		expect(contextAskedOf('execute', [{ query: 'x', options: JSON.stringify({ context: { locationId: 7 } }) }])).toEqual({ locationId: 7 })
		expect(contextAskedOf('query', ['q', { options: { context: { a: 1 } } }])).toEqual({ a: 1 })
		const scopes = new ScopeResolver(() => schema)
		const ana = { ...principal('ana', []), roles: ['shop.crm.company'], grants: [company] }
		const scoped = scopes.principal(ana, { stage: 'reporting' })
		expect(scoped).toMatchObject({ view: 'crm.company', stage: 'reporting', maxRows: 100, access: { Customers: { read: true, write: true } } })
		// idempotent: a scoped principal keeps its grants and what it works with
		expect(scopes.principal(scoped, {}).stage).toBe('reporting')
		expect(scopes.principal(scoped, { stage: 'default' }).stage).toBe('default')
		expect(() => scopes.principal({ ...ana, grants: [] }, {})).toThrow(expect.objectContaining({ status: 403, message: '"ana" has no role of the schema "shop"' }))
		// several roles: the one it asks for (options.view), the one its session chose, else its first (by name, the catalog sorts them)
		const both = { ...ana, grants: [auditor, company] }
		expect(scopes.principal(both, {}).view).toBe('crm.auditor')
		expect(scopes.principal(both, { view: 'crm.company' }).view).toBe('crm.company')
		expect(scopes.principal({ ...both, choice: { view: 'crm.company', stage: 'reporting' } }, {})).toMatchObject({ view: 'crm.company', stage: 'reporting' })
		// a view it doesn't have changes nothing (R2)
		expect(scopes.principal(both, { view: 'crm.nobody' }).view).toBe('crm.auditor')
		// what a session chose and is no longer its own: its first
		expect(scopes.principal({ ...both, choice: { view: 'crm.nobody' } }, {}).view).toBe('crm.auditor')
		expect(scopes.describe({ ...both, choice: { view: 'crm.company' } })).toMatchObject({ view: 'crm.company', views: ['crm.auditor', 'crm.company'], stage: 'default', stages: ['default', 'reporting'] })
		// a principal of its own (adapter none, a test): its permissions, every stage and entity, the role of the schema
		expect(scopes.principal(principal('anonymous', ['read']), {})).toMatchObject({ view: 'public', stage: 'default', access: { '*': { read: true, write: false } } })
		expect(scopes.describe(ana)).toMatchObject({ view: 'crm.company', views: ['crm.company'], stage: 'default', stages: ['default', 'reporting'], roles: ['shop.crm.company'] })
		const options = requestOptions({ stage: 'staging', view: 'x', allowDestructive: true, maxRows: 9000 }, { principal: scoped, transport: 'http' }, 'crm.company')
		expect(options).toMatchObject({ stage: 'reporting', view: 'crm.company', maxRows: 100 })
		expect(options).not.toHaveProperty('allowDestructive')
	})
})

describe('the context its client chooses (docs/DATA_GATEWAY_AUTHORIZATION.md §3.6)', () => {
	const clock = new FixedClock()
	const runs: unknown[] = []
	const mine = new Set([7, 8])
	const chosen = new ClientContext(() => ({ locationId: { query: 'Locations.filter(p => p.id == value)', ttl: 60 } }), async (query, data, options) => {
		runs.push({ query, data, options })
		return mine.has(data.value as number) ? [{ id: data.value }] : []
	}, clock)
	const ana = { ...principal('ana', []), stage: 'default', context: { customerId: 'c1' } }

	test('a key the schema declares, checked as default.owner with the context of the identity; kept ttl seconds', async () => {
		expect((await chosen.merge(ana, { locationId: 7 })).context).toEqual({ customerId: 'c1', locationId: 7 })
		expect(runs).toEqual([{ query: 'Locations.filter(p => p.id == value)', data: { value: 7 }, options: { stage: 'default', context: { customerId: 'c1' } } }])
		await chosen.merge(ana, { locationId: 7 })
		expect(runs).toHaveLength(1)
	})

	test('a value not of who calls, 403; one that is not a text nor a number, 400', async () => {
		await expect(chosen.merge(ana, { locationId: 9 })).rejects.toMatchObject({ status: 403, message: '"ana" may not use the context locationId = 9' })
		await expect(chosen.merge(ana, { locationId: { $ne: 1 } })).rejects.toMatchObject({ status: 400 })
	})

	test('over MCP: the options of a tool; a refusal, an error of the tool', async () => {
		const seen: unknown[] = []
		const mcp = { callTool: async (ctx: any) => { seen.push(ctx.principal.context); return { content: [], isError: false } } } as any
		const scopes = new ScopeResolver(() => ({ path: 'shop', stages: ['default'] }))
		const served = scopedMcp(mcp, scopes, chosen)
		const ctx = { principal: { ...principal('ana', ['read']), context: { customerId: 'c1' } }, transport: 'mcpHttp' }
		await served.callTool(ctx, 'orm_execute', { query: 'x', options: { context: { locationId: 8 } } })
		expect(seen).toEqual([{ customerId: 'c1', locationId: 8 }])
		expect(await served.callTool(ctx, 'orm_execute', { query: 'x', options: { context: { locationId: 9 } } })).toMatchObject({ isError: true })
	})

	test('a key it doesn\'t declare, or one of the identity: the gateway\'s (R2)', async () => {
		expect(await chosen.merge(ana, { tenant: 'other', customerId: 'c2' })).toBe(ana)
		expect(await chosen.merge(ana, undefined)).toBe(ana)
	})
})

describe('the catalog', () => {
	const config = new ConfigReader().read({
		transports: { http: { port: 1 } },
		orm: {
			schemas: [
				{ path: 'shop', workspace: '/w/shop', authorization: { roles: { 'crm.auditor': { stages: ['default'], actions: ['domain.write'] }, crm: { stages: ['*'] } } } },
				{ path: 'iot', workspace: '/w/iot', authorization: { roles: { 'iot.auditor': { stages: ['*'] } } } }
			]
		},
		authorization: {
			roles: { admin: { actions: ['roles'] } },
			users: {
				ana: { roles: ['shop.crm.auditor', 'admin'], keys: [{ name: 'ana', value: 'k-ana' }] },
				bob: { roles: ['iot.iot.auditor'], password: 'b' }
			}
		}
	})
	const catalogFor = () => new AuthorizationCatalog(config.config!, new NodeSecrets())

	test('the role of a principal in a schema: its entry, else the one of its view, else the stage of the schema', () => {
		expect(config.issues).toEqual([])
		const catalog = catalogFor()
		// the authenticator gives it the actions of its roles of the administration
		const ana = { ...principal('ana', ['roles']), roles: ['shop.crm.auditor', 'admin'] }
		expect(catalog.grantsOf(ana, 'shop')).toEqual([{ role: 'shop.crm.auditor', view: 'crm.auditor', stages: ['default'], actions: ['domain.write'] }])
		expect(catalog.grantsOf(ana, 'iot')).toEqual([])
		expect(catalog.grantOf('shop.crm.company')).toEqual({ role: 'shop.crm.company', view: 'crm.company', stages: ['*'], actions: [] })
		expect(catalog.grantOf('shop.catalog.admin')).toEqual({ role: 'shop.catalog.admin', view: 'catalog.admin', stages: [], actions: [] })
		expect(catalog.grantOf('nowhere.crm.company')).toBeUndefined()
		// a wildcard: the entries it matches go with it; here, what they give together
		expect(catalog.grantOf('shop.crm.*')).toEqual({ role: 'shop.crm.*', view: 'crm.*', stages: ['default', '*'], actions: ['domain.write'],
			wildcard: { 'crm.auditor': { stages: ['default'], actions: ['domain.write'] }, crm: { stages: ['*'], actions: [] } } })
		expect(catalog.grantOf('shop.*')!.actions).toEqual(expect.arrayContaining(['domain.write', 'ddl', 'config.write']))
		expect(catalog.adminActionsOf(ana.roles)).toEqual(['roles'])
		// what it may do in a workspace, whatever the stage
		expect([...catalog.inSchema(ana, 'shop').permissions].sort()).toEqual(['domain.read', 'domain.write', 'read', 'roles'])
		expect([...catalog.inSchema(ana, 'iot').permissions]).toEqual(['roles'])
	})

	test('PF11: a key by its hash (the index follows the state); a password verified a moment ago is not verified again', async () => {
		const secrets = new NodeSecrets()
		const verify = jest.spyOn(secrets, 'verifyPassword')
		const catalog = new AuthorizationCatalog(config.config!, secrets)
		expect(catalog.byKey('k-ana')).toMatchObject({ name: 'ana', key: 'ana' })
		expect(catalog.byKey('k-other')).toBeUndefined()
		expect(catalog.byKey('')).toBeUndefined()
		const item = (name: string, user: unknown) => ({ kind: 'user' as const, name, config: user, updatedAt: 'now', updatedBy: 'boss' })
		catalog.load([item('carla', { roles: [], keys: [{ name: 'c1', hash: secrets.hashKey('k-carla') }], password: secrets.hashPassword('c-pass') })])
		expect(catalog.byKey('k-carla')).toMatchObject({ name: 'carla', key: 'c1' })
		expect(catalog.byKey('k-ana')).toMatchObject({ name: 'ana' })
		// the right password: scrypt once; a wrong one, every time
		expect(await catalog.byPassword('carla', 'c-pass')).toMatchObject({ name: 'carla' })
		expect(await catalog.byPassword('carla', 'c-pass')).toMatchObject({ name: 'carla' })
		expect(verify).toHaveBeenCalledTimes(1)
		expect(await catalog.byPassword('carla', 'wrong')).toBeUndefined()
		expect(await catalog.byPassword('carla', 'wrong')).toBeUndefined()
		expect(await catalog.byPassword('nobody', 'c-pass')).toBeUndefined()
		expect(verify).toHaveBeenCalledTimes(4)
		// another password kept: the one before is not valid, whatever was verified
		catalog.load([item('carla', { roles: [], password: secrets.hashPassword('new-pass') })])
		expect(await catalog.byPassword('carla', 'c-pass')).toBeUndefined()
		expect(await catalog.byPassword('carla', 'new-pass')).toMatchObject({ name: 'carla' })
		expect(catalog.byKey('k-carla')).toBeUndefined()
		// a user removed
		catalog.load([])
		expect(await catalog.byPassword('carla', 'new-pass')).toBeUndefined()
		expect(await catalog.byPassword('bob', 'b')).toMatchObject({ name: 'bob' })
	})

	test('the administration: users and roles over the YAML; removed, reverted; never a secret in a change', async () => {
		const catalog = catalogFor()
		const store = new MemoryAccessStore()
		let n = 0
		const admin = new AccessAdmin(store, catalog, new NodeSecrets(), new FixedClock(), () => `c${++n}`, silent)
		const boss = { ...principal('boss', ['roles']), roles: ['admin', 'shop.default', 'iot.default'] }
		expect(() => admin.users(principal('nobody', []))).toThrow(expect.objectContaining({ status: 403 }))
		expect(admin.users(boss).map(u => [u.name, u.source, u.config])).toEqual([
			['ana', 'yaml', { roles: ['shop.crm.auditor', 'admin'], password: false, keys: ['ana'] }],
			['bob', 'yaml', { roles: ['iot.iot.auditor'], password: true, keys: [] }]
		])
		// a new user with a password: kept as its hash, and it comes in with it
		await admin.putUser(boss, 'carla', { roles: ['iot.iot.auditor'], password: 'c-pass' }, 'the new one')
		const basic = new BasicAuthenticator(catalog)
		expect((await basic.authenticate({ authorization: 'Basic ' + Buffer.from('carla:c-pass').toString('base64') })).principal?.name).toBe('carla')
		expect((catalog.user('carla')!.password ?? '').startsWith('scrypt$')).toBe(true)
		// several roles of a schema: it chooses one
		await admin.putUser(boss, 'carla', { roles: ['iot.iot.auditor', 'iot.default'] })
		expect(catalog.grantsOf({ ...principal('carla', []), roles: ['iot.iot.auditor', 'iot.default'] }, 'iot').map(g => g.view)).toEqual(['default', 'iot.auditor'])
		// a key: its value only now, the state keeps its hash
		const key = await admin.createKey(boss, 'carla', 'ci')
		expect(key.value).toMatch(/^dgk_/)
		expect((await new ApiKeyAuthenticator(catalog).authenticate({ 'x-api-key': key.value })).principal).toMatchObject({ name: 'carla', key: 'ci' })
		expect(JSON.stringify(await store.items())).not.toContain(key.value)
		// a user of the YAML edited keeps its key (hashed now) when it says it keeps it
		await admin.putUser(boss, 'ana', { roles: ['shop.crm.auditor', 'admin'], keys: ['ana'] })
		expect((await new ApiKeyAuthenticator(catalog).authenticate({ 'x-api-key': 'k-ana' })).principal?.name).toBe('ana')
		await expect(admin.putUser(boss, 'ana', { roles: [], keys: ['nope'] })).rejects.toMatchObject({ status: 400 })
		// what the gateway adds to a role of λORM; an action of the administration there, 400
		await admin.putRole(boss, 'shop.crm.company', { stages: ['default'], actions: ['approve'] })
		await expect(admin.putRole(boss, 'shop.crm.otro', { stages: ['default'], actions: ['roles'] })).rejects.toMatchObject({ status: 400 })
		await expect(admin.putRole(boss, 'nowhere.crm.otro', { stages: ['default'] })).rejects.toMatchObject({ status: 400 })
		// default of the schema first: always there
		expect(admin.roles(boss, 'shop').map(r => r.role)).toEqual(['default', 'crm', 'crm.auditor', 'crm.company'])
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

	test('default (default.owner) of every schema: every stage, every action; never changed', async () => {
		const catalog = catalogFor()
		expect(catalog.grantOf('shop.default')).toEqual({ role: 'shop.default', view: 'default', stages: ['*'], actions: expect.arrayContaining(['script', 'ddl', 'approve', 'config.write', 'domain.write', 'infrastructure.write', 'sourceCode.write', 'stage.export']) })
		expect(catalog.grantOf('shop.default.owner')).toMatchObject({ view: 'default', stages: ['*'] })
		expect(catalog.hasRole('shop.default')).toBe(true)
		const admin = new AccessAdmin(new MemoryAccessStore(), catalog, new NodeSecrets(), new FixedClock(), () => 'c', silent)
		const boss = { ...principal('ana', ['roles']), roles: ['admin'] }
		await expect(admin.putRole(boss, 'shop.default', { stages: ['default'], actions: ['script'] })).rejects.toMatchObject({ status: 400 })
		await expect(admin.remove(boss, 'role', 'shop.default.owner')).rejects.toMatchObject({ status: 400 })
		// who creates a schema gets default of it (a user of the gateway; not one of a token)
		catalog.schemaPaths = () => ['shop', 'iot', 'iot/v2', 'iot/v3']
		await admin.grantCreator({ ...boss, name: 'bob', via: 'basic' }, 'iot/v2')
		expect(catalog.user('bob')).toMatchObject({ roles: ['iot.iot.auditor', 'iot/v2.default'] })
		// it has a role there already: it keeps it
		await admin.grantCreator({ ...boss, name: 'bob', via: 'basic' }, 'iot')
		expect(catalog.user('bob')!.roles).toEqual(['iot.iot.auditor', 'iot/v2.default'])
		await admin.grantCreator({ ...boss, name: 'ana', via: 'jwt' }, 'iot/v3')
		expect(catalog.user('ana')!.roles).not.toContain('iot/v3.default')
		// its session sees it at once; a user removed ends its sessions
		expect(catalog.currentOf({ ...principal('bob', []), via: 'basic', roles: ['iot.iot.auditor'] })).toMatchObject({ roles: ['iot.iot.auditor', 'iot/v2.default'] })
		await admin.remove({ ...boss, name: 'ana', roles: ['admin'] }, 'user', 'bob')
		expect(catalog.currentOf({ ...principal('bob', []), via: 'basic', roles: [] })).toBeUndefined()
	})

	test('nobody gives itself what it doesn\'t have; the last role that administers stays', async () => {
		const catalog = catalogFor()
		const admin = new AccessAdmin(new MemoryAccessStore(), catalog, new NodeSecrets(), new FixedClock(), () => 'c', silent)
		const boss = { ...principal('ana', ['roles']), roles: ['shop.crm.auditor', 'admin'] }
		// to its own role: an action more
		await expect(admin.putRole(boss, 'shop.crm.auditor', { stages: ['default'], actions: ['domain.write', 'script'] })).rejects.toMatchObject({ status: 403, message: expect.stringContaining('shop:action:script') })
		// to its own user: another role of λORM in a schema, or a role in another schema
		await expect(admin.putUser(boss, 'ana', { roles: ['shop.crm.company', 'admin'] })).rejects.toMatchObject({ status: 403, message: expect.stringContaining('shop:role:crm.company') })
		await expect(admin.putUser(boss, 'ana', { roles: ['shop.crm.auditor', 'admin', 'iot.iot.auditor'] })).rejects.toMatchObject({ status: 403, message: expect.stringContaining('iot:role:iot.auditor') })
		// default of a schema has everything there
		const owner = { ...principal('flavio', ['roles']), roles: ['shop.default', 'admin'] }
		await admin.putUser(owner, 'flavio', { roles: ['shop.default', 'admin'] })
		await admin.putUser(owner, 'flavio', { roles: ['shop.crm.company', 'admin'] })
		// to another: fine
		await admin.putUser(boss, 'bob', { roles: ['shop.crm.auditor'] })
		// the only role with the action roles
		await expect(admin.remove(boss, 'role', 'admin')).rejects.toMatchObject({ status: 409 })
	})

	test('the sections of a schema: a write gives its read; the actions of before stop the gateway, saying what they are now', () => {
		expect(withImplied(['domain.write', 'state.read', 'script'])).toEqual(['domain.write', 'state.read', 'script', 'domain.read'])
		const issues = new ConfigReader().read({ transports: { http: { port: 1 } }, orm: { schemas: [{ path: 'shop', workspace: '/w', authorization: { roles: { crm: { actions: ['schemaRead', 'build', 'stageImport'] } } } }] } }).issues
		expect(issues).toEqual([
			'orm.schemas "shop".authorization.roles.crm.actions: schemaRead is now config.read, domain.read, infrastructure.read, application.read, state.read or sourceCode.read',
			'orm.schemas "shop".authorization.roles.crm.actions: build is now sourceCode.write',
			'orm.schemas "shop".authorization.roles.crm.actions: stageImport is now stage.import'
		])
	})

	test('actions with *: every one of the kind of role; <prefix>.* those that start so', () => {
		const read = new ConfigReader().read({
			transports: { http: { port: 1 } },
			orm: { schemas: [{ path: 'shop', workspace: '/w', authorization: { roles: { crm: { actions: ['config.*', 'stage.*', 'script'] }, all: { actions: ['*'] } } } }] },
			authorization: { roles: { gateway_admin: { actions: ['*'] }, nothing: { actions: ['nope.*'] } } }
		})
		expect(read.issues).toEqual(['authorization.roles.nothing.actions: "nope.*" names none of roles, observability, persist, schema.admin, session.admin'])
		const ok = new ConfigReader().read({
			transports: { http: { port: 1 } },
			orm: { schemas: [{ path: 'shop', workspace: '/w', authorization: { roles: { crm: { actions: ['config.*', 'stage.*', 'script'] }, all: { actions: ['*'] } } } }] },
			authorization: { roles: { gateway_admin: { actions: ['*'] } } }
		})
		expect(ok.issues).toEqual([])
		const catalog = new AuthorizationCatalog(ok.config!, new NodeSecrets())
		expect(catalog.adminRole('gateway_admin')!.actions).toEqual(['roles', 'observability', 'persist', 'schema.admin', 'session.admin'])
		expect(catalog.grantOf('shop.crm')!.actions).toEqual(['config.read', 'config.write', 'stage.export', 'stage.import', 'script'])
		expect(catalog.grantOf('shop.all')!.actions).toEqual(expect.arrayContaining(['ddl', 'approve', 'sourceCode.write', 'workbench.write']))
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
					{ adapter: 'jwt', jwt: { issuer: 'https://x', audience: [], name: 'preferred_username', roles: 'roles', context: { tenant: 'tenant_id' } } },
					{ adapter: 'local', type: 'apikey', header: 'x-api-key' }
				]
			},
			{ where: { level: 'schema', schema: 'shop' }, adapter: 'local', type: 'basic' }
		])
		expect(JSON.stringify(access)).not.toMatch(/secret/)
		const admin = new AccessAdmin(new MemoryAccessStore(), catalogOf(), new NodeSecrets(), new FixedClock(), () => 'c', silent, () => access)
		expect(admin.access(principal('boss', ['roles']))).toMatchObject({ gatewayActions: ['roles', 'observability', 'persist', 'schema.admin', 'session.admin'], schemaActions: expect.arrayContaining(['script', 'ddl', 'approve', 'stage.export']) })
		expect(() => admin.access(principal('nobody', ['read']))).toThrow(expect.objectContaining({ status: 403 }))
	})
})
