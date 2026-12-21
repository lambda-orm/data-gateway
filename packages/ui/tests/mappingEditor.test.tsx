// The form of a mapping: its tables as a list or as a diagram; a table chosen, its mapping on the right (its table, its
// columns in their order, moved with ↑ ↓) and a column chosen, its mapping (column, dbType, …).
import React, { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MappingEditor, MappingTab } from '../src/components/MappingEditor'
import { adminMessagesOf } from '../src/domain/adminI18n'
import type { LayoutPort } from '../src/infrastructure/elkLayout'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const ENTITIES = [
	{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name' }, { name: 'email' }],
		relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] },
	{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'integer' }] }
]
const rowLayout: LayoutPort = async ({ nodes, edges }) => {
	const at = new Map(nodes.map((n, i) => [n.id, { x: i * 300, y: 0 }]))
	return { nodes: at, edges: new Map(edges.map(e => [e.id, [at.get(e.source)!, at.get(e.target)!]])), width: nodes.length * 300, height: 200 }
}

const Harness: React.FC<{ initial: any, editable: boolean, seen: any[], tab?: MappingTab }> = ({ initial, editable, seen, tab }) => {
	const [mapping, setMapping] = useState(initial)
	return <MappingEditor element={mapping} onChange={v => { seen.push(v); setMapping(v) }} editable={editable} mappings={[initial]} domainEntities={ENTITIES}
		initialTab={tab} api={new FakeApi()} schema="shop" m={adminMessagesOf('en')} layout={rowLayout} />
}
const side = () => screen.getByRole('complementary', { name: 'What is chosen' })
const columns = () => [...within(side()).getByRole('list', { name: /Columns/ }).querySelectorAll('li')].map(li => li.querySelector('button')!.textContent)

describe('the form of a mapping', () => {
	test('the diagram: a table chosen shows its mapping; its table, a column mapped and the columns moved', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Orders', mapping: 'ORDERS' }] }} editable seen={seen} tab="diagram" />)
		expect(within(side()).getByText(/Choose a table/)).toBeTruthy()
		// the boxes: entity : table, and a row by column with its column instead of its type
		await waitFor(() => expect(document.querySelector('[data-entity="Orders"]')?.textContent).toContain('Orders : ORDERS'))
		fireEvent.click(await screen.findByRole('button', { name: 'Customers: header' }))
		expect(columns()).toEqual(['id', 'name', 'email'])
		fireEvent.change(within(side()).getByLabelText('Customers table'), { target: { value: 'CUSTOMERS' } })
		expect(seen.at(-1).entities).toEqual([{ name: 'Orders', mapping: 'ORDERS' }, { name: 'Customers', mapping: 'CUSTOMERS' }])
		// email first: every column written, in the new order
		fireEvent.click(within(side()).getByRole('button', { name: 'Move up email' }))
		fireEvent.click(within(side()).getByRole('button', { name: 'Move up email' }))
		expect(columns()).toEqual(['email', 'id', 'name'])
		expect(seen.at(-1).entities[1]).toEqual({ name: 'Customers', mapping: 'CUSTOMERS', properties: [{ name: 'email' }, { name: 'id' }, { name: 'name' }] })
		// a column: its mapping
		fireEvent.click(within(side()).getByRole('button', { name: 'name' }))
		fireEvent.change(within(side()).getByLabelText('Customers.name mapping'), { target: { value: 'FULL_NAME' } })
		fireEvent.change(within(side()).getByLabelText('Customers.name dbType'), { target: { value: 'varchar(200)' } })
		fireEvent.change(within(side()).getByLabelText('Customers.name length'), { target: { value: '200' } })
		expect(seen.at(-1).entities[1].properties[2]).toEqual({ name: 'name', mapping: 'FULL_NAME', dbType: 'varchar(200)', length: 200 })
		await waitFor(() => expect(document.querySelector('[data-entity="Customers"] [data-field="name"]')?.textContent).toContain('FULL_NAME varchar(200)'))
		// its mapping removed: by its name, in its place
		fireEvent.click(within(side()).getByRole('button', { name: 'Remove its mapping' }))
		expect(seen.at(-1).entities[1].properties).toEqual([{ name: 'email' }, { name: 'id' }, { name: 'name' }])
		fireEvent.click(within(side()).getByRole('button', { name: '← Customers' }))
		expect(columns()).toEqual(['email', 'id', 'name'])
	})

	test('the list: a row by table; read only until Edit', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm' }} editable={false} seen={seen} tab="entities" />)
		const table = screen.getByRole('table', { name: 'tables' })
		expect(within(table).getAllByRole('row').slice(1).map(r => r.textContent)).toEqual(['CustomersCustomers3', 'OrdersOrders2'])
		fireEvent.click(within(table).getByRole('button', { name: 'Orders' }))
		expect((within(side()).getByLabelText('Orders table') as HTMLInputElement).readOnly).toBe(true)
		expect(within(side()).queryByRole('button', { name: /Move up/ })).toBeNull()
		expect(seen).toEqual([])
	})
})
