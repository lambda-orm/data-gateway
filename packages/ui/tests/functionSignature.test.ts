import { describe, expect, test } from 'vitest'
import { callNameOf, parameterPathsOf, parseSignature, signatureCompletions, signatureProblemsOf, templateCompletions } from '../src/domain/functionSignature'

const domain: any = {
	entities: [{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name', type: 'string' }], relations: [{ name: 'orders', type: 'manyToOne', entity: 'Orders' }] }],
	abstracts: [{ name: 'PersonName', abstract: true, properties: [{ name: 'title', type: 'string' }, { name: 'firstname', type: 'string' }, { name: 'lastname', type: 'string' }] }],
	enums: [{ name: 'Status', values: [] }]
}

describe('the signature of a function', () => {
	test('parsed: its name, its parameters with their types, its result', () => {
		expect(parseSignature('distance(a:number, b:number):number')).toEqual({ name: 'distance', params: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], returnType: 'number' })
		expect(parseSignature('now()')).toEqual({ name: 'now', params: [] })
		expect(parseSignature('labels(c:Customers[]):string[]')?.params[0].type).toBe('Customers[]')
		expect(parseSignature('distance(a, b)')).toBeUndefined()
		expect(parseSignature('not a signature')).toBeUndefined()
	})

	test('with a namespace or without one (global, λORM ≥ 7): the name it is called by', () => {
		expect(parseSignature('geo.distance(a:number, b:number):number')).toEqual({ name: 'distance', namespace: 'geo', params: [{ name: 'a', type: 'number' }, { name: 'b', type: 'number' }], returnType: 'number' })
		expect(parseSignature('a.b.distance(a:number)')).toBeUndefined()
		expect(callNameOf('geo.distance(a:number):number', 'distance')).toBe('geo.distance')
		expect(callNameOf('distance(a:number):number', 'distance')).toBe('distance')
		// a query without a signature: its name, global
		expect(callNameOf(undefined, 'byName')).toBe('byName')
	})

	test('the suggestions: the types after a colon (λORM\'s, the entities, the enums); the whole form on an empty line', () => {
		const types = signatureCompletions('f(a:', 5, domain).map(c => c.label)
		expect(types).toEqual(expect.arrayContaining(['string', 'integer', 'Customers', 'Status']))
		expect(signatureCompletions('f(a:x):', 8, domain).map(c => c.label)).toContain('decimal')
		expect(signatureCompletions('', 1, domain, 'distance')[0]).toMatchObject({ snippet: true, insertText: expect.stringContaining('distance(') })
		expect(signatureCompletions('f(a', 4, domain)).toEqual([])
	})

	test('what a template can use: the parameters, and of an entity its properties and its relations', () => {
		const paths = parameterPathsOf(parseSignature('f(c:Customers, n:integer):string'), domain)
		expect(paths).toEqual(['c', 'c.id', 'c.name', 'c.orders', 'n'])
		expect(templateCompletions('LOWER(', 7, paths).map(c => c.insertText)).toContain('{c.name}')
		expect(templateCompletions('LOWER({', 8, paths).map(c => c.insertText)).toContain('c.name}')
	})

	test('an abstract entity: a type of the signature, and its properties what the function can use', () => {
		expect(signatureCompletions('fullname(person:', 17, domain)).toContainEqual(expect.objectContaining({ label: 'PersonName', detail: 'abstract' }))
		const paths = parameterPathsOf(parseSignature('fullname(person:PersonName):string'), domain)
		expect(paths).toEqual(['person', 'person.title', 'person.firstname', 'person.lastname'])
	})
})

describe('the signature of a query (λORM ≥ 7)', () => {
	test('its result, optional, an entity: only the entities after its parentheses; the form without one', () => {
		expect(signatureCompletions('byName(name:', 13, domain, 'byName', true).map(c => c.label)).toContain('string')
		expect(signatureCompletions('byName(name:string):', 21, domain, 'byName', true).map(c => c.label)).toEqual(['Customers'])
		expect(signatureCompletions('', 1, domain, 'byName', true)[0].label).toBe('byName(param:type)')
	})

	test('what λORM refuses, before saving: a result that isn\'t an entity, a namespace taken, unknown types', () => {
		const problems = (text: string, query = true) => signatureProblemsOf(parseSignature(text)!, query, domain)
		expect(problems('byName(name:string)')).toEqual([])
		expect(problems('byName(name:string):Customers')).toEqual([])
		expect(problems('byName(name:string):string')).toEqual([{ kind: 'queryResultNotEntity', type: 'string' }])
		expect(problems('byName(name:string):PersonName')).toEqual([{ kind: 'queryResultNotEntity', type: 'PersonName' }])
		// the name of a view, yes (base ≥ 6.0.1)
		expect(problems('crm.byName(name:string)')).toEqual([])
		expect(problems('Customers.byName(name:string)')).toEqual([{ kind: 'namespaceTaken', namespace: 'Customers' }])
		expect(problems('orm.byName(name:string)')).toEqual([{ kind: 'namespaceTaken', namespace: 'orm' }])
		expect(problems('sales.byName(name:string)')).toEqual([])
		expect(problems('byName(c:Customer)')).toEqual([{ kind: 'unknownTypes', types: ['Customer'] }])
		expect(problems('labels(c:Customers[]):string', false)).toEqual([])
	})
})
