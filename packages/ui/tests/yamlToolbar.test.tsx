// The toolbar of a YAML editor: expand and collapse (all, to a level), find, copy, wrap and, when it is edited, Format
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CodeEditor } from '../src/components/CodeEditor'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

describe('the toolbar of a YAML', () => {
	test('above the editor, in the language of the IDE; copy copies all', async () => {
		const written: string[] = []
		Object.assign(navigator, { clipboard: { writeText: async (text: string) => { written.push(text) } } })
		render(<CodeEditor ariaLabel="domain" language="yaml" value={'a:\n  b: 1\n'} onChange={() => undefined} locale="es" />)
		const bar = screen.getByRole('toolbar', { name: 'domain: tools' })
		expect(within(bar).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual([
			'Expandir todo', 'Contraer todo', 'Contraer al nivel 1', 'Contraer al nivel 2', 'Contraer al nivel 3', 'Contraer al nivel 4', 'Contraer al nivel 5', 'Deshacer', 'Rehacer', 'Buscar / reemplazar', 'Copiar todo', 'Números de línea', 'Vista general: todo el texto en miniatura', 'Ajustar las líneas largas', null
		])
		expect(within(bar).getByRole('button', { name: 'Formatear' })).toBeTruthy()
		fireEvent.click(within(bar).getByRole('button', { name: 'Copiar todo' }))
		await waitFor(() => expect(written).toEqual(['a:\n  b: 1\n']))
	})

	test('read only: no Format, no Undo / Redo; not a YAML or a line of a form: no toolbar', () => {
		const { rerender } = render(<CodeEditor ariaLabel="x" language="yaml" readOnly value="a: 1" onChange={() => undefined} />)
		expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Format' })).toBeNull()
		expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Undo' })).toBeNull()
		rerender(<CodeEditor ariaLabel="x" language="yaml" compact value="a: 1" onChange={() => undefined} />)
		expect(screen.queryByRole('toolbar')).toBeNull()
		rerender(<CodeEditor ariaLabel="x" language="typescript" value="1" onChange={() => undefined} />)
		expect(screen.queryByRole('toolbar')).toBeNull()
	})
})
