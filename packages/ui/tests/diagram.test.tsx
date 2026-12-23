import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DomainInfo, edgesOf, foreignKeysOf, hubOf, neighbourhood, typeText, boxSize, routeOrthogonal } from '../src/domain/diagram'
import { elkLayout, LayoutPort } from '../src/infrastructure/elkLayout'
import { DomainDiagram } from '../src/components/DomainDiagram'
import { QueryTabs } from '../src/components/QueryTabs'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

// Northwind-like: Orders has details (manyToOne, a list) and a customer (oneToMany, one row); the details point back
const DOMAIN: DomainInfo = {
	entities: [
		{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'string', required: true }, { name: 'name', type: 'string', length: 80 }], relations: [] },
		{
			name: 'Orders', primaryKey: ['id'],
			properties: [{ name: 'id', type: 'integer', autoIncrement: true, required: true }, { name: 'customerId', type: 'string' }],
			relations: [
				{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' },
				{ name: 'details', type: 'manyToOne', from: 'id', entity: 'OrderDetails', to: 'orderId' }
			]
		},
		{
			name: 'OrderDetails', primaryKey: ['orderId', 'productId'],
			properties: [{ name: 'orderId', type: 'integer' }, { name: 'productId', type: 'integer' }],
			relations: [
				{ name: 'order', type: 'oneToMany', from: 'orderId', entity: 'Orders', to: 'id' },
				{ name: 'product', type: 'oneToMany', from: 'productId', entity: 'Products', to: 'id' }
			]
		},
		{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }], relations: [] },
		{ name: 'Lonely', properties: [{ name: 'x', type: 'boolean' }] },
		{ name: 'Base', abstract: true, properties: [{ name: 'created', type: 'dateTime' }] },
		{ name: 'Extended', extends: 'Base', properties: [{ name: 'y', type: 'integer' }] }
	]
}

describe('diagram (domain)', () => {
	test('one line per relation, both sides together; foreign keys; inheritance', () => {
		const edges = edgesOf(DOMAIN)
		expect(edges.map(e => e.id).sort()).toEqual([
			'extends:Base>Extended',
			'rel:Customers.id>Orders.customerId',
			'rel:Orders.id>OrderDetails.orderId',
			'rel:Products.id>OrderDetails.productId'
		])
		expect(edges.find(e => e.id === 'rel:Orders.id>OrderDetails.orderId')?.names).toEqual(['Orders.details', 'OrderDetails.order'])
		expect(edges.find(e => e.id === 'rel:Customers.id>Orders.customerId')?.childCardinality).toBe('N')
		expect([...foreignKeysOf(edges).get('OrderDetails')!]).toEqual(['orderId', 'productId'])
	})

	test('neighbours, hub, type text and box size', () => {
		const edges = edgesOf(DOMAIN)
		expect(hubOf(DOMAIN, edges)).toBe('OrderDetails')
		expect([...neighbourhood(DOMAIN, edges, 'Customers', 1)].sort()).toEqual(['Customers', 'Orders'])
		expect([...neighbourhood(DOMAIN, edges, 'Customers', 2)].sort()).toEqual(['Customers', 'OrderDetails', 'Orders'])
		expect(neighbourhood(DOMAIN, edges, 'Customers', 'all').size).toBe(7)
		expect(typeText({ name: 'id', type: 'integer', autoIncrement: true })).toBe('integer · auto')
		expect(typeText({ name: 'name', type: 'string', length: 80 })).toBe('string(80)')
		expect(boxSize(DOMAIN.entities[0], true).height).toBeLessThan(boxSize(DOMAIN.entities[0], false).height)
	})

	test('lines between boxes placed by hand: at the rows of the fields, and where a line was moved to', () => {
		const edges = edgesOf(DOMAIN).filter(e => e.id === 'rel:Customers.id>Orders.customerId')
		const entities = new Map(DOMAIN.entities.map(e => [e.name, e]))
		const boxes = new Map([['Customers', { x: 0, y: 0, width: 150, height: 70 }], ['Orders', { x: 300, y: 100, width: 150, height: 70 }]])
		// from the right of Customers at its row "id" (1st) to the left of Orders at "customerId" (2nd)
		expect(routeOrthogonal(edges, boxes, entities, false).get(edges[0].id)).toEqual([{ x: 150, y: 39 }, { x: 225, y: 39 }, { x: 225, y: 157 }, { x: 300, y: 157 }])
		// moved to x 500: it leaves Customers by the right and enters Orders by the right
		expect(routeOrthogonal(edges, boxes, entities, false, { [edges[0].id]: 500 }).get(edges[0].id)).toEqual([{ x: 150, y: 39 }, { x: 500, y: 39 }, { x: 500, y: 157 }, { x: 450, y: 157 }])
	})

	test('ELK places every box and routes every line', async () => {
		const edges = edgesOf(DOMAIN)
		const result = await elkLayout({
			nodes: DOMAIN.entities.map(e => ({ id: e.name, ...boxSize(e, false) })),
			edges: edges.map(e => ({ id: e.id, source: e.parent, target: e.child }))
		})
		expect(result.nodes.size).toBe(7)
		expect(result.edges.get('rel:Customers.id>Orders.customerId')!.length).toBeGreaterThanOrEqual(2)
		// parents on the left
		expect(result.nodes.get('Customers')!.x).toBeLessThan(result.nodes.get('Orders')!.x)
	}, 20000)
})

/** A layout without ELK: a row of boxes, straight lines */
const rowLayout: LayoutPort = async ({ nodes, edges }) => {
	const at = new Map(nodes.map((n, i) => [n.id, { x: i * 300, y: 0 }]))
	return { nodes: at, edges: new Map(edges.map(e => [e.id, [at.get(e.source)!, at.get(e.target)!]])), width: nodes.length * 300, height: 200 }
}

class DomainApi extends FakeApi {
	async domain () { return DOMAIN }
}

describe('DomainDiagram', () => {
	test('labels: the tables and columns shown, the names still the keys; marks: missing and differs, with what differs', async () => {
		const { container } = render(<DomainDiagram api={new DomainApi()} schema="northwind/v1" layout={rowLayout} entities={['Customers', 'Orders']}
			labels={{ entities: { Customers: 'customers', Orders: 'orders' }, fields: { Orders: { customerId: 'customer_id' } } }}
			marks={{ Customers: { mark: 'differs', differences: ['column name: string(80) in the database, string(60) in the model'] }, Orders: { mark: 'missing', differences: ['missing in the database'] } }} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-entity').length).toBe(2))
		const orders = container.querySelector('.lw-diagram-svg [data-entity="Orders"]')!
		expect(orders.textContent).toContain('orders')
		expect(orders.textContent).toContain('customer_id')
		expect(orders.textContent).not.toContain('customerId')
		expect(orders.querySelector('.lw-mark-missing')).toBeTruthy()
		expect(orders.querySelector('title')!.textContent).toContain('missing in the database')
		const customers = container.querySelector('.lw-diagram-svg [data-entity="Customers"]')!
		expect(customers.querySelector('.lw-mark-differs')).toBeTruthy()
		expect(customers.querySelector('title')!.textContent).toContain('string(60) in the model')
	})

	test('the outline: hidden at first; its button shows the whole drawing small with a frame on what the view shows, and hides it', async () => {
		const { container } = render(<DomainDiagram api={new DomainApi()} schema="northwind/v1" layout={rowLayout} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-entity').length).toBeGreaterThan(0))
		expect(container.querySelector('.lw-outline')).toBeNull()
		const button = screen.getByRole('button', { name: 'outline: the whole diagram' })
		fireEvent.click(button)
		expect(button.getAttribute('aria-pressed')).toBe('true')
		const outline = container.querySelector('.lw-outline')!
		expect(outline.querySelectorAll('.lw-entity').length).toBe(container.querySelectorAll('.lw-diagram-svg .lw-entity').length)
		expect(outline.querySelector('.lw-outline-frame')).toBeTruthy()
		fireEvent.click(button)
		expect(container.querySelector('.lw-outline')).toBeNull()
	})

	test('starts on the hub and its neighbours; a click moves the focus, a double click queries', async () => {
		const onQuery = vi.fn()
		const { container } = render(<DomainDiagram api={new DomainApi()} schema="northwind/v1" layout={rowLayout} onQuery={onQuery} />)
		await waitFor(() => expect(container.querySelectorAll('[data-entity]')).toHaveLength(3))
		expect([...container.querySelectorAll('[data-entity]')].map(e => e.getAttribute('data-entity')).sort()).toEqual(['OrderDetails', 'Orders', 'Products'])
		expect(screen.getByText('entities: 3 · relations: 2')).toBeTruthy()
		// a row: PK / FK, the icon of its type (its whole type as its title), its name
		expect(container.querySelector('[data-entity=Orders]')!.textContent).toContain('FKstringcustomerId')
		const row = container.querySelector('[data-entity=Orders] [data-field=customerId]')!
		const xOf = (el: Element | null) => Number(el?.getAttribute('x'))
		const [tag, name] = [...row.querySelectorAll(':scope > text')]
		expect(xOf(tag)).toBeLessThan(xOf(row.querySelector('svg')))
		expect(xOf(row.querySelector('svg'))).toBeLessThan(xOf(name))
		fireEvent.click(container.querySelector('[data-entity=Orders]')!)
		await waitFor(() => expect(container.querySelector('[data-entity=Customers]')).toBeTruthy())
		fireEvent.doubleClick(container.querySelector('[data-entity=Customers]')!)
		expect(onQuery).toHaveBeenCalledWith('northwind/v1', 'Customers')
		fireEvent.click(screen.getByRole('button', { name: 'Options' }))
		fireEvent.change(screen.getByRole('combobox', { name: 'depth' }), { target: { value: 'all' } })
		await waitFor(() => expect(container.querySelectorAll('[data-entity]')).toHaveLength(7))
		expect(container.querySelectorAll('[data-edge]')).toHaveLength(4)
	})

	test('the options of the diagram of an entity, several at once: relation names, related entities, extended entities', async () => {
		// as Ilusor: the completed domain without extends nor abstracts; the lambdaORM.yaml with Areas → Located → Audited
		const completed: DomainInfo = {
			entities: [
				{ name: 'Locations', primaryKey: ['id'], properties: [{ name: 'id', type: 'string' }], relations: [] },
				{ name: 'Areas', primaryKey: ['locationId', 'code'], properties: [{ name: 'code', type: 'string' }, { name: 'locationId', type: 'string' }, { name: 'createdAt', type: 'dateTime' }],
					relations: [{ name: 'location', type: 'oneToMany', from: 'locationId', entity: 'Locations', to: 'id' }] },
				{ name: 'Zones', primaryKey: ['locationId', 'code'], properties: [{ name: 'code', type: 'string' }, { name: 'locationId', type: 'string' }, { name: 'createdAt', type: 'dateTime' }],
					relations: [{ name: 'location', type: 'oneToMany', from: 'locationId', entity: 'Locations', to: 'id' }] }
			]
		}
		const source = [
			{ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', type: 'dateTime' }] },
			{ name: 'Located', abstract: true, extends: 'Audited', properties: [{ name: 'locationId' }], relations: [{ name: 'location', type: 'oneToMany', from: 'locationId', entity: 'Locations', to: 'id' }] },
			{ name: 'Areas', extends: 'Located', properties: [{ name: 'code' }] },
			{ name: 'Zones', extends: 'Located', properties: [{ name: 'code' }] },
			{ name: 'Locations', properties: [{ name: 'id' }] }
		]
		class IlusorApi extends FakeApi { async domain () { return completed } }
		const { container } = render(<DomainDiagram api={new IlusorApi()} schema="ilusor" layout={rowLayout} focus="Areas" options source={source as any} />)
		const shown = () => [...container.querySelectorAll('.lw-diagram-svg [data-entity]')].map(e => e.getAttribute('data-entity')).sort()
		// at first: the entity, its related ones and the entities it extends, up its chain (not the other entities of the same
		// base: Zones), with the names of the relations
		await waitFor(() => expect(shown()).toEqual(['Areas', 'Audited', 'Located', 'Locations']))
		expect([...container.querySelectorAll('.lw-line-name')].map(t => t.textContent)).toEqual(['location'])
		// the icon of the options opens its form: what the boxes show, and the choices, several at once (the names too)
		const optionsButton = screen.getByRole('button', { name: 'Options' })
		expect(optionsButton.getAttribute('title')).toBe('Options')
		fireEvent.click(optionsButton)
		expect(within(screen.getByRole('dialog', { name: 'Options' })).getByRole('combobox', { name: 'show' })).toBeTruthy()
		const group = screen.getByRole('group', { name: 'options' })
		const option = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
		expect([...group.querySelectorAll('label')].map(l => l.textContent?.trim())).toEqual(['relation names', 'show descriptions', 'related entities', 'extended entities'])
		expect([option('relation names').checked, option('related entities').checked, option('extended entities').checked]).toEqual([true, true, true])
		expect([...container.querySelectorAll('[data-edge^="extends:"]')].map(e => e.getAttribute('data-edge')).sort()).toEqual(['extends:Audited>Located', 'extends:Located>Areas'])
		expect(container.querySelector('[data-entity=Located]')!.textContent).toContain('Located : Audited «abstract»')
		// an abstract one is drawn apart: its class, a dashed border, «abstract»; a concrete one is not
		const located = container.querySelector('.lw-diagram-svg [data-entity=Located]')!
		expect(located.classList.contains('lw-abstract')).toBe(true)
		expect(located.querySelector('rect')!.getAttribute('stroke-dasharray')).toBe('5 3')
		const areas = container.querySelector('.lw-diagram-svg [data-entity=Areas]')!
		expect(areas.classList.contains('lw-abstract')).toBe(false)
		expect(areas.querySelector('rect')!.getAttribute('stroke-dasharray')).toBeNull()
		expect(areas.textContent).not.toContain('«abstract»')
		// without its related ones, and with them again
		fireEvent.click(option('related entities'))
		await waitFor(() => expect(shown()).toEqual(['Areas', 'Audited', 'Located']))
		fireEvent.click(option('related entities'))
		await waitFor(() => expect(shown()).toEqual(['Areas', 'Audited', 'Located', 'Locations']))
		// without the entities it extends: the entity and its related ones
		fireEvent.click(option('extended entities'))
		await waitFor(() => expect(shown()).toEqual(['Areas', 'Locations']))
		fireEvent.click(option('extended entities'))
		fireEvent.click(option('relation names'))
		await waitFor(() => expect(container.querySelector('.lw-line-name')).toBeNull())
		// open, it closes on a click outside it
		fireEvent.pointerDown(document.body)
		expect(screen.queryByRole('dialog', { name: 'Options' })).toBeNull()
		expect(optionsButton.getAttribute('aria-expanded')).toBe('false')
	})

	test('each row: the icon of the kind of its type, its whole type on hover, not as text', async () => {
		const { container } = render(<DomainDiagram api={new DomainApi()} schema="northwind/v1" layout={rowLayout} entities={['Customers', 'Orders', 'Lonely']} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(3))
		const icon = (entity: string, field: string) => container.querySelector(`.lw-diagram-svg [data-entity=${entity}] [data-field=${field}] [data-type-kind]`)!
		expect(icon('Customers', 'name').getAttribute('data-type-kind')).toBe('string')
		expect(icon('Customers', 'name').querySelector('title')!.textContent).toBe('string(80)')
		expect(icon('Orders', 'id').getAttribute('data-type-kind')).toBe('key')
		expect(icon('Orders', 'id').querySelector('title')!.textContent).toBe('integer · auto')
		expect(icon('Lonely', 'x').getAttribute('data-type-kind')).toBe('boolean')
		// the type is not written in the row: only its tooltip says it
		const texts = [...container.querySelectorAll('.lw-diagram-svg [data-entity=Customers] text')].map(t => t.textContent)
		expect(texts.some(t => t?.includes('string'))).toBe(false)
	})

	test('a box selected opens its fields on the right: the ones unchecked leave the box, by entity; Esc or × closes it', async () => {
		const changes: unknown[] = []
		const api = new DomainApi()
		const Harness = () => {
			const [hidden, setHidden] = React.useState<Record<string, string[]> | undefined>({ Orders: ['customerId'] })
			return <DomainDiagram api={api} schema="northwind/v1" layout={rowLayout} entities={['Customers', 'Orders']} onPositionsChange={() => undefined}
				hiddenFields={hidden} onHiddenFieldsChange={h => { changes.push(h); setHidden(h) }} />
		}
		const { container } = render(<Harness />)
		const row = (entity: string, field: string) => container.querySelector(`.lw-diagram-svg [data-entity=${entity}] [data-field=${field}]`)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(2))
		// a saved diagram that hides a field: its box without it; an older one (no map) shows them all
		expect(row('Orders', 'customerId')).toBeNull()
		expect(row('Orders', 'id')).toBeTruthy()
		expect(screen.queryByRole('complementary')).toBeNull()
		fireEvent.click(container.querySelector('.lw-diagram-svg [data-entity=Customers]')!)
		const panel = screen.getByRole('complementary', { name: 'Fields of Customers' })
		expect(within(panel).getAllByRole('checkbox').map(c => (c as HTMLInputElement).checked)).toEqual([true, true, true])
		fireEvent.click(within(panel).getByRole('checkbox', { name: /name/ }))
		await waitFor(() => expect(row('Customers', 'name')).toBeNull())
		expect(changes.at(-1)).toEqual({ Orders: ['customerId'], Customers: ['name'] })
		// the same panel: the focus stays on its checks
		expect(panel.isConnected).toBe(true)
		// the other box: its own fields
		fireEvent.click(container.querySelector('.lw-diagram-svg [data-entity=Orders]')!)
		const orders = screen.getByRole('complementary', { name: 'Fields of Orders' })
		expect((within(orders).getByRole('checkbox', { name: /customerId/ }) as HTMLInputElement).checked).toBe(false)
		fireEvent.click(within(orders).getByRole('checkbox', { name: 'all / none' }))
		await waitFor(() => expect(row('Orders', 'customerId')).toBeTruthy())
		expect(changes.at(-1)).toEqual({ Customers: ['name'] })
		fireEvent.keyDown(within(orders).getByRole('checkbox', { name: 'all / none' }), { key: 'Escape' })
		expect(screen.queryByRole('complementary')).toBeNull()
		fireEvent.click(container.querySelector('.lw-diagram-svg [data-entity=Orders]')!)
		fireEvent.click(screen.getByRole('button', { name: 'Close' }))
		expect(screen.queryByRole('complementary')).toBeNull()
	})

	test('the panel of a box: its relations, checked when their entity is in the diagram; show descriptions: in the panel and on hover', async () => {
		const described: DomainInfo = {
			entities: DOMAIN.entities.map(e => e.name !== 'Orders'
				? e
				: {
					...e,
					description: 'What the customers bought',
					properties: e.properties!.map(p => p.name === 'customerId' ? { ...p, description: 'Who bought it' } : p),
					relations: e.relations!.map(r => r.name === 'customer' ? { ...r, description: 'The buyer' } : r)
				})
		}
		class DescribedApi extends FakeApi { async domain () { return described } }
		const added: string[][] = []
		const Harness = () => {
			const [entities, setEntities] = React.useState(['Customers', 'Orders'])
			return <DomainDiagram api={new DescribedApi()} schema="northwind/v1" layout={rowLayout} entities={entities} onPositionsChange={() => undefined}
				onHiddenFieldsChange={() => undefined}
				onAddEntities={names => { added.push(names); setEntities(list => [...list, ...names]) }}
				onRemoveEntity={name => setEntities(list => list.filter(n => n !== name))} />
		}
		const { container } = render(<Harness />)
		const box = (name: string) => container.querySelector(`.lw-diagram-svg [data-entity=${name}]`)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(2))
		// by default no description: not on hover, not in the panel
		expect(box('Orders')!.querySelector('title')!.textContent).toBe('Orders')
		expect(box('Orders')!.querySelector('[data-field=customerId] > title')).toBeNull()
		fireEvent.click(box('Orders')!)
		const panel = () => screen.getByRole('complementary', { name: 'Fields of Orders' })
		expect(within(panel()).getByRole('heading', { name: 'Relations' })).toBeTruthy()
		expect(panel().textContent).not.toContain('The buyer')
		const relation = (name: string) => within(panel()).getByRole('checkbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement
		expect([relation('customer').checked, relation('details').checked]).toEqual([true, false])
		// the check of a relation adds its entity to the diagram, or takes it out
		fireEvent.click(relation('details'))
		await waitFor(() => expect(box('OrderDetails')).toBeTruthy())
		expect(added).toEqual([['OrderDetails']])
		expect(relation('details').checked).toBe(true)
		fireEvent.click(relation('customer'))
		await waitFor(() => expect(box('Customers')).toBeNull())
		expect(relation('customer').checked).toBe(false)
		// show descriptions (an option, unchecked at first): in the panel, and on hover of the box, its rows and its lines
		fireEvent.click(screen.getByRole('button', { name: 'Options' }))
		const option = screen.getByRole('checkbox', { name: 'show descriptions' }) as HTMLInputElement
		expect(option.checked).toBe(false)
		fireEvent.click(option)
		expect(panel().textContent).toContain('What the customers bought')
		expect(panel().textContent).toContain('Who bought it')
		expect(panel().textContent).toContain('The buyer')
		expect(box('Orders')!.querySelector('title')!.textContent).toBe('Orders\nWhat the customers bought')
		expect(box('Orders')!.querySelector('[data-field=customerId] > title')!.textContent).toBe('Who bought it')
		fireEvent.click(relation('customer'))
		await waitFor(() => expect(box('Customers')).toBeTruthy())
		expect(container.querySelector('[data-edge^="rel:Customers.id>Orders"] title')!.textContent).toContain('Orders.customer: The buyer')
	})

	test('a filter no entity matches says so (not "drawing" forever)', async () => {
		const { container } = render(<DomainDiagram api={new DomainApi()} schema="northwind/v1" layout={rowLayout} entities={['Customers', 'Orders', 'Products']} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(3))
		fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
		const form = screen.getByRole('dialog', { name: 'Filter' })
		fireEvent.change(within(form).getByLabelText('Filter entities'), { target: { value: 'nothing-like-this' } })
		fireEvent.click(within(form).getByRole('button', { name: 'Apply' }))
		await waitFor(() => expect(container.querySelector('.lw-diagram-status')?.textContent).toBe('no entity with that name'))
		expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(0)
	})

	test('the bar: filter and options as icons with their tooltips; the filter applies with Apply and marks its icon', async () => {
		const { container } = render(<DomainDiagram api={new DomainApi()} schema="northwind/v1" layout={rowLayout} entities={['Customers', 'Orders', 'Products']} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(3))
		const filter = screen.getByRole('button', { name: 'Filter' })
		expect(filter.getAttribute('title')).toBe('Filter')
		expect(filter.querySelector('.lw-tool-dot')).toBeNull()
		fireEvent.click(filter)
		const form = screen.getByRole('dialog', { name: 'Filter' })
		fireEvent.change(within(form).getByLabelText('Filter entities'), { target: { value: 'ord' } })
		fireEvent.change(within(form).getByLabelText('Filter properties'), { target: { value: '*id' } })
		// not yet: only Apply applies it
		expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(3)
		fireEvent.click(within(form).getByRole('button', { name: 'Apply' }))
		await waitFor(() => expect([...container.querySelectorAll('.lw-diagram-svg [data-entity]')].map(e => e.getAttribute('data-entity'))).toEqual(['Orders']))
		expect([...container.querySelectorAll('.lw-diagram-svg [data-entity=Orders] [data-field]')].map(e => e.getAttribute('data-field'))).toEqual(['customerId', 'id'])
		expect(filter.querySelector('.lw-tool-dot')).toBeTruthy()
		// open again: what is applied
		fireEvent.click(filter)
		expect((screen.getByLabelText('Filter entities') as HTMLInputElement).value).toBe('ord')
		expect(screen.getByRole('button', { name: 'Options' }).getAttribute('title')).toBe('Options')
	})

	test('in Spanish; an api without domain says so', async () => {
		const api = new FakeApi()
		render(<DomainDiagram api={api} schema="northwind/v1" layout={rowLayout} locale="es" />)
		expect((await screen.findByRole('alert')).textContent).toBe('este gateway no da el dominio')
		fireEvent.click(screen.getByRole('button', { name: 'Opciones' }))
		expect(screen.getByRole('option', { name: 'todo el modelo' })).toBeTruthy()
	})
})

describe('QueryTabs with the diagram', () => {
	test('the Model tab is first and fixed; a double click opens a tab querying the entity', async () => {
		const { container } = render(<QueryTabs api={new DomainApi()} history={false} diagram />)
		expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Model', 'Query 1'])
		fireEvent.click(screen.getByRole('tab', { name: 'Model' }))
		await waitFor(() => expect(container.querySelector('[data-entity=Orders]')).toBeTruthy(), { timeout: 20000 })
		fireEvent.doubleClick(container.querySelector('[data-entity=Orders]')!)
		expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Model', 'Query 1', 'Orders'])
		const panel = screen.getByRole('tabpanel', { name: 'Orders' })
		expect((panel.querySelector('textarea[aria-label=query]') as HTMLTextAreaElement).value).toBe('Orders.page(1, 10)')
		await waitFor(() => expect((panel.querySelector('select[aria-label=schema]') as HTMLSelectElement).value).toBe('northwind/v1'))
	}, 30000)
})
