// The form of a role of a view: its entities as a list or as a diagram; an entity or a field chosen (its header, its
// row) is shown on the right with what the role does with it; with Edit its entities, fields and filters change.
import React, { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { RoleEditor } from '../src/components/RoleEditor'
import { adminMessagesOf } from '../src/domain/adminI18n'
import { DomainInfo } from '../src/domain/diagram'
import type { LayoutPort } from '../src/infrastructure/elkLayout'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const ENTITIES = [
	{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'string' }, { name: 'total', type: 'decimal' }],
		relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' }] },
	{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }],
		relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] }
]
class DomainApi extends FakeApi { async domain () { return { entities: ENTITIES } as DomainInfo } }
const rowLayout: LayoutPort = async ({ nodes, edges }) => {
	const at = new Map(nodes.map((n, i) => [n.id, { x: i * 300, y: 0 }]))
	return { nodes: at, edges: new Map(edges.map(e => [e.id, [at.get(e.source)!, at.get(e.target)!]])), width: nodes.length * 300, height: 200 }
}
const admin: any = {
	expressionLanguage: async () => ({ functions: [], operators: [], constants: ['true', 'false'], contexts: {} }),
	checkExpression: async () => ({ valid: true, variables: [], unknown: [] })
}

/** the editor with its role in a state, as the form keeps it */
const Harness: React.FC<{ initial: any, editable: boolean, seen: any[] }> = ({ initial, editable, seen }) => {
	const [role, setRole] = useState(initial)
	return <RoleEditor role={role} onChange={r => { seen.push(r); setRole(r) }} editable={editable} domainEntities={ENTITIES} viewEntities={['Orders', 'Customers']}
		api={new DomainApi()} admin={admin} schema="shop" m={adminMessagesOf('en')} layout={rowLayout} />
}

describe('the form of a role', () => {
	test('read: Entities and Diagram; an entity chosen shows its read, write, filters and fields on the right', async () => {
		render(<Harness initial={{ name: 'company', entities: [{ name: 'Orders', readExp: 'total > 0' }] }} editable={false} seen={[]} />)
		// Config first (the first tab), then List and Diagram
		expect(screen.getByRole('tab', { name: 'Config' }).getAttribute('aria-selected')).toBe('true')
		fireEvent.click(screen.getByRole('tab', { name: 'List (1)' }))
		fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
		const side = screen.getByRole('complementary', { name: 'What is chosen' })
		expect(side.textContent).toContain('total > 0')
		expect((within(side).getByLabelText('Orders.total') as HTMLInputElement).checked).toBe(true)
		expect((within(side).getByLabelText('Orders.total') as HTMLInputElement).disabled).toBe(true)
		// the diagram: its box, every field seen
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		expect((await screen.findByRole('checkbox', { name: 'Orders.total ✓' })).getAttribute('aria-checked')).toBe('true')
	})

	test('edit in the list: an entity added, its fields chosen, its writeExp; the role changes', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'company', entities: [] }} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'List (0)' }))
		fireEvent.change(screen.getByLabelText('Add an entity'), { target: { value: 'Customers' } })
		fireEvent.click(screen.getByRole('button', { name: 'Add an entity' }))
		expect(seen.at(-1).entities).toEqual([{ name: 'Customers', read: true }])
		const side = screen.getByRole('complementary', { name: 'What is chosen' })
		// a field left: only the others, listed
		fireEvent.click(within(side).getByLabelText('Customers.name'))
		expect(seen.at(-1).entities[0].properties).toEqual([{ name: 'id' }])
		fireEvent.click(within(side).getByLabelText('Customers.name'))
		expect(seen.at(-1).entities[0].properties).toBeUndefined()
		fireEvent.click(within(side).getByLabelText('Customers write'))
		expect(seen.at(-1).entities[0]).toMatchObject({ name: 'Customers', read: true, write: true })
		// a field chosen: its own read and write
		fireEvent.click(within(side).getByRole('button', { name: 'name' }))
		fireEvent.click(screen.getByLabelText('Customers.name write'))
		expect(seen.at(-1).entities[0].properties).toEqual([{ name: 'id' }, { name: 'name', write: false }])
	})

	test('edit in the diagram: the + adds a related entity, a check leaves a field, a header and a field are chosen', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'company', entities: [{ name: 'Orders', read: true }] }} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		fireEvent.click(await screen.findByRole('checkbox', { name: 'Orders.total ✓' }))
		expect(seen.at(-1).entities[0].properties).toEqual([{ name: 'id' }, { name: 'customerId' }])
		// the header of the box: the entity on the right; a field: the field
		fireEvent.click(await screen.findByRole('button', { name: 'Orders: header' }))
		expect(within(screen.getByRole('complementary', { name: 'What is chosen' })).getByRole('heading', { name: 'Orders' })).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Orders.id' }))
		expect(within(screen.getByRole('complementary', { name: 'What is chosen' })).getByRole('heading', { name: 'Orders.id' })).toBeTruthy()
		// the + of Orders: its related Customers
		const plus = screen.getAllByRole('button').find(b => /Orders$/.test(b.getAttribute('aria-label') ?? '') && /add|related|relacion/i.test(b.getAttribute('aria-label') ?? ''))
		fireEvent.click(plus!)
		const related = await screen.findByRole('dialog', { name: /Orders/ })
		fireEvent.click(within(related).getByRole('checkbox', { name: /Customers/ }))
		fireEvent.click(within(related).getByRole('button', { name: /\(1\)/ }))
		await waitFor(() => expect(seen.at(-1).entities.map((e: any) => e.name)).toEqual(['Orders', 'Customers']))
	})

	test('a property of the role: its mask (readExp) and the rows where it writes it (writeExp), each implying read or write', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'company', entities: [{ name: 'Customers', read: true }] }} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'List (1)' }))
		fireEvent.click(screen.getByRole('button', { name: 'Customers' }))
		fireEvent.click(screen.getByRole('button', { name: 'name' }))
		const grid = screen.getByRole('complementary', { name: 'What is chosen' })
		// its help on its key
		expect(within(grid).getByRole('rowheader', { name: /readExp/ }).getAttribute('title')).toMatch(/mask of this role/)
		fireEvent.change(await within(grid).findByLabelText('Customers.name readExp'), { target: { value: 'lower(name)' } })
		await waitFor(() => expect(seen.at(-1).entities[0].properties.find((p: any) => p.name === 'name')).toEqual({ name: 'name', readExp: 'lower(name)' }))
		// writeExp: the entity doesn't write, so it says write
		fireEvent.change(await within(grid).findByLabelText('Customers.name writeExp'), { target: { value: 'id == context.customer' } })
		await waitFor(() => expect(seen.at(-1).entities[0].properties.find((p: any) => p.name === 'name')).toEqual({ name: 'name', readExp: 'lower(name)', writeExp: 'id == context.customer', write: true }))
		// write off: its writeExp goes too
		fireEvent.click(within(grid).getByLabelText('Customers.name write'))
		await waitFor(() => expect(seen.at(-1).entities[0].properties.find((p: any) => p.name === 'name')).toEqual({ name: 'name', readExp: 'lower(name)', write: false }))
	})
})
