import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { canDropIn, canMove, childrenOf, folderPaths, nameProblem, parseExport, SavedItem, subtreeOf, toExport } from '../src/domain/savedItems'
import { WorkspaceController, WorkspaceError } from '../src/application/workspaceController'
import { IndexedDbWorkspaceStore, MemoryWorkspaceStore } from '../src/infrastructure/workspaceStores'
import { Workspace } from '../src/components/Workspace'
import { DomainInfo } from '../src/domain/diagram'
import { FakeApi } from './fakes'
import { SchemaInfo } from '../src/application/ports'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

// jsdom has no PointerEvent: without it the coordinates of a drag are lost
if (!(globalThis as any).PointerEvent) {
	(globalThis as any).PointerEvent = class extends MouseEvent {
		pointerId: number
		constructor (type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1 }
	}
}

const at = '2026-11-18T10:00:00.000Z'
const folder = (id: string, name: string, parentId?: string, schema = 's'): SavedItem => ({ id, kind: 'folder', schema, parentId, name, createdAt: at, updatedAt: at })
const query = (id: string, name: string, parentId?: string): SavedItem => ({ id, kind: 'query', schema: 's', parentId, name, mode: 'query', query: 'A', script: '', data: '{}', options: '{}', createdAt: at, updatedAt: at })

const TREE: SavedItem[] = [folder('r', 'Reports'), folder('y', '2026', 'r'), query('q1', 'zeta', 'y'), query('q2', 'Alpha'), folder('b', 'Backlog'), folder('o', 'Other', undefined, 't')]

describe('saved items (domain)', () => {
	test('children (folders first, by name), subtree, folder paths', () => {
		expect(childrenOf(TREE, 's', undefined).map(i => i.name)).toEqual(['Backlog', 'Reports', 'Alpha'])
		expect(subtreeOf(TREE, 'r')).toEqual(['r', 'y', 'q1'])
		expect(folderPaths(TREE, 's')).toEqual([{ id: 'b', path: 'Backlog' }, { id: 'r', path: 'Reports' }, { id: 'y', path: 'Reports / 2026' }])
	})

	test('moves: never into itself, under itself, a query or another schema', () => {
		expect(canMove(TREE, 'r', 'b')).toBe(true)
		expect(canMove(TREE, 'r', 'y')).toBe(false)
		expect(canMove(TREE, 'r', 'r')).toBe(false)
		expect(canMove(TREE, 'q2', 'q1')).toBe(false)
		expect(canMove(TREE, 'q2', 'o')).toBe(false)
		expect(canMove(TREE, 'q1', undefined)).toBe(true)
	})

	test('dragged into any folder of the projects: never a project, never out of them or into itself', () => {
		const items = [...TREE, query('q3', 'beta', 'r')]
		expect(canDropIn(items, 'q1', 'r')).toBe(true)
		expect(canDropIn(items, 'q3', 'y')).toBe(true)
		expect(canDropIn(items, 'y', 'b')).toBe(true)
		expect(canDropIn(items, 'y', 'y')).toBe(false)
		expect(canDropIn(items, 'q1', 'o')).toBe(false)
		expect(canDropIn(items, 'q1', 'y')).toBe(false)
		expect(canDropIn(items, 'r', 'b')).toBe(false)
		expect(canDropIn(items, 'q2', 'r')).toBe(false)
	})

	test('names: required, not repeated by kind in a folder (case aside)', () => {
		expect(nameProblem(TREE, { kind: 'folder', schema: 's', name: '  ' })).toBe('required')
		expect(nameProblem(TREE, { kind: 'folder', schema: 's', name: 'reports' })).toBe('taken')
		expect(nameProblem(TREE, { kind: 'query', schema: 's', name: 'Reports' })).toBeUndefined()
		expect(nameProblem(TREE, { kind: 'folder', schema: 's', parentId: 'r', name: 'Reports' })).toBeUndefined()
		expect(nameProblem(TREE, { id: 'r', kind: 'folder', schema: 's', name: 'Reports' })).toBeUndefined()
	})

	test('export and import: the format is checked; an item without its folder goes to the top', () => {
		const text = JSON.stringify(toExport(TREE, new Date(at)))
		expect(parseExport(text)).toEqual(TREE)
		expect(parseExport('{"format":"other","items":[]}')).toBeUndefined()
		expect(parseExport('not json')).toBeUndefined()
		expect(parseExport(JSON.stringify({ format: 'lambdaorm-workspace', items: [{ id: 1 }] }))).toBeUndefined()
		const orphan = parseExport(JSON.stringify(toExport([query('q', 'n', 'gone')])))!
		expect(orphan[0].parentId).toBeUndefined()
	})
})

describe('WorkspaceController', () => {
	test('create, rename, move, delete a folder with what it holds; export and import', async () => {
		const store = new MemoryWorkspaceStore([], true)
		const controller = new WorkspaceController(store, () => new Date(at))
		await controller.load()
		const reports = await controller.createFolder({ schema: 's', name: ' Reports ' })
		expect(reports.name).toBe('Reports')
		await expect(controller.createFolder({ schema: 's', name: 'reports' })).rejects.toThrow(WorkspaceError)
		const q = await controller.createQuery({ schema: 's', name: 'Open', description: 'the open ones' }, { mode: 'query', query: 'Cases', script: '', data: '{}', options: '{}' })
		await controller.move(q.id, reports.id)
		await expect(controller.move(reports.id, reports.id)).rejects.toThrow(WorkspaceError)
		await controller.update(q.id, { query: 'Cases.page(1, 3)' })
		expect((await store.all()).find(i => i.id === q.id)).toMatchObject({ parentId: reports.id, query: 'Cases.page(1, 3)', description: 'the open ones' })
		const exported = controller.exportText()
		expect(await controller.remove(reports.id)).toBe(2)
		expect(await store.all()).toEqual([])
		expect(await controller.importText(exported, 'merge')).toBe(2)
		expect(controller.getState().items).toHaveLength(2)
		await controller.createFolder({ schema: 's', name: 'Extra' })
		await controller.importText(exported, 'replace')
		expect((await store.all()).map(i => i.name).sort()).toEqual(['Open', 'Reports'])
		await expect(controller.importText('{}', 'merge')).rejects.toMatchObject({ problem: 'invalidFile' })
	})

	test('without IndexedDB the store keeps them in memory and says it is not durable', async () => {
		const store = new IndexedDbWorkspaceStore('k', undefined)
		await store.put([query('q', 'n')])
		expect(await store.all()).toHaveLength(1)
		expect(await store.durable()).toBe(false)
	})
})

const DOMAIN: DomainInfo = {
	entities: [
		{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }], relations: [] },
		{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'string' }], relations: [{ name: 'customer', type: 'oneToMany', from: 'customerId', entity: 'Customers', to: 'id' }] },
		{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }], relations: [] }
	]
}
class DomainApi extends FakeApi { async domain () { return DOMAIN } }

const findRow = (name: string) => screen.queryAllByRole('treeitem').find(r => r.querySelector('.lw-tree-label')?.textContent === name)
/** unfolds or folds a row: by its chevron when its name opens a form, else by a click on it */
const unfold = (el: Element) => fireEvent.click(el.querySelector('.lw-chevron-button') ?? el)
/** the dialog of what is created: its name, its description */
const named = async (name: string, description?: string) => {
	const dialog = await screen.findByRole('dialog')
	fireEvent.change(within(dialog).getByRole('textbox', { name: 'name' }), { target: { value: name } })
	if (description) fireEvent.change(within(dialog).getByRole('textbox', { name: 'description' }), { target: { value: description } })
	fireEvent.click(within(dialog).getByRole('button', { name: 'Crear' }))
	await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}
/** the bar over the tabs: what is done with the active one */
const bar = () => within(screen.getByRole('toolbar', { name: 'Acciones de la solapa' }))
/** a row of the tree: application, domain and infrastructure are right under the schema */
const row = (name: string) => findRow(name)!
const action = (rowName: string, label: string) => within(row(rowName)).getByRole('button', { name: label })
/** The entities of a schema: inside its domain */
const openEntities = (label: string) => { if (!screen.getAllByRole('treeitem').some(r => r.querySelector('.lw-tree-label')?.textContent === label)) unfold(row('domain')); fireEvent.click(row(label)) }
/** What is saved in a schema: inside its Workbench */
const openProjects = (label = 'workbench') => { if (!row(label).getAttribute('aria-expanded') || row(label).getAttribute('aria-expanded') === 'false') fireEvent.click(row(label)) }

/** The + of a row, then one of its items */
const add = (rowName: string, label: string) => { fireEvent.click(action(rowName, 'Agregar')); fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(label) })) }

/** the open tab (each one has tabs of its own inside) */
const openTabs = () => within(screen.getByRole('tablist', { name: 'tabs' })).getAllByRole('tab')
const activeTab = () => within(screen.getByRole('tablist', { name: 'tabs' })).getByRole('tab', { selected: true })

describe('Workspace', () => {
	test('drag and drop in the workbench: items and folders change of folder, in their project or to another', async () => {
		const S = 'northwind/v1'
		const store = new MemoryWorkspaceStore([
			folder('p1', 'Ventas', undefined, S), folder('f1', 'Mensual', 'p1', S), { ...query('q1', 'Total', 'p1'), schema: S }, folder('p2', 'Compras', undefined, S)
		], true)
		render(<Workspace api={new DomainApi()} store={store} history={false} locale="es" />)
		await waitFor(() => expect(row('workbench')).toBeTruthy())
		openProjects()
		await waitFor(() => expect(row('Ventas')).toBeTruthy())
		fireEvent.click(row('Ventas'))
		await waitFor(() => expect(row('Total')).toBeTruthy())
		const transfer = () => { const data: Record<string, string> = {}; return { types: [] as string[], effectAllowed: '', dropEffect: '', setData (k: string, v: string) { data[k] = v; this.types.push(k) }, getData: (k: string) => data[k] ?? '' } }
		// a project is not dragged
		expect(row('Ventas').getAttribute('draggable')).toBe('false')
		const dataTransfer = transfer()
		fireEvent.dragStart(row('Total'), { dataTransfer })
		// not out of the projects, not where it is
		expect(fireEvent.dragOver(row('workbench'), { dataTransfer })).toBe(true)
		expect(fireEvent.dragOver(row('Ventas'), { dataTransfer })).toBe(true)
		// into a folder of its project
		expect(fireEvent.dragOver(row('Mensual'), { dataTransfer })).toBe(false)
		fireEvent.drop(row('Mensual'), { dataTransfer })
		await waitFor(async () => expect((await store.all()).find(i => i.id === 'q1')?.parentId).toBe('f1'))
		// and back to the project itself
		const back = transfer()
		await waitFor(() => expect(row('Total')).toBeTruthy())
		fireEvent.dragStart(row('Total'), { dataTransfer: back })
		expect(fireEvent.dragOver(row('Ventas'), { dataTransfer: back })).toBe(false)
		fireEvent.drop(row('Ventas'), { dataTransfer: back })
		await waitFor(async () => expect((await store.all()).find(i => i.id === 'q1')?.parentId).toBe('p1'))
		// a folder, with what it has, to another project
		const other = transfer()
		fireEvent.dragStart(row('Mensual'), { dataTransfer: other })
		expect(fireEvent.dragOver(row('Compras'), { dataTransfer: other })).toBe(false)
		fireEvent.drop(row('Compras'), { dataTransfer: other })
		await waitFor(async () => expect((await store.all()).find(i => i.id === 'f1')?.parentId).toBe('p2'))
	})

	test('the query wizard opens in a tab of its own, next to the query; creating, a tab with its query; cancel, back to the query', async () => {
		render(<Workspace api={new DomainApi()} store={new MemoryWorkspaceStore([], true)} history={false} locale="es" />)
		await waitFor(() => expect(row('workbench')).toBeTruthy())
		openProjects()
		add('workbench', 'Nueva consulta')
		const panel = () => screen.getAllByRole('tabpanel').find(p => !p.hidden)!
		await named('Compradores')
		await waitFor(() => expect(activeTab().textContent).toContain('Compradores'))
		const queryTab = activeTab().textContent
		fireEvent.click(bar().getByRole('button', { name: /asistente/ }))
		// its tab, selected; no dialog over the page
		await waitFor(() => expect(activeTab().textContent).toContain('Asistente de consultas'))
		expect(screen.queryByRole('dialog')).toBeNull()
		expect(within(panel()).getByRole('region', { name: 'Asistente de consultas' })).toBeTruthy()
		// the same button again: the same tab
		const tabs = openTabs().length
		// cancel: its tab goes, the query shows again
		fireEvent.click(within(panel()).getByRole('button', { name: 'cancelar' }))
		await waitFor(() => expect(openTabs()).toHaveLength(tabs - 1))
		expect(activeTab().textContent).toBe(queryTab)
		// again, and create: the query it wrote, in the same tab (its name kept, no other tab)
		fireEvent.click(bar().getByRole('button', { name: /asistente/ }))
		await waitFor(() => expect(activeTab().textContent).toContain('Asistente de consultas'))
		fireEvent.click(within(panel()).getByRole('button', { name: 'crear la consulta' }))
		await waitFor(() => expect(screen.queryAllByRole('tab').some(t => t.textContent?.includes('Asistente de consultas'))).toBe(false))
		expect(openTabs()).toHaveLength(tabs - 1)
		// changed: not saved (•)
		expect(activeTab().textContent).toBe(`${queryTab} •`)
		expect((within(panel()).getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement).value).toMatch(/^\w+/)
	})

	test('a schema that did not start: shown apart with its reason, nothing to create in it', async () => {
		class WithError extends DomainApi {
			async schemas () { return [...await super.schemas(), { path: 'iot', status: 'error', reason: 'source salesDocuments needs ORM_SALES_DOCUMENTS_CNX, which is not set' }] }
		}
		render(<Workspace api={new WithError()} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" />)
		await waitFor(() => expect(row('iot (error)')).toBeTruthy())
		expect(row('iot (error)').getAttribute('title')).toContain('ORM_SALES_DOCUMENTS_CNX')
		expect(within(row('iot (error)')).queryByRole('button')).toBeNull()
		fireEvent.click(row('iot (error)'))
		expect(screen.getByRole('note').textContent).toBe('source salesDocuments needs ORM_SALES_DOCUMENTS_CNX, which is not set')
		// the ready schema works as before
		expect(row('northwind/v1')).toBeTruthy()
	})

	test('the schemas read again: one added shows, one reloaded is read again, one whose new version failed says so', async () => {
		let schemas: SchemaInfo[] = [{ path: 'northwind/v1', status: 'ready', since: 'one' }]
		let reads = 0
		class Changing extends DomainApi {
			async schemas () { return schemas }
			async domain () { reads++; return super.domain() }
		}
		render(<Workspace api={new Changing()} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={30} />)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		openEntities('Entities')
		await waitFor(() => expect(reads).toBe(1))
		schemas = [...schemas, { path: 'iot', status: 'ready', since: 'one' }]
		await waitFor(() => expect(row('iot')).toBeTruthy())
		schemas = [{ path: 'northwind/v1', status: 'ready', since: 'two' }, schemas[1]]
		await waitFor(() => expect(reads).toBe(2))
		schemas = [{ ...schemas[0], pending: 'the new version did not start: bad indentation' }, schemas[1]]
		await waitFor(() => expect(screen.getByLabelText('A new version did not start; the previous one is serving')).toBeTruthy())
		const warned = screen.getAllByRole('treeitem').find(r => r.querySelector('.lw-tree-label')?.textContent?.startsWith('northwind/v1'))!
		expect(warned.getAttribute('title')).toContain('bad indentation')
		schemas = [schemas[0]]
		await waitFor(() => expect(screen.queryByRole('treeitem', { name: /^iot/ })).toBeNull())
	})

	test('the explorer: its width by the keyboard, kept in the browser', async () => {
		window.localStorage.removeItem('lambdaorm-ui.explorerWidth')
		const first = render(<Workspace api={new DomainApi()} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" />)
		const border = await screen.findByRole('separator', { name: /Drag to resize/ })
		expect(border.getAttribute('aria-valuenow')).toBe('280')
		fireEvent.keyDown(border, { key: 'ArrowRight' })
		fireEvent.keyDown(border, { key: 'ArrowRight', shiftKey: true })
		expect(border.getAttribute('aria-valuenow')).toBe('360')
		for (let i = 0; i < 30; i++) fireEvent.keyDown(border, { key: 'ArrowLeft' })
		expect(border.getAttribute('aria-valuenow')).toBe('180')
		fireEvent.keyDown(border, { key: 'ArrowRight', shiftKey: true })
		first.unmount()
		render(<Workspace api={new DomainApi()} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" />)
		expect((await screen.findByRole('separator', { name: /Drag to resize/ })).getAttribute('aria-valuenow')).toBe('240')
		window.localStorage.removeItem('lambdaorm-ui.explorerWidth')
	})

	test('the entities of a large domain narrowed by a filter: by name, by a property or relation, and Entity.field', async () => {
		render(<Workspace api={new DomainApi()} store={new MemoryWorkspaceStore([], true)} history={false} locale="es" />)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		openEntities('Entidades')
		await waitFor(() => expect(row('Orders')).toBeTruthy())
		const filter = screen.getByRole('searchbox', { name: /Filtrar/ })
		const labels = () => screen.getAllByRole('treeitem').map(r => r.querySelector('.lw-tree-label')?.textContent ?? '').filter(Boolean)
		/** the rows from an entity on, n of them */
		const from = (name: string, n: number) => labels().slice(labels().indexOf(name), labels().indexOf(name) + n)

		fireEvent.change(filter, { target: { value: 'prod' } })
		expect(labels()).toContain('Products')
		expect(labels()).not.toContain('Orders')
		expect(screen.getByRole('status').textContent).toBe('1 de 3')

		// a property: the entity with the property under it, without opening it
		fireEvent.change(filter, { target: { value: 'customerid' } })
		expect(from('Orders', 2)).toEqual(['Orders', 'FKstringcustomerId'])
		expect(labels()).not.toContain('Customers')

		fireEvent.change(filter, { target: { value: 'Orders.cust' } })
		expect(from('Orders', 3)).toEqual(['Orders', 'FKstringcustomerId', 'customer→ Customers · N — 1'])

		fireEvent.change(filter, { target: { value: 'zzz' } })
		expect(labels()).toContain('Nada coincide')
		// Escape clears it
		fireEvent.keyDown(filter, { key: 'Escape' })
		expect(labels()).toEqual(expect.arrayContaining(['Customers', 'Orders', 'Products']))
	})

	test('folders, a query saved into one, its changes and Ctrl+S; entities and the domain as YAML', async () => {
		const store = new MemoryWorkspaceStore([], true)
		render(<Workspace api={new DomainApi()} store={store} history={false} locale="es" />)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		openProjects()
		await screen.findByText('Todavía no hay nada guardado')

		add('workbench', 'Nuevo proyecto')
		fireEvent.change(screen.getByRole('textbox', { name: 'name' }), { target: { value: 'Reportes' } })
		fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
		await waitFor(() => expect(row('Reportes')).toBeTruthy())

		// a new query in the folder: its name first (its description, its folder); created, its tab, empty
		add('Reportes', 'Nueva consulta')
		const panel = () => screen.getAllByRole('tabpanel').find(p => !p.hidden)!
		const dialog = await screen.findByRole('dialog', { name: 'Nueva consulta · /northwind/v1' })
		expect((within(dialog).getByRole('combobox', { name: 'folder' }) as HTMLSelectElement).value).not.toBe('')
		await named('Productos', 'todos')
		await waitFor(() => expect(activeTab().textContent).toBe(' Productos'))
		// its schema and that it is a query were decided: neither is asked
		expect(within(panel()).queryByRole('combobox', { name: 'schema' })).toBeNull()
		expect(within(panel()).queryByRole('radiogroup')).toBeNull()
		expect((await store.all()).find(i => i.name === 'Productos')).toMatchObject({ kind: 'query', mode: 'query', query: '', description: 'todos', schema: 'northwind/v1' })
		fireEvent.change(within(panel()).getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
		await waitFor(() => expect(activeTab().textContent).toContain('•'))
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Productos')).toMatchObject({ query: 'Products' }))
		expect(row('Productos').getAttribute('aria-level')).toBe('5')
		expect((await store.all()).find(i => i.name === 'Productos')).toMatchObject({ kind: 'query', query: 'Products', description: 'todos', schema: 'northwind/v1' })

		fireEvent.change(within(panel()).getByRole('textbox', { name: 'query' }), { target: { value: 'Products.page(1, 2)' } })
		await waitFor(() => expect(activeTab().textContent).toContain('•'))
		fireEvent.keyDown(within(panel()).getByRole('textbox', { name: 'query' }), { key: 's', ctrlKey: true })
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Productos')).toMatchObject({ query: 'Products.page(1, 2)' }))
		await waitFor(() => expect(activeTab().textContent).not.toContain('•'))

		// Save, Save as, Undo and Redo: icons with their tooltips, the first of its bar
		expect(bar().getAllByRole('button').slice(2, 11).map(b => b.getAttribute('aria-label'))).toEqual(['Editar', 'Guardar', 'Guardar como…', 'Guardar todo', 'Cancelar', 'Renombrar', 'Eliminar', 'Deshacer', 'Rehacer'])
		expect(bar().getByRole('button', { name: 'Deshacer' }).getAttribute('title')).toBe('Deshacer (Ctrl+Z)')
		fireEvent.change(within(panel()).getByRole('textbox', { name: 'query' }), { target: { value: 'Products.page(1, 3)' } })
		fireEvent.click(bar().getByRole('button', { name: 'Deshacer' }))
		await waitFor(() => expect((within(panel()).getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement).value).toBe('Products.page(1, 2)'))
		fireEvent.click(bar().getByRole('button', { name: 'Rehacer' }))
		await waitFor(() => expect((within(panel()).getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement).value).toBe('Products.page(1, 3)'))
		fireEvent.click(bar().getByRole('button', { name: 'Deshacer' }))
		await waitFor(() => expect(activeTab().textContent).not.toContain('•'))

		// renamed from the bar
		fireEvent.click(bar().getByRole('button', { name: 'Renombrar' }))
		fireEvent.change(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'name' }), { target: { value: 'Productos 2' } })
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
		await waitFor(() => expect(activeTab().textContent).toBe(' Productos 2'))
		fireEvent.click(bar().getByRole('button', { name: 'Renombrar' }))
		fireEvent.change(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'name' }), { target: { value: 'Productos' } })
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
		await waitFor(() => expect(activeTab().textContent).toBe(' Productos'))

		// a script: the same, with its editor, and what is only of a query isn't in the bar
		add('Reportes', 'Nuevo script')
		await named('Cierre')
		await waitFor(() => expect(activeTab().textContent).toBe(' Cierre'))
		expect(within(panel()).getByRole('textbox', { name: 'script' })).toBeTruthy()
		expect(within(panel()).queryByRole('textbox', { name: 'query' })).toBeNull()
		expect(bar().queryByRole('button', { name: /asistente/ })).toBeNull()
		expect((await store.all()).find(i => i.name === 'Cierre')).toMatchObject({ kind: 'query', mode: 'script' })
		fireEvent.click(screen.getByRole('button', { name: 'close Cierre' }))
		await waitFor(() => expect(activeTab().textContent).toBe(' Productos'))

		// the same name again in the folder is refused
		fireEvent.click(bar().getByRole('button', { name: 'Guardar como…' }))
		fireEvent.change(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'name' }), { target: { value: 'productos' } })
		fireEvent.change(within(screen.getByRole('dialog')).getByRole('combobox', { name: 'folder' }), { target: { value: (await store.all()).find(i => i.name === 'Reportes')!.id } })
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
		expect((await screen.findByRole('alert')).textContent).toBe('Ya hay uno con ese nombre acá.')
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))

		// entities: their properties and relations; a double click opens the form, which queries it
		openEntities('Entidades')
		await waitFor(() => expect(row('Orders')).toBeTruthy())
		unfold(row('Orders'))
		fireEvent.click(row('Propiedades (2)'))
		expect(screen.getByText('customerId')).toBeTruthy()
		fireEvent.click(row('Relaciones (1)'))
		expect(screen.getAllByRole('treeitem').some(r => r.textContent === 'customer→ Customers · N — 1')).toBe(true)
		// a double click opens it (its row has no actions: they are in its view)
		fireEvent.doubleClick(row('Orders'))
		await waitFor(() => expect(activeTab().textContent).toContain('Orders'))
		expect(within(panel()).getByRole('heading', { name: 'Orders' })).toBeTruthy()
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Propiedades (2)' }))
		expect(within(panel()).getAllByRole('row').map(r => r.textContent)).toContain('2customerIdstringCustomers.id')
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Relaciones (1)' }))
		expect(within(panel()).getByRole('button', { name: 'Customers' })).toBeTruthy()
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Datos' }))
		// the data as a table (a backoffice, docs/BACKOFFICE.md): its rows, the header and three of data
		await waitFor(() => expect(within(within(panel()).getByRole('table', { name: 'Orders' })).getAllByRole('row')).toHaveLength(4))
		// the relation takes to the other entity's form
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Relaciones (1)' }))
		fireEvent.click(within(panel()).getByRole('button', { name: 'Customers' }))
		await waitFor(() => expect(within(panel()).getByRole('heading', { name: 'Customers' })).toBeTruthy())
		// its own relations, as the explorer counts them (Orders refers to it: that is under Referenced by)
		expect(within(panel()).getByRole('tab', { name: 'Relaciones (0)' })).toBeTruthy()
		fireEvent.click(within(panel()).getByRole('button', { name: 'Consultar' }))
		await waitFor(() => expect((within(panel()).getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement).value).toBe('Customers.page(1, 10)'))

		// the domain as YAML, read only
		fireEvent.doubleClick(row('domain'))
		fireEvent.click(await within(panel()).findByRole('tab', { name: /Config/ }))
		const yaml = await waitFor(() => within(panel()).getByRole('textbox', { name: 'domain' }) as HTMLTextAreaElement)
		expect(yaml.readOnly).toBe(true)
		expect(yaml.value).toContain('entities:')
		expect(yaml.value).toContain('name: Orders')
		// and in another tab, the diagram of all its entities
		expect(within(panel()).getByRole('tab', { name: 'Config' }).getAttribute('aria-selected')).toBe('true')
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Diagrama' }))
		await waitFor(() => expect(within(panel()).queryByRole('textbox', { name: 'domain' })).toBeNull())

		// deleting the folder takes the query; the open tab stays, unsaved
		fireEvent.click(action('Reportes', 'Eliminar'))
		expect(screen.getByRole('dialog').textContent).toContain('los 2 elementos')
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Eliminar' }))
		await waitFor(async () => expect(await store.all()).toEqual([]))
	}, 30000)
})

describe('the tab Information of what is saved', () => {
	test('first when it is opened: what it is; its name and its description edited there, apart from its text', async () => {
		const store = new MemoryWorkspaceStore([{ ...query('q', 'Productos'), schema: 'northwind/v1', description: 'todos', query: 'Products' } as any], true)
		render(<Workspace api={new DomainApi()} store={store} history={false} locale="es" />)
		await waitFor(() => expect(row('workbench')).toBeTruthy())
		openProjects()
		fireEvent.click(await waitFor(() => { const r = row('Productos'); expect(r).toBeTruthy(); return r }))
		await waitFor(() => expect(activeTab().textContent).toBe(' Productos'))
		const panel = () => screen.getAllByRole('tabpanel').find(p => !p.hidden)!
		const shown = () => within(panel()).getByRole('tab', { selected: true }).textContent
		expect(shown()).toBe('Información')
		const description = () => within(panel()).getByLabelText('Descripción') as HTMLTextAreaElement
		expect(description().value).toBe('todos')
		expect(description().readOnly).toBe(true)
		expect(panel().querySelector('.lw-facts')?.textContent).toContain('TipoConsulta')
		// what is done with its text is not for its Information
		expect(bar().queryByRole('button', { name: /asistente/ })).toBeNull()
		fireEvent.click(bar().getByRole('button', { name: 'Editar' }))
		fireEvent.change(description(), { target: { value: 'los productos' } })
		await waitFor(() => expect(activeTab().textContent).toContain('•'))
		// its query, meanwhile: what is half written in its Information stays
		fireEvent.click(within(panel()).getByRole('tab', { name: /Consulta/ }))
		expect((within(panel()).getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement).value).toBe('Products')
		expect(bar().getByRole('button', { name: /asistente/ })).toBeTruthy()
		expect((bar().getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Información' }))
		expect(description().value).toBe('los productos')
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all())[0]).toMatchObject({ name: 'Productos', description: 'los productos', query: 'Products' }))
		await waitFor(() => expect(activeTab().textContent).toBe(' Productos'))
		expect(description().readOnly).toBe(true)
		// Save All keeps it too
		fireEvent.click(bar().getByRole('button', { name: 'Editar' }))
		fireEvent.change(description(), { target: { value: 'otros' } })
		fireEvent.change(within(panel()).getByRole('textbox', { name: 'query', hidden: true }), { target: { value: 'Products.page(1, 2)' } })
		fireEvent.click(await waitFor(() => { const b = bar().getByRole('button', { name: /^Guardar todo/ }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b }))
		await waitFor(async () => expect((await store.all())[0]).toMatchObject({ description: 'otros', query: 'Products.page(1, 2)' }))
	})

	test('the query of one chosen, the next one opens in its query; Information chosen, in Information', async () => {
		const store = new MemoryWorkspaceStore(['Uno', 'Dos', 'Tres'].map(name => ({ ...query(name, name), schema: 'northwind/v1', query: 'Products' }) as any), true)
		render(<Workspace api={new DomainApi()} store={store} history={false} locale="es" />)
		await waitFor(() => expect(row('workbench')).toBeTruthy())
		openProjects()
		const panel = () => screen.getAllByRole('tabpanel').find(p => !p.hidden)!
		const shown = () => within(panel()).getByRole('tab', { selected: true }).textContent
		const open = async (name: string) => {
			fireEvent.click(await waitFor(() => { const r = row(name); expect(r).toBeTruthy(); return r }))
			await waitFor(() => expect(activeTab().textContent).toBe(` ${name}`))
		}
		await open('Uno')
		expect(shown()).toBe('Información')
		fireEvent.click(within(panel()).getByRole('tab', { name: /Consulta/ }))
		await open('Dos')
		expect(shown()).toBe('Consulta')
		fireEvent.click(within(panel()).getByRole('tab', { name: 'Información' }))
		await open('Tres')
		expect(shown()).toBe('Información')
		// what was open stays where it was
		await open('Uno')
		expect(shown()).toBe('Consulta')
	})
})

describe('saved diagrams', () => {
	test('Save as: another diagram with what it shows; the tab is of it, the first stays as it was saved', async () => {
		const store = new MemoryWorkspaceStore([], true)
		const { container } = render(<Workspace api={new DomainApi()} store={store} history={false} locale="es" />)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		openProjects()
		add('workbench', 'Nuevo diagrama')
		const dialog = await screen.findByRole('dialog')
		fireEvent.change(within(dialog).getByRole('textbox', { name: 'name' }), { target: { value: 'Ventas' } })
		await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'Orders' })).toBeTruthy())
		fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Orders' }))
		fireEvent.click(within(dialog).getByRole('button', { name: 'Agregar sus vecinas' }))
		fireEvent.click(within(dialog).getByRole('button', { name: 'Crear' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(2), { timeout: 20000 })
		const visible = () => within(screen.getAllByRole('tabpanel').find(p => !p.hidden)!)
		// Save, Save as, Undo and Redo: icons, the first of its bar
		expect(bar().getAllByRole('button').slice(2, 11).map(b => b.getAttribute('aria-label'))).toEqual(['Editar', 'Guardar', 'Guardar como…', 'Guardar todo', 'Cancelar', 'Renombrar', 'Eliminar', 'Deshacer', 'Rehacer'])
		expect(bar().getByRole('button', { name: 'Deshacer' }).hasAttribute('disabled')).toBe(true)
		fireEvent.click(visible().getByRole('button', { name: 'quitar del diagrama Customers' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(1))
		fireEvent.click(bar().getByRole('button', { name: 'Guardar como…' }))
		fireEvent.change(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'name' }), { target: { value: 'Pedidos' } })
		fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
		await waitFor(() => expect(activeTab().textContent).toContain('Pedidos'))
		expect((await store.all()).find(i => i.name === 'Pedidos')).toMatchObject({ kind: 'diagram', entities: ['Orders'] })
		expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ entities: ['Customers', 'Orders'] })
		expect(activeTab().textContent).not.toContain('•')
		// removed from the bar, asked first: it goes with its tab (the other one stays)
		const tabs = openTabs().length
		fireEvent.click(bar().getByRole('button', { name: 'Eliminar' }))
		fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
		expect(openTabs()).toHaveLength(tabs)
		expect((await store.all()).some(i => i.name === 'Pedidos')).toBe(true)
		// its history goes on: Undo, the box of before (a change of Pedidos)
		fireEvent.click(bar().getByRole('button', { name: 'Deshacer' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(2))
		await waitFor(() => expect(activeTab().textContent).toContain('•'))
		fireEvent.click(bar().getByRole('button', { name: 'Eliminar' }))
		fireEvent.click(within(await screen.findByRole('dialog')).getAllByRole('button').at(-1)!)
		await waitFor(async () => expect((await store.all()).some(i => i.name === 'Pedidos')).toBe(false))
		await waitFor(() => expect(openTabs()).toHaveLength(tabs - 1))
	}, 30000)

	test('created from the explorer with the chosen entities; a box moved by hand is saved with its place', async () => {
		const store = new MemoryWorkspaceStore([], true)
		const { container } = render(<Workspace api={new DomainApi()} store={store} history={false} locale="es" />)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		openProjects()
		add('workbench', 'Nuevo diagrama')
		const dialog = await screen.findByRole('dialog')
		fireEvent.change(within(dialog).getByRole('textbox', { name: 'name' }), { target: { value: 'Ventas' } })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Crear' }))
		expect((await within(dialog).findByRole('alert')).textContent).toBe('Elegí al menos una entidad.')
		await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: 'Orders' })).toBeTruthy())
		fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Orders' }))
		fireEvent.click(within(dialog).getByRole('button', { name: 'Agregar sus vecinas' }))
		expect((within(dialog).getByRole('checkbox', { name: 'Customers' }) as HTMLInputElement).checked).toBe(true)
		expect((within(dialog).getByRole('checkbox', { name: 'Products' }) as HTMLInputElement).checked).toBe(false)
		fireEvent.click(within(dialog).getByRole('button', { name: 'Crear' }))
		await waitFor(() => expect(activeTab().textContent).toContain('Ventas'))
		expect(row('Ventas')).toBeTruthy()
		expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ kind: 'diagram', entities: ['Customers', 'Orders'] })
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(2), { timeout: 20000 })

		// drag Orders 120 px to the right
		const box = container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')!
		const before = box.getAttribute('transform')
		fireEvent.pointerDown(box, { clientX: 100, clientY: 100, button: 0, buttons: 1, pointerId: 1 })
		fireEvent.pointerMove(box, { clientX: 220, clientY: 100, buttons: 1, pointerId: 1 })
		fireEvent.pointerUp(box, { clientX: 220, clientY: 100, pointerId: 1 })
		await waitFor(() => expect(container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')!.getAttribute('transform')).not.toBe(before))
		await waitFor(() => expect(activeTab().textContent).toContain('•'))
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ positions: { Orders: expect.any(Object), Customers: expect.any(Object) } }))
		await waitFor(() => expect(activeTab().textContent).not.toContain('•'))

		// the line sideways, and the names of the relations: saved with the diagram
		const handle = container.querySelector('[role=tabpanel]:not([hidden]) [data-edge] .lw-line-handle')!
		fireEvent.pointerDown(handle, { clientX: 50, clientY: 50, button: 0, buttons: 1, pointerId: 2 })
		fireEvent.pointerMove(handle, { clientX: 777, clientY: 60, buttons: 1, pointerId: 2 })
		fireEvent.pointerUp(handle, { clientX: 777, clientY: 60, pointerId: 2 })
		await waitFor(() => expect(container.querySelector('[role=tabpanel]:not([hidden]) [data-edge] path')!.getAttribute('d')).toContain('777'))
		const visible = () => within(screen.getAllByRole('tabpanel').find(p => !p.hidden)!)
		// what it shows: in the View of the bar, which stays open to choose more
		fireEvent.click(bar().getByRole('button', { name: 'Visualización' }))
		fireEvent.click(bar().getByRole('menuitemcheckbox', { name: 'nombres de relaciones' }))
		expect(bar().getByRole('menuitemcheckbox', { name: 'nombres de relaciones' }).getAttribute('aria-checked')).toBe('true')
		// Esc closes it
		fireEvent.keyDown(document, { key: 'Escape' })
		expect(bar().queryByRole('menu', { name: 'Visualización' })).toBeNull()
		expect(container.querySelector('[role=tabpanel]:not([hidden]) .lw-line-name')!.textContent).toBe('customer')
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ relationNames: true, bends: { 'rel:Customers.id>Orders.customerId': 777 } }))
		// a double click puts the line back
		fireEvent.doubleClick(container.querySelector('[role=tabpanel]:not([hidden]) [data-edge] .lw-line-handle')!)
		await waitFor(() => expect(container.querySelector('[role=tabpanel]:not([hidden]) [data-edge] path')!.getAttribute('d')).not.toContain('777'))

		// the × of a box takes it out (with its line); the last one stays
		fireEvent.click(visible().getByRole('button', { name: 'quitar del diagrama Customers' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(1))
		expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-edge]')).toHaveLength(0)
		// Undo: the box again, with its line; Redo: out again
		expect(bar().getByRole('button', { name: 'Rehacer' }).hasAttribute('disabled')).toBe(true)
		fireEvent.click(bar().getByRole('button', { name: 'Deshacer' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(2))
		fireEvent.click(bar().getByRole('button', { name: 'Rehacer' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(1))
		expect(bar().getByRole('button', { name: 'Rehacer' }).hasAttribute('disabled')).toBe(true)
		expect(visible().queryByRole('button', { name: 'quitar del diagrama Orders' })).toBeNull()
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ entities: ['Orders'], bends: undefined }))
		expect(Object.keys((await store.all()).find(i => i.name === 'Ventas')!.kind === 'diagram' ? ((await store.all()).find(i => i.name === 'Ventas') as any).positions : {})).toEqual(['Orders'])

		// the + of a box lists its related tables out of the diagram, to check which to add
		fireEvent.click(visible().getByRole('button', { name: 'agregar las tablas relacionadas Orders' }))
		const related = await screen.findByRole('dialog', { name: 'Tablas relacionadas con Orders que no están en el diagrama' })
		expect(within(related).getByText(/customer/)).toBeTruthy()
		const addChosen = within(related).getByRole('button', { name: 'agregar (0)' }) as HTMLButtonElement
		expect(addChosen.disabled).toBe(true)
		fireEvent.click(within(related).getByRole('checkbox', { name: /Customers/ }))
		fireEvent.click(within(related).getByRole('button', { name: 'agregar (1)' }))
		expect(screen.queryByRole('dialog')).toBeNull()
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(2))
		// all related are in: no more +
		expect(visible().queryByRole('button', { name: 'agregar las tablas relacionadas Orders' })).toBeNull()
		// a box selected: its fields on the right, to choose the ones it shows; saved with the diagram, by entity
		const orders = () => container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')!.textContent
		fireEvent.click(container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')!)
		const fields = visible().getByRole('complementary', { name: 'Campos de Orders' })
		fireEvent.click(within(fields).getByRole('checkbox', { name: /customerId/ }))
		await waitFor(() => expect(container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders] [data-field=customerId]')).toBeNull())
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ hiddenFields: { Orders: ['customerId'] } }))
		fireEvent.click(within(fields).getByRole('checkbox', { name: 'todas / ninguna' }))
		await waitFor(() => expect(orders()).toContain('customerId'))
		fireEvent.click(within(fields).getByRole('button', { name: 'Cerrar' }))
		expect(visible().queryByRole('complementary', { name: 'Campos de Orders' })).toBeNull()
		// what the boxes show: all, the keys, the primary key, the name (in the View of the bar)
		expect(orders()).toContain('customerId')
		fireEvent.click(bar().getByRole('button', { name: 'Visualización' }))
		const detail = (as: 'keys' | 'pk' | 'name') => fireEvent.click(within(bar().getByRole('group', { name: 'mostrar' })).getAllByRole('menuitemradio')[['all', 'keys', 'pk', 'name'].indexOf(as)])
		detail('pk')
		await waitFor(() => expect(orders()).not.toContain('customerId'))
		expect(orders()).toContain('id')
		detail('keys')
		await waitFor(() => expect(orders()).toContain('customerId'))
		detail('name')
		await waitFor(() => expect(orders()).not.toContain('customerId'))
		expect(orders()).not.toContain('integer')
		// a click out of it closes it
		fireEvent.pointerDown(document.body)
		fireEvent.click(bar().getByRole('button', { name: 'Guardar' }))
		await waitFor(async () => expect((await store.all()).find(i => i.name === 'Ventas')).toMatchObject({ entities: ['Orders', 'Customers'], detail: 'name', compact: true }))
		// export: PDF, PNG or SVG
		fireEvent.click(bar().getByRole('button', { name: 'exportar' }))
		expect(bar().getAllByRole('menuitem').map(i => i.textContent?.trim())).toEqual(['PDF', 'PNG', 'SVG'])
		fireEvent.keyDown(document, { key: 'Escape' })

		// the zoom from the bar, besides the wheel
		const zoom = () => Number(bar().getByText(/^\d+%$/).textContent!.replace('%', ''))
		const zoomBefore = zoom()
		fireEvent.click(bar().getByRole('button', { name: 'acercar' }))
		expect(zoom()).toBeGreaterThan(zoomBefore)
		fireEvent.click(bar().getByRole('button', { name: 'alejar' }))
		expect(zoom()).toBe(zoomBefore)
		expect(bar().getByRole('button', { name: 'mover' }).getAttribute('aria-pressed')).toBe('true')

		// several boxes selected (Ctrl+A), moved together by dragging one
		const view = container.querySelector('[role=tabpanel]:not([hidden]) .lw-diagram-view')!
		fireEvent.keyDown(view, { key: 'a', ctrlKey: true })
		// not all of them can go: one box stays
		expect(bar().queryByRole('button', { name: /quitar las seleccionadas/ })).toBeNull()
		const place = (name: string) => container.querySelector(`[role=tabpanel]:not([hidden]) [data-entity=${name}]`)!.getAttribute('transform')
		const customersAt = place('Customers')
		const ordersBox = container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')!
		fireEvent.pointerDown(ordersBox, { clientX: 10, clientY: 10, button: 0, buttons: 1, pointerId: 3 })
		fireEvent.pointerMove(ordersBox, { clientX: 90, clientY: 50, buttons: 1, pointerId: 3 })
		fireEvent.pointerUp(ordersBox, { clientX: 90, clientY: 50, pointerId: 3 })
		await waitFor(() => expect(place('Customers')).not.toBe(customersAt))
		// Ctrl+click takes one out of the selection; the rest goes with Delete
		fireEvent.click(container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Customers]')!, { ctrlKey: true })
		expect(bar().getByRole('button', { name: 'quitar las seleccionadas (1)' })).toBeTruthy()
		fireEvent.keyDown(view, { key: 'a', ctrlKey: true })
		fireEvent.click(container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')!, { ctrlKey: true })
		fireEvent.click(bar().getByRole('button', { name: 'quitar las seleccionadas (1)' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(1))
		expect(container.querySelector('[role=tabpanel]:not([hidden]) [data-entity=Orders]')).toBeTruthy()

		// the query of what the diagram shows, in a new tab
		fireEvent.click(visible().getByRole('button', { name: 'agregar las tablas relacionadas Orders' }))
		const again = await screen.findByRole('dialog')
		fireEvent.click(within(again).getByRole('checkbox', { name: /Customers/ }))
		fireEvent.click(within(again).getByRole('button', { name: 'agregar (1)' }))
		await waitFor(() => expect(container.querySelectorAll('[role=tabpanel]:not([hidden]) [data-entity]')).toHaveLength(2))
		fireEvent.click(bar().getByRole('button', { name: 'consulta del diagrama: sus datos' }))
		const query = await waitFor(() => { const q = visible().getByLabelText('query', { selector: 'textarea' }) as HTMLTextAreaElement; expect(q.value).not.toBe(''); return q })
		expect(query.value).toMatch(/^(Orders\n\t\.include\(p => p\.customer\)|Customers\n\t\.include\(p => p\.orders\))$/)
		// the tools of the diagram went with it; the search box looks in the text now
		expect(bar().queryByRole('button', { name: 'Filtrar' })).toBeNull()
		const look = bar().getByRole('searchbox', { name: 'Buscar en el texto' })
		fireEvent.change(query, { target: { value: 'Orders.map(p => p.id)' } })
		fireEvent.change(look, { target: { value: 'P' } })
		expect(bar().getByRole('status').textContent).toBe('1/3')
		fireEvent.keyDown(look, { key: 'Enter' })
		expect(bar().getByRole('status').textContent).toBe('2/3')
		fireEvent.keyDown(look, { key: 'Enter', shiftKey: true })
		fireEvent.keyDown(look, { key: 'Enter', shiftKey: true })
		expect(bar().getByRole('status').textContent).toBe('3/3')
		expect(query.selectionStart).toBe(16)
		fireEvent.change(look, { target: { value: 'nope' } })
		expect(bar().getByRole('status').textContent).toBe('0/0')
		fireEvent.keyDown(look, { key: 'Escape' })
		// the query written to be read, and copied
		fireEvent.change(query, { target: { value: 'Orders.filter(p=>p.id>1).map(p=>[p.id,p.customerId])' } })
		fireEvent.click(bar().getByRole('button', { name: 'formatear la consulta' }))
		await waitFor(() => expect((visible().getByLabelText('query', { selector: 'textarea' }) as HTMLTextAreaElement).value).toBe('Orders\n\t.filter(p => p.id > 1)\n\t.map(p => [p.id, p.customerId])'))
		const written: string[] = []
		Object.assign(navigator, { clipboard: { writeText: async (text: string) => { written.push(text) } } })
		fireEvent.click(bar().getByRole('button', { name: 'copiar la consulta' }))
		await waitFor(() => expect(written).toEqual(['Orders\n\t.filter(p => p.id > 1)\n\t.map(p => [p.id, p.customerId])']))
	}, 30000)
})
