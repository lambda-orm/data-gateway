// The view of a mapping: List, its entities with their tables and, unfolded, their properties with their columns;
// Diagram, the diagram of its tables (a table by entity, a column by property that says the property it maps); Config,
// the mapping as the lambdaORM.yaml has it, edited in place.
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
		// the first tab is List, and it opens with it (Config only with the administration)
		await waitFor(() => expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['List (2)', 'Diagram']))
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
		await waitFor(() => expect(screen.getByText('crm_locations')).toBeTruthy())
		fireEvent.click(screen.getByText('Locations'))
		const rows = () => screen.getAllByRole('row').map(r => r.getAttribute('aria-label')).filter(n => n?.startsWith('Locations.'))
		expect(rows()).toEqual(['Locations.companyId', 'Locations.id'])
		fireEvent.change(screen.getByRole('combobox', { name: 'Order of the fields' }), { target: { value: 'declared' } })
		expect(rows()).toEqual(['Locations.id', 'Locations.companyId'])
	})

	test('Edit: the form of the mapping', async () => {
		let edited = 0
		render(<MappingView api={new MappingApi()} schema="s" name="crm" locale="es" onEdit={() => edited++} />)
		await waitFor(() => expect(screen.getByRole('tab', { name: 'Diagrama' })).toBeTruthy())
		fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
		expect(edited).toBe(1)
	})

	/** the administration of a lambdaORM.yaml with the mapping crm: what it was asked to patch */
	const adminOf = () => {
		const patches: any[] = []
		const text = 'domain: {}\ninfrastructure:\n  mappings:\n    - name: crm\n      entities:\n        - name: Companies\n          mapping: crm_companies\n'
		const admin = { readSchema: async () => ({ text, version: 'v1' }), patchSchema: async (_schema: string, patch: any) => { patches.push(patch); return { version: 'v2', references: [], added: 0, removed: 0 } } }
		return { admin: admin as any, patches }
	}

	test('Config: the mapping as the lambdaORM.yaml has it, read only; Edit there edits it in place and saves it', async () => {
		const { admin, patches } = adminOf()
		let edited = 0
		render(<MappingView api={new MappingApi()} schema="s" name="crm" locale="en" admin={admin} writable onEdit={() => edited++} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Config' }))
		const reading = await screen.findByLabelText('Config crm', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(reading.value).toContain('mapping: crm_companies')
		expect(reading.readOnly).toBe(true)
		// Edit on Config: its YAML, not the form
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		expect(edited).toBe(0)
		const editor = screen.getByLabelText('Config crm', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(editor.readOnly).toBe(false)
		// its name stays: a rename is done from the tree
		fireEvent.change(editor, { target: { value: 'name: other\n' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		expect(await screen.findByText('The name of the mapping stays crm: rename it from the tree')).toBeTruthy()
		fireEvent.change(screen.getByLabelText('Config crm', { selector: 'textarea' }), { target: { value: 'name: crm\nentities:\n  - name: Companies\n    mapping: companies\n' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patches).toHaveLength(1))
		expect(patches[0]).toMatchObject({ op: 'set', at: ['infrastructure', 'mappings', 'crm'], value: { name: 'crm', entities: [{ name: 'Companies', mapping: 'companies' }] }, expected: { name: 'crm', entities: [{ name: 'Companies', mapping: 'crm_companies' }] } })
		await screen.findByText('Saved: the gateway reloads the schema')
		expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy()
		// on List, Edit is the form
		fireEvent.click(screen.getByRole('tab', { name: 'List (2)' }))
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		expect(edited).toBe(1)
	})

	test('Config without infrastructure.write: read only, no Edit there', async () => {
		const { admin } = adminOf()
		render(<MappingView api={new MappingApi()} schema="s" name="crm" locale="en" admin={admin} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Config' }))
		await screen.findByLabelText('Config crm', { selector: 'textarea' })
		expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
	})
})
