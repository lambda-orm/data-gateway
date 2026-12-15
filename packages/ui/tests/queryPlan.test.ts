import { describe, expect, test } from 'vitest'
import { fieldMarks, isQueryPlanValue, planDocument, planLayout, planTables, QueryPlanValue, sentenceLines } from '../src/domain/queryPlan'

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

describe('the tables of a plan', () => {
	test('a table by sentence with its map, its filter, sort and page below, and its mapping beside', () => {
		const plan = planTables(WHOLE)
		expect(plan.complete).toBe(true)
		const table = (id: string) => plan.tables.find(t => t.id === id)!
		const orders = table('query:0')
		expect(orders.title).toBe('Orders')
		expect(orders.rows.map(r => [r.name, r.text, r.column])).toEqual([['id', 'o.id', 'mapping:0:id']])
		// the filter of the view (added) and the clause filter λORM added for it
		expect(orders.sections.map(x => [x.name, x.text, x.marks])).toEqual([
			['filter', 'o.customerId == context.customer', ['added']],
			['view.readFilter', 'customerId == context.customer', ['added']]
		])
		const customers = table('query:0.0')
		expect(customers.depth).toBe(1)
		expect(customers.rows[0]).toMatchObject({ name: 'email', text: 'mask(c.email)', marks: ['mask', 'pii: email'], column: 'mapping:0.0:email' })
		expect(table('mapping:0.0').rows.map(r => r.name)).toEqual(['mail'])
		const link = (from: string, to: string) => plan.links.find(l => l.from === from && l.to === to)
		expect(link('query:0:id', 'mapping:0:id')?.kind).toBe('column')
		expect(link('query:0.0:email', 'mapping:0.0:email')?.kind).toBe('column')
		expect(link('query:0', 'query:0.0')).toMatchObject({ kind: 'include', label: 'customer' })
		// what runs: the sentence of its dialect, then its source
		expect(link('mapping:0', 'dialect:0')?.kind).toBe('sentence')
		expect(link('dialect:0', 'source:sales')?.kind).toBe('source')
		const sql = table('dialect:0')
		expect(sql.title).toBe('PostgreSQL')
		expect(sql.lines).toEqual(['SELECT o.id AS "id"', 'FROM sales_orders o', 'WHERE o.customerId = $1'])
		expect(sql.detail).toEqual(expect.arrayContaining([{ label: 'sentence', value: 'SELECT o.id AS "id" FROM sales_orders o WHERE o.customerId = $1', code: 'sql' }]))
		expect(orders.detail).toEqual(expect.arrayContaining([{ label: 'context', value: 'context.customer (the view mine)' }]))
	})

	test('sort and page are sections of their table', () => {
		const plan = planTables({ metadata: { ...WHOLE.metadata!, children: [], clauses: [
			{ name: 'map', expression: 'o => { id: o.id }' },
			{ name: 'sort', expression: 'o => desc(o.id)' },
			{ name: 'page', expression: '1, 10' }
		], filters: [] } })
		expect(plan.tables[0].sections.map(x => [x.name, x.text])).toEqual([['sort', 'desc(o.id)'], ['page', '1, 10']])
	})

	test('with the plan alone: the sentences, their sources and what runs in memory', () => {
		const plan = planTables({ plan: { ...WHOLE.plan!, inMemory: ['transform by Crm.toPerson'] }, metadataError: { name: 'ForbiddenError', message: 'no', status: 403 } })
		expect(plan.complete).toBe(false)
		expect(plan.tables.map(t => t.kind).sort()).toEqual(['dialect', 'dialect', 'memory', 'query', 'query', 'source', 'source'])
		expect(plan.links.find(l => l.from === 'query:0' && l.to === 'memory:0')).toBeTruthy()
		expect(plan.links.find(l => l.from === 'query:0.0' && l.to === 'dialect:0.0')).toBeTruthy()
		expect(plan.links.find(l => l.from === 'dialect:0.0' && l.to === 'source:crm')).toBeTruthy()
	})

	test('a sentence in lines: SQL before its clauses and at its commas, a pipeline as JSON, the long ones cut', () => {
		expect(sentenceLines('SELECT a, b FROM t t INNER JOIN u u ON u.id = t.u WHERE t.x = $1 ORDER BY a LIMIT 10', 'PostgreSQL'))
			.toEqual(['SELECT a, b', 'FROM t t', 'INNER JOIN u u ON u.id = t.u', 'WHERE t.x = $1', 'ORDER BY a', 'LIMIT 10'])
		const long = sentenceLines(`SELECT ${Array.from({ length: 30 }, (_, i) => `t.column${i} AS "c${i}"`).join(', ')} FROM t`, 'MySQL')
		expect(long.length).toBe(14)
		expect(long[13]).toMatch(/^… \d+ more$/)
		expect(long.every(l => l.length <= 60)).toBe(true)
		expect(sentenceLines('[{"$match":{"a":1}}]', 'MongoDB')).toEqual(['[', ' {', '  "$match": {', '   "a": 1', '  }', ' }', ']'])
	})

	test('the layout: each mapping at the height of its sentence, an include indented, the rows one under the other', () => {
		const plan = planTables(WHOLE)
		const laid = planLayout(plan)
		const box = (id: string) => laid.boxes.get(id)!
		expect(box('mapping:0').y).toBe(box('query:0').y)
		expect(box('mapping:0.0').y).toBe(box('query:0.0').y)
		expect(box('query:0.0').x).toBeGreaterThan(box('query:0').x)
		expect(box('query:0.0').y).toBeGreaterThan(box('query:0').y + box('query:0').height)
		expect(box('mapping:0').x).toBeGreaterThan(box('query:0').x + box('query:0').width)
		expect(box('dialect:0').y).toBe(box('query:0').y)
		expect(box('dialect:0').x).toBeGreaterThan(box('mapping:0').x + box('mapping:0').width)
		expect(box('source:sales').x).toBeGreaterThan(box('dialect:0').x + box('dialect:0').width)
		expect(laid.rowY.get('query:0:id')).toBe(laid.rowY.get('mapping:0:id'))
		expect(laid.lanes.map(l => l.name)).toEqual(['domain', 'mapping', 'dialect', 'source'])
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
