// A view in a file of its own: its form says and changes where it is written, and its file is edited as text
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectFileView } from '../src/components/ProjectFileView'
import { SchemaForms } from '../src/components/SchemaForms'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const VIEWS = [
	{ name: 'crm', file: 'views/crm.yaml', entities: [{ name: 'Orders' }], roles: [{ name: 'reader', entities: [{ name: '*', read: true }] }] },
	{ name: 'sales', entities: [{ name: 'Orders' }] }
]

describe('the file of a view', () => {
	const form = async (name: string) => {
		const patches: any[] = []
		const readSchema = vi.fn(async (_schema: string, _complete?: boolean) => ({ text: JSON.stringify({ domain: { entities: [{ name: 'Orders' }] }, infrastructure: { views: VIEWS } }), version: 'v1' }))
		const admin: any = { readSchema, patchSchema: async (_schema: string, patch: any) => { patches.push(patch); return { version: 'v2', references: [], added: 0, removed: 0 } } }
		render(<SchemaForms admin={admin} schema="s" writable locale="en" focus={{ section: 'views', name }} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
		// the form reads the model with the views complete
		expect(readSchema).toHaveBeenCalledWith('s', true)
		return patches
	}

	test('a view moves to a file with its entities', async () => {
		const patches = await form('sales')
		fireEvent.change(screen.getByLabelText('File of its own'), { target: { value: 'views/sales.yaml' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patches).toHaveLength(1))
		expect(patches[0]).toEqual({ op: 'set', at: ['infrastructure', 'views', 'sales'], value: { ...VIEWS[1], file: 'views/sales.yaml' }, expected: VIEWS[1] })
	})

	test('and back to the lambdaORM.yaml, with its roles', async () => {
		const patches = await form('crm')
		expect((screen.getByLabelText('File of its own') as HTMLInputElement).value).toBe('views/crm.yaml')
		fireEvent.change(screen.getByLabelText('File of its own'), { target: { value: '' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patches).toHaveLength(1))
		const { file, ...inline } = VIEWS[0]
		expect(patches[0].value).toEqual(inline)
		expect(patches[0].expected.file).toBe(file)
	})

	test('as text', async () => {
		const writeViewFile = vi.fn(async () => ({ path: 'views/crm.yaml', version: 'v2' }))
		const admin: any = { viewFile: async () => ({ path: 'views/crm.yaml', view: 'crm', text: 'name: crm\n', version: 'v1' }), writeViewFile }
		render(<ProjectFileView of="view" admin={admin} schema="s" file="views/crm.yaml" writable locale="en" />)
		// what it is, first; Edit goes to its YAML
		await waitFor(() => expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('crm'))
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		fireEvent.change(screen.getByLabelText('views/crm.yaml'), { target: { value: 'name: crm\nentities: []\n' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(writeViewFile).toHaveBeenCalledWith('s', 'views/crm.yaml', 'name: crm\nentities: []\n', 'v1'))
	})
})
