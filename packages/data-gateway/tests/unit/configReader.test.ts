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
			server: { timeout: 120000, requestBodySize: '14MB', maxConcurrent: 64, maxResponseBytes: 268435456 },
			logger: { adapter: 'console', level: 'info' },
			metrics: { enabled: true },
			audit: { enabled: true, includeData: false },
			authentication: { adapter: 'none' },
			rateLimit: { windowMs: 30000, max: 30 },
			scripts: { enabled: false, maxLength: 20000, timeoutMs: 30000, maxIterations: 100000 },
			mcp: { name: 'data-gateway', tools: { include: [], exclude: [] }, pageSize: 50, maxRows: 500 },
			transports: { http: { port: 8080, host: '0.0.0.0', basePath: '', swagger: { enabled: true } } }
		})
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
			expect(config!.transports.mcpHttp).toEqual({ port: 2, host: '0.0.0.0', basePath: '', legacySse: true, stateful: false, maxConnections: 100 })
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
				permissions: { ventas: { Orders: { read: true, write: true, relations: true }, Customers: { read: true } }, todo: { '*': { read: true, write: true } } },
				roles: { auditor: { stages: ['default'], permissions: ['ventas'], maxRows: 50 }, gestor: { stages: ['*'], permissions: ['todo'], actions: ['script', 'approve'], approval: 'writes' } }
			}
		}

		test('the permissions and the roles of a schema, the roles of the administration and the users', () => {
			const { config, issues, warnings } = read({
				...base,
				orm: { workspacePath: '/w', schemas: [shop] },
				authorization: {
					roles: { admin: { actions: ['roles', 'observability'] } },
					users: {
						ana: { views: ['shop.default'], roles: ['shop.auditor', 'admin'], context: { tenant: 7 }, password: 'p', keys: [{ name: 'ci', value: 'k' }] }
					}
				}
			})
			expect(issues).toEqual([])
			expect(warnings).toEqual([])
			expect(config!.orm.schemas[0].authorization).toEqual({
				permissions: { ventas: { Orders: { read: true, write: true, relations: true }, Customers: { read: true, write: false } }, todo: { '*': { read: true, write: true } } },
				roles: { auditor: { stages: ['default'], permissions: ['ventas'], actions: [], maxRows: 50 }, gestor: { stages: ['*'], permissions: ['todo'], actions: ['script', 'approve'], approval: 'writes' } }
			})
			expect(config!.authorization).toEqual({
				roles: { admin: { actions: ['roles', 'observability'] } },
				users: { ana: { views: ['shop.default'], roles: ['shop.auditor', 'admin'], context: { tenant: 7 }, password: 'p', keys: [{ name: 'ci', value: 'k' }] } }
			})
		})

		test('what goes where: the actions by kind of role, a permission of the schema it is in, a view by schema', () => {
			const issuesOf = (raw: any) => read({ ...base, ...raw }).issues
			expect(issuesOf({ authorization: { roles: { admin: { actions: ['script'] } } } }))
				.toEqual(['authorization.roles.admin.actions: script is of a role of a schema (orm.schemas[].authorization.roles)'])
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', authorization: { roles: { r: { stages: ['default'], actions: ['roles'] } } } }] } }))
				.toEqual(['orm.schemas "shop".authorization.roles.r.actions: roles is of a role of the administration (authorization.roles)', 'orm.schemas "shop".authorization.roles.r gives nothing: permissions, actions or both'])
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', authorization: { roles: { r: { stages: ['default'], actions: ['read'] } } } }] } })[0])
				.toBe('orm.schemas "shop".authorization.roles.r.actions: read is given by the permissions (by entity, read and write)')
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', authorization: { roles: { r: { stages: ['default'], permissions: ['nope'] } } } }] } }))
				.toEqual(['orm.schemas "shop".authorization.roles.r.permissions: nope is not in orm.schemas "shop".authorization.permissions'])
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', authorization: { permissions: { p: { Orders: {} } } } }] } }))
				.toEqual(['orm.schemas "shop".authorization.permissions.p.Orders gives nothing: read, write or both'])
			expect(issuesOf({ orm: { workspacePath: '/w', schemas: [{ path: 'shop', authorization: { roles: { 'a.b': { stages: ['default'], actions: ['script'] } } } }] } })[0])
				.toMatch(/"a.b" is not a name \(letters, digits and _ -, no dots\)/)
			expect(issuesOf({ authorization: { users: { ana: { views: ['shop.a', 'shop.b'], roles: [] } } } }))
				.toEqual(['authorization.users.ana.views: two views of the schema "shop" (one by schema)'])
			expect(issuesOf({ authorization: { users: { ana: { view: 'sales', roles: [] } } } }))
				.toEqual(['authorization.users.ana.view: a user has a view by schema: views: [<schema>.<view>]'])
			expect(issuesOf({ authorization: { users: { ana: { views: ['nodot'], roles: [] } } } }))
				.toEqual(['authorization.users.ana.views: "nodot" is not <schema>.<view>'])
			// a key without its value (a variable not given) would leave the gateway open
			expect(issuesOf({ authorization: { users: { ana: { views: [], roles: [], keys: [{ name: 'k' }] } } } })[0]).toMatch(/keys\[0\].value is not defined/)
			expect(issuesOf({ authorization: { users: { ana: { views: [], roles: [], password: '' } } } })[0]).toMatch(/password is not defined/)
			expect(issuesOf({ authorization: { users: { a: { views: [], roles: [], keys: [{ name: 'k', value: 'same' }] }, b: { views: [], roles: [], keys: [{ name: 'k', value: 'same' }] } } } }))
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

		test('a user with roles or views the configuration does not have: said (the state may have them)', () => {
			const { issues, warnings } = read({ ...base, orm: { schemas: [{ ...shop, workspace: '/w/shop' }] }, authorization: { users: { ana: { views: ['shop.default', 'other.default'], roles: ['shop.nope', 'admin'] } } } })
			expect(issues).toEqual([])
			expect(warnings).toEqual([
				"the user \"ana\" has the roles shop.nope, admin, which the configuration doesn't have (they may come from the state of the gateway)",
				"the user \"ana\" has the views other.default of schemas orm.schemas doesn't have"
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
						{ path: '/iot/v1/', env: { DB: 'x', MISSING: undefined }, transports: ['http'], server: { maxConcurrent: '4', maxResponseBytes: '1MB' }, runtime: { mode: 'process' }, mcp: { maxRows: 10 }, scripts: { enabled: 'true' } },
						{ path: 'accounts/v1', workspace: '/mnt/accounts', authentication: { adapter: 'local', type: 'bearer' } }
					]
				}
			})
			expect(issues).toEqual([])
			expect(config?.orm.schemas[0]).toEqual({
				path: 'iot/v1', env: { DB: 'x' }, transports: ['http'], server: { maxConcurrent: 4, maxResponseBytes: 1048576 },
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
		// a named query (docs/NAMED_QUERIES.md): query_<name>; freeQueries false leaves an agent only with them
		const named = read({ ...base, mcp: { freeQueries: false, tools: { exclude: ['query_internalReport'] } } })
		expect(named.issues).toEqual([])
		expect(named.config?.mcp).toMatchObject({ freeQueries: false, tools: { exclude: ['query_internalReport'] } })
	})

	test('unknown sections are warned', () => {
		const { warnings } = read({ ...base, mcp: {}, runtime: {}, extra: 1 })
		expect(warnings).toEqual(['unknown section "extra" ignored'])
	})

	test('runtime: defaults, threadpool, heartbeat; transports thread / process are not available yet', () => {
		expect(read(base).config?.runtime).toEqual({
			transports: 'shared', schemas: 'thread', maxMemoryMb: 512, checkConnections: true, threadpoolSize: undefined,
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
					authorization: { permissions: { all: { '*': { read: true, write: true } } }, roles: { agent: { stages: ['default'], permissions: ['all'], approval: 'writes' }, ops: { stages: ['default'], permissions: ['all'], actions: ['approve'] } } }
				}]
			}
		})
		expect(issues).toEqual([])
		expect(config!.mcp).toMatchObject({ approval: 'writes', approvalExpiresMs: 1800000 })
		expect(config!.orm.schemas[0].mcp).toEqual({ approval: 'none' })
		expect(config!.orm.schemas[0].authorization!.roles.agent).toEqual({ stages: ['default'], permissions: ['all'], actions: [], approval: 'writes' })
		expect(read({ ...base, mcp: { approval: 'always' } }).issues).toContain('mcp.approval must be none or writes')
	})
})
