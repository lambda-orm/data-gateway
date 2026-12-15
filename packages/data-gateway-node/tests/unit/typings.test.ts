// The typings of a schema (GET /{schema}/typings): the domain as TypeScript declarations for the editor of queries,
// with the descriptions of its entities, properties and relations as JSDoc (what the editor shows on hover).
import { generateTypings, docOf } from '../../src/lib/application/typings/typingsGenerator'

describe('the typings of a schema', () => {
	const domain: any = {
		entities: [
			{ name: 'Customers', description: 'Who buys', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name' }], relations: [] },
			{
				name: 'Orders', primaryKey: ['id'],
				properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'integer', description: 'Who bought it' }],
				relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id', description: 'The buyer\nof the order' }]
			},
			{ name: 'Orders.details', description: 'Its lines', primaryKey: ['orderId'], properties: [{ name: 'orderId', type: 'integer' }] }
		]
	}

	test('the descriptions as JSDoc: before the interface, its members and the global of a root entity', () => {
		const typings = generateTypings(domain)
		expect(typings).toContain('/** Who buys */\ninterface QryCustomer {')
		expect(typings).toContain('\t/** Who bought it */\n\tcustomerId: number')
		expect(typings).toContain('\t/**\n\t * The buyer\n\t * of the order\n\t */\n\tcustomer: QryCustomer & OneToMany<QryCustomer>')
		expect(typings).toContain('/** Who buys */\ndeclare const Customers: Queryable<QryCustomer>')
		expect(typings).toContain('declare const Orders: Queryable<QryOrder> & { /** Its lines */ details: Queryable<QryOrdersDetail> }')
		// without a description, no comment
		expect(typings).toContain('interface QryOrder {\n\tid: number')
	})

	test('a description can\'t close its comment', () => {
		expect(docOf({ description: 'a */ b' })).toEqual(['/** a *\\/ b */'])
		expect(docOf({ description: '  ' })).toEqual([])
		expect(docOf({})).toEqual([])
	})

	test('the descriptions of an enum and its values', () => {
		const text = generateTypings({ entities: [], enums: [{ name: 'States', description: 'Of an order', values: [{ name: 'open', value: 1, description: 'Not paid' }, { name: 'closed', value: 2 }] }] } as any)
		expect(text).toContain('/** Of an order */\ndeclare enum States {\n\t/** Not paid */\n\topen = 1,\n\tclosed = 2\n}')
	})
})
