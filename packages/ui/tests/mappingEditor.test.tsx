// The form of a mapping: its tables as a list or as a diagram; its table and its
// columns edited in the cells of a grid, moved by their handle.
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
const grid = (name: string) => screen.getByRole('table', { name: `${name}: Columns` })
const columns = (name: string) => within(grid(name)).getAllByRole('row').map(r => r.getAttribute('aria-label')?.split('.')[1]).filter(Boolean)
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('the form of a mapping', () => {
	test('the list: each table in its row and its columns unfolded, edited in their cells', () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Orders', mapping: 'ORDERS' }] }} editable seen={seen} tab="entities" />)
		expect(screen.getByText('2 tables · 5 columns')).toBeTruthy()
		change('Customers table', 'CUSTOMERS')
		expect(seen.at(-1).entities).toEqual([{ name: 'Orders', mapping: 'ORDERS' }, { name: 'Customers', mapping: 'CUSTOMERS' }])
		fireEvent.click(screen.getByRole('button', { name: 'Customers' }))
		// by default its column is its name: in grey
		expect((screen.getByLabelText('Customers.name mapping') as HTMLInputElement).placeholder).toBe('name')
		// email first: ↑ on its handle; every column written, in the new order
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move email' }), { key: 'ArrowUp' })
		fireEvent.keyDown(screen.getByRole('button', { name: 'Move email' }), { key: 'ArrowUp' })
		expect(columns('Customers')).toEqual(['email', 'id', 'name'])
		expect(seen.at(-1).entities[1]).toEqual({ name: 'Customers', mapping: 'CUSTOMERS', properties: [{ name: 'email' }, { name: 'id' }, { name: 'name' }] })
		// or dragged to the row of another
		fireEvent.dragStart(screen.getByRole('button', { name: 'Move email' }))
		fireEvent.drop(screen.getByRole('row', { name: 'Customers.name' }))
		expect(columns('Customers')).toEqual(['id', 'name', 'email'])
		change('Customers.name mapping', 'FULL_NAME')
		change('Customers.name dbType', 'varchar(200)')
		change('Customers.name length', '200')
		expect(seen.at(-1).entities[1].properties[1]).toEqual({ name: 'name', mapping: 'FULL_NAME', dbType: 'varchar(200)', length: 200 })
		// a column that another property has: said
		change('Customers.email mapping', 'FULL_NAME')
		expect(screen.getByLabelText('Customers.email mapping').getAttribute('aria-invalid')).toBe('true')
		expect(screen.getByLabelText('Customers.email mapping').title).toBe('Two properties have the column FULL_NAME')
		// what the mapping says of it taken out: by its name, in its place
		fireEvent.click(screen.getByRole('button', { name: 'Take what the mapping says of email out' }))
		fireEvent.click(screen.getByRole('button', { name: 'Take what the mapping says of name out' }))
		expect(seen.at(-1).entities[1].properties).toEqual([{ name: 'id' }, { name: 'name' }, { name: 'email' }])
	})

	test('the diagram: a table chosen, on its right, with its columns; the rest of a column, unfolded', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Orders', mapping: 'ORDERS' }] }} editable seen={seen} tab="diagram" />)
		// the boxes: entity : table, and a row by column with its column instead of its type
		await waitFor(() => expect(document.querySelector('[data-entity="Orders"]')?.textContent).toContain('Orders : ORDERS'))
		expect(screen.queryByRole('complementary', { name: 'What is chosen' })).toBeNull()
		fireEvent.click(await screen.findByRole('button', { name: 'Customers: header' }))
		expect(columns('Customers')).toEqual(['id', 'name', 'email'])
		change('Customers.name mapping', 'FULL_NAME')
		expect(screen.queryByLabelText('Customers.name dbType')).toBeNull()
		// the buttons of each property: its details, up and down
		expect(within(within(side()).getByRole('row', { name: 'Customers.name' })).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Details of name', 'Move up name', 'Move down name'])
		fireEvent.click(within(side()).getByRole('button', { name: 'Move up name' }))
		expect(columns('Customers')).toEqual(['name', 'id', 'email'])
		// its width: kept in this browser
		fireEvent.keyDown(screen.getByRole('separator', { name: /Resize/ }), { key: 'ArrowLeft' })
		expect(localStorage.getItem('lambdaorm.diagram.panel.mapping')).toBe('240')
		fireEvent.doubleClick(screen.getByRole('separator', { name: /Resize/ }))
		expect(localStorage.getItem('lambdaorm.diagram.panel.mapping')).toBeNull()
		fireEvent.click(within(side()).getByRole('button', { name: 'Details of name' }))
		change('Customers.name dbType', 'text')
		await waitFor(() => expect(document.querySelector('[data-entity="Customers"] [data-field="name"]')?.textContent).toContain('FULL_NAME text'))
		fireEvent.click(within(side()).getByRole('button', { name: 'Close' }))
		expect(screen.queryByRole('complementary', { name: 'What is chosen' })).toBeNull()
	})

	test('read only until Edit; the search unfolds the tables with the columns it finds', () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Orders', properties: [{ name: 'customerId', mapping: 'customer_id' }] }] }} editable={false} seen={seen} tab="entities" />)
		fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'customer_' } })
		expect(screen.queryByRole('button', { name: 'Customers' })).toBeNull()
		expect(columns('Orders')).toEqual(['customerId'])
		expect(within(grid('Orders')).getByText('customer_id')).toBeTruthy()
		expect(within(grid('Orders')).queryAllByRole('textbox')).toEqual([])
		expect(screen.queryByRole('button', { name: /Move/ })).toBeNull()
		expect(seen).toEqual([])
	})
})
