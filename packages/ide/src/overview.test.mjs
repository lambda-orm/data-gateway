import assert from 'node:assert/strict'
import test from 'node:test'
import { durationOf, idOf, overviewOf } from './overview.ts'

test('a source is one in its schema, for all the stages that use it; and another one in another schema', () => {
	const sources = names => names.map(name => ({ name }))
	const schema = path => ({ path, status: 'ready', sources: [], stages: [{ name: 'default', sources: sources(['Crm', 'Catalog']) }, { name: 'cqrs', sources: sources(['Insights', 'Crm', 'Crm']) }] })
	const { refs, edges } = overviewOf([{ id: 'a' }, { id: 'off' }], { a: { schemas: [schema('northwind'), schema('other')] } })
	assert.deepEqual([...refs.values()].filter(r => r.kind === 'source').map(r => `${r.schema}.${r.name}`),
		['northwind.Crm', 'northwind.Catalog', 'northwind.Insights', 'other.Crm', 'other.Catalog', 'other.Insights'])
	const crm = idOf({ kind: 'source', connection: 'a', schema: 'northwind', name: 'Crm' })
	assert.equal(edges.filter(e => e.target === crm).length, 2)
	// one that can't be read is there, alone
	assert.ok(refs.has(idOf({ kind: 'connection', connection: 'off' })))
	assert.equal(edges.length, 2 * (1 + 2 + 4))
})

test('how long it has been running, in its two largest units', () => {
	assert.deepEqual([0, 40, 61, 3600, 15120, 273600].map(durationOf), ['0 s', '40 s', '1 min', '1 h', '4 h 12 min', '3 d 4 h'])
})
