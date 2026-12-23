// The view of a source (docs/SOURCE.md §4–§7): its information with the stages that route to it, its diagram with its
// tables and columns, Compare (λORM's fetch on the source) as marks, and push, pull and drop on it alone.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SourceView, SourceViewState } from '../src/components/SourceView'
import { AdminApiPort, CommandName, MappingInfo, StageRouting } from '../src/application/ports'
import { DomainInfo } from '../src/domain/diagram'
import { createPortal } from 'react-dom'
import { FormPlaceContext } from '../src/components/FormPlace'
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

// as λORM ≥ 5.2 answers fetch: the texts, and each difference as data
const NAME_DIFFERS = { kind: 'column', name: 'name', property: 'name', state: 'differs', database: 'string(80)', model: 'string(60)', text: 'column name: string(80) in the database, string(60) in the model' }
const TAX_NEW = { kind: 'column', name: 'tax_id', state: 'missing in the model', text: 'column tax_id missing in the model' }
const PHONE_GONE = { kind: 'column', name: 'phone', property: 'phone', state: 'missing in the database', text: 'column phone missing in the database' }
const withDiff = (...diff: any[]) => ({ differences: diff.map(d => d.text), diff })
const FETCHED = [{
	name: 'main',
	entities: [
		{ name: 'Customers', mapping: 'customers', ...withDiff(NAME_DIFFERS, TAX_NEW, PHONE_GONE) },
		{ name: 'Orders', mapping: 'orders', ...withDiff({ kind: 'entity', name: 'Orders', state: 'missing in the database', text: 'missing in the database' }) },
		{ name: 'LegacyNotes', mapping: 'legacy_notes', ...withDiff({ kind: 'entity', name: 'legacy_notes', state: 'missing in the model', text: 'missing in the model' }) }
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
		commands: async () => ({ stages: ['default'], can: { fetch: true, push: true, pull: true, drop: true, introspect: true, incorporate: true } }),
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
	test('a source without its connection is disconnected: nothing runs on its database', async () => {
		const { admin } = adminOf()
		Object.assign(admin, { readSchema: async () => ({ text: 'infrastructure:\n  sources: [{ name: main, dialect: PostgreSQL, mapping: main }]\n', version: 'v1' }) })
		render(<Harness admin={admin} initial={{ tab: 'actions' } as SourceViewState} />)
		expect((await screen.findByRole('status')).textContent).toMatch(/disconnected/i)
		expect((screen.getByRole('button', { name: /push/ }) as HTMLButtonElement).disabled).toBe(true)
	})

	test('the diagram edited: an entity chosen shows its properties; entities and properties out, one added, all in one write', async () => {
		const { admin } = adminOf()
		const yaml = `domain:
  entities:
    - { name: Customers, primaryKey: [id], properties: [{ name: id, type: integer }, { name: name, length: 60 }] }
    - { name: Orders, primaryKey: [id], properties: [{ name: id, type: integer }, { name: customerId, type: integer }], relations: [{ name: customer, from: customerId, entity: Customers, to: id }] }
infrastructure:
  mappings:
    - { name: main, entities: [{ name: Customers, mapping: customers }, { name: Orders, mapping: orders, properties: [{ name: customerId, mapping: customer_id }] }] }
`
		const patchSchemaAll = vi.fn(async () => ({ version: 'v2', references: [], added: 1, removed: 1 }))
		Object.assign(admin, {
			patchSchemaAll,
			readSchema: async () => ({ text: yaml, version: 'v1' }),
			sourceStructure: async () => ({ entities: [{ name: 'Customers', mapping: 'customers', properties: [{ name: 'id', mapping: 'id', type: 'integer' }, { name: 'name', mapping: 'name' }, { name: 'taxId', mapping: 'tax_id', type: 'string', length: 20 }] }] })
		})
		const Form = () => {
			const place = React.useContext(FormPlaceContext)
			return place?.bar ? createPortal(<button type="button" onClick={place.edit}>Edit</button>, place.bar) : null
		}
		const api = new DomainApi()
		const View = () => {
			const [view, setView] = React.useState<SourceViewState | undefined>({ tab: 'diagram' })
			return <SourceView admin={admin} api={api} schema="shop" source="main" locale="en" revision="r1" canEditModel form={<Form />} view={view} onViewChange={setView} />
		}
		render(<View />)
		const box = (name: string) => document.querySelector(`[data-entity="${name}"]`)
		await waitFor(() => expect(box('Customers')).toBeTruthy())
		fireEvent.click(box('Customers')!)
		const panel = screen.getByRole('complementary', { name: 'Entity' })
		expect(within(panel).getByText('name')).toBeTruthy()
		// read only until Edit
		expect(within(panel).queryByRole('button', { name: 'Remove name' })).toBeNull()
		fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
		const side = () => screen.getByRole('complementary', { name: 'Entity' })
		await within(side()).findByRole('button', { name: 'Remove name' })
		expect((screen.getByRole('button', { name: 'Physical' }) as HTMLButtonElement).disabled).toBe(true)
		expect((within(side()).getByRole('button', { name: 'Remove id' }) as HTMLButtonElement).disabled).toBe(true)
		expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(within(side()).getByRole('button', { name: 'Remove name' }))
		// a column of its table that no property has
		fireEvent.click(within(side()).getByRole('button', { name: 'Add property' }))
		await within(side()).findByRole('option', { name: 'tax_id : string' })
		fireEvent.change(within(side()).getByLabelText('Column of the table'), { target: { value: 'tax_id' } })
		fireEvent.click(within(side()).getByRole('button', { name: 'Add' }))
		// several chosen (Ctrl+click): listed; not all of them can go
		await waitFor(() => expect(box('Orders')).toBeTruthy())
		fireEvent.click(box('Orders')!, { ctrlKey: true })
		expect(within(side()).getByRole('list', { name: '2 entities selected' }).textContent).toBe('CustomersOrders')
		expect((within(side()).getByRole('button', { name: 'Remove the 2 selected' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(within(side()).getByRole('button', { name: 'Unselect Orders' }))
		expect(within(side()).getByText('taxId')).toBeTruthy()
		// another entity out, with its × in the diagram
		fireEvent.click(await screen.findByRole('button', { name: 'Remove entity Orders' }))
		await waitFor(() => expect(box('Orders')).toBeNull())
		expect(within(screen.getByRole('region', { name: 'Changes' })).getByText('− Orders')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patchSchemaAll).toHaveBeenCalledTimes(1))
		const patches = (patchSchemaAll.mock.calls as any)[0][1]
		expect(patches.map((p: any) => [p.op, p.at.join('/')])).toEqual([
			['set', 'domain/entities/Customers'], ['remove', 'domain/entities/Orders'], ['set', 'infrastructure/mappings/main/entities/Customers'], ['remove', 'infrastructure/mappings/main/entities/Orders']
		])
		expect(patches[0].value.properties).toEqual([{ name: 'id', type: 'integer' }, { name: 'taxId', type: 'string', length: 20 }])
		expect(patches[2].value).toEqual({ name: 'Customers', mapping: 'customers', properties: [{ name: 'taxId', mapping: 'tax_id' }] })
		await screen.findByRole('button', { name: 'Edit' })
	})

	test('List: the grid of its mapping, edited with the model in one draft; what is undone comes back with its mapping', async () => {
		const { admin } = adminOf()
		const yaml = `domain:
  entities:
    - { name: Customers, primaryKey: [id], properties: [{ name: id, type: integer }, { name: name, length: 60 }] }
    - { name: Orders, primaryKey: [id], properties: [{ name: id, type: integer }, { name: customerId, type: integer }] }
infrastructure:
  mappings:
    - { name: main, entities: [{ name: Customers, mapping: customers }, { name: Orders, mapping: orders, properties: [{ name: customerId, mapping: customer_id }] }] }
`
		const patchSchemaAll = vi.fn(async () => ({ version: 'v2', references: [], added: 1, removed: 1 }))
		Object.assign(admin, { patchSchemaAll, readSchema: async () => ({ text: yaml, version: 'v1' }) })
		const Form = () => {
			const place = React.useContext(FormPlaceContext)
			return place?.bar ? createPortal(<button type="button" onClick={place.edit}>Edit</button>, place.bar) : null
		}
		const api = new DomainApi()
		const View = () => {
			const [view, setView] = React.useState<SourceViewState | undefined>({ tab: 'list' })
			return <SourceView admin={admin} api={api} schema="shop" source="main" locale="en" revision="r1" canEditModel form={<Form />} view={view} onViewChange={setView} />
		}
		render(<View />)
		await screen.findByRole('button', { name: 'Customers' })
		expect(screen.getAllByRole('tab').map(x => x.textContent)).toEqual(['Information', 'Connection', 'List (2)', 'Diagram', 'Actions'])
		// the entities of the source only, read only until Edit
		expect(screen.queryByRole('button', { name: 'Products' })).toBeNull()
		expect(screen.queryByLabelText('Customers table')).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
		// an entity out, another edited, the first back: with the mapping it had
		fireEvent.click(await screen.findByRole('button', { name: 'Remove entity Orders' }))
		expect(screen.queryByRole('button', { name: 'Orders' })).toBeNull()
		fireEvent.change(screen.getByLabelText('Customers table'), { target: { value: 'clients' } })
		fireEvent.click(screen.getByRole('button', { name: 'Undo Orders' }))
		fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
		expect((screen.getByLabelText('Orders.customerId mapping') as HTMLInputElement).value).toBe('customer_id')
		fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
		// a property out and another added
		fireEvent.click(screen.getByRole('button', { name: 'Customers' }))
		fireEvent.click(screen.getByRole('button', { name: 'Remove name' }))
		expect(screen.queryByLabelText('Customers.name mapping')).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'Add property' }))
		fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'taxId' } })
		fireEvent.click(screen.getByRole('button', { name: 'Add' }))
		fireEvent.change(screen.getByLabelText('Customers.taxId mapping'), { target: { value: 'tax_id' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(patchSchemaAll).toHaveBeenCalledTimes(1))
		const patches = (patchSchemaAll.mock.calls as any)[0][1]
		expect(patches.map((x: any) => [x.op, x.at.join('/')])).toEqual([['set', 'infrastructure/mappings/main'], ['set', 'domain/entities/Customers']])
		expect(patches[0].value.entities).toEqual([
			{ name: 'Customers', mapping: 'clients', properties: [{ name: 'id' }, { name: 'taxId', mapping: 'tax_id' }] },
			{ name: 'Orders', mapping: 'orders', properties: [{ name: 'customerId', mapping: 'customer_id' }] }
		])
		expect(patches[1].value.properties).toEqual([{ name: 'id', type: 'integer' }, { name: 'taxId', type: 'string' }])
		await screen.findByRole('button', { name: 'Edit' })
	})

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
		// the layout of the diagram loads lazily: slow on a busy runner, as in diagram.test.tsx
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg .lw-entity').length).toBe(2), { timeout: 20000 })
		const orders = () => container.querySelector('.lw-diagram-svg [data-entity="Orders"]')!
		expect(orders().textContent).toContain('customer_id')
		expect(container.querySelector('.lw-diagram-svg [data-entity="Customers"]')!.textContent).toContain('varchar(60)')
		fireEvent.click(screen.getByRole('button', { name: 'Logical' }))
		await waitFor(() => expect(orders().textContent).toContain('customerId'), { timeout: 5000 })
		fireEvent.click(screen.getByRole('button', { name: /Compare/ }))
		await waitFor(() => expect(orders().querySelector('.lw-mark-missing')).toBeTruthy(), { timeout: 5000 })
		expect(asked.find(a => a.op === 'run')).toMatchObject({ command: 'fetch', body: { stage: 'default', source: 'main' } })
		expect(container.querySelector('.lw-diagram-svg [data-entity="Customers"] .lw-mark-differs')).toBeTruthy()
		// by property: name differs, with both values on hover
		const name = container.querySelector('.lw-diagram-svg [data-entity="Customers"] [data-field="name"]')!
		expect(name.querySelector('.lw-field-mark.lw-mark-differs')).toBeTruthy()
		expect(name.querySelector('title')!.textContent).toContain('string(80) in the database')
		expect(container.querySelector('.lw-diagram-svg [data-entity="Customers"] [data-field="id"] .lw-field-mark')).toBeNull()
		expect(screen.getByLabelText('Compare').textContent).toMatch(/⊖ 1 · ⊕ 1 · △ 1/)
		expect(within(screen.getByRole('table', { name: 'Only in the database' })).getByText('legacy_notes')).toBeTruthy()
	}, 30000)

	test('Actions: each one with its explanation; Compare says what differs under it', async () => {
		const { admin } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		const list = await screen.findByRole('list', { name: 'Actions' })
		expect(within(list).getAllByRole('button').map(b => b.textContent?.trim())).toEqual(['Compare', 'push…', 'pull…', 'drop…', 'introspect…', 'incorporate…'])
		expect(within(list).getByText(/Remove the tables of its entities/)).toBeTruthy()
		await waitFor(() => expect((screen.getByRole('button', { name: 'Compare' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
		expect((await within(list).findByLabelText('Compare')).textContent).toMatch(/⊖ 1 · ⊕ 1 · △ 1/)
	})

	test('its stage is asked only when it is in several', async () => {
		const { admin, asked } = adminOf()
		const { unmount } = render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: 'push…' }) as HTMLButtonElement).disabled).toBe(false))
		expect(screen.queryByLabelText('stage')).toBeNull()
		unmount()
		const commands = await admin.commands('shop')
		;(admin as any).commands = async () => ({ ...commands, stages: ['default', 'test'] })
		;(admin as any).stageRouting = async (_schema: string, stage: string) => ({ ...ROUTING, stage })
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		fireEvent.change(await screen.findByLabelText('stage'), { target: { value: 'test' } })
		fireEvent.click(screen.getByRole('button', { name: 'push…' }))
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ command: 'push', body: { stage: 'test', source: 'main' } }))
	})

	test('push: its sentences by entity; leaving one out previews again only the others, and runs that preview', async () => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		await screen.findByRole('button', { name: 'push…' })
		await waitFor(() => expect((screen.getByRole('button', { name: 'push…' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'push…' }))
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

	test.each(['introspect', 'incorporate'] as const)('%s: waits for the data and its entity, and runs on the source', async command => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		const button = await screen.findByRole('button', { name: `${command}…` }) as HTMLButtonElement
		await waitFor(() => expect(button.disabled).toBe(false))
		fireEvent.click(button)
		const dialog = await screen.findByRole('dialog')
		const preview = within(dialog).getByRole('button', { name: 'Preview' }) as HTMLButtonElement
		fireEvent.change(within(dialog).getByRole('textbox', { name: 'Its entity' }), { target: { value: 'Brands' } })
		expect(preview.disabled).toBe(true)
		const file = new File(['[{"id":1}]'], 'brands.json', { type: 'application/json' })
		Object.defineProperty(file, 'text', { value: async () => '[{"id":1}]' })
		fireEvent.change(within(dialog).getByLabelText('Data (JSON)'), { target: { files: [file] } })
		await waitFor(() => expect(preview.disabled).toBe(false))
		fireEvent.click(preview)
		fireEvent.click(await screen.findByRole('button', { name: `Run ${command}` }))
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'run', command }))
		expect(asked.find(a => a.op === 'preview')).toMatchObject({ command, body: { stage: 'default', source: 'main', name: 'Brands', data: [{ id: 1 }] } })
	})

	test('push and drop with the sentences as the gateway in Rust gives them (each with its entity): their SQL, by entity', async () => {
		const { admin } = adminOf()
		;(admin as any).previewCommand = async (_schema: string, command: CommandName, body: any) => ({
			previewId: 'p1', command, stage: body.stage, source: body.source, expiresAt: '',
			sentences: [{ source: 'main', sentences: [{ entity: 'Orders', action: 'alterColumn', sentence: `${command} orders`, destructive: 'loses data' }, { entity: 'Customers', action: 'addColumn', sentence: `${command} customers`, destructive: null }] }]
		})
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: 'push…' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'push…' }))
		expect(await screen.findByRole('checkbox', { name: 'Orders' })).toBeTruthy()
		expect(screen.getByText('⚠ push orders;')).toBeTruthy()
		expect(screen.getByText('push customers;')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'drop…' }))
		expect((await screen.findByText(/drop orders;/)).textContent).toContain('drop customers;')
	})

	test('drop asks to type the source', async () => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: 'drop…' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'drop…' }))
		const run = await screen.findByRole('button', { name: 'Run drop' })
		expect((run as HTMLButtonElement).disabled).toBe(true)
		fireEvent.change(screen.getByRole('textbox', { name: 'confirm stage' }), { target: { value: 'main' } })
		fireEvent.click(run)
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'run', command: 'drop' }))
	})

	test('pull: the entities by status (new and differs chosen), its preview of those entities, and the rule of the stage takes the new ones', async () => {
		const { admin, asked } = adminOf()
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: 'pull…' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'pull…' }))
		// it compares first
		const legacy = await screen.findByRole('checkbox', { name: 'LegacyNotes' })
		await waitFor(() => expect((legacy as HTMLInputElement).checked).toBe(true))
		expect((screen.getByRole('checkbox', { name: 'Customers' }) as HTMLInputElement).checked).toBe(true)
		// only in the schema: never chosen by default
		expect((screen.getByRole('checkbox', { name: 'Orders' }) as HTMLInputElement).checked).toBe(false)
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		// Customers has columns to choose: the properties step, all of them chosen
		expect(((await screen.findByRole('checkbox', { name: 'Customers.tax_id' })) as HTMLInputElement).checked).toBe(true)
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'preview', command: 'pull', body: { source: 'main', entities: ['LegacyNotes', 'Customers'] } }))
		expect(asked.at(-1)!.body).not.toHaveProperty('columns')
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

	test('pull, the properties step: some columns, the name of a new property and of a new entity, the prefix of the tables', async () => {
		const { admin, asked } = adminOf()
		;(admin as any).sourceStructure = async () => ({ source: 'main', dialect: 'PostgreSQL', mapping: 'main', entities: [{ name: 'LegacyNotes', mapping: 'legacy_notes', properties: [{ name: 'code', mapping: 'code' }, { name: 'body', mapping: 'body' }] }] })
		render(<Harness admin={admin} initial={{ tab: 'actions' }} />)
		await waitFor(() => expect((screen.getByRole('button', { name: 'pull…' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'pull…' }))
		await waitFor(() => expect((screen.getByRole('checkbox', { name: 'LegacyNotes' }) as HTMLInputElement).checked).toBe(true))
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		// Customers: the type of name is left as it is; tax_id comes as vat; phone, gone from the database, chosen as the
		// others: its property is taken out
		fireEvent.click(await screen.findByRole('checkbox', { name: 'Customers.name' }))
		expect((screen.getByRole('checkbox', { name: 'Customers.phone' }) as HTMLInputElement).checked).toBe(true)
		fireEvent.change(screen.getByRole('textbox', { name: 'Name customers.tax_id' }), { target: { value: 'vat' } })
		// LegacyNotes: without body, named Notes
		fireEvent.click(screen.getByRole('checkbox', { name: 'LegacyNotes.body' }))
		fireEvent.change(screen.getByRole('textbox', { name: 'Name legacy_notes' }), { target: { value: 'Notes' } })
		fireEvent.change(screen.getByRole('textbox', { name: 'Prefix of the tables' }), { target: { value: 'cmn_' } })
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		await waitFor(() => expect(asked.at(-1)).toMatchObject({ op: 'preview', command: 'pull' }))
		expect(asked.at(-1)!.body).toEqual({
			stage: 'default',
			source: 'main',
			entities: ['LegacyNotes', 'Customers'],
			columns: { legacy_notes: ['code'], customers: ['tax_id', 'phone'] },
			names: { 'customers.tax_id': 'vat', legacy_notes: 'Notes' },
			tablePrefix: 'cmn_'
		})
		// back from the review: the properties step, as it was left
		fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
		expect((await screen.findByRole('checkbox', { name: 'Customers.name' }) as HTMLInputElement).checked).toBe(false)
	})

	test('a source that is an API (Grpc, Http): its entities, without compare nor the commands of the databases', async () => {
		const { admin } = adminOf()
		;(admin as any).stageRouting = async () => ({ ...ROUTING, sources: ROUTING.sources.map(s => s.name === 'main' ? { ...s, dialect: 'Grpc' } : s) })
		const { container } = render(<Harness admin={admin} initial={{ tab: 'diagram' }} />)
		expect(await screen.findByText(/dialect Grpc is an API/)).toBeTruthy()
		await waitFor(() => expect(container.querySelector('.lw-diagram-svg [data-entity="Orders"]')!.textContent).toContain('customerId'))
		expect(screen.queryByRole('button', { name: /Compare/ })).toBeNull()
		expect(screen.queryByRole('tab', { name: 'Actions' })).toBeNull()
		expect(screen.queryByRole('button', { name: 'Physical' })).toBeNull()
	})
})
