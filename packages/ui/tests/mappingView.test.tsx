// The view of a mapping: List, its entities with their tables and, unfolded, their properties with their columns;
// Diagram, the diagram of its tables (a table by entity, a column by property that says the property it maps); with
// its form, read and edited in place.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MappingView, tablesOf } from '../src/components/MappingView'
import { SchemaForms } from '../src/components/SchemaForms'
import { MappingInfo } from '../src/application/ports'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const CRM: MappingInfo = {
	name: 'crm',
	entities: [
		{ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', mapping: 'created_at' }] },
		{
			name: 'Companies', mapping: 'crm_companies', primaryKey: ['id'],
			properties: [{ name: 'id', mapping: 'id', type: 'string', dbType: 'uuid', length: 36, required: true }, { name: 'legalName', mapping: 'legal_name', type: 'string', length: 255 }]
		},
		{
			name: 'Locations', mapping: 'crm_locations', primaryKey: ['id'],
			properties: [{ name: 'id', mapping: 'id', dbType: 'uuid' }, { name: 'companyId', mapping: 'company_id', dbType: 'uuid' }],
			relations: [{ name: 'company', type: 'oneToMany', from: 'companyId', entity: 'Companies', to: 'id' }]
		}
	]
}

describe('the tables of a mapping', () => {
	test('a table by entity (not the abstract ones), a row by property with its column, the relations between them', () => {
		const tables = tablesOf(CRM)
		// a table: the entity first, then its table (entity : mapping)
		expect(tables.entities.map(e => e.name)).toEqual(['Companies : crm_companies', 'Locations : crm_locations'])
		// a row: the property first, then its column (property : mapping)
		expect(tables.entities[0].properties).toEqual([
			{ name: 'id', note: 'id', required: true },
			{ name: 'legalName', note: 'legal_name' }
		])
		expect(tables.entities[1].relations).toEqual([{ name: 'company', type: 'oneToMany', from: 'companyId', entity: 'Companies : crm_companies', to: 'id' }])
	})
})

describe('the view of a mapping', () => {
	class MappingApi extends FakeApi { async mapping () { return CRM } }

	test('its entities with their tables; one unfolded, its properties with their columns; the filter; the diagram', async () => {
		const opened: string[] = []
		render(<MappingView api={new MappingApi()} schema="northwind/v1" name="crm" locale="en" onOpenEntity={e => opened.push(e)} />)
		// Information first; Config only with the administration
		await waitFor(() => expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'List (2)', 'Diagram']))
		await screen.findByText('2: crm_companies, crm_locations')
		fireEvent.click(screen.getByRole('tab', { name: 'List (2)' }))
		expect(screen.getByRole('tab', { name: 'List (2)' }).getAttribute('aria-selected')).toBe('true')
		await waitFor(() => expect(screen.getByText('crm_companies')).toBeTruthy())
		expect(screen.queryByText('legal_name')).toBeNull()
		fireEvent.click(screen.getByText('Companies'))
		expect(screen.getByRole('row', { name: 'Companies.legalName' }).textContent).toContain('legal_name')
		fireEvent.doubleClick(screen.getByText('Locations'))
		expect(opened).toEqual(['Locations'])
		// the filter: by a column it unfolds the entity that has it
		fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'company_id' } })
		await waitFor(() => expect(screen.queryByText('crm_companies')).toBeNull())
		expect(screen.getByRole('row', { name: 'Locations.companyId' })).toBeTruthy()
		fireEvent.click(screen.getByRole('tab', { name: 'Diagram' }))
		expect(screen.getByText(/The tables of the mapping/)).toBeTruthy()
	})

	test('the order of the properties: by name at first, or as the mapping declares them', async () => {
		render(<MappingView api={new MappingApi()} schema="s" name="crm" locale="en" />)
		fireEvent.click(await screen.findByRole('tab', { name: 'List (2)' }))
		await waitFor(() => expect(screen.getByText('crm_locations')).toBeTruthy())
		fireEvent.click(screen.getByText('Locations'))
		const rows = () => screen.getAllByRole('row').map(r => r.getAttribute('aria-label')).filter(n => n?.startsWith('Locations.'))
		expect(rows()).toEqual(['Locations.companyId', 'Locations.id'])
		fireEvent.change(screen.getByRole('combobox', { name: 'Order of the fields' }), { target: { value: 'declared' } })
		expect(rows()).toEqual(['Locations.id', 'Locations.companyId'])
	})

	test('with its form: its tabs and its buttons in the header, read and edited in place', async () => {
		const patches: any[] = []
		const text = 'domain:\n  entities: [{ name: Companies, properties: [{ name: id }] }]\ninfrastructure:\n  mappings:\n    - name: crm\n      entities:\n        - name: Companies\n          mapping: crm_companies\n'
		const admin: any = { readSchema: async () => ({ text, version: 'v1' }), patchSchema: async (_schema: string, patch: any) => { patches.push(patch); return { version: 'v2', references: [], added: 0, removed: 0 } } }
		const api = new MappingApi()
		const focus = { section: 'mappings' as const, name: 'crm' }
		render(<MappingView api={api} schema="s" name="crm" locale="en" form={<SchemaForms admin={admin} api={api} schema="s" writable locale="en" focus={focus} />} />)
		const tabs = await screen.findByRole('tablist', { name: 'crm' })
		await waitFor(() => expect(within(tabs).getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'Config', 'List (1)', 'Diagram']))
		fireEvent.click(within(tabs).getByRole('tab', { name: 'List (1)' }))
		expect(screen.queryByLabelText('Companies table')).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		// the same list, in the same tab
		fireEvent.change(screen.getByLabelText('Companies table'), { target: { value: 'companies' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patches).toHaveLength(1))
		expect(patches[0]).toMatchObject({ op: 'set', at: ['infrastructure', 'mappings', 'crm'], value: { name: 'crm', entities: [{ name: 'Companies', mapping: 'companies' }] } })
		await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy())
	})
})
