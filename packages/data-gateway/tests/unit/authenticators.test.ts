// Authenticators (docs/DATA_GATEWAY_AUTHORIZATION.md §2): a key or a password of a user gives its principal (its views,
// its roles, its context), anything else a reason (never an exception).
import { ApiKeyAuthenticator, BasicAuthenticator, BearerAuthenticator, NoneAuthenticator, secretEquals } from '../../src/lib/infrastructure/output/auth/authenticators'
import { NodeSecrets } from '../../src/lib/infrastructure/output/auth/secrets'
import { catalogOf } from '../helpers/roles'

const users = catalogOf({
	roles: { admin: { actions: ['roles', 'observability'] } },
	schemas: {
		shop: {
			permissions: { all: { '*': { read: true, write: true } } },
			roles: { writer: { stages: ['default'], permissions: ['all'], actions: ['script'] } }
		}
	},
	users: {
		agent: { views: ['shop.default'], roles: ['shop.writer'], keys: [{ name: 'agent-ci', value: 'k-agent' }] },
		backend: { views: ['shop.sales'], roles: ['shop.writer', 'admin'], keys: [{ name: 'backend', value: 'k-backend' }], context: { tenant: 'acme' } },
		ana: { views: ['shop.default'], roles: ['shop.writer'], password: 'p:ss' },
		hashed: { views: [], roles: [], password: new NodeSecrets().hashPassword('secret'), keys: [{ name: 'kept', hash: new NodeSecrets().hashKey('k-kept') }] }
	}
})

describe('authenticators', () => {
	test('none: anonymous with every permission', async () => {
		const result = await new NoneAuthenticator().authenticate()
		expect(result.valid).toBe(true)
		expect(result.principal?.name).toBe('anonymous')
		expect([...result.principal!.permissions]).toEqual(['read', 'write', 'script', 'queue', 'stageImport'])
	})

	test('bearer: the key of a user; before a schema, the actions of its roles of the administration', async () => {
		const auth = new BearerAuthenticator(users)
		const ok = (await auth.authenticate({ authorization: 'Bearer k-backend' })).principal!
		expect(ok).toMatchObject({ name: 'backend', via: 'bearer', key: 'backend', views: ['shop.sales'], roles: ['shop.writer', 'admin'], context: { tenant: 'acme' } })
		expect([...ok.permissions]).toEqual(['roles', 'observability'])
		for (const authorization of [undefined, '', 'Bearer wrong', 'k-backend', 'Basic k-backend']) {
			const bad = await auth.authenticate({ authorization })
			// recognized: a key was sent (a wrong one); else another method of authentication.methods may take it
			expect(bad).toEqual({ valid: false, reason: 'a valid key is required (Authorization: Bearer <key>)', recognized: authorization === 'Bearer wrong' })
		}
	})

	test('api key, on its header: the user of the key, and the name of the key', async () => {
		const auth = new ApiKeyAuthenticator(users, 'x-api-key')
		expect((await auth.authenticate({ 'x-api-key': 'k-agent' })).principal).toMatchObject({ name: 'agent', key: 'agent-ci', via: 'apikey' })
		expect((await auth.authenticate({ 'x-api-key': ['k-agent'] })).principal?.name).toBe('agent')
		expect([...(await auth.authenticate({ 'x-api-key': 'k-agent' })).principal!.permissions]).toEqual([])
		expect((await auth.authenticate({ authorization: 'Bearer k-agent' })).valid).toBe(false)
		expect((await auth.authenticate({ 'x-api-key': 'k-agent' })).principal?.context).toBeUndefined()
	})

	test('a key kept in the state: by its hash', async () => {
		const auth = new ApiKeyAuthenticator(users)
		expect((await auth.authenticate({ 'x-api-key': 'k-kept' })).principal?.name).toBe('hashed')
		expect((await auth.authenticate({ 'x-api-key': 'k-kep' })).valid).toBe(false)
	})

	test('basic: a user with a password (as it is, or its hash); one that does not exist, refused', async () => {
		const auth = new BasicAuthenticator(users)
		const basic = (text: string) => 'Basic ' + Buffer.from(text).toString('base64')
		expect((await auth.authenticate({ authorization: basic('ana:p:ss') })).principal).toMatchObject({ name: 'ana', via: 'basic' })
		expect((await auth.authenticate({ authorization: basic('ana:wrong') })).valid).toBe(false)
		expect((await auth.authenticate({ authorization: basic('bob:p:ss') })).valid).toBe(false)
		// a user without a password doesn't come in with one
		expect((await auth.authenticate({ authorization: basic('agent:') })).valid).toBe(false)
		expect((await auth.authenticate({ authorization: basic('hashed:secret') })).principal?.name).toBe('hashed')
		expect((await auth.authenticate({ authorization: basic('hashed:Secret') })).valid).toBe(false)
	})

	test('secret comparison', () => {
		expect(secretEquals('abc', 'abc')).toBe(true)
		expect(secretEquals('abc', 'abd')).toBe(false)
		expect(secretEquals('abc', 'abcd')).toBe(false)
		expect(secretEquals('', '')).toBe(true)
	})
})
