// The form of a view: its entities as a list or as a diagram, what it includes of each one (childs, filter, its
// properties: included, excluded, masked or new) in a property grid on the right that folds and is resized.
import React, { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { childsOf, ViewEditor } from '../src/components/ViewEditor'
import { DomainDiagram } from '../src/components/DomainDiagram'
import { adminMessagesOf } from '../src/domain/adminI18n'
import { DomainInfo } from '../src/domain/diagram'
import type { LayoutPort } from '../src/infrastructure/elkLayout'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(() => { cleanup(); try { localStorage.clear() } catch { /* none */ } })

const ENTITIES = [
	{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }, { name: 'taxId', type: 'string' }],
		relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] },
	{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'string' }],
		relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' }, { name: 'lines', type: 'manyToOne', composite: true, from: 'id', entity: 'Lines', to: 'orderId' }] },
	{ name: 'Lines', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'orderId', type: 'integer' }],
		relations: [{ name: 'taxes', type: 'manyToOne', composite: true, from: 'id', entity: 'LineTaxes', to: 'lineId' }] },
	{ name: 'LineTaxes', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'lineId', type: 'integer' }], relations: [] }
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

const Harness: React.FC<{ initial: any, editable: boolean, seen: any[], onQueryText?: (schema: string, query: string) => void }> = ({ initial, editable, seen, onQueryText }) => {
	const [view, setView] = useState(initial)
	return <ViewEditor kind="view" element={view} onChange={v => { seen.push(v); setView(v) }} editable={editable} domainEntities={ENTITIES}
		api={new DomainApi()} admin={admin} schema="shop" m={adminMessagesOf('en')} layout={rowLayout} onQueryText={onQueryText} />
}
const grid = () => screen.getByRole('complementary', { name: 'What is chosen' })

describe('the form of a view', () => {
	test('the childs of an entity: its collections, and by a composite one every level', () => {
		expect(childsOf(ENTITIES, 'Customers')).toEqual(['Orders'])
		expect(childsOf(ENTITIES, 'Orders')).toEqual(['Lines', 'LineTaxes'])
	})

	test('read: List and Diagram; an entity chosen shows its childs, filter and properties in the grid', async () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers', childs: true, filter: 'name != ""', properties: [{ name: '*' }, { name: 'taxId', exclude: true }] }] }} editable={false} seen={[]} />)
		expect(screen.getByRole('tab', { name: 'Config' }).getAttribute('aria-selected')).toBe('true')
		fireEvent.click(screen.getByRole('tab', { name: 'List (1)' }))
		expect(screen.getByRole('cell', { name: 'id, name' })).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Customers' }))
		expect((within(grid()).getByLabelText('Customers childs') as HTMLInputElement).checked).toBe(true)
		expect(grid().textContent).toContain('name != ""')
		expect((within(grid()).getByLabelText('Customers.taxId') as HTMLInputElement).checked).toBe(false)
		expect((within(grid()).getByLabelText('Customers.name') as HTMLInputElement).disabled).toBe(true)
		// the diagram: its box and the childs it brings (Orders), each field as the view has it
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		expect((await screen.findByRole('checkbox', { name: 'Customers.taxId ✓' })).getAttribute('aria-checked')).toBe('false')
		fireEvent.click(await screen.findByRole('button', { name: 'Orders: header' }))
		expect(grid().textContent).toContain('In the view as a child of Customers')
	})

	test('edit: an entity added, a property out (excluded, with *), back in, a new one; childs; + childs adds every level', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [] }} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'List (0)' }))
		fireEvent.change(screen.getByLabelText('Add an entity'), { target: { value: 'Customers' } })
		fireEvent.click(screen.getByRole('button', { name: 'Add an entity' }))
		expect(seen.at(-1).entities).toEqual([{ name: 'Customers' }])
		fireEvent.click(within(grid()).getByLabelText('Customers.taxId'))
		expect(seen.at(-1).entities[0].properties).toEqual([{ name: '*' }, { name: 'taxId', exclude: true }])
		fireEvent.click(within(grid()).getByLabelText('Customers.taxId'))
		expect(seen.at(-1).entities[0].properties).toBeUndefined()
		fireEvent.click(within(grid()).getByLabelText('Customers childs'))
		expect(seen.at(-1).entities[0]).toEqual({ name: 'Customers', childs: true })
		// a new property: only of the view, its type in the grid
		fireEvent.change(within(grid()).getByLabelText('Customers: New property'), { target: { value: 'label' } })
		fireEvent.click(within(grid()).getByRole('button', { name: '+' }))
		expect(seen.at(-1).entities[0].properties).toEqual([{ name: '*' }, { name: 'label', type: 'string' }])
		fireEvent.change(within(grid()).getByLabelText('Customers.label type'), { target: { value: 'integer' } })
		expect(seen.at(-1).entities[0].properties).toEqual([{ name: '*' }, { name: 'label', type: 'integer' }])
		// Orders, and its childs at once (Lines and, by a composite, LineTaxes)
		fireEvent.change(screen.getByLabelText('Add an entity'), { target: { value: 'Orders' } })
		fireEvent.click(screen.getByRole('button', { name: 'Add an entity' }))
		fireEvent.click(within(grid()).getByRole('button', { name: '+ childs (2)' }))
		expect(seen.at(-1).entities.map((e: any) => e.name)).toEqual(['Customers', 'Orders', 'Lines', 'LineTaxes'])
	})

	test('the diagram: the + of a box offers its childs, every level, at once', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Orders' }] }} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'Orders: header' })
		const plus = screen.getAllByRole('button').find(b => /Orders$/.test(b.getAttribute('aria-label') ?? '') && /add|related/i.test(b.getAttribute('aria-label') ?? ''))
		fireEvent.click(plus!)
		const related = await screen.findByRole('dialog', { name: /Orders/ })
		fireEvent.click(within(related).getByRole('button', { name: '+ childs (2)' }))
		await waitFor(() => expect(seen.at(-1).entities.map((e: any) => e.name)).toEqual(['Orders', 'Lines', 'LineTaxes']))
	})

	test('the diagram: what a pattern or childs bring is drawn too, its header says what brings it', async () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers', childs: true }, { name: 'Line*' }, { name: 'Nothing*' }] }} editable={false} seen={[]} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'LineTaxes: header' })
		const via = (name: string) => document.querySelector(`[data-entity="${name}"] .lw-entity-via`)?.textContent?.trim()
		expect(via('Customers')).toBeUndefined()
		expect(via('Orders')).toBe('‹childs: Customers›')
		expect(via('Lines')).toBe('‹Line*›')
		expect(via('LineTaxes')).toBe('‹Line*›')
		// a pattern that finds nothing says so
		expect(screen.getByText('Patterns that find no entity of the domain: Nothing*')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Lines: header' }))
		expect(grid().textContent).toContain('In it by the pattern Line*.')
	})

	test('the diagram of a role: no types; readExp only where there is one; write, readExp and writeExp in the header', async () => {
		render(<ViewEditor kind="role" element={{ name: 'company', entities: [{ name: 'Customers', read: true, write: true, readExp: 'id == context.id' }, { name: 'Orders', read: true }] }} onChange={() => undefined} editable={false}
			domainEntities={ENTITIES} api={new DomainApi()} admin={admin} schema="shop" m={adminMessagesOf('en')} layout={rowLayout} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'Orders: header' })
		const tags = (name: string) => document.querySelector(`[data-entity="${name}"] .lw-entity-tags`)?.textContent?.trim()
		expect(tags('Customers')).toBe('write · readExp')
		expect(tags('Orders')).toBeUndefined()
		expect(document.querySelector('[data-entity="Customers"]')!.textContent).not.toContain('string')
	})

	test('the diagram of a view: a masked property says readExp, the others nothing', async () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers', filter: 'id != ""', properties: [{ name: '*' }, { name: 'name', readExp: 'mask(name)' }] }] }} editable={false} seen={[]} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'Customers: header' })
		const box = document.querySelector('[data-entity="Customers"]')!
		expect(box.querySelector('.lw-entity-tags')?.textContent?.trim()).toBe('filter')
		expect(box.textContent).toContain('readExp')
		expect(box.textContent).not.toContain('string')
	})

	test('childs on a pattern (λORM ≥ 5): the children of each entity it finds', async () => {
		const seen: any[] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Ord*' }] }} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'List (1)' }))
		fireEvent.click(screen.getByLabelText('Ord* childs'))
		expect(seen.at(-1).entities).toEqual([{ name: 'Ord*', childs: true }])
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'LineTaxes: header' })
		const via = (name: string) => document.querySelector(`[data-entity="${name}"] .lw-entity-via`)?.textContent?.trim()
		expect(via('Orders')).toBe('‹Ord*›')
		expect(via('Lines')).toBe('‹childs: Orders›')
		expect(via('LineTaxes')).toBe('‹childs: Orders›')
	})

	test('the diagram: a pattern in the search draws only the entities it finds; the filter of properties, only those rows', async () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: '*' }] }} editable={false} seen={[]} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'LineTaxes: header' })
		const boxes = () => [...document.querySelectorAll('[data-entity]')].map(b => b.getAttribute('data-entity')).sort()
		expect(boxes()).toEqual(['Customers', 'LineTaxes', 'Lines', 'Orders'])
		// the icon of the filter opens its form: what is typed applies with Apply
		const filter = (entities: string, properties = '') => {
			fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
			fireEvent.change(screen.getByLabelText('Filter entities'), { target: { value: entities } })
			fireEvent.change(screen.getByLabelText('Filter properties'), { target: { value: properties } })
			fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
		}
		filter('line*')
		await waitFor(() => expect(boxes()).toEqual(['LineTaxes', 'Lines']))
		expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull()
		expect(screen.getByRole('button', { name: 'Filter' }).getAttribute('title')).toBe('Filter (a filter is applied)')
		// + : one more case
		filter('line*+cust*')
		await waitFor(() => expect(boxes()).toEqual(['Customers', 'LineTaxes', 'Lines']))
		// typed, not applied: Esc closes the form, nothing changes
		fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
		fireEvent.change(screen.getByLabelText('Filter entities'), { target: { value: 'line*' } })
		fireEvent.keyDown(screen.getByLabelText('Filter entities'), { key: 'Escape' })
		expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull()
		expect(boxes()).toEqual(['Customers', 'LineTaxes', 'Lines'])
		// the properties: those that end with id
		filter('line*', 'name+*id')
		await waitFor(() => expect(document.querySelector('[data-entity="Lines"]')!.textContent).toContain('orderId'))
		filter('line*', '*id')
		await waitFor(() => expect(document.querySelector('[data-entity="Lines"]')!.textContent).toContain('orderId'))
		expect(screen.queryByRole('button', { name: 'LineTaxes.lineId' })).toBeTruthy()
		expect([...document.querySelectorAll('[data-entity="Lines"] [aria-label^="Lines."]')].map(r => r.getAttribute('aria-label')).filter(l => !l!.endsWith('✓'))).toEqual(['Lines.id', 'Lines.orderId'])
		// both emptied and applied: every entity again, no filter on the icon
		filter('')
		await waitFor(() => expect(boxes()).toEqual(['Customers', 'LineTaxes', 'Lines', 'Orders']))
		expect(screen.getByRole('button', { name: 'Filter' }).getAttribute('title')).toBe('Filter')
	})

	test('the diagram fills the height down to the bottom of the window, and follows it', async () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers' }] }} editable={false} seen={[]} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'Customers: header' })
		const view = document.querySelector('.lw-diagram-view') as HTMLElement
		Object.defineProperty(view, 'offsetParent', { configurable: true, get: () => document.body })
		view.getBoundingClientRect = () => ({ top: 100 } as DOMRect)
		Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 })
		fireEvent(window, new Event('resize'))
		// down to the bottom, less what goes under it (the padding of its tab) and a pixel
		await waitFor(() => expect(view.style.height).toBe('891px'))
		Object.defineProperty(window, 'innerHeight', { configurable: true, value: 300 })
		fireEvent(window, new Event('resize'))
		// never less than 320
		await waitFor(() => expect(view.style.height).toBe('320px'))
	})

	test('the diagram has the whole tab: what is chosen goes over it, and is closed', async () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers' }] }} editable={false} seen={[]} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		const header = await screen.findByRole('button', { name: 'Customers: header' })
		expect(screen.queryByRole('complementary', { name: 'What is chosen' })).toBeNull()
		expect(document.querySelector('.lw-role-body')).toBeNull()
		fireEvent.click(header)
		expect(grid().closest('.lw-diagram-view')).toBeTruthy()
		fireEvent.click(within(grid()).getByRole('button', { name: 'Close' }))
		expect(screen.queryByRole('complementary', { name: 'What is chosen' })).toBeNull()
	})

	test('the diagram makes a query of what it shows, when whoever holds it opens one', async () => {
		const queries: string[][] = []
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers', childs: true }] }} editable={false} seen={[]} onQueryText={(...q) => queries.push(q)} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'Customers: header' })
		fireEvent.click(screen.getByRole('button', { name: 'query of the diagram: its data' }))
		expect(queries).toHaveLength(1)
		expect(queries[0][0]).toBe('shop')
		expect(queries[0][1]).toContain('Customers')
	})

	test('the property grid folds and unfolds, and is resized (its edge dragged, or the arrows on it)', () => {
		render(<Harness initial={{ name: 'crm', entities: [{ name: 'Customers' }] }} editable={false} seen={[]} />)
		fireEvent.click(screen.getByRole('tab', { name: 'List (1)' }))
		const separator = within(grid()).getByRole('separator', { name: /Resize/ })
		expect(separator.getAttribute('aria-valuenow')).toBe('340')
		fireEvent.keyDown(separator, { key: 'ArrowLeft' })
		expect(within(grid()).getByRole('separator').getAttribute('aria-valuenow')).toBe('360')
		fireEvent.keyDown(within(grid()).getByRole('separator'), { key: 'ArrowRight' })
		fireEvent.keyDown(within(grid()).getByRole('separator'), { key: 'ArrowLeft' })
		fireEvent.keyDown(within(grid()).getByRole('separator'), { key: 'ArrowLeft' })
		expect(within(grid()).getByRole('separator').getAttribute('aria-valuenow')).toBe('380')
		fireEvent.click(within(grid()).getByRole('button', { name: 'Collapse' }))
		expect(within(grid()).queryByRole('separator')).toBeNull()
		fireEvent.click(within(grid()).getByRole('button', { name: 'Expand' }))
		expect(within(grid()).getByRole('separator').getAttribute('aria-valuenow')).toBe('380')
	})
})

describe('the zoom of the diagram', () => {
	test('a box or a field chosen, or a field left out: the drawing stays where the user left it', async () => {
		let layouts = 0
		const counting: LayoutPort = async input => { layouts++; return rowLayout(input) }
		const Counted: React.FC = () => {
			const [view, setView] = useState<any>({ name: 'crm', entities: [{ name: 'Customers' }, { name: 'Orders' }] })
			return <ViewEditor kind="view" element={view} onChange={setView} editable domainEntities={ENTITIES} api={new DomainApi()} admin={admin} schema="shop" m={adminMessagesOf('en')} layout={counting} />
		}
		render(<Counted />)
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		await screen.findByRole('button', { name: 'Orders: header' })
		await new Promise(resolve => setTimeout(resolve, 50))
		const drawn = layouts
		const svg = document.querySelector('.lw-diagram-view svg g[transform]')!
		const before = svg.getAttribute('transform')
		fireEvent.click(screen.getByRole('button', { name: 'Orders: header' }))
		fireEvent.click(screen.getByRole('button', { name: 'Customers.name' }))
		await new Promise(resolve => setTimeout(resolve, 50))
		// nothing drawn again by a choice
		expect(layouts).toBe(drawn)
		expect(document.querySelector('.lw-diagram-view svg g[transform]')!.getAttribute('transform')).toBe(before)
		// the search: one of the boxes drawn, chosen on the right, nothing drawn again
		const search = screen.getByRole('combobox', { name: 'Find an entity' })
		fireEvent.change(search, { target: { value: 'cust' } })
		expect(within(screen.getByRole('listbox', { name: 'Find an entity' })).getAllByRole('option').map(o => o.textContent)).toEqual(['Customers'])
		fireEvent.keyDown(search, { key: 'Enter' })
		expect(within(grid()).getByRole('heading', { name: 'Customers' })).toBeTruthy()
		expect(layouts).toBe(drawn)
	})
})

describe('the filters in the diagram of the model', () => {
	test('a pattern finds in the whole domain, not only around the entity; emptied, its neighbours again', async () => {
		render(<DomainDiagram api={new DomainApi()} schema="shop" focus="Customers" layout={rowLayout} locale="en" />)
		const boxes = () => [...document.querySelectorAll('[data-entity]')].map(b => b.getAttribute('data-entity')).sort()
		await waitFor(() => expect(boxes()).toEqual(['Customers', 'Orders']))
		const filter = (entities: string) => {
			fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
			fireEvent.change(screen.getByLabelText('Filter entities'), { target: { value: entities } })
			fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
		}
		filter('line*')
		await waitFor(() => expect(boxes()).toEqual(['LineTaxes', 'Lines']))
		filter('')
		await waitFor(() => expect(boxes()).toEqual(['Customers', 'Orders']))
	})
})

describe('a box moved by hand', () => {
	// jsdom has no PointerEvent: without it the coordinates of a drag are lost
	if (!(globalThis as any).PointerEvent) {
		(globalThis as any).PointerEvent = class extends MouseEvent {
			pointerId: number
			constructor (type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1 }
		}
	}
	test('goes left of the drawing too: the others move by the same, so the first stays at the start', async () => {
		const saved: any[] = []
		const Saved: React.FC = () => {
			const [positions, setPositions] = useState<Record<string, { x: number, y: number }>>()
			return <DomainDiagram api={new DomainApi()} schema="shop" entities={['Customers', 'Orders']} layout={rowLayout} locale="en" positions={positions}
				onPositionsChange={p => { saved.push(p); setPositions(p) }} />
		}
		render(<Saved />)
		await waitFor(() => expect(document.querySelectorAll('[data-entity]')).toHaveLength(2))
		const box = document.querySelector('[data-entity=Customers]')!
		fireEvent.pointerDown(box, { clientX: 100, clientY: 100, button: 0, buttons: 1, pointerId: 1 })
		fireEvent.pointerMove(box, { clientX: 0, clientY: 100, buttons: 1, pointerId: 1 })
		fireEvent.pointerUp(box, { clientX: 0, clientY: 100, pointerId: 1 })
		await waitFor(() => expect(saved).toHaveLength(1))
		expect(saved[0].Customers).toEqual({ x: 0, y: 0 })
		expect(saved[0].Orders.x).toBeGreaterThan(300)
	})
})

describe('the arrangements of a diagram', () => {
	test('Arrange: each one lays the boxes out its way; in a saved diagram, its places are kept', async () => {
		const asked: (string | undefined)[] = []
		const columns: LayoutPort = async input => {
			asked.push(input.arrange)
			// top to bottom: one under the other; else, side by side
			const down = input.arrange === 'layeredDown'
			const at = new Map(input.nodes.map((n, i) => [n.id, down ? { x: 0, y: i * 200 } : { x: i * 300, y: 0 }]))
			return { nodes: at, edges: new Map(input.edges.map(e => [e.id, [at.get(e.source)!, at.get(e.target)!]])), width: 600, height: 400 }
		}
		const saved: any[] = []
		const Saved: React.FC = () => {
			const [positions, setPositions] = useState<Record<string, { x: number, y: number }>>({ Customers: { x: 500, y: 0 }, Orders: { x: 0, y: 0 } })
			return <DomainDiagram api={new DomainApi()} schema="shop" entities={['Customers', 'Orders']} layout={columns} locale="en" positions={positions}
				onPositionsChange={p => { saved.push(p); setPositions(p!) }} />
		}
		render(<Saved />)
		await waitFor(() => expect(document.querySelectorAll('[data-entity]')).toHaveLength(2))
		expect(asked).toEqual(['layered'])
		fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
		expect(screen.getAllByRole('menuitem').map(i => i.textContent?.trim())).toEqual(['✓ Layers, left to right', 'Layers, top to bottom', 'Forces', 'Spread out', 'Tree', 'Grid'])
		fireEvent.click(screen.getByRole('menuitem', { name: 'Layers, top to bottom' }))
		await waitFor(() => expect(saved).toHaveLength(1))
		expect(asked.at(-1)).toBe('layeredDown')
		expect(saved[0]).toEqual({ Customers: { x: 0, y: 0 }, Orders: { x: 0, y: 200 } })
		// the same one again: laid out again (what was moved by hand, back where it goes)
		fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
		fireEvent.click(screen.getByRole('menuitem', { name: '✓ Layers, top to bottom' }))
		await waitFor(() => expect(saved).toHaveLength(2))
	})
})

describe('the tabs of a view and a role: Config, List and Diagram', () => {
	test('Config: the view in YAML, read only; with Edit its YAML changes the view (its name stays)', async () => {
		const seen: any[] = []
		const initial = { name: 'crm', entities: [{ name: 'Customers' }] }
		const { unmount } = render(<Harness initial={initial} editable={false} seen={seen} />)
		expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Config', 'List (1)', 'Diagram'])
		fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
		const reading = screen.getByLabelText('Config crm', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(reading.value).toContain('name: Customers')
		expect(reading.readOnly).toBe(true)
		unmount()
		render(<Harness initial={initial} editable seen={seen} />)
		fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
		const editor = screen.getByLabelText('Config crm', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(editor.readOnly).toBe(false)
		fireEvent.change(editor, { target: { value: 'name: other\n' } })
		expect(screen.getByText('The name stays crm: rename it from the tree')).toBeTruthy()
		expect(seen).toEqual([])
		fireEvent.change(editor, { target: { value: 'name: crm\npii: mask\nentities:\n  - name: Customers\n  - name: Orders\n' } })
		expect(seen.at(-1)).toEqual({ name: 'crm', pii: 'mask', entities: [{ name: 'Customers' }, { name: 'Orders' }] })
		// the other tabs see what was written
		fireEvent.click(screen.getByRole('tab', { name: 'List (2)' }))
		expect(screen.getByRole('button', { name: 'Orders' })).toBeTruthy()
	})

	test('a role: the same tabs, Config, List and Diagram', () => {
		render(<ViewEditor kind="role" element={{ name: 'auditor', entities: [] }} onChange={() => undefined} editable={false} domainEntities={ENTITIES}
			api={new DomainApi()} admin={admin} schema="shop" m={adminMessagesOf('en')} layout={rowLayout} />)
		expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Config', 'List (0)', 'Diagram'])
		fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
		expect((screen.getByLabelText('Config auditor', { selector: 'textarea' }) as HTMLTextAreaElement).value).toContain('name: auditor')
	})
})
