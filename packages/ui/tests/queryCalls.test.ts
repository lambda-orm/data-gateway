import { describe, expect, test } from 'vitest'
import { queryCallsFromList, queryCallsOf } from '../src/domain/queryCalls'
import { appCallsOf } from '../src/domain/scriptCompletion'

const domain: any = { entities: [{ name: 'Customers' }, { name: 'Orders' }] }
const CONTENTS = [[
	{ name: 'byName', type: 'query', signature: 'crm.byName(name:string)', body: 'Customers.filter(p => p.name == name)', description: 'by name' },
	{ name: 'f', type: 'folder', content: [{ name: 'spanish', type: 'query', signature: 'crm.spanish(name:string)', body: '  crm.byName(name).filter(p => p.country == "ES")' }] },
	{ name: 'typed', type: 'query', signature: 'typed():Orders', body: 'sales.recent()' },
	{ name: 'unsigned', type: 'query', body: 'Customers' },
	{ name: 'rename', type: 'script', signature: 'crm.rename(id:integer,name:string):integer', body: '1' },
	{ name: 'distance', type: 'expressionFunction', signature: 'geo.distance(a:number,b:number):number', body: '1' }
]]

describe('the queries a query starts from and a script calls (λORM ≥ 7.1)', () => {
	test('of the projects: with a signature, its parameters in order and the entity of its rows (said, or where its body starts)', () => {
		expect(queryCallsOf(CONTENTS, domain)).toEqual([
			{ name: 'crm.byName', params: ['name'], entity: 'Customers', description: 'by name' },
			{ name: 'crm.spanish', params: ['name'], entity: 'Customers' },
			{ name: 'typed', params: [], entity: 'Orders' }
		])
		// a body that starts from itself, or from something unknown: no entity
		expect(queryCallsOf([[{ name: 'loop', type: 'query', signature: 'loop()', body: 'loop().filter(p => p.id > 1)' }]], domain)).toEqual([{ name: 'loop', params: [] }])
	})

	test('as GET /queries lists them: only the ones with a signature', () => {
		expect(queryCallsFromList([
			{ name: 'crm.byName', signature: 'crm.byName(name:string,country:string)', entity: 'Customers' },
			{ name: 'all', entity: 'Customers' }
		])).toEqual([{ name: 'crm.byName', params: ['name', 'country'], entity: 'Customers' }])
	})

	test('what a script calls by its name: the queries and the scripts with a signature', () => {
		expect(appCallsOf(CONTENTS[0]).map(c => c.name)).toEqual(['crm.byName', 'crm.spanish', 'typed', 'crm.rename'])
	})
})
