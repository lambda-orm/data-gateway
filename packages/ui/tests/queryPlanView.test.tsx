// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryPlanView } from '../src/components/QueryPlanView'
import { QueryPlanValue } from '../src/domain/queryPlan'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(() => { cleanup(); localStorage.clear() })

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
	test('the diagram: the query and its mapping as tables, a row or a table chosen shows its detail', async () => {
		render(<QueryPlanView value={VALUE} />)
		expect(Array.from(document.querySelectorAll('.lw-plan-column')).map(c => c.textContent)).toEqual(['domain', 'mapping', 'dialect', 'source'])
		const detail = screen.getByRole('complementary', { name: 'Detail' })
		expect(within(detail).getByText('Choose a box to see its detail.')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'field name' }))
		await waitFor(() => expect(within(detail).getByText('Products.name')).toBeTruthy())
		expect(within(detail).getByText('readExp')).toBeTruthy()
		// its column in the mapping is lit with it, and has its own detail
		fireEvent.click(screen.getByRole('button', { name: 'column ProductName' }))
		await waitFor(() => expect(Array.from(detail.querySelectorAll('dt')).map(dt => dt.textContent)).toEqual(['column', 'property']))
		// the sentence that runs, in the lane dialect
		fireEvent.click(screen.getByRole('button', { name: 'dialect PostgreSQL' }))
		await waitFor(() => expect(within(detail).getByText('SELECT UPPER(p.ProductName) AS "name" FROM Products p')).toBeTruthy())
		expect(screen.getByText('FROM Products p')).toBeTruthy()
	})

	test('without metadata.read: the plan alone, and why; the YAML is the plan', async () => {
		render(<QueryPlanView value={{ plan: VALUE.plan, metadataError: { name: 'ForbiddenError', message: 'no', status: 403 } }} who="agent" />)
		expect(screen.getByRole('status').textContent).toContain('"agent" has no metadata.read')
		expect(await screen.findByRole('button', { name: 'source Northwind' })).toBeTruthy()
		expect(screen.getByRole('button', { name: 'query Products' })).toBeTruthy()
		fireEvent.click(screen.getByRole('tab', { name: 'YAML' }))
		await waitFor(() => expect((screen.getByRole('textbox', { name: 'plan yaml' }) as HTMLTextAreaElement).value).toContain('sentence: SELECT 1'))
	})
})
