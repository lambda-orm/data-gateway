// The form of a dialect function: its definition (signature, base, a card for each dialect) and, in another tab, its tests
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AppElementView } from '../src/components/AppElementView'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const SCHEMA = `application:
  projects:
    - name: Crm
      content:
        - name: fullName
          type: dialectFunction
          signature: Crm.fullName(c:Customers):string
          dialects:
            base: concat(c.firstName, ' ', c.lastName)
            PostgreSQL: "{c.firstName} || ' ' || {c.lastName}"
          tests:
            - { name: joined, execute: "Crm.fullName(c)", expected: Ana Paz }
`

const admin: any = {
	readSchema: async () => ({ text: SCHEMA, version: 'v1' }),
	checkExpression: async () => ({ issues: [] }),
	updateProjectElement: async () => ({ project: 'Crm', version: 'v2' })
}
const domain = async (): Promise<any> => ({ entities: [{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'firstName', type: 'string' }, { name: 'lastName', type: 'string' }], relations: [] }] })

describe('a dialect function', () => {
	test('its definition (signature, deterministic, base, a card for each dialect) and its tests in another tab; a dialect added, one removed', async () => {
		render(<AppElementView admin={admin} schema="crm" project="Crm" folders={[]} name="fullName" kind="dialectFunction" writable domain={domain} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Definition' }))
		expect(((await screen.findByLabelText('Signature')) as HTMLTextAreaElement).value).toBe('Crm.fullName(c:Customers):string')
		expect(screen.getByRole('checkbox', { name: 'Deterministic' })).toBeTruthy()
		expect(screen.getByRole('tab', { name: 'Definition' }).getAttribute('aria-selected')).toBe('true')
		expect(screen.getByText('PostgreSQL')).toBeTruthy()
		expect(screen.queryByLabelText('Name of the test 1')).toBeNull()
		fireEvent.click(screen.getByRole('tab', { name: 'Tests (1)' }))
		expect((screen.getByLabelText('Name of the test 1') as HTMLInputElement).value).toBe('joined')
		expect(screen.queryByText('PostgreSQL')).toBeNull()
		fireEvent.click(screen.getByRole('tab', { name: 'Definition' }))
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		fireEvent.change(screen.getByRole('combobox', { name: 'Add a dialect' }), { target: { value: 'MySQL' } })
		expect(screen.getByText('MySQL')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Remove the dialect PostgreSQL' }))
		expect(screen.queryByText('PostgreSQL', { selector: 'strong' })).toBeNull()
	})

	test('a signature that is not one says so', async () => {
		const wrong: any = { ...admin, readSchema: async () => ({ text: SCHEMA.replace('Crm.fullName(c:Customers):string', 'fullName(c)'), version: 'v1' }) }
		render(<AppElementView admin={wrong} schema="crm" project="Crm" folders={[]} name="fullName" kind="dialectFunction" domain={domain} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Definition' }))
		expect(await screen.findByText('Not a signature: [namespace.]name(param:type, …):type')).toBeTruthy()
	})

	test('its tests run from the form (as saved), by the name its signature says: each dialect with each test, passed or not', async () => {
		const asked: unknown[] = []
		const running: any = {
			...admin,
			functionTests: async (schema: string, request: unknown) => {
				asked.push([schema, request])
				return [
					{ function: 'Crm.fullName', dialect: 'PostgreSQL', passed: true, date: 'now', tests: [{ name: 'joined', passed: true, result: 'Ana Paz' }] },
					{ function: 'Crm.fullName', dialect: 'MySQL', passed: false, date: 'now', error: 'joined: no', tests: [{ name: 'joined', passed: false, error: 'expected Ana Paz' }] }
				]
			}
		}
		render(<AppElementView admin={running} schema="crm" project="Crm" folders={[]} name="fullName" kind="dialectFunction" writable domain={domain} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Tests (1)' }))
		const run = await screen.findByRole('button', { name: 'Run the tests' })
		fireEvent.click(run)
		// by test: its name, then a line for each engine with its result
		expect(await screen.findByText('Name of the test: joined')).toBeTruthy()
		expect(screen.getByLabelText('joined PostgreSQL').textContent).toBe('✓ PostgreSQL: "Ana Paz"')
		expect(screen.getByLabelText('joined MySQL').textContent).toBe('✗ MySQL: expected Ana Paz')
		expect(screen.getByText('expected Ana Paz')).toBeTruthy()
		expect(asked).toEqual([['crm', { functions: ['Crm.fullName'] }]])
		// changed and not saved: the gateway would run what is saved
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		fireEvent.change(screen.getByLabelText('Name of the test 1'), { target: { value: 'other' } })
		expect((screen.getByRole('button', { name: 'Run the tests' }) as HTMLButtonElement).disabled).toBe(true)
		expect(screen.getAllByText('Save it to run its tests').length).toBeGreaterThan(0)
	})

	test('saved only if its tests pass: what failed in its tab Tests, the function as it was', async () => {
		const failing: any = {
			...admin,
			updateProjectElement: async () => {
				throw Object.assign(new Error('Crm.fullName was not saved: its tests failed: 3xpr: joined: expected Ana Paz'), {
					status: 422,
					details: { tests: [{ function: 'Crm.fullName', dialect: '3xpr', passed: false, date: 'now', error: 'joined: no', tests: [{ name: 'joined', passed: false, error: 'expected Ana Paz, got AnaPaz' }] }] }
				})
			}
		}
		render(<AppElementView admin={failing} schema="crm" project="Crm" folders={[]} name="fullName" kind="dialectFunction" writable domain={domain} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
		fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'the full name' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		expect(await screen.findByText('expected Ana Paz, got AnaPaz')).toBeTruthy()
		expect(screen.getByRole('tab', { name: 'Tests (1)' }).getAttribute('aria-selected')).toBe('true')
		expect(screen.getByLabelText('joined 3xpr').textContent).toBe('✗ 3xpr: expected Ana Paz, got AnaPaz')
		expect(screen.getAllByRole('alert').some(a => a.textContent?.includes('was not saved'))).toBe(true)
		// still editing: it can be fixed and saved again
		expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
	})

	test('a parameter of an abstract entity: its properties are what the base uses; another one, said of its type', async () => {
		const abstract = async (): Promise<any> => ({ entities: [], abstracts: [{ name: 'PersonName', abstract: true, properties: [{ name: 'title', type: 'string' }, { name: 'firstname', type: 'string' }, { name: 'lastname', type: 'string' }] }] })
		const text = SCHEMA.replace('Crm.fullName(c:Customers):string', 'fullName(person:PersonName):string').replace("concat(c.firstName, ' ', c.lastName)", 'concat(person.title, person.nick)')
		const checking: any = { ...admin, readSchema: async () => ({ text, version: 'v1' }), checkExpression: async () => ({ valid: true, variables: ['person.title', 'person.nick'], unknown: [] }) }
		render(<AppElementView admin={checking} schema="crm" project="Crm" folders={[]} name="fullName" kind="dialectFunction" writable domain={abstract} />)
		fireEvent.click(await screen.findByRole('tab', { name: 'Definition' }))
		expect(await screen.findByText('nick: not a property of PersonName (title, firstname, lastname)', {}, { timeout: 3000 })).toBeTruthy()
	})
})
