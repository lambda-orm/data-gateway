// The view of a source (docs/SOURCE.md §4–§7): its information with the stages that route to it, its diagram with its
// tables and columns, Compare (λORM's fetch on the source) as marks, and push, pull and drop on it alone.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SourceView, SourceViewState } from '../src/components/SourceView'
import { AdminApiPort, CommandName, MappingInfo, StageRouting } from '../src/application/ports'
import { DomainInfo } from '../src/domain/diagram'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const DOMAIN: DomainInfo = {
	entities: [
		{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name', type: 'string', length: 60 }] },
		{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'integer' }], relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' }] },
		{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }] }
	]
}

const MAPPING: MappingInfo = {
	name: 'main',
	entities: [
		{ name: 'Customers', mapping: 'customers', properties: [{ name: 'id', mapping: 'id', type: 'integer' }, { name: 'name', mapping: 'name', type: 'string', length: 60, dbType: 'varchar' }] },
		{ name: 'Orders', mapping: 'orders', properties: [{ name: 'id', mapping: 'id', type: 'integer' }, { name: 'customerId', mapping: 'customer_id', type: 'integer' }] },
		{ name: 'Products', mapping: 'Products', properties: [{ name: 'id', mapping: 'id', type: 'integer' }] }
	]
}

const ROUTING: StageRouting = {
	stage: 'default',
	sources: [
		{ name: 'catalog', mapping: 'catalog', condition: 'entity == "Products"', entities: [{ entity: 'Products', table: 'Products' }] },
		{ name: 'main', mapping: 'main', condition: 'entity.in(["Customers","Orders"])', entities: [{ entity: 'Customers', table: 'customers' }, { entity: 'Orders', table: 'orders' }] }
	],
	unrouted: []
}

const FETCHED = [{
	name: 'main',
	entities: [
		{ name: 'Customers', mapping: 'customers', differences: ['column name: string(80) in the database, string(60) in the model'] },
		{ name: 'Orders', mapping: 'orders', differences: ['missing in the database'] },
		{ name: 'LegacyNotes', mapping: 'legacy_notes', differences: ['missing in the model'] }
	]
}]

const SCHEMA_YAML = `infrastructure:
  stages:
    - name: default
      sources:
        - { name: catalog, condition: entity == "Products" }
        - { name: main, condition: 'entity.in(["Customers","Orders"])' }
`

class DomainApi extends FakeApi {
	async domain () { return DOMAIN }
	async mapping () { return MAPPING }
}

/** An administration that answers the commands of the source and keeps what it was asked */
const adminOf = () => {
	const asked: { op: string, command?: CommandName, body?: any }[] = []
	let jobs = 0
	const admin = {
		commands: async () => ({ stages: ['default'], can: { fetch: true, push: true, pull: true, drop: true, incorporate: true } }),
		stageRouting: async () => ROUTING,
		readSchema: async () => ({ text: SCHEMA_YAML, version: 'v1' }),
		patchSchema: vi.fn(async () => ({ version: 'v2', references: [], added: 1, removed: 1 })),
		previewCommand: async (_schema: string, command: CommandName, body: any) => {
			asked.push({ op: 'preview', command, body })
			const base = { previewId: `p${asked.length}`, command, stage: body.stage, source: body.source, entities: body.entities, expiresAt: '' }
			if (command === 'push') {
				const all = [
					{ entity: 'Customers', sentence: 'ALTER TABLE customers ALTER COLUMN name TYPE VARCHAR(60)' },
					{ entity: 'Orders', sentence: 'CREATE TABLE orders (id INT)' }
				].filter(s => !body.entities || body.entities.includes(s.entity))
				return { ...base, sentences: [{ source: 'main', sentences: all.map(s => s.sentence), entities: all.map(s => s.entity) }], destructive: [] }
			}
			if (command === 'drop') return { ...base, sentences: ['DROP TABLE customers', 'DROP TABLE orders'] }
			return { ...base, diff: { added: 3, removed: 0, hunks: [{ oldStart: 1, newStart: 1, lines: [{ op: '+', text: '- name: LegacyNotes' }] }] } }
		},
		runCommand: async (_schema: string, command: CommandName, body: any) => {
			asked.push({ op: 'run', command, body })
			return { id: `j${++jobs}`, command, status: 'running' }
		},
		job: async (_schema: string, id: string) => {
			const run = asked.filter(a => a.op === 'run')[Number(id.slice(1)) - 1]
			return { id, command: run.command, status: 'done', source: run.body.source, finishedAt: '2026-12-01T10:00:00Z', result: run.command === 'fetch' ? FETCHED : {} }
		}
	}
	return { admin: admin as unknown as AdminApiPort & { patchSchema: ReturnType<typeof vi.fn> }, asked }
}

const Harness: React.FC<{ admin: AdminApiPort, initial?: SourceViewState }> = ({ admin, initial }) => {
	const [view, setView] = React.useState<SourceViewState | undefined>(initial)
	return <SourceView admin={admin} api={new DomainApi()} schema="shop" source="main" locale="en" revision="r1" pollMs={0} form={<p>the form of main</p>} view={view} onViewChange={setView} />
}

describe('SourceView', () => {
	test('Information: its form, and the stages that route to it with their condition and how many entities it takes', async () => {
		const { admin } = adminOf()
		render(<Harness admin={admin} />)
		expect(screen.getByText('the form of main')).toBeTruthy()
		const where = await screen.findByRole('table', { name: 'Where it is' })
		expect(within(where).getByText('default')).toBeTruthy()
		expect(within(where).getByText('2')).toBeTruthy()
	})

	test('Diagram: its tables and columns (physical) or its entities (logical); Compare marks what differs', async () => {
		const { admin, asked } = adminOf()
		const { container } = render(<Harness admin={admin} initial={{ tab: 'diagram' }} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(2))
		const orders = () => container.querySelector('.lw-diagram-svg [data-entity="Orders"]')!
		expect(orders().textContent).toContain('customer_id')
		expect(container.querySelector('.lw-diagram-svg [data-entity="Customers"]')!.textContent).toContain('varchar(60)')
		fireEvent.click(screen.getByRole('button', { name: 'Logical' }))
		await waitFor(() => expect(orders().textContent).toContain('customerId'))
		fireEvent.click(screen.getByRole('button', { name: /Compare/ }))
		await waitFor(() => expect(orders().querySelector('.lw-mark-missing')).toBeTruthy())
		expect(asked.find(a => a.op === 'run')).toMatchObject({ command: 'fetch', body: { stage: 'default', source: 'main' } })
		expect(container.querySelector('.lw-diagram-svg [data-entity="Customers"] .lw-mark-differs')).toBeTruthy()
		expect(screen.getByLabelText('Compare').textContent).toMatch(/⊖ 1 · ⊕ 1 · △ 1/)
		expect(within(screen.getByRole('table', { name: 'Only in the database' })).getByText('legacy_notes')).toBeTruthy()
	})

	test('push: its sentences by entity; leaving one out previews again only the others, and runs that preview', async () => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'diagram' }} />)
		await screen.findByRole('button', { name: /push/ })
		await waitFor(() => expect((screen.getByRole('button', { name: /push/ }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: /push/ }))
		const orders = await screen.findByRole('checkbox', { name: 'Orders' })
		expect(asked.at(-1)).toMatchObject({ op: 'preview', command: 'push', body: { stage: 'default', source: 'main' } })
		fireEvent.click(orders)
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'preview', command: 'push', body: { source: 'main', entities: ['Customers'] } }))
		expect(screen.getByRole('checkbox', { name: 'Orders' })).toBeTruthy()
		// the preview of Customers alone is the one that runs
		const shown = `p${asked.map(a => a.op).lastIndexOf('preview') + 1}`
		fireEvent.click(screen.getByRole('button', { name: 'Run push' }))
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'run', command: 'push', body: { previewId: shown } }))
	})

	test('drop asks to type the source', async () => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'diagram' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: /drop/ }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: /drop/ }))
		const run = await screen.findByRole('button', { name: 'Run drop' })
		expect((run as HTMLButtonElement).disabled).toBe(true)
		fireEvent.change(screen.getByRole('textbox', { name: 'confirm stage' }), { target: { value: 'main' } })
		fireEvent.click(run)
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'run', command: 'drop' }))
	})

	test('pull: the entities by status (new and differs chosen), its preview of those entities, and the rule of the stage takes the new ones', async () => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'diagram' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: /pull/ }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: /pull/ }))
		// it compares first
		const legacy = await screen.findByRole('checkbox', { name: 'LegacyNotes' })
		await waitFor(() => expect((legacy as HTMLInputElement).checked).toBe(true))
		expect((screen.getByRole('checkbox', { name: 'Customers' }) as HTMLInputElement).checked).toBe(true)
		// only in the schema: never chosen by default
		expect((screen.getByRole('checkbox', { name: 'Orders' }) as HTMLInputElement).checked).toBe(false)
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'preview', command: 'pull', body: { source: 'main', entities: ['LegacyNotes', 'Customers'] } }))
		const rule = await screen.findByRole('checkbox', { name: /Add the new entities to the rule of main in default/ })
		expect((rule as HTMLInputElement).checked).toBe(true)
		fireEvent.click(screen.getByRole('button', { name: 'Run pull' }))
		await waitFor(() => expect(admin.patchSchema).toHaveBeenCalled())
		expect(admin.patchSchema.mock.calls[0][1]).toMatchObject({
			op: 'set',
			at: ['infrastructure', 'stages', 'default'],
			value: { sources: [{ name: 'catalog' }, { name: 'main', condition: 'entity.in(["Customers","Orders","LegacyNotes"])' }] }
		})
	})
})
