// Format in the editors of YAML: a YAML that is edited is written well, its comments kept; read only, no Format
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectFileView } from '../src/components/ProjectFileView'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

describe('Format of a YAML', () => {
	test('only while it is edited; a line of objects in blocks, its comment kept; what is not YAML says so', async () => {
		const admin: any = {
			projectFile: async () => ({ path: 'projects/base.yaml', project: 'base', text: '# base\nname: base\ncontent: [{name: all, type: query, description: all the persons of the base, body: \"Persons.page(1, 100)\"}]\n', version: 'v1' }),
			writeProjectFile: async () => ({ path: 'projects/base.yaml', version: 'v2' })
		}
		render(<ProjectFileView admin={admin} schema="ilusor" file="projects/base.yaml" writable locale="es" />)
		await waitFor(() => expect((screen.getByLabelText('Nombre') as HTMLInputElement).value).toBe('base'))
		fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
		expect(screen.queryByRole('button', { name: 'Formatear' })).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
		fireEvent.click(await screen.findByRole('button', { name: 'Formatear' }))
		expect((screen.getByLabelText('projects/base.yaml') as HTMLTextAreaElement).value).toBe('# base\nname: base\ncontent:\n  - name: all\n    type: query\n    description: all the persons of the base\n    body: \"Persons.page(1, 100)\"\n')
		fireEvent.change(screen.getByLabelText('projects/base.yaml'), { target: { value: 'content: [ {' } })
		fireEvent.click(screen.getByRole('button', { name: 'Formatear' }))
		expect(screen.getByRole('status').textContent).toBe('Todavía no es YAML: nada que formatear')
	})
})
