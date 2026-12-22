// What the diagram of a source writes: an entity or a property out with what names it, and what is refused
import { describe, expect, test } from 'vitest'
import { editedDomain, modelPlan, NO_EDITS, withAddedProperty, withoutEntity, withoutProperty } from '../src/domain/modelEditing'

const DOC = {
	domain: {
		entities: [
			{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id' }, { name: 'code' }], uniqueKey: ['code'], indexes: [{ name: 'byCode', fields: ['code'] }], relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] },
			{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id' }, { name: 'customerId' }, { name: 'note' }], relations: [{ name: 'customer', from: 'customerId', entity: 'Customers', to: 'id' }] },
			{ name: 'Special', extends: 'Orders', properties: [{ name: 'extra' }] }
		]
	},
	infrastructure: {
		mappings: [{ name: 'main', entities: [{ name: 'Orders', properties: [{ name: 'customerId', mapping: 'customer_id' }] }] }, { name: 'other', entities: [{ name: 'Customers' }] }],
		views: [
			{ name: 'sales', entities: [{ name: 'Customers' }], roles: [{ name: 'clerk', entities: [{ name: '*', read: true }, { name: 'Orders', properties: [{ name: 'note', read: true }] }] }] }
		]
	}
}
const ops = (plan: ReturnType<typeof modelPlan>) => plan.patches.map(p => `${p.op} ${p.at.join('/')}`)

describe('modelPlan', () => {
	test('nothing edited, nothing written', () => expect(modelPlan(DOC, 'main', NO_EDITS)).toEqual({ patches: [], effects: [], blocked: [] }))

	test('a property out takes the relations of both sides, its indexes and its rows of the mappings', () => {
		const plan = modelPlan(DOC, 'main', withoutProperty(withoutProperty(NO_EDITS, 'Orders', 'customerId'), 'Customers', 'code'))
		expect(plan.blocked).toEqual([])
		expect(plan.effects).toEqual(['Customers.orders', 'Customers/indexes/byCode', 'Customers/uniqueKey', 'Orders.customer'])
		expect(ops(plan)).toEqual(['set domain/entities/Customers', 'set domain/entities/Orders', 'set infrastructure/mappings/main/entities/Orders'])
		expect(plan.patches[0].value).toEqual({ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id' }] })
		expect(plan.patches[2].value).toEqual({ name: 'Orders' })
	})

	test('refused: a key, an inherited property, a base, and what a view or a role would open', () => {
		const why = (edits: Parameters<typeof modelPlan>[2]) => modelPlan(DOC, 'main', edits).blocked.map(b => `${b.why} ${b.name} ${b.of}`)
		expect(why(withoutProperty(NO_EDITS, 'Orders', 'id'))).toEqual(['key id Orders'])
		expect(why(withoutProperty(NO_EDITS, 'Special', 'note'))).toEqual(['inherited note Special'])
		expect(why(withoutEntity(NO_EDITS, 'Orders'))).toEqual(['extended Orders Special'])
		expect(why(withoutEntity(NO_EDITS, 'Customers'))).toEqual(['onlyInView Customers sales'])
		expect(why(withoutProperty(NO_EDITS, 'Orders', 'note'))).toEqual(['onlyInRole Orders.note sales.clerk'])
	})

	test('a property added: its column in the mapping of the source only; taken out again, nothing is left', () => {
		const edits = withAddedProperty(NO_EDITS, 'Customers', { name: 'taxId', type: 'string', column: 'tax_id' })
		const plan = modelPlan(DOC, 'main', edits)
		expect(ops(plan)).toEqual(['set domain/entities/Customers', 'add infrastructure/mappings/main/entities'])
		expect(plan.patches[1].value).toEqual({ name: 'Customers', properties: [{ name: 'taxId', mapping: 'tax_id' }] })
		expect(modelPlan(DOC, 'main', withoutProperty(edits, 'Customers', 'taxId')).patches).toEqual([])
	})

	test('the domain drawn while editing: without what is out nor its relations', () => {
		const drawn = editedDomain(DOC.domain as any, withoutEntity(NO_EDITS, 'Customers'))
		expect(drawn.entities.map(e => e.name)).toEqual(['Orders', 'Special'])
		expect(drawn.entities[0].relations).toEqual([])
	})
})
