import assert from 'node:assert/strict'
import test from 'node:test'
import { accessOf, contextOf, grantIn, rolesMapOf, viewsOf } from './roles.ts'

const all = { name: '*' }
const views = [
	{ name: 'default', entities: [all], roles: [{ name: 'owner', entities: [{ ...all, read: true, write: true }] }] },
	{ name: 'crm', entities: [{ name: 'Customers' }, { name: 'Orders', filter: 'region == context.region' }], roles: [
		{ name: 'auditor', entities: [{ ...all, read: true }] },
		{ name: 'operator', extends: 'auditor', entities: [{ name: 'Orders', writeExp: 'clerk == context.clerk' }] },
		{ name: 'seller', entities: [{ name: 'Customers', readExp: 'nation == context.nation', properties: [{ name: 'id' }, { name: 'phone', readExp: 'mask(phone)' }, { name: 'name', read: true, write: true }] }] }
	] },
	{ name: 'open' }
]

test('a role adds what its patterns give and what it takes from the one it extends', () => {
	const of = name => Object.fromEntries(accessOf(views[1].roles, name).map(a => [a.entity, a]))
	assert.deepEqual([of('operator')['*'].read, of('operator')['*'].write], [true, false])
	const orders = of('operator').Orders
	assert.deepEqual([orders.read, orders.write, orders.readExp, orders.writeExp], [true, true, undefined, 'clerk == context.clerk'])
	const customers = of('seller').Customers
	assert.deepEqual([customers.read, customers.write], [true, false])
	assert.deepEqual(customers.properties.map(p => [p.name, p.read, p.write]), [['id', true, false], ['phone', true, false], ['name', true, true]])
	// a cycle doesn't hang it
	assert.equal(accessOf([{ name: 'a', extends: 'b', entities: [all] }, { name: 'b', extends: 'a', entities: [] }], 'a').length, 1)
})

test('who has each role: default is default.owner, the wildcards, and the longest schema', () => {
	const users = [{ name: 'root', roles: ['admin', 'iot.default'] }, { name: 'ana', roles: ['iot.crm.*'] }, { name: 'leo', roles: ['iot.crm.seller', 'iot/v1.crm.auditor', 'iot.open'] }, { name: 'any', roles: ['iot.*'] }]
	const { views: found, loose } = viewsOf('iot', ['iot', 'iot/v1'], views, [], [{ role: 'default', config: { actions: ['ddl'] } }, { role: 'crm.seller', config: { maxRows: 5 } }, { role: 'agents.analyst' }], users)
	const role = (view, name) => found.find(v => v.name === view).roles.find(r => r.name === name)
	assert.deepEqual(role('default', 'owner').users, ['root', 'any'])
	assert.deepEqual(role('default', 'owner').granted, { actions: ['ddl'] })
	assert.deepEqual(role('crm', 'seller').users, ['ana', 'leo', 'any'])
	assert.deepEqual(role('crm', 'auditor').users, ['ana', 'any'])
	assert.deepEqual(role('crm', 'seller').context.sort(), ['nation', 'region'])
	assert.deepEqual(found.find(v => v.name === 'open').users, ['leo', 'any'])
	assert.deepEqual(loose, ['agents.analyst'])
	assert.deepEqual(grantIn('/.crm.x', ['', 'iot']), { schema: '', role: 'crm.x' })
	assert.equal(grantIn('admin', ['', 'iot']), undefined)
})

test('default is there although it is not written; without the configuration, the names that are known', () => {
	assert.deepEqual(viewsOf('a', ['a'], [{ name: 'default' }], [], [], []).views.map(v => v.roles.map(r => r.name)), [['owner']])
	assert.deepEqual(viewsOf('a', ['a'], [], [], [], []).views.map(v => v.name), ['default'])
	const { views: named } = viewsOf('a', ['a'], undefined, ['default', 'sales.clerk', 'sales.seller', 'open'], [], [])
	assert.deepEqual(named.map(v => [v.name, v.roles.map(r => r.name)]), [['default', ['owner']], ['sales', ['clerk', 'seller']], ['open', []]])
	// who has only one is not told of default
	assert.deepEqual(viewsOf('a', ['a'], undefined, ['sales.clerk'], [], []).views.map(v => v.name), ['sales'])
	assert.deepEqual(contextOf(undefined), [])
})

test('a view of another schema with the same name is another one', () => {
	const schema = path => ({ path, status: 'ready', defined: true, loose: [], views: viewsOf(path, ['a', 'b'], views, [], [], []).views })
	const { refs, edges } = rolesMapOf([{ id: 'x' }], { x: { schemas: [schema('a'), schema('b')] } })
	assert.equal(refs.size, 1 + 2 * (1 + 3 + 4))
	assert.equal(edges.length, refs.size - 1)
})
