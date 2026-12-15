import { describe, expect, test } from 'vitest'
import { fieldMarks, isQueryPlanValue, planDiagram, planDocument, QueryPlanValue } from '../src/domain/queryPlan'

/** the whole metadata of Orders with its customer (an include), as the gateway gives it (docs/pending/METADATA.md) */
const WHOLE: QueryPlanValue = {
	plan: { entity: 'Orders', dialect: 'PostgreSQL', source: 'sales', sentence: 'SELECT …', children: [{ entity: 'Customers', dialect: 'PostgreSQL', source: 'crm', sentence: 'SELECT c …' }] },
	metadata: {
		entity: 'Orders', alias: 'o', clause: 'select', stage: 'default', view: 'mine',
		source: { name: 'sales', dialect: 'PostgreSQL', mapping: 'main' },
		mapping: { name: 'main', entity: 'Orders', table: 'sales_orders' },
		sentence: 'SELECT o.id AS "id" FROM sales_orders o WHERE o.customerId = $1',
		parameters: [{ name: 'context.customer', type: 'any' }],
		clauses: [
			{ name: 'filter', resolved: 'o => o.customerId == context.customer' },
			{ name: 'map', expression: 'o => { id: o.id }' }
		],
		filters: [{ origin: 'view.readFilter', entity: 'Orders', expression: 'customerId == context.customer' }],
		fields: [{ name: 'id', type: 'string', property: 'Orders.id', column: 'id', expression: 'o.id' }],
		context: { required: [['context.customer', 'the view mine']] },
		children: [{
			entity: 'Customers', alias: 'c', clause: 'select',
			source: { name: 'crm', dialect: 'PostgreSQL', mapping: 'main' },
			mapping: { name: 'main', entity: 'Customers', table: 'crm_customers' },
			sentence: 'SELECT c.mail …',
			relation: { name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' },
			clauses: [{ name: 'map', expression: 'c => { email: c.email }', resolved: 'c => { email: mask(c.email) }' }],
			fields: [{ name: 'email', property: 'Customers.email', column: 'mail', pii: 'email', expression: 'c.email', viewReadExp: 'mask(email)', resolved: 'mask(c.email)' }]
		}]
	}
}

describe('the diagram of a plan', () => {
	test('the query, its sentences with their clauses, filters, fields, mappings and sources', () => {
		const d = planDiagram(WHOLE)
		expect(d.complete).toBe(true)
		const ids = d.nodes.map(n => n.id)
		expect(ids).toEqual(expect.arrayContaining([
			'query', 'sentence:0', 'sentence:0.0', 'source:sales', 'source:crm', 'mapping:main:Orders', 'mapping:main:Customers',
			'sentence:0:clause:filter', 'sentence:0:clause:map', 'sentence:0:filter:0', 'sentence:0:field:id', 'sentence:0.0:field:email'
		]))
		const edge = (source: string, target: string) => d.edges.find(e => e.source === source && e.target === target)
		expect(edge('query', 'sentence:0')).toBeTruthy()
		expect(edge('sentence:0', 'sentence:0:clause:filter')).toBeTruthy()
		expect(edge('sentence:0:clause:filter', 'sentence:0:clause:map')).toBeTruthy()
		expect(edge('sentence:0:filter:0', 'sentence:0:clause:filter')).toBeTruthy()
		expect(edge('sentence:0:field:id', 'sentence:0:clause:map')).toBeTruthy()
		expect(edge('sentence:0', 'mapping:main:Orders')).toBeTruthy()
		expect(edge('mapping:main:Orders', 'source:sales')).toBeTruthy()
		expect(edge('sentence:0', 'sentence:0.0')?.label).toBe('customer')
		// a clause λORM added (the filter of the view) and one it changed are marked
		expect(d.nodes.find(n => n.id === 'sentence:0:clause:filter')?.marks).toEqual(['added'])
		expect(d.nodes.find(n => n.id === 'sentence:0.0:clause:map')?.marks).toEqual(['resolved'])
		const email = d.nodes.find(n => n.id === 'sentence:0.0:field:email')!
		expect(email.marks).toEqual(['mask', 'pii: email'])
		expect(email.subtitle).toBe('← mail')
		expect(email.detail).toEqual(expect.arrayContaining([{ label: 'viewReadExp', value: 'mask(email)', code: '3xpr' }, { label: 'column', value: 'mail' }]))
		const sentence = d.nodes.find(n => n.id === 'sentence:0')!
		expect(sentence.detail).toEqual(expect.arrayContaining([
			{ label: 'sentence', value: 'SELECT o.id AS "id" FROM sales_orders o WHERE o.customerId = $1', code: 'sql' },
			{ label: 'context', value: 'context.customer (the view mine)' }
		]))
	})

	test('without fields; and with the plan alone: sentences, sources and what runs in memory', () => {
		expect(planDiagram(WHOLE, { fields: false }).nodes.some(n => n.kind === 'field')).toBe(false)
		const d = planDiagram({ plan: { ...WHOLE.plan!, inMemory: ['transform by Crm.toPerson'] }, metadataError: { name: 'ForbiddenError', message: 'no', status: 403 } })
		expect(d.complete).toBe(false)
		expect(d.nodes.map(n => n.kind).sort()).toEqual(['memory', 'query', 'sentence', 'sentence', 'source', 'source'])
		expect(d.edges.find(e => e.source === 'sentence:0' && e.target === 'memory:0')).toBeTruthy()
		expect(d.nodes.find(n => n.id === 'sentence:0.0')?.detail).toEqual(expect.arrayContaining([{ label: 'source', value: 'crm' }]))
	})

	test('the YAML is the metadata (with what runs in memory), else the plan; a value of plan is told apart', () => {
		expect(planDocument(WHOLE)).toBe(WHOLE.metadata)
		expect(planDocument({ plan: WHOLE.plan })).toBe(WHOLE.plan)
		expect(planDocument({ plan: { entity: 'X', inMemory: ['sort'] }, metadata: { entity: 'X' } })).toEqual({ entity: 'X', inMemory: ['sort'] })
		expect(isQueryPlanValue(WHOLE)).toBe(true)
		expect(isQueryPlanValue({ entity: 'X', sentence: 'S' })).toBe(false)
		expect(fieldMarks({ name: 'x', readMappingExp: 'a', readExp: 'b', writeExp: 'c', default: 'd' })).toEqual(['readMappingExp', 'readExp', 'writeExp', 'default'])
	})
})
