// The view of a mapping: its entities with their tables and, unfolded, their properties with their columns; the
// diagram of its tables (a table by entity, a column by property that says the property it maps).
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MappingView, tablesOf } from '../src/components/MappingView'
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
			{ name: 'id', type: 'id', required: true },
			{ name: 'legalName', type: 'legal_name' }
		])
		expect(tables.entities[1].relations).toEqual([{ name: 'company', type: 'oneToMany', from: 'companyId', entity: 'Companies : crm_companies', to: 'id' }])
	})
})

describe('the view of a mapping', () => {
	class MappingApi extends FakeApi { async mapping () { return CRM } }

	test('its entities with their tables; one unfolded, its properties with their columns; the filter; the diagram', async () => {
		const opened: string[] = []
		render(<MappingView api={new MappingApi()} schema="northwind/v1" name="crm" locale="en" onOpenEntity={e => opened.push(e)} />)
		await waitFor(() => expect(screen.getByText('crm_companies')).toBeTruthy())
		expect(screen.getByRole('tab', { name: 'Entities (2)' }).getAttribute('aria-selected')).toBe('true')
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

	test('Edit: the form of the mapping', async () => {
		let edited = 0
		render(<MappingView api={new MappingApi()} schema="s" name="crm" locale="es" onEdit={() => edited++} />)
		await waitFor(() => expect(screen.getByRole('tab', { name: 'Diagrama' })).toBeTruthy())
		fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
		expect(edited).toBe(1)
	})
})
