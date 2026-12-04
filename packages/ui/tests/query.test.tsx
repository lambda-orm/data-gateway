// The form of a query of a project (λORM ≥ 7): its definition, and run by the name its signature says in its tab Run
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AppElementView } from '../src/components/AppElementView'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const SCHEMA = `application:
  projects:
    - name: Crm
      content:
        - name: customerByName
          type: query
          signature: crm.customerByName(name:string)
          body: Customers.filter(p => p.name == name)
`

const admin: any = { readSchema: async () => ({ text: SCHEMA, version: 'v1' }) }
const domain = async (): Promise<any> => ({ entities: [{ name: 'Customers', properties: [{ name: 'name', type: 'string' }] }] })

describe('a query', () => {
	test('run by the name its signature says, with its parameters and the view chosen; its result, or what failed', async () => {
		const asked: unknown[] = []
		let fail = false
		const runQuery = async (name: string, data: unknown, options?: unknown) => {
			asked.push({ name, data, options })
			if (fail) throw Object.assign(new Error('the entity Customers is not in the view catalog.admin'), { status: 403 })
			return [{ name: 'Ana' }]
		}
		render(<AppElementView admin={admin} schema="ilusor" project="Crm" folders={[]} name="customerByName" kind="query" domain={domain} runQuery={runQuery} views={async () => ['catalog.admin', 'crm.admin']} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Run' }))
		expect(await screen.findByText('crm.customerByName')).toBeTruthy()
		await screen.findByRole('option', { name: 'crm.admin' })
		fireEvent.change(screen.getByLabelText('View'), { target: { value: 'crm.admin' } })
		fireEvent.click(screen.getByRole('button', { name: 'Run' }))
		await waitFor(() => expect(asked).toEqual([{ name: 'crm.customerByName', data: { name: null }, options: { view: 'crm.admin' } }]))
		expect(await screen.findByText(/Ana/)).toBeTruthy()
		fail = true
		fireEvent.change(screen.getByLabelText('View'), { target: { value: '' } })
		fireEvent.click(screen.getByRole('button', { name: 'Run' }))
		expect(await screen.findByText(/not in the view catalog.admin/)).toBeTruthy()
		expect(asked[1]).toEqual({ name: 'crm.customerByName', data: { name: null }, options: undefined })
	})
})
