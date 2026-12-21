// The query wizard as a dialog: a click on a box chooses its table, whose form sets its fields, their labels, its
// columns, its filter and its order (the page, only of the root); the boxes show only that, the type of each field as an
// icon; a table added with the + of another one; the query as it is written (the button Query), given to whoever opened
// it. A query edited by hand says it is replaced.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryWizard } from '../src/components/QueryWizard'
import { DomainInfo } from '../src/domain/diagram'
import { emptyWizard, wizardFromQuery, WizardState } from '../src/domain/queryWizard'
import type { LayoutPort } from '../src/infrastructure/elkLayout'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const DOMAIN: DomainInfo = {
	entities: [
		{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'string' }, { name: 'orderDate', type: 'date' }],
			relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' }] },
		{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }],
			relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] }
	]
}

class DomainApi extends FakeApi { async domain () { return DOMAIN } }

const rowLayout: LayoutPort = async ({ nodes, edges }) => {
	const at = new Map(nodes.map((n, i) => [n.id, { x: i * 300, y: 0 }]))
	return { nodes: at, edges: new Map(edges.map(e => [e.id, [at.get(e.source)!, at.get(e.target)!]])), width: nodes.length * 300, height: 200 }
}

describe('QueryWizard', () => {
	/** the rows of a box of the diagram: what it shows of its table */
	const rowsOf = (entity: string) => [...document.querySelectorAll(`[data-entity="${entity}"] [data-field]`)].map(row => row.getAttribute('data-field'))
	const checked = (name: string) => (screen.getByRole('checkbox', { name }) as HTMLInputElement).checked
	const showQuery = () => { if (!screen.queryByRole('textbox', { name: 'the query' })) fireEvent.click(screen.getByRole('button', { name: 'query' })) }
	const queryText = () => { showQuery(); return (screen.getByRole('textbox', { name: 'the query' }) as HTMLTextAreaElement).value }

	test('each table chosen in the diagram: its fields, labels, filter, order; the page of the root; the query, accepted', async () => {
		const accepted: { state: WizardState, query: string }[] = []
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} initial={undefined} layout={rowLayout}
			onClose={() => undefined} onAccept={(state, query) => accepted.push({ state, query })} />)
		const dialog = await screen.findByRole('dialog', { name: 'Query wizard' })
		expect((within(dialog).getByLabelText('start from') as HTMLSelectElement).value).toBe('Customers')
		fireEvent.change(within(dialog).getByLabelText('start from'), { target: { value: 'Orders' } })
		// the root chosen at first: every field read, and the check of all of them
		expect((await screen.findByRole('checkbox', { name: 'Orders.orderDate' }) as HTMLInputElement).checked).toBe(true)
		expect(checked('Orders: all the fields')).toBe(true)
		await waitFor(() => expect(rowsOf('Orders')).toEqual(['customerId', 'id', 'orderDate']))
		// the type of each field as an icon, not its type with its length
		expect([...document.querySelectorAll('[data-entity="Orders"] [data-field] [data-type-kind]')].map(i => i.getAttribute('data-type-kind'))).toEqual(['string', 'key', 'date'])
		expect([...document.querySelectorAll('[data-entity="Orders"] text')].map(t => t.textContent).join(' ')).not.toContain('integer')
		expect(document.querySelector('[data-entity="Orders"] [data-field="id"] title')!.textContent).toBe('integer')
		// the order of the fields, an option of the diagram: as the entity declares them, in its box and in the form
		expect([...document.querySelectorAll('.lw-wizard-name')].map(n => n.textContent)).toEqual(['customerId', 'id', 'orderDate'])
		fireEvent.click(screen.getByRole('button', { name: 'Options' }))
		fireEvent.change(screen.getByLabelText('Order of the fields'), { target: { value: 'declared' } })
		await waitFor(() => expect(rowsOf('Orders')).toEqual(['id', 'customerId', 'orderDate']))
		expect([...document.querySelectorAll('.lw-wizard-name')].map(n => n.textContent)).toEqual(['id', 'customerId', 'orderDate'])
		fireEvent.change(screen.getByLabelText('Order of the fields'), { target: { value: 'alphabetical' } })
		await waitFor(() => expect(rowsOf('Orders')).toEqual(['customerId', 'id', 'orderDate']))
		// all of them off: only its primary key; then orderDate read again: the box shows only those
		fireEvent.click(screen.getByRole('checkbox', { name: 'Orders: all the fields' }))
		expect(checked('Orders.customerId')).toBe(false)
		fireEvent.click(screen.getByRole('checkbox', { name: 'Orders.orderDate' }))
		expect(checked('Orders.id')).toBe(true)
		await waitFor(() => expect(rowsOf('Orders')).toEqual(['id', 'orderDate']))
		// the + of Orders adds Customers (its relation to one)
		fireEvent.click(screen.getByRole('button', { name: /Orders$/ }))
		const related = await screen.findByRole('dialog', { name: /Orders/ })
		fireEvent.click(within(related).getByRole('checkbox', { name: /Customers/ }))
		fireEvent.click(within(related).getByRole('button', { name: /\(1\)/ }))
		// a click on its box: its form, without the page (only of the root)
		await waitFor(() => expect(document.querySelector('[data-entity="Customers"]')).toBeTruthy())
		fireEvent.click(document.querySelector('[data-entity="Customers"]')!)
		fireEvent.click(await screen.findByRole('checkbox', { name: 'Customers.id' }))
		expect(screen.queryByLabelText('rows per page')).toBeNull()
		fireEvent.change(screen.getByRole('textbox', { name: 'label Customers.name' }), { target: { value: 'customerName' } })
		fireEvent.change(screen.getByRole('textbox', { name: 'filter' }), { target: { value: 'q.name != "x"' } })
		await waitFor(() => expect(rowsOf('Customers')).toEqual(['name', '·filter']))
		expect(document.querySelector('[data-entity="Customers"]')!.textContent).toContain('customerName ← name')
		// back to the root: its filter, its order, its page
		fireEvent.click(document.querySelector('[data-entity="Orders"]')!)
		fireEvent.change(await screen.findByRole('textbox', { name: 'filter' }), { target: { value: 'p.orderDate > from' } })
		fireEvent.click(screen.getByRole('button', { name: '+ add an order' }))
		fireEvent.change(screen.getByLabelText('order 1'), { target: { value: 'orderDate' } })
		fireEvent.change(screen.getByLabelText('order 1 · descending'), { target: { value: 'desc' } })
		fireEvent.change(screen.getByLabelText('rows per page'), { target: { value: '20' } })
		await waitFor(() => expect(rowsOf('Orders')).toEqual(['id', 'orderDate', '·filter', '·sort', '·page']))
		const query = [
			'Orders',
			'\t.filter(p => p.orderDate > from)',
			'\t.include(p => p.customer.filter(q => q.name != "x").map(q => ({ customerName: q.name })))',
			'\t.map(p => ({ id: p.id, orderDate: p.orderDate }))',
			'\t.sort(p => desc(p.orderDate))',
			'\t.page(1, 20)'
		].join('\n')
		// the query, with the button of the bar
		expect(screen.queryByRole('textbox', { name: 'the query' })).toBeNull()
		expect(queryText()).toBe(query)
		fireEvent.click(screen.getByRole('button', { name: 'create the query' }))
		expect(accepted[0].query).toBe(query)
		expect(accepted[0].state.tables).toEqual([{ entity: 'Customers', from: 'Orders', relation: 'customer' }])
	})

	test('an entity already in the query joins again by another relation, as relation/entity, a box of its own', async () => {
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} initial={emptyWizard('Orders')} layout={rowLayout}
			onClose={() => undefined} onAccept={() => undefined} />)
		const addFrom = async (box: string, offered: string) => {
			fireEvent.click(await screen.findByRole('button', { name: new RegExp(`tables ${box.replace('/', '\\/')}$`) }))
			const related = await screen.findByRole('dialog', { name: new RegExp(box) })
			fireEvent.click(within(related).getByRole('checkbox', { name: new RegExp(`^${offered.replace('/', '\\/')}`) }))
			fireEvent.click(within(related).getByRole('button', { name: /\(1\)/ }))
		}
		await waitFor(() => expect(document.querySelector('[data-entity="Orders"]')).toBeTruthy())
		await addFrom('Orders', 'Customers')
		await waitFor(() => expect(document.querySelector('[data-entity="Customers"]')).toBeTruthy())
		// Orders is the root: the + of Customers offers it by its relation, as orders/Orders
		await addFrom('Customers', 'orders/Orders')
		await waitFor(() => expect(document.querySelector('[data-entity="orders/Orders"]')).toBeTruthy())
		expect(screen.queryByRole('status')).toBeNull()
		// its own box and form: the fields of Orders, read apart from the root
		fireEvent.click(document.querySelector('[data-entity="orders/Orders"]')!)
		fireEvent.click(await screen.findByRole('checkbox', { name: 'orders/Orders: all the fields' }))
		await waitFor(() => expect(rowsOf('orders/Orders')).toEqual(['id']))
		expect(rowsOf('Orders')).toEqual(['customerId', 'id', 'orderDate'])
		expect(queryText()).toBe('Orders\n\t.include(p => p.customer.include(q => q.orders.map(r => ({ id: r.id }))))')
		// and from it, Customers again: customer/Customers
		await addFrom('orders/Orders', 'customer/Customers')
		await waitFor(() => expect(document.querySelector('[data-entity="customer/Customers"]')).toBeTruthy())
		expect(queryText()).toBe('Orders\n\t.include(p => p.customer.include(q => q.orders.include(r => r.customer).map(r => ({ id: r.id }))))')
	})

	test('columns of its own: a label and an expression, in its map and its box; sorted by its label', async () => {
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} start="Orders" layout={rowLayout} onClose={() => undefined} onAccept={() => undefined} />)
		await screen.findByRole('checkbox', { name: 'Orders.id' })
		fireEvent.click(screen.getByRole('button', { name: '+ add a column' }))
		fireEvent.change(screen.getByRole('textbox', { name: 'label 1' }), { target: { value: 'twice' } })
		fireEvent.change(screen.getByRole('textbox', { name: 'expression 1' }), { target: { value: 'p.id * 2' } })
		fireEvent.click(screen.getByRole('button', { name: '+ add an order' }))
		fireEvent.change(screen.getByLabelText('order 1'), { target: { value: 'twice' } })
		await waitFor(() => expect(rowsOf('Orders')).toEqual(['customerId', 'id', 'orderDate', '=twice', '·sort']))
		expect(queryText()).toBe('Orders\n\t.map(p => ({ id: p.id, customerId: p.customerId, orderDate: p.orderDate, twice: p.id * 2 }))\n\t.sort(p => p.twice)')
		// its label renamed: the order follows it; a label a field has is told
		fireEvent.change(screen.getByRole('textbox', { name: 'label 1' }), { target: { value: 'double' } })
		expect(queryText()).toContain('.sort(p => p.double)')
		fireEvent.change(screen.getByRole('textbox', { name: 'label 1' }), { target: { value: 'id' } })
		expect(screen.getByRole('textbox', { name: 'label 1' }).getAttribute('aria-invalid')).toBe('true')
		fireEvent.click(screen.getByRole('button', { name: 'remove the column 1' }))
		expect(queryText()).toBe('Orders')
	})

	test('a field left takes its order; the start can\'t be taken out', async () => {
		const initial: WizardState = { ...emptyWizard('Orders'), entities: { Orders: { fields: ['id', 'orderDate'], sort: [{ column: 'orderDate', desc: false }] } } }
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} initial={initial} current="Orders" layout={rowLayout}
			onClose={() => undefined} onAccept={() => undefined} />)
		await screen.findByRole('checkbox', { name: 'Orders.orderDate' })
		// the query of the tab is not the one the wizard wrote: updating it replaces it
		expect(screen.getByRole('alert').textContent).toMatch(/edited by hand/)
		expect(screen.queryByRole('button', { name: /remove Orders|take out Orders/i })).toBeNull()
		fireEvent.click(screen.getByRole('checkbox', { name: 'Orders.orderDate' }))
		await waitFor(() => expect(screen.queryByLabelText('order 1')).toBeNull())
		expect(queryText()).toBe('Orders\n\t.map(p => ({ id: p.id }))')
		expect(screen.getByRole('button', { name: 'update the query' })).toBeTruthy()
	})

	test('a wizard kept by an IDE before (one filter and one order, of the root) opens as the same query', async () => {
		// the shape of a wizard tab of a session restored from IDE 1.13: no entities
		const before = { root: 'Orders', tables: [], fields: { Orders: ['id', 'orderDate'] }, filter: 'p.id > 10', sort: [{ column: 'orderDate', desc: true }], page: { number: '', size: '' } }
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} initial={before as unknown as WizardState} layout={rowLayout}
			onClose={() => undefined} onAccept={() => undefined} />)
		await screen.findByRole('checkbox', { name: 'Orders.orderDate' })
		expect(queryText()).toMatch(/^Orders\n\t\.filter\(p => p\.id > 10\)/)
		expect(queryText()).toMatch(/\.sort\(p => desc\(p\.orderDate\)\)/)
	})

	test('a query written by hand: its tables, fields, filter, order and page; what it can\'t show, told', async () => {
		const reading = wizardFromQuery('Orders.filter(o => o.orderDate > from).include(o => o.customer.map(c => ({ name: c.name }))).map(o => ({ id: o.id, orderDate: o.orderDate, total: o.id * 2 })).sort(o => o.orderDate.desc()).page(2, 10).groupBy(o => o.id)', DOMAIN)
		const accepted: string[] = []
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} reading={reading} start="Orders" layout={rowLayout}
			onClose={() => undefined} onAccept={(_, query) => accepted.push(query)} />)
		expect((await screen.findByRole('checkbox', { name: 'Orders.orderDate' }) as HTMLInputElement).checked).toBe(true)
		expect(checked('Orders.customerId')).toBe(false)
		expect((screen.getByRole('textbox', { name: 'label 1' }) as HTMLInputElement).value).toBe('total')
		expect((screen.getByLabelText('order 1') as HTMLSelectElement).value).toBe('orderDate')
		expect((screen.getByLabelText('rows per page') as HTMLInputElement).value).toBe('10')
		expect(screen.getByRole('status').textContent).toContain('.groupBy(o => o.id)')
		await waitFor(() => expect(rowsOf('Customers')).toEqual(['name']))
		// it writes a new query: create, not update
		fireEvent.click(screen.getByRole('button', { name: 'create the query' }))
		expect(accepted[0]).toBe([
			'Orders',
			'\t.filter(p => p.orderDate > from)',
			'\t.include(p => p.customer.map(q => ({ name: q.name })))',
			'\t.map(p => ({ id: p.id, orderDate: p.orderDate, total: p.id * 2 }))',
			'\t.sort(p => desc(p.orderDate))',
			'\t.page(2, 10)'
		].join('\n'))
		// another entity to start from: what wasn't read is no longer told
		fireEvent.change(screen.getByLabelText('start from'), { target: { value: 'Customers' } })
		expect(screen.queryByText(/can’t show/)).toBeNull()
	})

	test('a query it wrote, edited by hand: read again from the tab, it updates that query', async () => {
		const initial: WizardState = { ...emptyWizard('Orders'), entities: { Orders: { fields: ['id'] } } }
		const current = 'Orders.map(p => ({ id: p.id, orderDate: p.orderDate })).page(1, 5)'
		render(<QueryWizard api={new DomainApi()} schema="northwind/v1" domain={DOMAIN} initial={initial} reading={wizardFromQuery(current, DOMAIN)} current={current} layout={rowLayout}
			onClose={() => undefined} onAccept={() => undefined} />)
		expect((await screen.findByRole('checkbox', { name: 'Orders.orderDate' }) as HTMLInputElement).checked).toBe(true)
		expect((screen.getByLabelText('rows per page') as HTMLInputElement).value).toBe('5')
		expect(screen.queryByRole('alert')).toBeNull()
		expect(screen.getByRole('button', { name: 'update the query' })).toBeTruthy()
	})
})
