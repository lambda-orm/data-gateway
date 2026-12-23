// The form of a script (λORM ≥ 7): its definition (signature, body) and, in another tab, its tests with their data
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AppElementView } from '../src/components/AppElementView'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const SCHEMA = `application:
  projects:
    - name: Crm
      content:
        - name: renameCountry
          type: script
          signature: crm.renameCountry(from:string, to:string):number
          body: |
            const rows = orm.execute('Customers.filter(p => p.country == from).update({ country: to })', { from: from, to: to })
            return rows
          tests:
            - { name: none, data: { from: Nowhere, to: Somewhere }, expected: 0 }
`

const admin: any = {
	readSchema: async () => ({ text: SCHEMA, version: 'v1' }),
	updateProjectElement: async () => ({ project: 'Crm', version: 'v2' })
}
const domain = async (): Promise<any> => ({ entities: [] })

describe('a script', () => {
	test('its definition (signature, body; not deterministic) and its tests with their data in another tab', async () => {
		render(<AppElementView admin={admin} schema="crm" project="Crm" folders={[]} name="renameCountry" kind="script" writable domain={domain} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Definition' }))
		expect(((await screen.findByLabelText('Signature')) as HTMLTextAreaElement).value).toBe('crm.renameCountry(from:string, to:string):number')
		expect(screen.queryByRole('checkbox', { name: 'Deterministic' })).toBeNull()
		expect((screen.getByLabelText('Body') as HTMLTextAreaElement).value).toContain('orm.execute')
		fireEvent.click(screen.getByRole('tab', { name: 'Tests (1)' }))
		expect((screen.getByLabelText('Data 1') as HTMLInputElement).value).toBe('{"from":"Nowhere","to":"Somewhere"}')
		expect(screen.queryByLabelText('Executes 1')).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		fireEvent.click(screen.getByRole('button', { name: 'Add a test' }))
		expect((screen.getByLabelText('Data 2') as HTMLInputElement).placeholder).toBe('{"from":null,"to":null}')
		fireEvent.change(screen.getByLabelText('Data 2'), { target: { value: '{"from":"AR","to":"Argentina"}' } })
		fireEvent.change(screen.getByLabelText('Expected 2'), { target: { value: '3' } })
		const saved: any[] = []
		admin.updateProjectElement = async (_schema: string, request: any) => { saved.push(request); return { project: 'Crm', version: 'v2' } }
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await screen.findByText('Saved: the gateway reloads the schema')
		expect(saved[0].element.tests[1]).toEqual({ name: 'test2', data: { from: 'AR', to: 'Argentina' }, expected: 3 })
	})

	test('its tests run by the name its signature says: crm.renameCountry', async () => {
		const asked: unknown[] = []
		const running: any = {
			...admin,
			functionTests: async (_schema: string, request: unknown) => {
				asked.push(request)
				return [{ function: 'crm.renameCountry', dialect: 'script', passed: true, date: 'now', tests: [{ name: 'none', passed: true, result: 0 }] }]
			}
		}
		render(<AppElementView admin={running} schema="crm" project="Crm" folders={[]} name="renameCountry" kind="script" writable domain={domain} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Tests (1)' }))
		fireEvent.click(await screen.findByRole('button', { name: 'Run the tests' }))
		expect((await screen.findByLabelText('none script')).textContent).toBe('✓ script: 0')
		expect(asked).toEqual([{ functions: ['crm.renameCountry'] }])
	})

	test('Rename next to Edit: its new name in a dialog, sent with the one read; Delete, asked first', async () => {
		const sent: any[] = []
		const renamed: string[] = []
		let removed = false
		const acting: any = {
			...admin,
			renameProjectElement: async (_schema: string, request: any) => { sent.push(['rename', request]); return { project: 'Crm', file: 'projects/crm.yaml', version: 'v2', element: request.to } },
			removeProjectElement: async (_schema: string, request: any) => { sent.push(['remove', request]); return { project: 'Crm', file: 'projects/crm.yaml', version: 'v3' } }
		}
		render(<AppElementView admin={acting} schema="crm" project="Crm" folders={[]} name="renameCountry" kind="script" writable domain={domain} onRenamed={to => renamed.push(to)} onRemoved={() => { removed = true }} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Rename' }))
		fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'moveCountry' } })
		fireEvent.submit(screen.getByLabelText('New name').closest('form')!)
		await waitFor(() => expect(renamed).toEqual(['moveCountry']))
		expect(sent[0]).toEqual(['rename', expect.objectContaining({ project: 'Crm', name: 'renameCountry', to: 'moveCountry', expected: expect.objectContaining({ type: 'script' }) })])
		fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
		expect(screen.getByText(/renameCountry leaves the project Crm/)).toBeTruthy()
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
		await waitFor(() => expect(removed).toBe(true))
		expect(sent[1]).toEqual(['remove', expect.objectContaining({ project: 'Crm', name: 'renameCountry' })])
	})
})
