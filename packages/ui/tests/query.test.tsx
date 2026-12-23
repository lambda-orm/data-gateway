// The form of a query of a project (λORM ≥ 7): its bar (as the one of the workbench), its definition, and its tab Test
// (the data, the options, run, the plan and the history of a query of the workbench)
import React from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AppElementView, AppElementViewProps } from '../src/components/AppElementView'
import { savedQueryApi } from '../src/application/savedQueryApi'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
beforeEach(() => localStorage.clear())
afterEach(cleanup)

const BODY = 'Customers.filter(p => p.name == name)'
const SCHEMA = `application:
  projects:
    - name: Crm
      content:
        - name: customerByName
          type: query
          signature: crm.customerByName(name:string)
          body: ${BODY}
`

const DOMAIN: any = { entities: [{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name', type: 'string' }] }], enums: [] }

class NamedApi extends FakeApi {
	public fail = false
	async query (schema: string, name: string, data?: unknown, options?: unknown) {
		this.calls.push({ operation: 'query', args: [schema, name, data, options] })
		if (this.fail) throw Object.assign(new Error('the entity Customers is not in the view catalog.admin'), { status: 403 })
		return [{ name: 'Ana' }]
	}
}

const of = (api: FakeApi, operation: string) => api.calls.filter(c => c.operation === operation).map(c => c.args)
const button = (name: string) => screen.queryByRole('button', { name }) as HTMLButtonElement | null
const body = () => screen.getByLabelText('Body') as HTMLTextAreaElement

const show = async (props: Partial<AppElementViewProps> = {}) => {
	const api = new NamedApi()
	const saved: any[] = []
	const admin: any = {
		readSchema: async () => ({ text: SCHEMA, version: 'v1' }),
		updateProjectElement: async (_: string, request: any) => { saved.push(request); return {} },
		addProjectElement: async () => ({}),
		renameProjectElement: async () => ({}),
		removeProjectElement: async () => ({})
	}
	render(<AppElementView admin={admin} api={api} schema="ilusor" project="Crm" folders={[]} name="customerByName" kind="query" domain={async () => DOMAIN} writable {...props} />)
	if (!props.isNew) await waitFor(() => expect(body().value).toBe(BODY))
	return { api, saved }
}

describe('the bar of a query of a project', () => {
	test('Edit, Rename and Delete while it is read; Save and Cancel while it is edited', async () => {
		await show()
		for (const name of ['Edit', 'Rename', 'Delete']) expect(button(name)).toBeTruthy()
		for (const name of ['Save', 'Cancel']) expect(button(name)).toBeNull()
		expect(button('Undo')!.disabled).toBe(true)
		expect(button('format the query')!.disabled).toBe(true)
		expect(button('copy the query')!.disabled).toBe(false)
		fireEvent.click(button('Edit')!)
		for (const name of ['Edit', 'Rename', 'Delete']) expect(button(name)).toBeNull()
		expect(button('Save')!.disabled).toBe(true)
		fireEvent.change(body(), { target: { value: 'Customers' } })
		expect(button('Save')!.disabled).toBe(false)
		fireEvent.click(button('Cancel')!)
		expect(body().value).toBe(BODY)
		expect(button('Edit')).toBeTruthy()
	})

	test('without application.write it can only be copied', async () => {
		await show({ writable: false })
		for (const name of ['Edit', 'Rename', 'Delete', 'Save', 'Cancel']) expect(button(name)).toBeNull()
		expect(button('copy the query')!.disabled).toBe(false)
		expect((screen.getByRole('button', { name: /wizard/ }) as HTMLButtonElement).disabled).toBe(true)
	})

	test('format, undo and redo of its text; Ctrl+S saves it', async () => {
		const { saved } = await show()
		fireEvent.click(button('Edit')!)
		fireEvent.change(body(), { target: { value: 'Customers.filter(p=>p.id==1).map(p=>{id:p.id})' } })
		const typed = body().value
		fireEvent.click(button('format the query')!)
		const formatted = body().value
		expect(formatted).not.toBe(typed)
		fireEvent.click(button('Undo')!)
		expect(body().value).toBe(typed)
		fireEvent.click(button('Redo')!)
		expect(body().value).toBe(formatted)
		fireEvent.keyDown(body(), { key: 's', ctrlKey: true })
		await waitFor(() => expect(saved.map(r => r.element.body)).toEqual([formatted]))
	})

	test('the wizard starts from its query and writes it; undo takes it back', async () => {
		await show()
		fireEvent.click(button('Edit')!)
		await waitFor(() => expect((screen.getByRole('button', { name: /wizard/ }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: /wizard/ }))
		expect((screen.getByLabelText('start from') as HTMLSelectElement).value).toBe('Customers')
		fireEvent.click(screen.getByLabelText('Customers.id'))
		fireEvent.click(screen.getByRole('button', { name: /^(create|update) the query$/ }))
		await waitFor(() => expect(screen.queryByLabelText('start from')).toBeNull())
		expect(body().value).toContain('p.name == name')
		expect(body().value).toContain('map(')
		fireEvent.click(button('Undo')!)
		expect(body().value).toBe(BODY)
	})
})

describe('the tab Test of a query of a project', () => {
	test('saved, it runs by the name its signature says, with its parameters; its result, or what failed', async () => {
		const { api } = await show()
		fireEvent.click(screen.getByRole('tab', { name: 'Test' }))
		expect(screen.getByText('crm.customerByName')).toBeTruthy()
		for (const name of [/^data/, /^options/, /^execute$/, /^plan$/, /^history/]) expect(screen.getByRole('button', { name })).toBeTruthy()
		await waitFor(() => expect(button('run')!.disabled).toBe(false))
		fireEvent.click(button('run')!)
		expect(await screen.findByText(/Ana/)).toBeTruthy()
		expect(of(api, 'query')).toEqual([['ilusor', 'crm.customerByName', { name: null }, undefined]])
		expect(of(api, 'execute')).toEqual([])
		api.fail = true
		fireEvent.click(button('run')!)
		expect((await screen.findAllByText(/not in the view catalog.admin/)).length).toBeGreaterThan(0)
		// its history is its own, not the one of the queries of the schema
		expect(screen.getByRole('button', { name: 'history (2)' })).toBeTruthy()
		expect(Object.keys(localStorage).filter(k => k.includes(':history:'))).toEqual(['lambdaorm-ui:history:ilusor#Crm/customerByName'])
	})

	test('edited and not saved, its text runs; the plan is the one of that text', async () => {
		const { api } = await show()
		fireEvent.click(button('Edit')!)
		fireEvent.change(body(), { target: { value: 'Customers' } })
		fireEvent.click(screen.getByRole('tab', { name: 'Test' }))
		expect(screen.queryByText('crm.customerByName')).toBeNull()
		await waitFor(() => expect(button('run')!.disabled).toBe(false))
		fireEvent.click(button('run')!)
		await waitFor(() => expect(of(api, 'execute')).toEqual([['ilusor', 'Customers', { name: null }, undefined]]))
		expect(of(api, 'query')).toEqual([])
		await waitFor(() => expect(button('run')!.disabled).toBe(false))
		fireEvent.click(button('plan')!)
		await waitFor(() => expect(of(api, 'plan')).toEqual([['ilusor', 'Customers', undefined]]))
	})
})

test('a query by its name is not read in streaming; its rows to a file, by its text', async () => {
	const api: any = new NamedApi()
	const streamed: string[] = []
	api.stream = async (_: string, query: string) => { streamed.push(query); return { rows: 0, bytes: 0 } }
	const named = savedQueryApi(api, query => query === BODY ? 'crm.customerByName' : undefined)
	await expect(named.stream!('s', BODY, {}, undefined, () => undefined)).rejects.toMatchObject({ name: 'StreamNotSupportedError' })
	await named.stream!('s', BODY, {}, undefined, () => undefined, undefined, true)
	await named.stream!('s', 'Customers', {}, undefined, () => undefined)
	expect(streamed).toEqual([BODY, 'Customers'])
})
