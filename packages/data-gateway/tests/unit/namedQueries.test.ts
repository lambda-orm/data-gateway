// The queries of the projects of the application (docs/NAMED_QUERIES.md), by their full name [<namespace>.]<query>: listed
// with their parameters and model (never their text) in the view of who calls, run by their name with the permissions
// and the audit of execute, within their limits; as MCP tools query_[<namespace>__]<query>.
import { ctx, fakeGateway } from '../helpers/fakes'
import { DataGatewayMcpServer } from '../../src/lib/application/mcp/dataGatewayMcpServer'
import { ToolCatalog } from '../../src/lib/application/mcp/toolCatalog'
import { gatewayTools } from '../../src/lib/application/mcp/gatewayTools'
import { curatedTools, namedQueryTools, queryToolName } from '../../src/lib/application/mcp/namedQueryTools'
import { LambdaOrmAdapter } from '../../src/lib/infrastructure/output/orm/lambdaOrmAdapter'
import { Orm } from '@lambdaorm/lib'

const QUERIES = [
	{ name: 'Shop.productById', description: 'a product by its id', query: 'Products.filter(p => p.id == id)' },
	{ name: 'Shop.renameProduct', query: 'Products.update(p => ({ name: name })).filter(p => p.id == id)' }
]

const setup = (limits: Record<string, { maxRows?: number, timeoutMs?: number }> = {}) => {
	const fixture = fakeGateway({ queryLimits: limits })
	fixture.orm.named = QUERIES
	return fixture
}

describe('named queries', () => {
	test('listed with their parameters, their model, the entity of their rows and whether they write; never their text', async () => {
		const { gateway } = setup()
		const list = await gateway.queries(ctx(['read']))
		expect(list).toEqual([
			{ name: 'Shop.productById', description: 'a product by its id', parameters: [{ name: 'id', type: 'integer' }], model: [{ name: 'id', type: 'integer' }], entity: 'Products', writes: false, reads: ['Products'] },
			{ name: 'Shop.renameProduct', parameters: [{ name: 'id', type: 'integer' }], model: [{ name: 'id', type: 'integer' }], entity: 'Products', writes: true, reads: ['Products'] }
		])
		expect(JSON.stringify(list)).not.toContain('Products.filter')
	})

	test('run by their name, as execute: its permissions, its audit with the name; an unknown one is 404', async () => {
		const { gateway, orm, audit } = setup()
		expect(await gateway.query(ctx(['read']), 'Shop.productById', { data: { id: 1 } })).toEqual([{ id: 1 }])
		expect(orm.executed.at(-1)).toMatchObject({ query: 'Products.filter(p => p.id == id)', data: { id: 1 } })
		await expect(gateway.query(ctx(['read']), 'Shop.renameProduct', { data: { id: 1, name: 'x' } })).rejects.toMatchObject({ status: 403 })
		await gateway.query(ctx(['read', 'write']), 'Shop.renameProduct', { data: { id: 1, name: 'x' } })
		expect(audit.entries.at(-1)).toMatchObject({ operation: 'execute', name: 'Shop.renameProduct', actions: ['update'] })
		await expect(gateway.query(ctx(['read']), 'nope', {})).rejects.toMatchObject({ status: 404, message: expect.stringContaining('query nope not found') })
	})

	test('within their limits: more rows than its maxRows is 422; longer than its timeout, 504', async () => {
		const { gateway, orm } = setup({ 'Shop.productById': { maxRows: 2 }, 'Shop.renameProduct': { timeoutMs: 20 } })
		orm.executeResult = [{ id: 1 }, { id: 2 }, { id: 3 }]
		await expect(gateway.query(ctx(['read']), 'Shop.productById', { data: { id: 1 } })).rejects.toMatchObject({ status: 422, name: 'TooManyRowsError' })
		// its maxRows goes to λORM (PF8), or fewer if the client asks; λORM's error is said of the query
		expect(orm.executed.at(-1)!.options).toMatchObject({ maxRows: 2 })
		await gateway.query(ctx(['read']), 'Shop.productById', { data: { id: 1 }, options: { maxRows: 1 } }).catch(() => undefined)
		expect(orm.executed.at(-1)!.options).toMatchObject({ maxRows: 1 })
		orm.executeResult = Object.assign(new Error('Products gives more than 2 rows (maxRows): filter it or ask for a page'), { name: 'TooManyRowsError', entity: 'Products', maxRows: 2 })
		await expect(gateway.query(ctx(['read']), 'Shop.productById', { data: { id: 1 } })).rejects.toMatchObject({
			status: 422, name: 'TooManyRowsError', message: expect.stringContaining('the query Shop.productById gives more than 2 rows'), details: { query: 'Shop.productById', maxRows: 2 }
		})
		orm.executeResult = 1
		orm.executeDelayMs = 100
		await expect(gateway.query(ctx(['read', 'write']), 'Shop.renameProduct', { data: { id: 1 } })).rejects.toMatchObject({ status: 504, message: expect.stringContaining('its timeout') })
	})

	test('one that uses what the view of who calls excludes is not listed to it', async () => {
		const { gateway, orm } = setup()
		const parameters = orm.parameters.bind(orm)
		orm.parameters = async (query: string, options?: any) => {
			if (options?.view === 'support' && query.includes('update')) throw Object.assign(new Error('excluded'), { name: 'ViewError' })
			return parameters(query, options)
		}
		;(orm as any).views = () => ['default', 'support']
		// the resolver of the fixture has no views: a principal with a view needs one that has them
		const { QueryUseCases } = await import('../../src/lib/application/usecases/queryUseCases')
		const { NamedQueryUseCases } = await import('../../src/lib/application/usecases/namedQueryUseCases')
		const { ViewResolver } = await import('../../src/lib/application/usecases/viewResolver')
		const { Auditor } = await import('../../src/lib/application/usecases/auditor')
		const queries = new QueryUseCases(orm, new Auditor({ write: () => undefined }, { now: () => new Date(), uptimeSeconds: () => 1 }, '', { enabled: false, includeData: false }), new ViewResolver(() => ['default', 'support']))
		const named = new NamedQueryUseCases(orm, queries)
		const support = { principal: { ...ctx(['read', 'write']).principal, view: 'support' }, transport: 'http' }
		expect((await named.list(support)).map(q => q.name)).toEqual(['Shop.productById'])
		expect((await named.list(ctx(['read', 'write']))).map(q => q.name)).toEqual(['Shop.productById', 'Shop.renameProduct'])
	})

	test('MCP: each one is a tool query_[<namespace>__]<query> with its parameters typed; a write only to who writes', async () => {
		const { gateway, orm } = setup()
		const mcp = new DataGatewayMcpServer(new ToolCatalog(gatewayTools(gateway)), orm, { name: 'shop', version: '1', pageSize: 100, maxRows: 50 }, undefined, namedQueryTools(gateway))
		const reader = (await mcp.listTools(ctx(['read']))).items
		const tool = reader.find(t => t.name === 'query_Shop__productById')!
		expect(tool).toMatchObject({ description: 'a product by its id Returns rows with: id: integer.', inputSchema: { properties: { id: { type: 'integer' } } }, annotations: { readOnlyHint: true } })
		expect(reader.map(t => t.name)).not.toContain('query_Shop__renameProduct')
		expect((await mcp.listTools(ctx(['read', 'write']))).items.map(t => t.name)).toContain('query_Shop__renameProduct')
		const result = await mcp.callTool(ctx(['read']), 'query_Shop__productById', { id: 1 })
		expect(result).toMatchObject({ isError: false, content: [{ text: '[{"id":1}]' }] })
		expect(orm.executed.at(-1)).toMatchObject({ query: 'Products.filter(p => p.id == id)', data: { id: 1 } })
		// mcp.tools.exclude takes them too
		const filtered = new DataGatewayMcpServer(new ToolCatalog(gatewayTools(gateway), { include: [], exclude: ['query_Shop__productById'] }), orm, { name: 'shop', version: '1', pageSize: 100, maxRows: 50 }, undefined, namedQueryTools(gateway))
		expect((await filtered.listTools(ctx(['read']))).items.map(t => t.name)).not.toContain('query_Shop__productById')
	})

	test('mcp.freeQueries false: an agent only with the named queries and the tools of the schema', async () => {
		const { gateway, orm } = setup()
		const mcp = new DataGatewayMcpServer(new ToolCatalog(curatedTools(gatewayTools(gateway), false)), orm, { name: 'shop', version: '1', pageSize: 100, maxRows: 50 }, undefined, namedQueryTools(gateway))
		const names = (await mcp.listTools(ctx(['read', 'write', 'script', 'queue']))).items.map(t => t.name)
		expect(names).toEqual(expect.arrayContaining(['query_Shop__productById', 'query_Shop__renameProduct', 'schema_domain']))
		for (const free of ['orm_execute', 'orm_execute_script', 'orm_execute_queued', 'orm_plan']) expect(names).not.toContain(free)
		expect(curatedTools(gatewayTools(gateway), true).map(t => t.name)).toContain('orm_execute')
	})
})

describe('the configuration of named queries', () => {
	test('their limits by schema, and freeQueries by schema', () => {
		const { ConfigReader } = require('../../src/lib/domain/config/configReader')
		const reading = new ConfigReader().read({
			orm: { schemas: [{ path: 'shop', workspace: '/tmp/shop', mcp: { freeQueries: false }, queries: { 'Iot.deviceWithType': { maxRows: 100, timeout: '5s' } } }] },
			transports: { http: { port: 9291 } }
		})
		expect(reading.issues).toEqual([])
		expect(reading.config.orm.schemas[0]).toMatchObject({ mcp: { freeQueries: false }, queries: { 'Iot.deviceWithType': { maxRows: 100, timeoutMs: 5000 } } })
		const bad = new ConfigReader().read({ orm: { schemas: [{ path: 'shop', workspace: '/tmp/shop', queries: { x: 3 } }] }, transports: { http: { port: 9291 } } })
		expect(bad.issues.join()).toContain('queries.x must be { maxRows, timeout }')
	})
})

describe('the queries of the projects of a schema', () => {
	test('the adapter of λORM gives them by the name their signature says ([namespace.]name; global without one), with their body, their description and their signature', async () => {
		const orm = new Orm()
		await orm.init({
			domain: { entities: [{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name' }] }] },
			infrastructure: { sources: [{ name: 'main', dialect: 'PostgreSQL', connection: { host: '127.0.0.1', port: 1 } }] },
			application: {
				projects: [{
					name: 'Shop',
					content: [
						{ name: 'Catalog', type: 'folder', content: [{ name: 'productById', type: 'query', signature: 'Shop.productById(id:integer)', description: 'a product by its id', body: 'Products.filter(p => p.id == id)' }] },
						{ name: 'all', type: 'query', body: 'Products' }
					]
				}]
			}
		} as any, false)
		try {
			expect(new LambdaOrmAdapter(orm).namedQueries()).toEqual([
				{ name: 'Shop.productById', query: 'Products.filter(p => p.id == id)', description: 'a product by its id', signature: 'Shop.productById(id:integer)' },
				{ name: 'all', query: 'Products' }
			])
		} finally {
			await orm.end()
		}
	})
	test('the name of its MCP tool has no dot: query_<namespace>__<query>, query_<query> for a global one', () => {
		expect(queryToolName('Shop.productById')).toBe('query_Shop__productById')
		expect(queryToolName('Shop.productById')).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
		expect(queryToolName('all')).toBe('query_all')
	})
})
