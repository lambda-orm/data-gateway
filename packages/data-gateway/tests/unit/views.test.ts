// The role of λORM by identity (docs/DATA_GATEWAY_AUTHORIZATION.md §3.4, §4): the role (view.role) of a user or a token in
// each schema, or the one of the schema; one the schema doesn't have refused; what λORM receives (the queries, their
// metadata, the domain), never the client's; the entities it may not read nor write are not shown.
import { SignJWT } from 'jose'
import { ConfigReader } from '../../src/lib/domain/config/configReader'
import { JwtAuthenticator } from '../../src/lib/infrastructure/output/auth/jwtAuthenticator'
import { ApiKeyAuthenticator } from '../../src/lib/infrastructure/output/auth/authenticators'
import { ViewResolver } from '../../src/lib/application/usecases/viewResolver'
import { QueryUseCases } from '../../src/lib/application/usecases/queryUseCases'
import { SchemaUseCases } from '../../src/lib/application/usecases/schemaUseCases'
import { Auditor } from '../../src/lib/application/usecases/auditor'
import { principal } from '../../src/lib/domain/auth/principal'
import { effectiveSettings } from '../../src/lib/domain/runtime/schemas'
import { catalogOf } from '../helpers/roles'
import { FakeOrm, FixedClock, MemoryAudit, fakeGateway } from '../helpers/fakes'
import { DataGatewayMcpServer } from '../../src/lib/application/mcp/dataGatewayMcpServer'
import { ToolCatalog } from '../../src/lib/application/mcp/toolCatalog'
import { gatewayTools } from '../../src/lib/application/mcp/gatewayTools'

const minimal = { orm: { schemas: [{ path: 'shop', workspace: '/tmp/shop', view: 'public' }, { path: 'shop.eu', workspace: '/tmp/shop-eu' }] }, transports: { http: { port: 9291 } } }

describe('configuration', () => {
	test('a role by schema of each user; the roles of λORM of a schema its users name are checked when the schema loads', () => {
		const reading = new ConfigReader().read({
			...minimal,
			authorization: {
				users: {
					ann: { roles: ['shop.support.agent', 'shop.eu.default'] },
					billing: { roles: ['shop.billing'], keys: [{ name: 'billing', value: 'k' }] }
				}
			},
			authentication: { methods: [{ adapter: 'jwt', issuer: 'https://x' }, { adapter: 'local', type: 'apikey' }] }
		})
		expect(reading.issues).toEqual([])
		const config = reading.config!
		expect(config.orm.schemas[0].view).toBe('public')
		// shop.eu.default: of the schema shop.eu (the longest path), not the view eu of shop
		expect(effectiveSettings(config, { path: 'shop', workspace: '/tmp/shop', origin: 'explicit', overrides: {} }).namedViews.sort()).toEqual(['billing', 'support.agent'])
		expect(effectiveSettings(config, { path: 'shop.eu', workspace: '/tmp/shop-eu', origin: 'explicit', overrides: {} }).namedViews).toEqual(['default'])
	})

	test('several roles of a schema, taken; views of a user or of a token: refused', () => {
		const two = new ConfigReader().read({ ...minimal, authorization: { users: { ann: { roles: ['shop.support.agent', 'shop.billing'] } } } })
		expect(two.issues).toEqual([])
		const views = new ConfigReader().read({ ...minimal, authorization: { users: { ann: { views: ['shop.support'], roles: [] } } } })
		expect(views.issues.join()).toMatch(/views: the view is part of the role/)
		const jwt = new ConfigReader().read({ ...minimal, authentication: { adapter: 'jwt', issuer: 'https://x', principal: { views: { claim: 'views' } } } })
		expect(jwt.issues.join()).toMatch(/principal.views: the view is part of the role/)
	})
})

describe('who has which role', () => {
	const SECRET = 'a-secret-of-at-least-32-bytes-long!'
	const roles = catalogOf({ users: { billing: { roles: ['shop.billing'], keys: [{ name: 'billing', value: 'k' }] } }, schemas: { shop: {} } })
	const jwt = new JwtAuthenticator({
		issuer: 'https://x', audience: [], secret: SECRET, algorithms: ['HS256'], clockToleranceSec: 0,
		principal: { name: 'sub', roles: 'roles' },
		context: {}
	}, roles)
	const token = (list: string[]) => new SignJWT({ sub: 'ann', roles: list }).setProtectedHeader({ alg: 'HS256' }).setIssuer('https://x').setExpirationTime('1m').sign(new TextEncoder().encode(SECRET))

	test('the roles of a token and of a user, one by schema; one of a schema the gateway doesn\'t have, ignored', async () => {
		expect((await jwt.authenticate({ authorization: `Bearer ${await token(['shop.support.agent', 'nowhere.default'])}` })).principal).toMatchObject({ name: 'ann', roles: ['shop.support.agent'] })
		const keys = new ApiKeyAuthenticator(roles)
		expect((await keys.authenticate({ 'x-api-key': 'k' })).principal).toMatchObject({ name: 'billing', roles: ['shop.billing'] })
		expect(roles.grantsOf({ ...principal('ann', []), roles: ['shop.support.agent'] }, 'shop')).toEqual([{ role: 'shop.support.agent', view: 'support.agent', stages: [], actions: [] }])
	})

	test('ViewResolver: its own, else the schema\'s, else none; one the schema doesn\'t have, 403', () => {
		const views = new ViewResolver(() => ['default.owner', 'support.agent', 'public'], 'public')
		expect(views.of({ ...principal('ann', ['read']), view: 'support.agent' })).toBe('support.agent')
		expect(views.of(principal('svc', ['read']))).toBe('public')
		expect(new ViewResolver(() => ['default.owner']).of(principal('svc', ['read']))).toBeUndefined()
		expect(views.of({ ...principal('ann', ['read']), view: 'default' })).toBeUndefined()
		expect(views.of({ ...principal('ann', ['read']), view: 'default.owner' })).toBeUndefined()
		expect(() => views.of({ ...principal('ann', ['read']), view: 'support.nobody' })).toThrow(expect.objectContaining({ status: 403, name: 'ViewError' }))
		// an entry of the gateway for a view (support) is there when the view has roles
		expect(views.missing(['support.agent', 'support', 'suport', 'default'])).toEqual(['suport'])
	})
})

describe('what λORM receives', () => {
	class ViewedOrm extends FakeOrm {
		public calls: { op: string, options?: unknown, view?: string }[] = []
		public async metadata (query: string, options?: unknown) { this.calls.push({ op: 'metadata', options }); return super.metadata(query) }
		public async model (_query: string, options?: unknown) { this.calls.push({ op: 'model', options }); return [] as any }
		public domain (view?: string) { this.calls.push({ op: 'domain', view }); return { entities: view ? [{ name: 'Customers' }] : [{ name: 'Customers' }, { name: 'Invoices' }], enums: [] } as any }
		public entities (view?: string) { this.calls.push({ op: 'entities', view }); return (view ? [{ name: 'Customers' }] : [{ name: 'Customers' }, { name: 'Invoices' }]) as any }
		public mappings () { return [{ name: 'default', entities: [{ name: 'Customers' }, { name: 'Invoices' }] }] as any }
		public views () { return ['default', 'support'] }
		public viewRoles () { return [{ view: 'default', roles: ['default.owner'] }, { view: 'support', roles: ['support'] }] }
	}
	const support = { principal: { ...principal('ann', ['read']), view: 'support', context: { tenant: 't1' } }, transport: 'http' }

	test('the queries run in the view of who calls; the metadata of a query too; the client\'s view is dropped', async () => {
		const orm = new ViewedOrm()
		const queries = new QueryUseCases(orm, new Auditor(new MemoryAudit(), new FixedClock(), '', { enabled: false, includeData: false }), new ViewResolver(() => orm.views()))
		await queries.execute(support, { query: 'Customers', options: { view: 'default' } as any })
		expect(orm.executed[0].options).toEqual({ view: 'support', context: { tenant: 't1' } })
		await queries.model(support, { query: 'Customers' })
		expect(orm.calls.filter(c => c.op === 'model')[0].options).toEqual({ view: 'support' })
		// the classification of a query (its permission) is made in the view too: an excluded entity fails there
		expect(orm.calls.filter(c => c.op === 'metadata')[0].options).toEqual({ view: 'support' })
	})

	test('the schema: the domain, the entities, the mappings and the views are those of the view', async () => {
		const orm = new ViewedOrm()
		const schema = new SchemaUseCases(orm, new ViewResolver(() => orm.views()))
		expect((await schema.entities(support)).map(e => e.name)).toEqual(['Customers'])
		expect((await schema.mappings(support))[0].entities!.map(e => e.name)).toEqual(['Customers'])
		await expect(schema.entityMapping(support, 'default', 'Invoices')).rejects.toMatchObject({ status: 404 })
		expect(await schema.views(support)).toEqual(['support'])
		const all = { principal: principal('admin', ['read']), transport: 'http' }
		expect((await schema.entities(all)).map(e => e.name)).toEqual(['Customers', 'Invoices'])
		expect(await schema.views(all)).toEqual(['default', 'support'])
	})

	test('MCP: an agent with a view is told only of its entities (the tools and the resources)', async () => {
		const orm = new ViewedOrm()
		const mcp = new DataGatewayMcpServer(new ToolCatalog(gatewayTools(fakeGateway().gateway)), orm, { name: 'shop', version: '1', pageSize: 100, maxRows: 50 }, new ViewResolver(() => orm.views()))
		const describe = async (ctx: any) => (await mcp.listTools(ctx)).items.find(t => t.name === 'orm_execute')!.description
		expect(await describe(support)).toContain('Customers')
		expect(await describe(support)).not.toContain('Invoices')
		expect(await describe({ principal: principal('admin', ['read']), transport: 'mcpHttp' })).toContain('Invoices')
		expect((await mcp.readResource(support, 'lambdaorm://schema/domain')).text).not.toContain('Invoices')
	})

	test('the entities it may not read nor write are not shown (docs/DATA_GATEWAY_AUTHORIZATION.md §5)', async () => {
		const orm = new ViewedOrm()
		const onlyCustomers = { principal: { ...principal('ann', ['read']), access: { Customers: { read: true, write: false } } }, transport: 'http' }
		const schema = new SchemaUseCases(orm, new ViewResolver(() => orm.views()))
		expect((await schema.entities(onlyCustomers)).map(e => e.name)).toEqual(['Customers'])
		expect((await schema.domain(onlyCustomers)).entities.map(e => e.name)).toEqual(['Customers'])
		expect((await schema.mappings(onlyCustomers))[0].entities!.map(e => e.name)).toEqual(['Customers'])
		const mcp = new DataGatewayMcpServer(new ToolCatalog(gatewayTools(fakeGateway().gateway)), orm, { name: 'shop', version: '1', pageSize: 100, maxRows: 50 }, new ViewResolver(() => orm.views()))
		expect((await mcp.listTools(onlyCustomers)).items.find(t => t.name === 'orm_execute')!.description).not.toContain('Invoices')
		expect((await mcp.readResource(onlyCustomers, 'lambdaorm://schema/domain')).text).not.toContain('Invoices')
		await expect(mcp.readResource(onlyCustomers, 'lambdaorm://entities/Invoices')).rejects.toThrow()
	})
})
