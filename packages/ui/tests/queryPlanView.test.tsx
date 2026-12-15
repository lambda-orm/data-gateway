// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryPlanView } from '../src/components/QueryPlanView'
import { LayoutPort } from '../src/infrastructure/elkLayout'
import { QueryPlanValue } from '../src/domain/queryPlan'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(() => { cleanup(); localStorage.clear() })

/** the boxes one under the other, the lines straight: enough to draw them in jsdom */
const stacked: LayoutPort = async ({ nodes, edges }) => ({
	nodes: new Map(nodes.map((n, i) => [n.id, { x: 0, y: i * 80 }])),
	edges: new Map(edges.map(e => [e.id, [{ x: 0, y: 0 }, { x: 10, y: 10 }]])),
	width: 400,
	height: nodes.length * 80
})

const VALUE: QueryPlanValue = {
	plan: { entity: 'Products', dialect: 'PostgreSQL', source: 'Northwind', sentence: 'SELECT 1' },
	metadata: {
		entity: 'Products', alias: 'p', clause: 'select', view: 'default.owner', stage: 'default',
		source: { name: 'Northwind', dialect: 'PostgreSQL', mapping: 'default' },
		mapping: { name: 'default', entity: 'Products', table: 'Products' },
		sentence: 'SELECT UPPER(p.ProductName) AS "name" FROM Products p',
		clauses: [{ name: 'map', expression: 'p => { name: p.name }', resolved: 'p => { name: upper(p.name) }' }],
		fields: [{ name: 'name', type: 'string', property: 'Products.name', column: 'ProductName', expression: 'p.name', readExp: 'upper(name)', resolved: 'upper(p.name)' }]
	}
}

describe('QueryPlanView', () => {
	test('the diagram: a box chosen shows its detail on the right', async () => {
		render(<QueryPlanView value={VALUE} layout={stacked} />)
		// the lanes, left to right
		await screen.findByRole('button', { name: 'field name' })
		expect(Array.from(document.querySelectorAll('.lw-plan-lane')).map(l => l.getAttribute('aria-label'))).toEqual(['lane query', 'lane domain', 'lane mapping', 'lane source'])
		const field = screen.getByRole('button', { name: 'field name' })
		const detail = screen.getByRole('complementary', { name: 'Detail' })
		expect(within(detail).getByText('Choose a box to see its detail.')).toBeTruthy()
		fireEvent.click(field)
		await waitFor(() => expect(within(detail).getByText('Products.name')).toBeTruthy())
		expect(within(detail).getByText('readExp')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'field ProductName' }))
		await waitFor(() => expect(Array.from(detail.querySelectorAll('dt')).map(dt => dt.textContent)).toEqual(['field', 'column']))
		fireEvent.click(screen.getByRole('button', { name: 'sql Products' }))
		await waitFor(() => expect(within(detail).getByText('SELECT UPPER(p.ProductName) AS "name" FROM Products p')).toBeTruthy())
		// the fields can be hidden
		fireEvent.click(screen.getByRole('checkbox', { name: /fields/ }))
		await waitFor(() => expect(screen.queryByRole('button', { name: 'field name' })).toBeNull())
		expect(screen.queryByRole('button', { name: 'field ProductName' })).toBeNull()
	})

	test('without metadata.read: the plan alone, and why; the YAML is the plan', async () => {
		render(<QueryPlanView value={{ plan: VALUE.plan, metadataError: { name: 'ForbiddenError', message: 'no', status: 403 } }} who="agent" layout={stacked} />)
		expect(screen.getByRole('status').textContent).toContain('"agent" has no metadata.read')
		expect(await screen.findByRole('button', { name: 'source Northwind' })).toBeTruthy()
		expect(screen.queryByRole('checkbox', { name: /fields/ })).toBeNull()
		fireEvent.click(screen.getByRole('tab', { name: 'YAML' }))
		await waitFor(() => expect((screen.getByRole('textbox', { name: 'plan yaml' }) as HTMLTextAreaElement).value).toContain('sentence: SELECT 1'))
	})
})
