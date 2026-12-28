// The connection of a source like DBeaver's (docs/SOURCE.md §10): a form by dialect, a variable of the .env or its JSON,
// the password kept out of the schema, and Test: the source as the schema serves it, or the connection being edited.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConnectionEditor } from '../src/components/ConnectionEditor'
import { SchemaForms } from '../src/components/SchemaForms'
import { AdminApiPort } from '../src/application/ports'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const adminOf = () => {
	const env: Record<string, string> = {}
	const admin = {
		variables: vi.fn(async () => ({ variables: Object.keys(env).map(name => ({ name, defined: true, usedBy: [], used: false })) })),
		setVariables: vi.fn(async (_schema: string, change: { set?: Record<string, string> }) => {
			Object.assign(env, change.set ?? {})
			return { variables: Object.keys(env).map(name => ({ name, defined: true, usedBy: [], used: false })) }
		}),
		checkSources: vi.fn(async (_schema: string, request: any) => ({ checks: [{ source: request.sources[0], ok: true, ms: 12 }] })),
		testConnection: vi.fn(async (_schema: string, request: any) => request.connection?.host === 'down'
			? { ok: false, ms: 30, error: 'connection refused' }
			: { ok: true, ms: 7 })
	}
	return { admin: admin as unknown as AdminApiPort, calls: admin, env }
}

/** the editor with its value kept, as the form of a source keeps its draft */
const Harness: React.FC<{ admin: AdminApiPort, initial?: unknown, dialect?: string, editable?: boolean, saved?: boolean, canAdmin?: boolean, seen?: (v: unknown) => void }> = ({ admin, initial, dialect = 'PostgreSQL', editable = true, saved = false, canAdmin = true, seen }) => {
	const [value, setValue] = React.useState<unknown>(initial)
	const [d, setDialect] = React.useState(dialect)
	return (
		<>
			<select aria-label="dialect" value={d} onChange={e => setDialect(e.target.value)}>
				{['PostgreSQL', 'MySQL', 'MongoDB', 'SQLjs'].map(x => <option key={x} value={x}>{x}</option>)}
			</select>
			<ConnectionEditor admin={admin} schema="shop" source="main" dialect={d} value={value} onChange={v => { setValue(v); seen?.(v) }}
				editable={editable} canAdmin={canAdmin} saved={saved} locale="en" />
		</>
	)
}

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement

describe('the connection of a source', () => {
	test('a form by dialect: the port of its dialect, its fields make the connection λORM reads', async () => {
		const { admin } = adminOf()
		let last: any
		render(<Harness admin={admin} seen={v => { last = v }} />)
		expect(input('host').value).toBe('localhost')
		expect(input('port').value).toBe('5432')
		fireEvent.change(input('database'), { target: { value: 'shop' } })
		fireEvent.change(input('user'), { target: { value: 'app' } })
		fireEvent.change(input('password'), { target: { value: '${PG_PASSWORD}' } })
		expect(last).toEqual({ host: 'localhost', port: 5432, database: 'shop', user: 'app', password: '${PG_PASSWORD}' })
		// the name of a variable is seen, a password isn't
		expect(input('password').type).toBe('text')
		// what the form doesn't know, in extra
		fireEvent.change(screen.getByLabelText('extra'), { target: { value: '{"application_name": "ide"}' } })
		expect(last).toMatchObject({ application_name: 'ide', host: 'localhost' })
		fireEvent.change(screen.getByLabelText('extra'), { target: { value: '{"broken' } })
		expect(screen.getByRole('alert').textContent).toContain('Not valid JSON')
		// another dialect: what both have stays, with its port
		fireEvent.change(screen.getByLabelText('dialect'), { target: { value: 'MySQL' } })
		await waitFor(() => expect(input('port').value).toBe('3306'))
		expect(input('user').value).toBe('app')
		expect(last).toMatchObject({ port: 3306, user: 'app' })
	})

	test('one field from a variable: its name suggested, its value kept in the .env, and back to what was written', async () => {
		const { admin, calls } = adminOf()
		let last: any
		render(<Harness admin={admin} seen={v => { last = v }} />)
		fireEvent.change(input('host'), { target: { value: 'db' } })
		fireEvent.change(input('password'), { target: { value: 'secret' } })
		expect(input('password').type).toBe('password')
		const toggle = screen.getByRole('button', { name: 'From a variable: Password' })
		fireEvent.click(toggle)
		expect(toggle.getAttribute('aria-pressed')).toBe('true')
		expect(last).toEqual({ host: 'db', port: 5432, password: '${ORM_MAIN_PASSWORD}' })
		await screen.findByText(/not defined in the .env/)
		// what was written is offered as its value
		expect(input('value of password').value).toBe('secret')
		fireEvent.click(screen.getByRole('button', { name: 'Save in the .env' }))
		await waitFor(() => expect(calls.setVariables).toHaveBeenCalledWith('shop', { set: { ORM_MAIN_PASSWORD: 'secret' } }))
		await screen.findByText('defined in the .env')
		fireEvent.click(screen.getByRole('button', { name: 'From a variable: Port' }))
		expect(last.port).toBe('${ORM_MAIN_PORT}')
		fireEvent.click(screen.getByRole('button', { name: 'From a variable: Port' }))
		expect(last.port).toBe(5432)
	})

	test('a field from a variable without infrastructure.write: its name, not its value', () => {
		const { admin } = adminOf()
		render(<Harness admin={admin} canAdmin={false} initial={{ host: '${DB_HOST}' }} />)
		expect(input('host').value).toBe('${DB_HOST}')
		expect(screen.queryByRole('button', { name: 'Set its value: Host' })).toBeNull()
	})

	test('MongoDB builds its url', () => {
		const { admin } = adminOf()
		let last: any
		render(<Harness admin={admin} dialect="MongoDB" seen={v => { last = v }} />)
		fireEvent.change(input('user'), { target: { value: 'app' } })
		fireEvent.change(input('authSource'), { target: { value: 'admin' } })
		fireEvent.click(screen.getByLabelText('tls'))
		fireEvent.change(input('database'), { target: { value: 'shop' } })
		expect(last).toEqual({ url: 'mongodb://app@localhost:27017/?authSource=admin&tls=true', database: 'shop' })
	})

	test('a password written in the form: the notice, and the connection kept in a variable of the .env', async () => {
		const { admin, calls, env } = adminOf()
		let last: any
		render(<Harness admin={admin} seen={v => { last = v }} />)
		expect(screen.queryByRole('note')).toBeNull()
		fireEvent.change(input('password'), { target: { value: 'secret' } })
		expect(screen.getByRole('note').textContent).toContain('written in lambdaORM.yaml')
		fireEvent.click(screen.getByRole('button', { name: 'Keep in a variable' }))
		expect(input('new variable').value).toBe('ORM_MAIN_CNX')
		fireEvent.click(screen.getByRole('button', { name: 'Save in the .env' }))
		await waitFor(() => expect(last).toBe('${ORM_MAIN_CNX}'))
		expect(calls.setVariables).toHaveBeenCalledWith('shop', { set: { ORM_MAIN_CNX: '{"host":"localhost","port":5432,"password":"secret"}' } })
		expect(env.ORM_MAIN_CNX).toBeTruthy()
		// the variable mode, with its state in the .env
		expect(input('variable').value).toBe('ORM_MAIN_CNX')
		await screen.findByText(/defined in the .env/)
		expect(screen.queryByRole('note')).toBeNull()
	})

	test('a variable: its name, and its value set from a form of its own, never read', async () => {
		const { admin, calls } = adminOf()
		let last: any
		render(<Harness admin={admin} initial="${SHOP_CNX}" seen={v => { last = v }} />)
		expect(screen.getByRole('button', { name: 'Variable' }).getAttribute('aria-pressed')).toBe('true')
		await screen.findByText(/not defined in the .env/)
		fireEvent.click(screen.getByRole('button', { name: 'Set its value' }))
		fireEvent.change(input('value host'), { target: { value: 'db' } })
		fireEvent.change(input('value password'), { target: { value: 'secret' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save in the .env' }))
		await waitFor(() => expect(calls.setVariables).toHaveBeenCalledWith('shop', { set: { SHOP_CNX: '{"host":"db","port":5432,"password":"secret"}' } }))
		expect(last).toBeUndefined()
		fireEvent.change(input('variable'), { target: { value: 'OTHER-CNX' } })
		expect(last).toBe('${OTHERCNX}')
	})

	test('its JSON as it is, for what the form can\'t show', () => {
		const { admin } = adminOf()
		let last: any
		render(<Harness admin={admin} initial={'postgres://u@db/x'} seen={v => { last = v }} />)
		expect(screen.getByRole('button', { name: 'JSON' }).getAttribute('aria-pressed')).toBe('true')
		expect(screen.getByText(/can’t be shown as a form/)).toBeTruthy()
		fireEvent.change(screen.getByLabelText('connection json'), { target: { value: '{"host": "db"}' } })
		expect(last).toEqual({ host: 'db' })
		fireEvent.click(screen.getByRole('button', { name: 'Form' }))
		expect(input('host').value).toBe('db')
	})

	test('Test: the connection being edited, opened once by the gateway; what failed and why', async () => {
		const { admin, calls } = adminOf()
		render(<Harness admin={admin} initial={{ host: 'down', port: 5432 }} />)
		fireEvent.click(screen.getByRole('button', { name: 'Test' }))
		expect((await screen.findByRole('status')).textContent).toBe('Failed after 30 ms: connection refused')
		expect(calls.testConnection).toHaveBeenCalledWith('shop', { dialect: 'PostgreSQL', connection: { host: 'down', port: 5432 }, name: 'main' })
		fireEvent.change(input('host'), { target: { value: 'db' } })
		fireEvent.click(screen.getByRole('button', { name: 'Test' }))
		await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Connected in 7 ms'))
	})

	test('Test of a source saved: as the schema serves it, with only reading the infrastructure', async () => {
		const { admin, calls } = adminOf()
		render(<Harness admin={admin} initial="${SHOP_CNX}" editable={false} saved canAdmin={false} />)
		// read only: no modes, the variable as the schema has it
		expect(screen.queryByRole('group', { name: 'connection mode' })).toBeNull()
		expect(input('variable').value).toBe('${SHOP_CNX}')
		fireEvent.click(screen.getByRole('button', { name: 'Test' }))
		await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Connected in 12 ms'))
		expect(calls.checkSources).toHaveBeenCalledWith('shop', { sources: ['main'] })
		expect(calls.testConnection).not.toHaveBeenCalled()
		// not in the .env, but it connects: the gateway has it from its environment (a container's), not a warning
		expect(screen.getByText(/not in the .env: the gateway has it from its environment/).className).toBe('lw-hint')
	})

	test('without infrastructure.write a connection not saved is not tested; a gateway without Test says so', () => {
		const { admin } = adminOf()
		render(<Harness admin={admin} canAdmin={false} />)
		expect((screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement).disabled).toBe(true)
		cleanup()
		render(<Harness admin={{ variables: async () => ({ variables: [] }) } as unknown as AdminApiPort} />)
		const button = screen.getByRole('button', { name: 'Test' }) as HTMLButtonElement
		expect(button.disabled).toBe(true)
		expect(button.title).toContain('can’t test connections')
	})
})

test('a variable given by a file of the deployment says so', async () => {
	const variables = async () => ({ variables: [{ name: 'CNX', defined: true, usedBy: [], used: true, given: true }] })
	render(<ConnectionEditor admin={{ variables } as unknown as AdminApiPort} schema="shop" source="main" dialect="PostgreSQL" value="${CNX}" onChange={() => undefined} editable canAdmin saved />)
	await screen.findByText(/given by the deployment/)
})

describe('the form of a source', () => {
	test('a new source: its dialect, its connection by the form, Test before saving, and saved as λORM reads it', async () => {
		const { admin, calls } = adminOf()
		const patches: any[] = []
		const forms = {
			...(admin as any),
			readSchema: async () => ({ text: 'domain: {}\ninfrastructure:\n  mappings: [{ name: shop }]\n  sources: []\n', version: 'v1' }),
			patchSchema: vi.fn(async (_schema: string, patch: any) => { patches.push(patch); return { version: 'v2', references: [], added: 1, removed: 0 } }),
			references: async () => ({ references: [] })
		} as unknown as AdminApiPort
		render(<SchemaForms admin={forms} schema="shop" writable canAdmin locale="en" focus={{ section: 'sources' }} />)
		fireEvent.change(await screen.findByLabelText('name'), { target: { value: 'main' } })
		fireEvent.change(screen.getByLabelText('dialect'), { target: { value: 'PostgreSQL' } })
		await waitFor(() => expect(input('port').value).toBe('5432'))
		fireEvent.change(input('host'), { target: { value: 'db' } })
		fireEvent.change(input('password'), { target: { value: '${PG_PASSWORD}' } })
		fireEvent.click(screen.getByRole('button', { name: 'Test' }))
		await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Connected in 7 ms'))
		expect(calls.testConnection).toHaveBeenCalledWith('shop', { dialect: 'PostgreSQL', connection: { host: 'db', port: 5432, password: '${PG_PASSWORD}' }, name: 'main' })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patches.length).toBe(1))
		expect(patches[0]).toMatchObject({ op: 'add', at: ['infrastructure', 'sources'], value: { name: 'main', dialect: 'PostgreSQL', connection: { host: 'db', port: 5432, password: '${PG_PASSWORD}' } } })
	})
})
