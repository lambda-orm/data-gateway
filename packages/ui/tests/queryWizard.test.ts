// The query wizard as logic: the tables joined by their relations (each one an include), and of each table its fields,
// their labels, its columns, its filter and its order; the page of the root; what is empty is not applied.
import { describe, expect, test } from 'vitest'
import { emptyWizard, entityNameOf, filterExample, joinOf, keyOf, outputsOf, queryOf, tidy, WizardState, wizardBoxesOf, wizardFromQuery, wizardDomainOf, wizardOf, withAllFields, withField, withoutTable } from '../src/domain/queryWizard'
import { DomainInfo } from '../src/domain/diagram'

// λORM names a relation to one oneToMany (this entity has the key) and a relation to many manyToOne
const domain: DomainInfo = {
	entities: [
		{ name: 'Orders', properties: [{ name: 'id' }, { name: 'customerId' }, { name: 'orderDate' }],
			relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' }, { name: 'details', type: 'manyToOne', from: 'id', entity: 'Orders.details', to: 'orderId' }] },
		{ name: 'Customers', properties: [{ name: 'id' }, { name: 'name' }, { name: 'country' }],
			relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] },
		{ name: 'Orders.details', properties: [{ name: 'orderId' }, { name: 'productId' }, { name: 'quantity' }],
			relations: [{ name: 'product', type: 'oneToMany', from: 'productId', entity: 'Products', to: 'id' }] },
		{ name: 'Products', properties: [{ name: 'id' }, { name: 'name' }, { name: 'categoryId' }],
			relations: [{ name: 'category', type: 'oneToMany', from: 'categoryId', entity: 'Categories', to: 'id' }, { name: 'details', type: 'manyToOne', from: 'id', entity: 'Orders.details', to: 'productId' }] },
		{ name: 'Categories', properties: [{ name: 'id' }, { name: 'name' }], relations: [] }
	]
}

const add = (state: WizardState, entity: string, from?: string): WizardState => {
	const join = joinOf(domain, state, entity, from)
	if (!join) throw new Error(`${entity} can't join`)
	return { ...state, tables: [...state.tables, join] }
}

describe('the query wizard', () => {
	test('the example of a filter is of the entity: its fields and the text of a relation', () => {
		expect(filterExample(domain, 'Products')).toBe('p.category.name == name')
		expect(filterExample(domain, 'Orders')).toBe('p.customer.name == name')
		expect(filterExample(domain, 'Customers')).toBe('p.name == name')
		const priced: DomainInfo = { entities: [{ name: 'Items', primaryKey: ['code'], properties: [{ name: 'code' }, { name: 'price', type: 'decimal' }, { name: 'title' }] }] }
		expect(filterExample(priced, 'Items')).toBe('p.price > 10 && p.title == title')
		expect(filterExample(domain, 'Nope')).toBeUndefined()
	})

	test('only the entity: the query reads it all; what is empty is not applied', () => {
		expect(queryOf(emptyWizard('Orders'), domain)).toBe('Orders')
		expect(queryOf({ ...emptyWizard('Orders'), entities: { Orders: { filter: '  ' } }, page: { number: '2', size: '' } }, domain)).toBe('Orders')
	})

	test('fields, a filter, the order and the page', () => {
		const state: WizardState = { ...emptyWizard('Orders'), entities: { Orders: { fields: ['id', 'orderDate'], filter: 'p.orderDate > from',
			sort: [{ column: 'orderDate', desc: true }, { column: 'id', desc: false }] } }, page: { number: '', size: '20' } }
		expect(queryOf(state, domain)).toBe([
			'Orders',
			'\t.filter(p => p.orderDate > from)',
			'\t.map(p => ({ id: p.id, orderDate: p.orderDate }))',
			'\t.sort(p => [desc(p.orderDate), p.id])',
			'\t.page(1, 20)'
		].join('\n'))
	})

	test('a relation to one: an include of its own with its fields, also two relations away; the map of the root, its fields', () => {
		let state = add(emptyWizard('Orders.details'), 'Products')
		state = add(state, 'Categories')
		state = { ...state, entities: { 'Orders.details': { fields: ['quantity'], sort: [{ column: 'quantity', desc: false }] }, Products: { fields: ['name'] }, Categories: { fields: ['name'] } } }
		expect(outputsOf(state, domain, 'Orders.details').map(c => c.label)).toEqual(['quantity'])
		expect(queryOf(state, domain)).toBe([
			'Orders.details',
			'\t.include(p => p.product.include(q => q.category.map(r => ({ name: r.name }))).map(q => ({ name: q.name })))',
			'\t.map(p => ({ quantity: p.quantity }))',
			'\t.sort(p => p.quantity)'
		].join('\n'))
	})

	test('relations to one and to many: an include each, in one list', () => {
		let state = add(emptyWizard('Orders'), 'Customers')
		state = add(state, 'Orders.details')
		state = add(state, 'Products')
		state = { ...state, entities: { Orders: { fields: ['id'] }, Customers: { fields: ['name'] }, 'Orders.details': { fields: ['quantity'] }, Products: { fields: ['name'] } } }
		expect(state.tables.map(t => `${t.from}.${t.relation}`)).toEqual(['Orders.customer', 'Orders.details', 'Orders.details.product'])
		expect(queryOf(state, domain)).toBe([
			'Orders',
			'\t.include(p => [p.customer.map(q => ({ name: q.name })), p.details.include(q => q.product.map(r => ({ name: r.name }))).map(q => ({ quantity: q.quantity }))])',
			'\t.map(p => ({ id: p.id }))'
		].join('\n'))
	})

	test('a table joins by a relation of any table of the wizard (to one or to many); without one, it can\'t', () => {
		// Categories has no relations: nothing joins it
		expect(joinOf(domain, emptyWizard('Categories'), 'Products')).toBeUndefined()
		let state = add(emptyWizard('Customers'), 'Orders')
		state = add(state, 'Orders.details')
		state = add(state, 'Products')
		state = add(state, 'Categories')
		expect(state.tables.map(t => `${t.from}.${t.relation}`)).toEqual(['Customers.orders', 'Orders.details', 'Orders.details.product', 'Products.category'])
		expect(queryOf({ ...state, entities: { Categories: { fields: ['name'] } } }, domain)).toBe(
			'Customers\n\t.include(p => p.orders.include(q => q.details.include(r => r.product.include(s => s.category.map(t => ({ name: t.name }))))))')
	})

	test('an entity in several parts of the query: each time after the first, relation/entity, with what it reads', () => {
		let state = add(emptyWizard('Orders'), 'Customers')
		// Orders is the root: from Customers it joins again by orders
		state = add(state, 'Orders')
		state = add(state, 'Orders.details')
		state = add(state, 'Products')
		// Orders.details is in the query: from Products (its +) it joins again by details
		state = add(state, 'Orders.details', 'Products')
		expect(state.tables.map(t => `${t.from}.${t.relation} → ${keyOf(t)}`)).toEqual([
			'Orders.customer → Customers', 'Customers.orders → orders/Orders', 'Orders.details → Orders.details',
			'Orders.details.product → Products', 'Products.details → details/Orders.details'
		])
		expect(entityNameOf(state, 'orders/Orders')).toBe('Orders')
		// a relation is included once from a table
		expect(joinOf(domain, state, 'Orders', 'Customers')).toBeUndefined()
		// the name can say the relation (the first time in the query, named as its entity)
		expect(joinOf(domain, emptyWizard('Customers'), 'orders/Orders')).toEqual({ entity: 'Orders', from: 'Customers', relation: 'orders' })
		expect(joinOf(domain, emptyWizard('Customers'), 'nope/Orders')).toBeUndefined()
		state = { ...state, entities: { 'orders/Orders': { fields: ['orderDate'], filter: 'r.orderDate > from' }, Customers: { fields: ['name'] }, 'details/Orders.details': { fields: ['quantity'] } } }
		const query = queryOf(state, domain)
		expect(query).toBe([
			'Orders',
			'\t.include(p => [p.customer.include(q => q.orders.filter(r => r.orderDate > from).map(r => ({ orderDate: r.orderDate }))).map(q => ({ name: q.name })), ' +
				'p.details.include(q => q.product.include(r => r.details.map(s => ({ quantity: s.quantity }))))])'
		].join('\n'))
		// read back as the same wizard, kept and read back too
		const reading = wizardFromQuery(query, domain)
		expect(reading?.unread).toEqual([])
		expect(reading?.state).toEqual(state)
		expect(wizardOf(JSON.parse(JSON.stringify(state)))).toEqual(state)
		// taken out by its name: what it reached goes with it
		expect(withoutTable(state, 'orders/Orders').tables.map(keyOf)).toEqual(['Customers', 'Orders.details', 'Products', 'details/Orders.details'])
		expect(withoutTable(state, 'orders/Orders').entities['orders/Orders']).toBeUndefined()
	})

	test('the domain of the diagram: each table an entity by its name in the wizard; a relation to one already in it offered as relation/entity', () => {
		let state = add(emptyWizard('Orders'), 'Customers')
		state = add(state, 'Orders')
		const drawn = wizardDomainOf(state, domain)
		const of = (name: string) => drawn.entities.find(e => e.name === name)
		expect(of('Orders')?.relations?.map(r => `${r.name} → ${r.entity}`)).toEqual(['customer → Customers', 'details → Orders.details'])
		expect(of('Customers')?.relations?.map(r => `${r.name} → ${r.entity}`)).toEqual(['orders → orders/Orders'])
		// the copy of Orders: its customer, to Customers already in the query, is offered as customer/Customers
		expect(of('orders/Orders')?.properties).toEqual(of('Orders')?.properties)
		expect(of('orders/Orders')?.relations?.map(r => `${r.name} → ${r.entity}`)).toEqual(['customer → customer/Customers', 'details → Orders.details'])
		expect(of('customer/Customers')?.relations).toEqual([])
		// out of the query, without relations
		expect(of('Products')?.relations).toEqual([])
		// what the + offers joins from its box
		expect(joinOf(domain, state, 'customer/Customers', 'orders/Orders')).toEqual({ key: 'customer/Customers', entity: 'Customers', from: 'orders/Orders', relation: 'customer' })
	})

	test('a table taken out takes those reached from it and their fields; the order of the root stays', () => {
		let state = add(emptyWizard('Orders.details'), 'Products')
		state = add(state, 'Categories')
		state = { ...state, entities: { 'Orders.details': { fields: ['quantity'], sort: [{ column: 'quantity', desc: false }] }, Products: { fields: ['name'] }, Categories: { fields: ['name'] } } }
		const out = withoutTable(state, 'Products')
		expect(out.tables).toEqual([])
		expect(out.entities).toEqual({ 'Orders.details': { fields: ['quantity'], sort: [{ column: 'quantity', desc: false }] } })
		expect(withoutTable(state, 'Orders.details')).toBe(state)
	})

	test('kept with a query and read back', () => {
		const state: WizardState = { ...emptyWizard('Orders'), entities: { Orders: { fields: ['id'], labels: { id: 'code' }, columns: [{ label: 'n', expression: 'p.id * 2' }], filter: 'p.id > 1', sort: [{ column: 'n', desc: true }] } }, page: { number: '1', size: '10' } }
		expect(wizardOf(JSON.parse(JSON.stringify(state)))).toEqual(state)
		expect(wizardOf({ root: '' })).toBeUndefined()
		expect(wizardOf('nope')).toBeUndefined()
	})

	test('a query it wrote is read back as the same wizard', () => {
		let state = add(emptyWizard('Orders'), 'Customers')
		state = add(state, 'Orders.details')
		state = add(state, 'Products')
		state = { ...state, entities: { Orders: { fields: ['id', 'orderDate'], filter: 'p.orderDate > from && p.customer.country == "AR"', sort: [{ column: 'orderDate', desc: true }, { column: 'id', desc: false }] },
			Customers: { fields: ['name'] }, Products: { fields: ['name'] } }, page: { number: '2', size: '20' } }
		const reading = wizardFromQuery(queryOf(state, domain), domain)
		expect(reading?.unread).toEqual([])
		expect(reading?.state).toEqual(state)
	})

	test('a query written by hand: other variables, one line, asc and desc as methods', () => {
		const reading = wizardFromQuery('Orders.details.include(x => x.product.map(y => ({ name: y.name }))).filter(o => o.quantity > 5 && o.product.name.startsWith("Ch")).map(d => ({ productId: d.productId, quantity: d.quantity })).sort(d => [d.quantity.desc(), asc(d.productId)]).page(1,10)', domain)
		expect(reading?.unread).toEqual([])
		expect(reading?.state).toEqual({
			root: 'Orders.details', tables: [{ entity: 'Products', from: 'Orders.details', relation: 'product' }],
			entities: { Products: { fields: ['name'] }, 'Orders.details': { fields: ['productId', 'quantity'], filter: 'p.quantity > 5 && p.product.name.startsWith("Ch")', sort: [{ column: 'quantity', desc: true }, { column: 'productId', desc: false }] } },
			page: { number: '1', size: '10' }
		})
	})

	test('what the wizard can\'t show is told, and the rest is read: a filter of an include, a column of the root', () => {
		const reading = wizardFromQuery('Orders.include(p => [p.customer.filter(q => q.country == "AR"), p.details.page(1, 5).map(d => d.quantity)]).map(p => ({ id: p.id, customerName: p.customer.name, ...p })).sort(p => p.total).groupBy(p => p.id)', domain)
		expect(reading?.state.tables.map(t => t.entity)).toEqual(['Customers', 'Orders.details'])
		expect(reading?.state.entities).toEqual({
			Customers: { filter: 'q.country == "AR"' },
			Orders: { fields: ['id'], columns: [{ label: 'customerName', expression: 'p.customer.name' }] }
		})
		expect(reading?.unread).toEqual(['p.details.page(1, 5)', 'p.details.map(d => d.quantity)', '.map(p => ({ ...p }))', '.groupBy(p => p.id)', '.sort(p => p.total)'])
	})

	test('the query of the issue: a field of a relation in the map of the root is a column of its own', () => {
		const devices: DomainInfo = { entities: [
			{ name: 'DeviceModels', properties: [{ name: 'id' }, { name: 'brand' }, { name: 'model' }, { name: 'deviceTypeId' }],
				relations: [{ name: 'devices', type: 'manyToOne', from: 'id', entity: 'Devices', to: 'deviceModelId' }, { name: 'deviceType', type: 'oneToMany', from: 'deviceTypeId', entity: 'DeviceTypes', to: 'id' }] },
			{ name: 'Devices', properties: [{ name: 'id' }, { name: 'name' }, { name: 'serialNumber' }, { name: 'deviceModelId' }], relations: [] },
			{ name: 'DeviceTypes', properties: [{ name: 'id' }, { name: 'name' }], relations: [] }
		] }
		const reading = wizardFromQuery('DeviceModels\n\t.include(p => p.devices.map(q => ({ name: q.name, serialNumber: q.serialNumber })))\n\t.map(p => ({ brand: p.brand, model: p.model, deviceTypeName: p.deviceType.name }))', devices)
		expect(reading?.state.tables).toEqual([{ entity: 'Devices', from: 'DeviceModels', relation: 'devices' }])
		expect(reading?.state.entities).toEqual({
			Devices: { fields: ['name', 'serialNumber'] },
			DeviceModels: { fields: ['brand', 'model'], columns: [{ label: 'deviceTypeName', expression: 'p.deviceType.name' }] }
		})
		expect(reading?.unread).toEqual([])
	})

	test('a query that doesn\'t start from an entity is not read', () => {
		expect(wizardFromQuery('Unknown.map(p => p.id)', domain)).toBeUndefined()
		expect(wizardFromQuery('', domain)).toBeUndefined()
		expect(wizardFromQuery('Orders', domain)).toEqual({ state: emptyWizard('Orders'), unread: [] })
	})

	test('a map with every field of its table is no map: all of them ticked', () => {
		const reading = wizardFromQuery('Customers.include(p => p.orders.map(q => ({ id: q.id, customerId: q.customerId, orderDate: q.orderDate }))).map(p => ({ id: p.id, name: p.name, country: p.country }))', domain)
		expect(reading?.state.entities).toEqual({})
		expect(reading?.state.tables).toEqual([{ entity: 'Orders', from: 'Customers', relation: 'orders' }])
		expect(reading?.unread).toEqual([])
	})

	test('each table its own filter, map with labels and columns, and order; the page only of the root', () => {
		let state = add(emptyWizard('Orders'), 'Orders.details')
		state = add(state, 'Customers')
		state = add(state, 'Products')
		state = {
			...state,
			entities: {
				Orders: { labels: { orderDate: 'when' }, columns: [{ label: 'twice', expression: 'p.id * 2' }], filter: 'p.id > 10', sort: [{ column: 'orderDate', desc: true }] },
				'Orders.details': { fields: ['quantity'], labels: { quantity: 'qty' }, filter: 'q.quantity > 1', sort: [{ column: 'quantity', desc: true }] },
				Customers: { fields: ['name'] },
				Products: { fields: ['name'], sort: [{ column: 'name', desc: false }] }
			},
			page: { number: '', size: '50' }
		}
		expect(queryOf(state, domain)).toBe([
			'Orders',
			'\t.filter(p => p.id > 10)',
			'\t.include(p => [p.details.filter(q => q.quantity > 1).include(q => q.product.map(r => ({ name: r.name })).sort(r => r.name)).map(q => ({ qty: q.quantity })).sort(q => desc(q.qty)), p.customer.map(q => ({ name: q.name }))])',
			'\t.map(p => ({ id: p.id, customerId: p.customerId, when: p.orderDate, twice: p.id * 2 }))',
			'\t.sort(p => desc(p.when))',
			'\t.page(1, 50)'
		].join('\n'))
		// and read back as the same wizard (its tables in the order of the query, the page with its number)
		const reading = wizardFromQuery(queryOf(state, domain), domain)
		expect(reading?.unread).toEqual([])
		expect(reading?.state.entities).toEqual(state.entities)
		expect(queryOf(reading!.state, domain)).toBe(queryOf(state, domain))
	})

	test('a column of its own sorts by its label; a label that is not a name is not used; an empty column is not written', () => {
		const state: WizardState = { ...emptyWizard('Customers'), entities: { Customers: {
			fields: ['name'], labels: { name: 'full name' }, columns: [{ label: 'n', expression: 'p.name.length()' }, { label: 'empty', expression: ' ' }, { label: 'name', expression: 'p.id' }],
			sort: [{ column: 'n', desc: true }, { column: 'gone', desc: false }]
		} } }
		expect(queryOf(state, domain)).toBe('Customers\n\t.map(p => ({ name: p.name, n: p.name.length() }))\n\t.sort(p => desc(p.n))')
		expect(outputsOf(state, domain, 'Customers').map(o => `${o.kind}:${o.key}:${o.label}`)).toEqual(['field:name:name', 'column:n:n'])
		// an order by what the table no longer gives goes
		expect(tidy(state, domain).entities.Customers.sort).toEqual([{ column: 'n', desc: true }])
	})

	test('fields read or left out: every one is no list; the last one stays; the check of all, the primary key', () => {
		const keyed: DomainInfo = { entities: [{ name: 'Items', primaryKey: ['code'], properties: [{ name: 'code' }, { name: 'title' }, { name: 'price' }] }] }
		let state = emptyWizard('Items')
		state = withField(state, keyed, 'Items', 'title', false)
		expect(state.entities.Items.fields).toEqual(['code', 'price'])
		state = withField(state, keyed, 'Items', 'title', true)
		expect(state.entities.Items.fields).toBeUndefined()
		state = withAllFields(state, keyed, 'Items', false)
		expect(state.entities.Items.fields).toEqual(['code'])
		expect(withField(state, keyed, 'Items', 'code', false)).toBe(state)
		// with a column of its own, its last field can go
		const withColumn = { ...state, entities: { Items: { ...state.entities.Items, columns: [{ label: 'one', expression: '1' }] } } }
		expect(withField(withColumn, keyed, 'Items', 'code', false).entities.Items.fields).toEqual([])
		expect(queryOf(withField(withColumn, keyed, 'Items', 'code', false), keyed)).toBe('Items\n\t.map(p => ({ one: 1 }))')
		expect(withAllFields(state, keyed, 'Items', true).entities.Items.fields).toBeUndefined()
	})

	test('a wizard kept before each table had its own filter and order: its filter and order are of the root', () => {
		const old = { root: 'Orders', tables: [{ entity: 'Customers', from: 'Orders', relation: 'customer' }], fields: { Orders: ['id', 'orderDate'], Customers: ['name'], Products: [] },
			filter: 'p.id > 1', sort: [{ column: 'orderDate', desc: true }], page: { number: '', size: '10' }, positions: { Orders: { x: 1, y: 2 } } }
		const state = wizardOf(old)!
		expect(state).toEqual({
			root: 'Orders', tables: [{ entity: 'Customers', from: 'Orders', relation: 'customer' }],
			entities: { Orders: { fields: ['id', 'orderDate'], filter: 'p.id > 1', sort: [{ column: 'orderDate', desc: true }] }, Customers: { fields: ['name'] } },
			page: { number: '', size: '10' }, positions: { Orders: { x: 1, y: 2 } }
		})
		expect(queryOf(state, domain)).toBe([
			'Orders',
			'\t.filter(p => p.id > 1)',
			'\t.include(p => p.customer.map(q => ({ name: q.name })))',
			'\t.map(p => ({ id: p.id, orderDate: p.orderDate }))',
			'\t.sort(p => desc(p.orderDate))',
			'\t.page(1, 10)'
		].join('\n'))
	})

	test('the boxes of the diagram: only the fields read (with their labels), its columns, filter, order; the page in the root', () => {
		const typed: DomainInfo = { entities: domain.entities.map(e => ({ ...e, properties: e.properties!.map(p => ({ ...p, type: 'string', length: 80 })) })) }
		let state = add(emptyWizard('Orders'), 'Customers')
		state = { ...state, entities: {
			Orders: { fields: ['id', 'orderDate'], labels: { orderDate: 'when' }, columns: [{ label: 'twice', expression: 'p.id * 2' }], filter: 'p.id > 10', sort: [{ column: 'orderDate', desc: true }] },
			Customers: { fields: ['name'], filter: 'q.country == "AR"' }
		}, page: { number: '2', size: '20' } }
		const boxes = wizardBoxesOf(state, typed)
		expect(boxes.Orders.map(p => p.label ?? p.name)).toEqual(['id', 'when ← orderDate', 'twice = p.id * 2', 'filter(p => p.id > 10)', 'sort(desc(when))', 'page(2, 20)'])
		expect(boxes.Orders[0]).toMatchObject({ name: 'id', type: 'string', length: 80 })
		expect(boxes.Orders[2].type).toBe('expression')
		expect(boxes.Orders.slice(3).every(p => p.note === '')).toBe(true)
		expect(boxes.Customers.map(p => p.label ?? p.name)).toEqual(['name', 'filter(q => q.country == "AR")'])
	})
})
