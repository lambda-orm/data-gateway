import { describe, expect, test } from 'vitest'
import { fieldMarks, isQueryPlanValue, planDiagram, planDocument, QueryPlanValue } from '../src/domain/queryPlan'

/** the whole metadata of Orders with its customer (an include), as the gateway gives it (docs/METADATA.md) */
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
	test('each box in its swimlane: query, domain, view, mapping, source', () => {
		const d = planDiagram(WHOLE)
		expect(d.complete).toBe(true)
		expect(d.lanes).toEqual(['query', 'domain', 'view', 'mapping', 'source'])
		const lane = (id: string) => d.nodes.find(n => n.id === id)?.lane
		expect(lane('query')).toBe('query')
		expect(lane('sentence:0')).toBe('query')
		expect(lane('sentence:0:clause:filter')).toBe('query')
		expect(lane('sentence:0:filter:0')).toBe('view')
		expect(lane('sentence:0:field:id:domain')).toBe('domain')
		expect(lane('sentence:0:field:id:mapping')).toBe('mapping')
		expect(lane('mapping:main:Orders')).toBe('mapping')
		expect(lane('sentence:0:sql')).toBe('source')
		expect(lane('source:sales')).toBe('source')
		// the email of the customer goes through the domain, the mask of the view and its column
		expect(lane('sentence:0.0:field:email:view')).toBe('view')
		expect(lane('sentence:0.0:field:email:mapping')).toBe('mapping')
		expect(d.nodes.find(n => n.id === 'sentence:0.0:field:email:mapping')?.title).toBe('mail')
		// no box of view for a field without a mask
		expect(lane('sentence:0:field:id:view')).toBeUndefined()
	})

	test('the lines go left to right: from the query through the lanes into what runs in the source', () => {
		const d = planDiagram(WHOLE)
		const edge = (source: string, target: string) => d.edges.find(e => e.source === source && e.target === target)
		expect(edge('query', 'sentence:0')).toBeTruthy()
		expect(edge('sentence:0', 'sentence:0:clause:filter')).toBeTruthy()
		expect(edge('sentence:0:clause:filter', 'sentence:0:clause:map')).toBeTruthy()
		expect(edge('sentence:0:clause:filter', 'sentence:0:filter:0')).toBeTruthy()
		expect(edge('sentence:0:filter:0', 'sentence:0:sql')).toBeTruthy()
		expect(edge('sentence:0:clause:map', 'sentence:0:field:id:domain')).toBeTruthy()
		expect(edge('sentence:0:field:id:domain', 'sentence:0:field:id:mapping')).toBeTruthy()
		expect(edge('sentence:0:field:id:mapping', 'sentence:0:sql')).toBeTruthy()
		expect(edge('sentence:0.0:field:email:domain', 'sentence:0.0:field:email:view')).toBeTruthy()
		expect(edge('sentence:0.0:field:email:view', 'sentence:0.0:field:email:mapping')).toBeTruthy()
		expect(edge('sentence:0', 'mapping:main:Orders')).toBeTruthy()
		expect(edge('mapping:main:Orders', 'sentence:0:sql')).toBeTruthy()
		expect(edge('sentence:0:sql', 'source:sales')).toBeTruthy()
		expect(edge('sentence:0', 'sentence:0.0')?.label).toBe('customer')
		// every line goes to the same lane or one further right
		const order = ['query', 'domain', 'view', 'mapping', 'source', 'memory']
		const at = (id: string) => order.indexOf(d.nodes.find(n => n.id === id)!.lane)
		for (const e of d.edges) expect(at(e.target)).toBeGreaterThanOrEqual(at(e.source))
	})

	test('the detail of each box', () => {
		const d = planDiagram(WHOLE)
		expect(d.nodes.find(n => n.id === 'sentence:0:clause:filter')?.marks).toEqual(['added'])
		expect(d.nodes.find(n => n.id === 'sentence:0.0:clause:map')?.marks).toEqual(['resolved'])
		const mask = d.nodes.find(n => n.id === 'sentence:0.0:field:email:view')!
		expect(mask.marks).toEqual(['mask'])
		expect(mask.detail).toEqual(expect.arrayContaining([{ label: 'viewReadExp', value: 'mask(email)', code: '3xpr' }]))
		expect(d.nodes.find(n => n.id === 'sentence:0.0:field:email:domain')?.marks).toEqual(['pii: email'])
		expect(d.nodes.find(n => n.id === 'sentence:0:sql')?.detail).toEqual(expect.arrayContaining([
			{ label: 'sentence', value: 'SELECT o.id AS "id" FROM sales_orders o WHERE o.customerId = $1', code: 'sql' }
		]))
		expect(d.nodes.find(n => n.id === 'sentence:0')?.detail).toEqual(expect.arrayContaining([{ label: 'context', value: 'context.customer (the view mine)' }]))
	})

	test('without fields; and with the plan alone: sentences, what runs in the sources and in memory', () => {
		expect(planDiagram(WHOLE, { fields: false }).nodes.some(n => n.kind === 'field')).toBe(false)
		const d = planDiagram({ plan: { ...WHOLE.plan!, inMemory: ['transform by Crm.toPerson'] }, metadataError: { name: 'ForbiddenError', message: 'no', status: 403 } })
		expect(d.complete).toBe(false)
		expect(d.lanes).toEqual(['query', 'source', 'memory'])
		expect(d.nodes.map(n => n.kind).sort()).toEqual(['memory', 'query', 'sentence', 'sentence', 'source', 'source', 'sql', 'sql'])
		expect(d.edges.find(e => e.source === 'sentence:0:sql' && e.target === 'memory:0')).toBeTruthy()
		expect(d.nodes.find(n => n.id === 'sentence:0.0:sql')?.detail).toEqual(expect.arrayContaining([{ label: 'source', value: 'crm' }]))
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
