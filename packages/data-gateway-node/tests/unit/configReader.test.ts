// The configuration file → DataGatewayConfig (docs/DATA_GATEWAY.md §2): defaults, ports, authentication, problems.
import { ConfigReader } from '../../src/lib/domain/config/configReader'

const read = (raw: unknown) => new ConfigReader().read(raw)
const base = { orm: { workspacePath: '/workspace' }, transports: { http: { port: 8080 } } }

describe('config reader', () => {
	test('defaults of a minimal configuration', () => {
		const { config, issues, warnings } = read(base)
		expect(issues).toEqual([])
		expect(warnings).toEqual([])
		expect(config).toMatchObject({
			orm: { workspacePath: '/workspace', schemas: [] },
			server: {
				timeout: 120000, requestBodySize: '14MB', maxConcurrent: 64, maxStreams: 0, maxResponseBytes: 268435456,
				compression: { enabled: true, threshold: 8192 }, keepAliveTimeout: 65000, headersTimeout: 66000
			},
			logger: { adapter: 'console', level: 'info' },
			metrics: { enabled: true },
			audit: { enabled: true, includeData: false },
			authentication: { adapter: 'none' },
			rateLimit: { windowMs: 30000, max: 600 },
			scripts: { enabled: false, maxLength: 20000, timeoutMs: 30000, maxIterations: 100000 },
			mcp: { name: 'data-gateway', tools: { include: [], exclude: [] }, pageSize: 50, maxRows: 500 },
			transports: { http: { port: 8080, host: '0.0.0.0', basePath: '', swagger: { enabled: true }, trustedProxies: [] } }
		})
	})

	test('PF3: runtime.workers, global and by schema, 1 to 64', () => {
		expect(read(base).config!.runtime.workers).toBe(1)
		const { config, issues } = read({ ...base, runtime: { workers: '3' }, orm: { ...base.orm, schemas: [{ path: 'a', workspace: '/w/a', runtime: { workers: 2 } }] } })
		expect(issues).toEqual([])
		expect(config!.runtime.workers).toBe(3)
		expect(config!.orm.schemas[0].runtime).toEqual({ workers: 2 })
		expect(read({ ...base, runtime: { workers: 0 } }).issues).toContain('runtime.workers "0" must be an integer >= 1')
		expect(read({ ...base, runtime: { workers: 65 } }).issues).toContain('runtime.workers must be at most 64')
	})

	test('PF7, PF12: compression, keep-alive and the proxies the rate limit believes', () => {
		const { config, issues } = read({
			...base,
			server: { compression: { enabled: false, threshold: '1KB' }, keepAliveTimeout: '120000' },
			transports: { http: { port: 8080, trustedProxies: ['10.0.0.0/8'] }, mcpHttp: { port: 8081, trustedProxies: ['127.0.0.1'] } }
		})
		expect(issues).toEqual([])
		expect(config!.server).toMatchObject({ compression: { enabled: false, threshold: 1024 }, keepAliveTimeout: 120000, headersTimeout: 121000 })
		expect(config!.transports.http!.trustedProxies).toEqual(['10.0.0.0/8'])
		expect(config!.transports.mcpHttp!.trustedProxies).toEqual(['127.0.0.1'])
		expect(read({ ...base, server: { keepAliveTimeout: 60000, headersTimeout: 60000 } }).issues)
			.toContain('server.headersTimeout (60000) must be more than server.keepAliveTimeout (60000)')
		expect(read({ ...base, server: { compression: { threshold: 'big' } } }).issues).toContain('server.compression.threshold "big" must be a size (bytes, or like 256MB)')
	})

	test('orm.watch: on by default; false, or its scan and debounce', () => {
		expect(read(base).config?.orm.watch).toEqual({ enabled: true, intervalMs: 5000, debounceMs: 300 })
		expect(read({ ...base, orm: { ...base.orm, watch: false } }).config?.orm.watch.enabled).toBe(false)
		expect(read({ ...base, orm: { ...base.orm, watch: { intervalMs: '0', debounceMs: 50 } } }).config?.orm.watch).toEqual({ enabled: true, intervalMs: 0, debounceMs: 50 })
		expect(read({ ...base, orm: { ...base.orm, watch: { intervalMs: -1 } } }).issues).toContain('orm.watch.intervalMs "-1" must be an integer >= 0')
	})

	test('values from environment variables come as strings', () => {
		const { config, issues } = read({ ...base, transports: { http: { port: '9000' } }, rateLimit: { max: '0' }, scripts: { enabled: 'true', timeoutMs: '1000' } })
		expect(issues).toEqual([])
		expect(config?.transports.http?.port).toBe(9000)
		expect(config?.rateLimit.max).toBe(0)
		expect(config?.scripts).toMatchObject({ enabled: true, timeoutMs: 1000 })
	})

	describe('ports', () => {
		test('a transport without port (or whose variable is not defined) is not exposed; none exposed stops', () => {
			const { config, issues, notes } = read({ ...base, transports: { http: { host: '0.0.0.0' } } })
			expect(config).toBeUndefined()
			expect(notes).toContain('http not exposed: no port configured')
			expect(issues).toContain('no transport exposed: configure transports.<name>.port')
			expect(read({ orm: base.orm }).issues).toContain('no transport exposed: configure transports.<name>.port')
		})

		test('an invalid port stops', () => {
			for (const port of ['abc', 0, 70000, 1.5]) {
				expect(read({ ...base, transports: { http: { port } } }).issues[0]).toMatch(/transports.http.port .* is not an integer between 1 and 65535/)
			}
		})

		test('MCP transports with their defaults; transports of later versions are warned; unknown ones stop', () => {
			const { config, warnings } = read({ ...base, transports: { http: { port: 1 }, mcpHttp: { port: 2 }, mcpWebSocket: { port: 3, maxConnections: '5' }, webSocket: { port: 4 } } })
			expect(Object.keys(config!.transports)).toEqual(['http', 'mcpHttp', 'mcpWebSocket', 'webSocket'])
			expect(config!.transports.webSocket).toEqual({ port: 4, host: '0.0.0.0', basePath: '', maxConnections: 100, asyncapi: { enabled: true } })
			expect(config!.transports.mcpHttp).toEqual({ port: 2, host: '0.0.0.0', basePath: '', legacySse: true, stateful: false, maxConnections: 100, trustedProxies: [] })
			expect(config!.transports.mcpWebSocket).toEqual({ port: 3, host: '0.0.0.0', basePath: '', maxConnections: 5, asyncapi: { enabled: true } })
			expect(warnings).toEqual([])
			expect(read({ ...base, transports: { http: { port: 1 }, mcpHttp: { port: 1 } } }).issues).toContain('transports.mcpHttp and transports.http use the same 0.0.0.0:1')
			expect(read({ ...base, transports: { ftp: { port: 1 } } }).issues).toContain('unknown transport "ftp"')
		})

		test('basePath must look like a path', () => {
			expect(read({ ...base, transports: { http: { port: 1, basePath: '/api/v1/' } } }).config?.transports.http?.basePath).toBe('/api/v1')
			expect(read({ ...base, transports: { http: { port: 1, basePath: 'no slash' } } }).issues[0]).toMatch(/basePath/)
		})
	})

	describe('authentication', () => {
		test('local: its type (and the header of a key); the keys and the passwords are of the users', () => {
			const { config, issues } = read({ ...base, authentication: { adapter: 'local', type: 'apikey', header: 'X-Key' } })
			expect(issues).toEqual([])
			expect(config?.authentication).toEqual({ adapter: 'local', type: 'apikey', header: 'x-key' })
			expect(read({ ...base, authentication: { adapter: 'local', type: 'bearer' } }).config?.authentication).toEqual({ adapter: 'local', type: 'bearer' })
			// before 6.0 a method had its own keys
			expect(read({ ...base, authentication: { adapter: 'local', type: 'bearer', token: 's3cret', roles: ['backend'] } }).issues)
				.toEqual(['authentication: token, roles: the keys and the passwords are of the users (authorization.users.<name>.keys and .password)'])
			expect(read({ ...base, authentication: { adapter: 'local', type: 'basic', users: [{ username: 'ana', password: 'p' }] } }).issues[0]).toMatch(/users: the keys and the passwords are of the users/)
		})

		test('invalid type and adapter', () => {
			expect(read({ ...base, authentication: { adapter: 'local', type: 'jwt' } }).issues).toContain('authentication.type must be apikey, bearer or basic')
			expect(read({ ...base, authentication: { adapter: 'oauth' } }).issues).toContain('authentication.adapter "oauth" is not none, local or jwt')
		})

		test('a transport can have its own authentication', () => {
			const { config } = read({ ...base, transports: { http: { port: 1, authentication: { adapter: 'none' } } }, authentication: { adapter: 'local', type: 'bearer' } })
			expect(config?.transports.http?.authentication).toEqual({ adapter: 'none' })
			expect(config?.authentication.adapter).toBe('local')
		})
	})

	describe('authorization (docs/DATA_GATEWAY_AUTHORIZATION.md §3)', () => {
		const shop = {
			path: 'shop',
			authorization: {
				roles: { 'crm.auditor': { stages: ['default'], maxRows: 50 }, crm: { stages: ['*'], actions: ['script', 'approve'], approval: 'writes' } },
				context: { locationId: { query: 'Locations.filter(p => p.id == value)' } }
			}
		}

		test('what the gateway adds to the roles of λORM of a schema, the roles of the administration and the users', () => {
			const { config, issues, warnings } = read({
				...base,
				orm: { workspacePath: '/w', schemas: [shop] },
				authorization: {
					roles: { admin: { actions: ['roles', 'observability'] } },
					users: {
						ana: { roles: ['shop.crm.auditor', 'admin'], context: { tenant: 7 }, password: 'p', keys: [{ name: 'ci', value: 'k' }] }
					}
				}
			})
			expect(issues).toEqual([])
			expect(warnings).toEqual([])
			expect(config!.orm.schemas[0].authorization).toEqual({
				roles: { 'crm.auditor': { stages: ['default'], actions: [], maxRows: 50 }, crm: { stages: ['*'], actions: ['script', 'approve'], approval: 'writes' } },
				context: { locationId: { query: 'Locations.filter(p => p.id == value)', ttl: 60 } }
			})
			expect(config!.authorization).toEqual({
				roles: { admin: { actions: ['roles', 'observability'] } },
				users: { ana: { roles: ['shop.crm.auditor', 'admin'], context: { tenant: 7 }, password: 'p', keys: [{ name: 'ci', value: 'k' }] } }
			})
		})

		test('what goes where: the actions by kind of role, a role of λORM by its name, several roles by schema', () => {
			const issuesOf = (raw: any) => read({ ...base, ...raw }).issues
			const inShop = (authorization: any) => issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', authorization }] } })
			expect(issuesOf({ authorization: { roles: { admin: { actions: ['script'] } } } }))
				.toEqual(['authorization.roles.admin.actions: script is of a role of a schema (orm.schemas[].authorization.roles)'])
			expect(inShop({ roles: { 'crm.r': { stages: ['default'], actions: ['roles'] } } }))
				.toEqual(['orm.schemas "shop".authorization.roles.crm.r.actions: roles is of a role of the administration (authorization.roles)'])
			expect(inShop({ roles: { r: { actions: ['read'] } } })[0])
				.toBe('orm.schemas "shop".authorization.roles.r.actions: read is given by the role of λORM (infrastructure.views[].roles of the lambdaORM.yaml)')
			expect(inShop({ roles: { r: { permissions: ['p'] } } })[0]).toMatch(/roles.r.permissions: what a role reads and writes is of its role of λORM/)
			expect(inShop({ permissions: { p: { Orders: { read: true } } } })[0]).toMatch(/authorization.permissions: what a role reads and writes is of its role of λORM/)
			expect(inShop({ roles: { default: { actions: ['script'] } } })).toEqual(['orm.schemas "shop".authorization.roles.default: default (default.owner) is the role of every schema, with everything (it is not configured)'])
			expect(inShop({ roles: { 'a.b.c': { actions: ['script'] } } })[0]).toMatch(/"a.b.c" is not a name \(a role of λORM: view.role, or a view\)/)
			expect(inShop({ context: { locationId: { ttl: -1 } } })).toEqual([
				'orm.schemas "shop".authorization.context.locationId.query must be the query that says whether the value is of who calls (with value and context)',
				'orm.schemas "shop".authorization.context.locationId.ttl must be the seconds its answer is kept (an integer, 0 or more)'
			])
			// several roles of λORM in a schema: it chooses which one it works with
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop' }] }, authorization: { users: { ana: { roles: ['shop.crm.a', 'shop.crm.b'] } } } })).toEqual([])
			expect(issuesOf({ authorization: { users: { ana: { view: 'sales', roles: [] } } } })[0]).toMatch(/users.ana.view: the view is part of the role/)
			expect(issuesOf({ authorization: { users: { ana: { roles: ['shop.'] } } } }))
				.toEqual(['authorization.users.ana.roles: "shop." is not <schema>.<view>.<role>, <schema>.<view>.*, <schema>.* nor a role of the administration'])
			// a key without its value (a variable not given) would leave the gateway open
			expect(issuesOf({ authorization: { users: { ana: { roles: [], keys: [{ name: 'k' }] } } } })[0]).toMatch(/keys\[0\].value is not defined/)
			expect(issuesOf({ authorization: { users: { ana: { roles: [], password: '' } } } })[0]).toMatch(/password is not defined/)
			expect(issuesOf({ authorization: { users: { a: { roles: [], keys: [{ name: 'k', value: 'same' }] }, b: { roles: [], keys: [{ name: 'k', value: 'same' }] } } } }))
				.toEqual(['the users "a" and "b" have the same key: a key is of one user'])
		})

		test('the form before 6.0 stops the gateway, saying where each thing goes', () => {
			const issuesOf = (raw: any) => read({ ...base, ...raw }).issues
			expect(issuesOf({ authorization: { stages: 'open' } })).toContain('authorization.stages: the stages are of each role of a schema (orm.schemas[].authorization.roles.<name>.stages)')
			expect(issuesOf({ authorization: { permissions: {} } })).toContain('authorization.permissions: the permissions are of each schema (orm.schemas[].authorization.permissions)')
			expect(issuesOf({ authorization: { roles: { reader: ['read'] } } })).toEqual(['authorization.roles.reader must be { actions }'])
			expect(issuesOf({ authorization: { roles: { r: { permissions: ['read'], views: ['v'] } } } })).toContain('authorization.roles.r.permissions: a role of the administration has only actions; the stages and the permissions are of the roles of a schema (orm.schemas[].authorization.roles)')
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', roles: {} }] } })).toContain('orm.schemas "shop".roles: the roles of a schema go in orm.schemas "shop".authorization.roles')
		})

		test('a user with roles the configuration does not have: said (the state may have them)', () => {
			const { issues, warnings } = read({ ...base, orm: { schemas: [{ ...shop, workspace: '/w/shop' }] }, authorization: { users: { ana: { roles: ['shop.crm.auditor', 'other.default', 'admin'] } } } })
			expect(issues).toEqual([])
			expect(warnings).toEqual([
				"the user \"ana\" has the roles admin, which the configuration doesn't have (they may come from the state of the gateway)",
				"the user \"ana\" has the role other.default, of a schema orm.schemas doesn't have"
			])
		})
	})

	describe('orm', () => {
		test('a workspace is required', () => {
			expect(read({ transports: base.transports }).issues).toContain('orm.workspacePath (or an orm.schemas entry with workspace) is required')
		})

		test('schemas: explicit and adjustments with their overrides; reserved and invalid routes stop', () => {
			const { config, issues } = read({
				...base,
				orm: {
					workspacePath: '/w',
					schemas: [
						{ path: '/iot/v1/', env: { DB: 'x', MISSING: undefined }, transports: ['http'], server: { maxConcurrent: '4', maxStreams: '6', maxResponseBytes: '1MB' }, runtime: { mode: 'process' }, mcp: { maxRows: 10 }, scripts: { enabled: 'true' } },
						{ path: 'accounts/v1', workspace: '/mnt/accounts', authentication: { adapter: 'local', type: 'bearer' } }
					]
				}
			})
			expect(issues).toEqual([])
			expect(config?.orm.schemas[0]).toEqual({
				path: 'iot/v1', env: { DB: 'x' }, transports: ['http'], server: { maxConcurrent: 4, maxStreams: 6, maxResponseBytes: 1048576 },
				runtime: { mode: 'process' }, mcp: { maxRows: 10 }, scripts: { enabled: true }
			})
			expect(config?.orm.schemas[1]).toMatchObject({ path: 'accounts/v1', workspace: '/mnt/accounts', authentication: { adapter: 'local', type: 'bearer' } })
			expect(read({ ...base, orm: { workspacePath: '/w', schemas: [{ path: 'iot/mcp' }, { path: 'a b' }] } }).issues).toEqual([
				'schema path "iot/mcp": "mcp" is reserved',
				'schema path "a b": segment "a b" must be [a-zA-Z0-9_.-]'
			])
			expect(read({ ...base, orm: { workspacePath: '/w', schemas: [{ path: 'x', transports: ['ftp'], runtime: { mode: 'fiber' } }] } }).issues).toEqual([
				'orm.schemas "x".runtime.mode "fiber" is not thread or process',
				'orm.schemas "x": unknown transport "ftp"'
			])
		})
	})

	test('other problems are all listed at once', () => {
		const { issues } = read({ orm: { workspacePath: '/w' }, server: { timeout: 'soon' }, logger: { level: 'loud' }, scripts: { enabled: 'yes' }, transports: { http: { port: 1 } } })
		expect(issues).toEqual([
			'server.timeout "soon" must be an integer >= 1',
			'logger.level "loud" is not error, warn, info or debug',
			'scripts.enabled "yes" must be true or false'
		])
	})

	test('mcp: tools must be names of tools; maxRows 0 = no limit', () => {
		const { config } = read({ ...base, mcp: { tools: { exclude: ['orm_execute_script'] }, maxRows: '0', name: 'iot' } })
		expect(config?.mcp).toEqual({ name: 'iot', tools: { include: [], exclude: ['orm_execute_script'] }, pageSize: 50, maxRows: 0, freeQueries: true, approval: 'none', approvalExpiresMs: 3600000 })
		expect(read({ ...base, mcp: { tools: { include: ['orm_nope'] } } }).issues).toEqual(['mcp.tools.include: unknown tools orm_nope'])
		// a named query (docs/NAMED_QUERIES.md): query_[<namespace>__]<query>; freeQueries false leaves an agent only with them
		const named = read({ ...base, mcp: { freeQueries: false, tools: { exclude: ['query_Reports__internal'] } } })
		expect(named.issues).toEqual([])
		expect(named.config?.mcp).toMatchObject({ freeQueries: false, tools: { exclude: ['query_Reports__internal'] } })
	})

	test('unknown sections are warned', () => {
		const { warnings } = read({ ...base, mcp: {}, runtime: {}, extra: 1 })
		expect(warnings).toEqual(['unknown section "extra" ignored'])
	})

	test('runtime: defaults, threadpool, heartbeat; transports thread / process are not available yet', () => {
		expect(read(base).config?.runtime).toEqual({
			transports: 'shared', schemas: 'thread', maxMemoryMb: 512, workers: 1, checkConnections: true, threadpoolSize: undefined,
			heartbeat: { intervalMs: 5000, timeoutMs: 30000 }, restart: { initialDelayMs: 1000, maxDelayMs: 300000 },
			env: { isolate: true, passthrough: [] }
		})
		const { config, warnings } = read({ ...base, runtime: { transports: 'thread', schemas: 'process', threadpoolSize: '16', env: { isolate: 'false', passthrough: ['KAFKA'] } } })
		expect(config?.runtime).toMatchObject({ transports: 'shared', schemas: 'process', threadpoolSize: 16, env: { isolate: false, passthrough: ['KAFKA'] } })
		expect(warnings[0]).toMatch(/runtime.transports "thread" is not available/)
		expect(read({ ...base, runtime: { heartbeat: { intervalMs: 100, timeoutMs: 50 } } }).issues).toEqual(['runtime.heartbeat.timeoutMs must be greater than intervalMs'])
		expect(read({ ...base, server: { maxResponseBytes: 'huge' } }).issues).toEqual(['server.maxResponseBytes "huge" must be a size (bytes, or like 256MB)'])
	})

	test('approval (docs/MUTATION_APPROVAL.md): mcp.approval and its expiry, per schema; of a role; approve', () => {
		const { config, issues } = read({
			...base,
			mcp: { approval: 'writes', approvalExpires: '30m' },
			orm: {
				workspacePath: '/workspace',
				schemas: [{
					path: 'shop',
					mcp: { approval: 'none' },
					authorization: { roles: { 'app.agent': { stages: ['default'], approval: 'writes' }, 'app.ops': { stages: ['default'], actions: ['approve'] } } }
				}]
			}
		})
		expect(issues).toEqual([])
		expect(config!.mcp).toMatchObject({ approval: 'writes', approvalExpiresMs: 1800000 })
		expect(config!.orm.schemas[0].mcp).toEqual({ approval: 'none' })
		expect(config!.orm.schemas[0].authorization!.roles['app.agent']).toEqual({ stages: ['default'], actions: [], approval: 'writes' })
		expect(read({ ...base, mcp: { approval: 'always' } }).issues).toContain('mcp.approval must be none or writes')
	})
})
