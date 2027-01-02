// The administration of the workspaces in the UI (docs/DATA_GATEWAY_ADMIN_PLAN.md §3.1, §3.2): the lambdaORM.yaml
// editable with its version, validated while typed, the conflict when someone else saved, new and removed schemas,
// and what a credential without the permissions sees.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Workspace } from '../src/components/Workspace'
import { CommandsPanel } from '../src/components/CommandsPanel'
import { AdminApiPort, AdminCapabilities, SchemaIssue } from '../src/application/ports'
import { MemoryWorkspaceStore } from '../src/infrastructure/workspaceStores'
import { RestAdminApi } from '../src/infrastructure/restAdminApi'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

/** every section of the schema to read and to write (not sourceCode.write: the code is built by the tests that say it) */
const ALL: AdminCapabilities = {
	schemaRead: true, schemaAdmin: true, workbenchRead: true, workbenchWrite: true,
	configRead: true, configWrite: true, domainRead: true, domainWrite: true, infrastructureRead: true, infrastructureWrite: true,
	applicationRead: true, applicationWrite: true, stateRead: true, sourceCodeRead: true
}
/** to read: every section, none to write */
const READ_ONLY: Partial<AdminCapabilities> = { configWrite: false, domainWrite: false, infrastructureWrite: false, applicationWrite: false }
const status = (code: number, message: string, details?: unknown) => Object.assign(new Error(message), { status: code, details })

const QUERIES = [
	{ query: 'crm.all', project: 'Crm', passed: true },
	{ query: 'crm.old', project: 'Crm', passed: false, error: 'the entity Old not found' }
]
class FakeAdmin implements AdminApiPort {
	public text = 'domain:\n  entities: []\n'
	public version = 'v1'
	public calls: string[] = []
	constructor (public can: AdminCapabilities | undefined = ALL) {}
	async capabilities () { return this.can }
	async readSchema (schema: string) { this.calls.push(`read ${schema}`); return { text: this.text, version: this.version } }
	async writeSchema (schema: string, text: string, version: string) {
		this.calls.push(`write ${schema} ${version}`)
		if (version !== this.version) throw status(412, 'changed', { text: this.text, version: this.version })
		this.text = text
		this.version = `v${Number(this.version.slice(1)) + 1}`
		return { version: this.version, issues: [] }
	}
	public projectTexts: Record<string, { text: string, version: string }> = {}
	async projectFile (schema: string, file: string) {
		this.calls.push(`read project ${schema} ${file}`)
		const found = this.projectTexts[file]
		if (!found) throw status(404, `${file} is not the file of a project`)
		return { path: file, project: 'Crm', ...found }
	}

	public created: any[] = []
	async createProject (schema: string, project: any) { this.created.push({ schema, ...project }); return { name: project.name, file: project.file ?? `projects/${project.name}.yaml`, version: 'v2' } }
	async addProjectElement (schema: string, request: any) { this.created.push({ schema, ...request }); return { project: request.project, file: 'projects/crm.yaml', version: 'v2' } }
	async updateProjectElement (schema: string, request: any) { this.created.push({ schema, update: true, ...request }); return { project: request.project, file: 'projects/crm.yaml', version: 'v3' } }

	async writeProjectFile (schema: string, file: string, text: string, version: string) {
		this.calls.push(`write project ${schema} ${file} ${version}`)
		const found = this.projectTexts[file]
		if (found.version !== version) throw status(412, 'changed', found)
		this.projectTexts[file] = { text, version: `v${Number(version.slice(1)) + 1}` }
		return { path: file, version: this.projectTexts[file].version }
	}

	async expressionLanguage () {
		return { functions: [{ name: 'in', params: [{ name: 'value' }, { name: 'list' }], returnType: 'boolean' }], operators: [], constants: ['true', 'false'],
			contexts: { stageSource: [{ name: 'entity', type: 'string', description: '' }, { name: 'read', type: 'boolean', description: '' }] } }
	}

	async stageRouting (_schema: string, stage: string) {
		return { stage, sources: [{ name: 'main', dialect: 'PostgreSQL', entities: [{ entity: 'Products', table: 'Products' }] }], unrouted: [] }
	}

	async checkExpression (expression: string) {
		return expression.includes('foo') ? { valid: false, variables: ['entity', 'foo'], unknown: ['foo'] } : { valid: true, variables: ['entity'], unknown: [] }
	}

	public patches: any[] = []
	public conflictOnce = false
	async patchSchema (_schema: string, patch: any): Promise<any> {
		if (this.conflictOnce) {
			this.conflictOnce = false
			throw status(412, 'changed', { current: { name: 'Products', properties: [{ name: 'id', type: 'integer' }, { name: 'price', type: 'decimal' }] } })
		}
		this.patches.push(patch)
		return { version: 'v9', references: [], added: 1, removed: 0 }
	}

	public env: Record<string, string> = {}
	async variables () { return { variables: [{ name: 'SHOP_CNX', defined: 'SHOP_CNX' in this.env, usedBy: ['main'], used: true }] } }
	async setVariables (_schema: string, change: { set?: Record<string, string>, remove?: string[] }) {
		Object.assign(this.env, change.set ?? {})
		for (const name of change.remove ?? []) delete this.env[name]
		return this.variables()
	}

	async build (_schema?: string, language = 'node', parts: any = {}) { this.calls.push(`build ${language}${parts.model === false ? ' -r' : parts.repositories === false ? ' -m' : ''}`); return { language: 'node', files: [{ path: 'src/domain/model.ts', written: 'created', bytes: 10 }, { path: 'src/domain/repositoryProduct.ts', written: 'kept', bytes: 5 }] } }
	async buildZip () { return new Blob(['zip']) }

	async files (_schema: string, dir?: string) {
		const roots = { data: 'data', src: 'src', model: 'src/domain' }
		// the code of two languages, each in its folder of src/
		if (dir === 'src') return { roots, files: [{ path: 'src/domain', dir: true, modified: 'now' }, { path: 'src/domain/model.ts', dir: false, modified: 'now' }, { path: 'src/kotlin', dir: true, modified: 'now' }, { path: 'src/kotlin/Model.kt', dir: false, modified: 'now' }, { path: 'src/node', dir: true, modified: 'now' }, { path: 'src/node/domain', dir: true, modified: 'now' }, { path: 'src/node/domain/model.ts', dir: false, modified: 'now' }] }
		return { roots, files: [{ path: 'data/seed.sql', dir: false, modified: 'now' }] }
	}
	async removeCode (schema: string, dir: string) { this.calls.push(`remove code ${schema} ${dir}`); return { removed: dir } }
	async folderZip (schema: string, dir: string) { this.calls.push(`zip ${schema} ${dir}`); return new Blob(['zip']) }
	async fileContent (_schema: string, path: string) { return { path, text: 'INSERT INTO x VALUES (1);', version: 'f1' } }

	async references (_schema: string, at: string[]) { return { references: at.includes('States') ? ['domain/entities/Products/properties/state'] : [] } }

	async validate (text: string): Promise<{ valid: boolean, issues: SchemaIssue[] }> {
		return text.includes('nope') ? { valid: false, issues: [{ severity: 'error', message: 'bad indentation', line: 2, column: 3 }] } : { valid: true, issues: [] }
	}
	async createWorkspace (path: string, copyOf?: string, about: { name?: string, description?: string } = {}) { this.calls.push(`create ${path} ${copyOf ?? ''}${about.name ? ` name=${about.name}` : ''}${about.description ? ` description=${about.description}` : ''}`.trim()); if (path === 'admin') throw status(400, 'segment "admin" is reserved'); return { path, version: 'v1' } }
	async removeWorkspace (path: string) { this.calls.push(`remove ${path}`); return { trash: `.trash/${path}` } }
	async workbench (_version?: string): Promise<{ version: string, items: any[] } | undefined> { return { version: '0', items: [] } }
	async putItems (_items: any[]): Promise<{ items: { id: string, version: string }[] }> { return { items: [] } }
	async removeItems (_ids: string[]): Promise<{ removed: string[] }> { return { removed: [] } }
	public jobList: any[] = []
	async commands () { return { stages: ['default', 'test'], can: { version: true, fetch: true, export: true, push: true, drop: true, import: true, pull: true, introspect: true, incorporate: true, migrations: true, migrate: true, seed: true, test: true } } }
	async previewCommand (_schema: string, command: any, body: any): Promise<any> {
		this.calls.push(`preview ${command} ${body.stage}`)
		if (command === 'pull') return { previewId: 'p-pull', command, stage: 'default', expiresAt: 'later', diff: { added: 2, removed: 0, hunks: [{ oldStart: 3, newStart: 3, lines: [{ op: ' ', text: '  entities:' }, { op: '+', text: '  - name: Suppliers' }, { op: '+', text: '    primaryKey: [id]' }] }] } }
		if (command === 'seed') return { previewId: 'p-seed', command, stage: 'default', expiresAt: 'later', files: ['data/categories.json'] }
		if (command === 'migrate') {
			return { previewId: 'p-migrate', command, stage: 'default', expiresAt: 'later', version: body.version, sentences: [{ source: 'main', version: '261125120000', sentences: ['ALTER TABLE Categories DROP COLUMN code'] }], destructive: [] }
		}
		// on test, push narrows a column: it can lose data
		const destructive = command === 'push' && body.stage === 'test' ? [{ source: 'main', sentence: 'ALTER TABLE Categories ALTER COLUMN name TYPE VARCHAR(40)', reason: 'Categories.name: length 80 to 40' }] : []
		return { previewId: `p-${command}`, command, stage: body.stage ?? 'default', expiresAt: 'later', destructive, sentences: command === 'push' ? [{ source: 'main', sentences: ['CREATE TABLE Categories (id INTEGER)'] }] : ['DROP TABLE Categories'] }
	}

	/** false: an older gateway, whose test answers only the functions */
	checksQueries = true
	async runCommand (_schema: string, command: any, body: any): Promise<any> {
		this.calls.push(`run ${command} ${body.stage} ${body.previewId ?? ''} ${body.force ? 'force' : ''} ${body.allowDestructive ? 'allowDestructive' : ''}`.trim().replace(/ +/g, ' '))
		const migrations = [
			{ version: '261125120000', source: 'main', status: 'applied', time: '2026-11-25T12:00:00Z', actor: { credential: 'admin' } },
			{ version: '261124090000', source: 'main', status: 'applied', time: '2026-11-24T09:00:00Z' }
		]
		const tests = [
			{ function: 'Crm.fullName', dialect: '3xpr', passed: true, date: '2026-12-02', tests: [] },
			{ function: 'Crm.fullName', dialect: 'Oracle', passed: false, date: '2026-12-02', error: 'simpleName: ORA-00909', tests: [] }
		]
		const result = command === 'fetch' ? [{ name: 'default', entities: [] }] : command === 'migrations' ? migrations : command === 'test' ? (body.queries && this.checksQueries ? { functions: tests, queries: QUERIES } : tests) : []
		const job = { id: `j${this.jobList.length + 1}`, schema: 'northwind/v1', command, stage: body.stage, status: 'done', credential: 'admin', startedAt: new Date().toISOString(), result }
		this.jobList.unshift(job)
		return job
	}

	async jobs () { return this.jobList.map(({ result, ...j }) => j) }
	async job (_schema: string, id: string) { return this.jobList.find(j => j.id === id) }
}

const findRow = (name: string) => screen.queryAllByRole('treeitem').find(r => r.querySelector('.lw-tree-label')?.textContent === name)
/** unfolds or folds a row: by its chevron when its name opens a form, else by a click on it */
const unfold = (el: Element) => fireEvent.click(el.querySelector('.lw-chevron-button') ?? el)
/** the folders of the tree that hold what a test looks for: infrastructure › in, out › config */
const FOLDERS = [['infrastructure'], ['out', 'in'], ['config']]
/** a row of the tree; lambdaORM.yaml, state… are inside the infrastructure of the schema: unfolded when the row is not there */
const row = (name: string) => {
	const found = findRow(name)
	if (found) return found
	// a folder itself: only the ones that hold it are unfolded
	const at = FOLDERS.findIndex(f => f.includes(name))
	for (const folder of at < 0 ? FOLDERS : FOLDERS.slice(0, at)) {
		for (const r of screen.queryAllByRole('treeitem').filter(r => folder.includes(r.querySelector('.lw-tree-label')?.textContent ?? '') && r.getAttribute('aria-expanded') !== 'true')) fireEvent.click(r)
		if (findRow(name)) break
	}
	return findRow(name)!
}
/** A row of the tree once it is there */
const rowSoon = (name: string) => waitFor(() => { const found = row(name); expect(found).toBeTruthy(); return found })
const show = (admin: FakeAdmin) => render(<Workspace api={new FakeApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)

/** the bar over the tabs: what can be done with the active one */
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Actions of the tab' })).getByRole('button', { name }) as HTMLButtonElement
const press = async (name: string) => { await waitFor(() => expect(tool(name).disabled).toBe(false)); fireEvent.click(tool(name)) }

/** the + of the bar: everything that can be created */
const addMenu = () => {
	fireEvent.click(within(screen.getByRole('toolbar', { name: 'Actions of the tab' })).getByRole('button', { name: 'Add' }))
	return screen.getByRole('menu', { name: 'Add' })
}
/** a query or a script of the workbench, with its name */
const newTab = async (what: 'New query' | 'New script', name: string) => {
	addMenu()
	fireEvent.click(screen.getByRole('menuitem', { name: what }))
	const dialog = await screen.findByRole('dialog', { name: `${what} · /northwind/v1` })
	fireEvent.change(within(dialog).getByRole('textbox', { name: 'name' }), { target: { value: name } })
	fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
	await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

describe('the schema as YAML, editable', () => {
	test('opened from the explorer, saved with the version it read; while typed, the issues show', async () => {
		const admin = new FakeAdmin()
		show(admin)
		await waitFor(() => expect(row('lambdaORM.yaml')).toBeTruthy())
		fireEvent.click(row('lambdaORM.yaml'))
		fireEvent.click(await screen.findByRole('tab', { name: 'Config' }))
		const reading = await screen.findByLabelText('Schema (lambdaORM.yaml)', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(reading.value).toBe(admin.text)
		expect(reading.readOnly).toBe(true)
		expect(tool('Save').disabled).toBe(true)
		await press('Edit')
		const editor = screen.getByLabelText('Schema (lambdaORM.yaml)', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(editor.readOnly).toBe(false)
		fireEvent.change(editor, { target: { value: 'domain:\n  nope: 1\n' } })
		await waitFor(() => expect(screen.getByText('2: bad indentation')).toBeTruthy(), { timeout: 2000 })
		expect(screen.getByText('1 errors')).toBeTruthy()
		fireEvent.change(editor, { target: { value: 'domain:\n  entities: [ { name: A } ]\n' } })
		await press('Save')
		await waitFor(() => expect(admin.calls).toContain('write northwind/v1 v1'))
		await screen.findByText('Saved: the gateway reloads the schema')
		expect(admin.text).toBe('domain:\n  entities: [ { name: A } ]\n')
		// saved, it is read only again
		expect(tool('Edit').disabled).toBe(false)
	})

	test('someone else saved meanwhile: both side by side, and either is taken', async () => {
		const admin = new FakeAdmin()
		show(admin)
		await waitFor(() => expect(row('lambdaORM.yaml')).toBeTruthy())
		fireEvent.click(row('lambdaORM.yaml'))
		await press('Edit')
		const editor = screen.getByLabelText('Schema (lambdaORM.yaml)', { selector: 'textarea' }) as HTMLTextAreaElement
		// another person saves version 2
		admin.text = 'domain:\n  entities: [ { name: Theirs } ]\n'
		admin.version = 'v2'
		fireEvent.change(editor, { target: { value: 'domain:\n  entities: [ { name: Mine } ]\n' } })
		fireEvent.keyDown(editor, { key: 's', ctrlKey: true })
		await screen.findByText('Someone else saved a new version while you were editing')
		expect((screen.getByLabelText('On the gateway', { selector: 'textarea' }) as HTMLTextAreaElement).value).toContain('Theirs')
		expect((screen.getByLabelText('Yours', { selector: 'textarea' }) as HTMLTextAreaElement).value).toContain('Mine')
		fireEvent.click(screen.getByRole('button', { name: 'Save mine over it' }))
		await waitFor(() => expect(admin.calls).toContain('write northwind/v1 v2'))
		expect(admin.text).toContain('Mine')
	})

	test('without config.write it is read only; without config.read there is no file to open', async () => {
		const reader = new FakeAdmin({ ...ALL, ...READ_ONLY, schemaAdmin: false })
		show(reader)
		await waitFor(() => expect(row('lambdaORM.yaml')).toBeTruthy())
		expect(within(addMenu()).queryByRole('menuitem', { name: 'New schema' })).toBeNull()
		fireEvent.click(row('lambdaORM.yaml'))
		await screen.findByText('Read only: this credential can’t change the schema')
		expect(tool('Save').disabled).toBe(true)
		expect(tool('Edit').disabled).toBe(true)
		cleanup()
		const none = new FakeAdmin()
		none.can = undefined
		show(none)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		expect(screen.queryByText('lambdaORM.yaml')).toBeNull()
	})

	test('Save all: the tabs with changes, one at a time; the one that fails keeps them, the one without a name is asked for it', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent: []\n', version: 'v1' }
		show(admin)
		await waitFor(() => expect(row('projects/crm.yaml')).toBeTruthy())
		expect(tool('Save all').disabled).toBe(true)
		const tabOf = (name: string) => screen.getAllByRole('tab').find(t => t.closest('.lw-tab') && t.textContent!.includes(name))!
		const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { selector: '[role=tabpanel]:not([hidden]) textarea' }), { target: { value } })

		fireEvent.click(row('lambdaORM.yaml'))
		await press('Edit')
		type('Schema (lambdaORM.yaml)', 'domain:\n  entities: [ { name: Mine } ]\n')
		fireEvent.click(row('projects/crm.yaml'))
		await press('Edit')
		type('projects/crm.yaml', 'name: Crm\ncontent: [] # first\n')
		// typed again: the bar is the same, what is saved is the last text
		type('projects/crm.yaml', 'name: Crm\ncontent: [] # last\n')
		// the tab the workspace starts with: a query without a name yet
		fireEvent.click(tabOf('Query 1'))
		await waitFor(() => expect((within(screen.getAllByRole('tabpanel').find(p => !p.hidden)!).getByRole('combobox', { name: 'schema' }) as HTMLSelectElement).value).toBe('northwind/v1'))
		type('query', 'Products')
		await waitFor(() => expect(tool('Save all').title).toBe('Save all (3)'))

		// someone else saves the lambdaORM.yaml
		admin.text = 'domain:\n  entities: [ { name: Theirs } ]\n'
		admin.version = 'v2'
		await press('Save all')
		const dialog = await screen.findByRole('dialog')
		expect(screen.getByText(/^1 saved · 1 not saved: /)).toBeTruthy()
		expect(admin.projectTexts['projects/crm.yaml'].text).toContain('# last')
		expect(admin.text).toContain('Theirs')
		expect(tabOf('lambdaORM.yaml').textContent).toContain('•')
		expect(tabOf('crm.yaml').textContent).not.toContain('•')
		fireEvent.change(within(dialog).getByRole('textbox', { name: 'name' }), { target: { value: 'all products' } })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
		await waitFor(() => expect(tabOf('all products').textContent).not.toContain('•'))
		expect(tool('Save all').title).toBe('Save all (1)')
	})

	test('a schema that did not start can be opened to fix it', async () => {
		show(new FakeAdmin())
		// it opens as the others (its reason on top), its lambdaORM.yaml in infrastructure › config
		await waitFor(() => expect(row('northwind/v2 (error) ⚠')).toBeTruthy())
		unfold(row('northwind/v2 (error) ⚠'))
		expect(screen.getByRole('alert').textContent).toBe('down')
		expect(await rowSoon('lambdaORM.yaml')).toBeTruthy()
	})
})

describe('the files of the projects (λORM ≥ 6)', () => {
	test('in infrastructure › config, after the lambdaORM.yaml: one for each project in its file; read, then Edit and Save with its version', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n    - { name: Inline, content: [] }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent: []\n', version: 'v1' }
		show(admin)
		await waitFor(() => expect(row('projects/crm.yaml')).toBeTruthy())
		const level = (n: number) => screen.getAllByRole('treeitem').filter(r => r.getAttribute('aria-level') === String(n)).map(r => r.querySelector('.lw-tree-label')?.textContent)
		// a project written in the lambdaORM.yaml has no file of its own
		expect(level(6)).toEqual(['lambdaORM.yaml', 'projects/crm.yaml'])
		fireEvent.click(row('projects/crm.yaml'))
		fireEvent.click(await screen.findByRole('tab', { name: 'Config' }))
		const reading = await screen.findByLabelText('projects/crm.yaml', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(reading.value).toBe('name: Crm\ncontent: []\n')
		expect(reading.readOnly).toBe(true)
		await press('Edit')
		fireEvent.change(screen.getByLabelText('projects/crm.yaml', { selector: 'textarea' }), { target: { value: 'name: Crm\ncontent:\n  - { name: byName, type: query, body: Customers }\n' } })
		await press('Save')
		await waitFor(() => expect(admin.calls).toContain('write project northwind/v1 projects/crm.yaml v1'))
		expect(admin.projectTexts['projects/crm.yaml'].text).toContain('byName')
		expect(tool('Edit').disabled).toBe(false)
	})
})

describe('the projects of the application in the tree (λORM ≥ 6)', () => {
	test('application unfolds into its projects, each one into its folders and elements; + of the application, a new project', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n    - name: Inline\n      content:\n        - { name: all, type: query, body: Customers }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent:\n  - name: Customers\n    type: folder\n    content:\n      - { name: byName, type: query, body: Customers }\n  - { name: warm, type: task, on: start, expression: x }\n', version: 'v1' }
		show(admin)
		await waitFor(() => expect(row('application')).toBeTruthy())
		// its + : a new project, in its own file
		fireEvent.click(within(row('application')).getByRole('button', { name: 'New project' }))
		fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Sales' } })
		fireEvent.click(screen.getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(admin.created).toEqual([{ schema: 'northwind/v1', name: 'Sales' }]))
		// unfolded: its projects; Crm unfolds from its file, Inline from the lambdaORM.yaml
		await waitFor(() => expect(row('Crm')).toBeTruthy())
		unfold(row('Crm'))
		fireEvent.click(await rowSoon('Customers'))
		expect(await rowSoon('byName')).toBeTruthy()
		expect(row('warm')).toBeTruthy()
		unfold(row('Inline'))
		expect(await rowSoon('all')).toBeTruthy()
	})

	test('a schema whose application has an error opens as the others; the element is marked, and the nodes above it; its form says where', async () => {
		class Broken extends FakeApi {
			async schemas () { return [{ path: 'northwind/v1', status: 'ready' as const }, { path: 'crm', status: 'error' as const, reason: 'Invalid application: Crm.fullName: the PostgreSQL of the dialects is empty' }] }
			async domain (schema: string): Promise<any> { if (schema === 'crm') throw new Error('not started'); return { entities: [], enums: [] } }
		}
		const admin = new FakeAdmin()
		admin.text = 'domain:\n  entities:\n    - { name: Persons, properties: [ { name: first, type: string } ] }\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent:\n  - name: People\n    type: folder\n    content:\n      - name: fullName\n        type: dialectFunction\n        signature: "fullName(p:Persons):string"\n        dialects: { base: p.first, PostgreSQL: "" }\n        tests: [ { name: one, execute: x, expected: y } ]\n  - { name: all, type: query, body: Persons }\n', version: 'v1' }
		render(<Workspace api={new Broken()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		// a row of crm (after its row: northwind/v1 has the same ones)
		const starting = (text: string) => {
			const rows = screen.queryAllByRole('treeitem')
			const at = rows.findIndex(r => r.querySelector('.lw-tree-label')?.textContent?.startsWith('crm (error)'))
			return rows.slice(text.startsWith('crm') ? 0 : Math.max(at, 0)).find(r => r.querySelector('.lw-tree-label')?.textContent?.startsWith(text))
		}
		const marked = (r: Element | undefined) => !!r?.querySelector('.lw-problem')
		await waitFor(() => expect(starting('crm (error)')).toBeTruthy())
		expect(marked(starting('crm (error)'))).toBe(true)
		unfold(starting('crm (error)')!)
		expect(screen.getByText('Invalid application: Crm.fullName: the PostgreSQL of the dialects is empty')).toBeTruthy()
		// the rest of it opens: its domain from its file, its application, its projects
		await waitFor(() => expect(starting('application')).toBeTruthy())
		expect(marked(starting('domain'))).toBe(false)
		unfold(starting('domain')!)
		unfold(await waitFor(() => { const r = starting('Entities'); expect(r).toBeTruthy(); return r! }))
		expect(await waitFor(() => { const r = starting('Persons'); expect(r).toBeTruthy(); return r })).toBeTruthy()
		unfold(starting('application')!)
		expect(marked(starting('application'))).toBe(true)
		const crm = await waitFor(() => { const r = starting('Crm'); expect(r).toBeTruthy(); return r! })
		expect(marked(crm)).toBe(true)
		unfold(crm)
		const people = await waitFor(() => { const r = starting('People'); expect(r).toBeTruthy(); return r! })
		expect(marked(people)).toBe(true)
		expect(marked(starting('all'))).toBe(false)
		fireEvent.click(people)
		const element = await waitFor(() => { const r = starting('fullName'); expect(r).toBeTruthy(); return r! })
		expect(marked(element)).toBe(true)
		// its form: the problem on top and on its dialect
		fireEvent.click(element)
		const form = await screen.findByRole('region', { name: 'Crm.fullName' })
		expect(within(form).getByRole('alert', { name: 'The schema did not start because of this element' })).toBeTruthy()
		fireEvent.click(within(form).getByRole('tab', { name: 'Definition' }))
		await waitFor(() => expect(form.querySelector('.lw-function-dialect.lw-invalid')?.textContent).toContain('PostgreSQL'))
	})

	test('+ of a project or a folder: a folder, a query, a listener, a task or a function by its kind; its name and description, then its form in a tab, created by its Create', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent:\n  - { name: Customers, type: folder, content: [] }\n', version: 'v1' }
		show(admin)
		await waitFor(() => expect(row('application')).toBeTruthy())
		unfold(row('application'))
		unfold(await rowSoon('Crm'))
		await rowSoon('Customers')
		fireEvent.click(within(row('Customers')).getByRole('button', { name: 'Add' }))
		expect(screen.getAllByRole('menuitem').map(i => i.textContent?.trim())).toEqual(['folder', 'query', 'script', 'dashboard', 'listener', 'task', 'expressionFunction', 'dialectFunction', 'transformationFunction'])
		fireEvent.click(screen.getByRole('menuitem', { name: 'query' }))
		// the dialog: only its name and its description
		const dialog = await screen.findByRole('dialog')
		expect(within(dialog).getAllByRole('textbox').map(t => t.getAttribute('aria-label'))).toEqual(['Name', 'Description'])
		fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'byName' } })
		fireEvent.change(within(dialog).getByLabelText('Description'), { target: { value: 'by its name' } })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
		// its form in a tab, in edit; nothing created yet
		await waitFor(() => expect(screen.getAllByRole('tab').some(t => t.textContent?.includes('Crm.byName'))).toBe(true))
		expect(admin.created).toEqual([])
		fireEvent.change(await screen.findByLabelText('Body', { selector: 'textarea' }), { target: { value: 'Customers.filter(p => p.name == name)' } })
		fireEvent.click(screen.getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(admin.created).toEqual([{ schema: 'northwind/v1', project: 'Crm', folders: ['Customers'], element: { name: 'byName', type: 'query', description: 'by its name', body: 'Customers.filter(p => p.name == name)' } }]))
		await screen.findByText('Saved: the gateway reloads the schema')
		expect(tool('Edit').disabled).toBe(false)
	})

	test('an element of the tree opens its form, read only; Edit and Save change it with the one read', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent:\n  - { name: warm, type: task, on: start, expression: console("a") }\n', version: 'v1' }
		show(admin)
		await waitFor(() => expect(row('application')).toBeTruthy())
		unfold(row('application'))
		unfold(await rowSoon('Crm'))
		fireEvent.click(await rowSoon('warm'))
		fireEvent.click(await screen.findByRole('tab', { name: 'Definition' }))
		const expression = await screen.findByLabelText('Expression', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(expression.value).toBe('console("a")')
		expect(expression.readOnly).toBe(true)
		await press('Edit')
		fireEvent.change(screen.getByLabelText('Expression', { selector: 'textarea' }), { target: { value: 'console("b")' } })
		await press('Save')
		await waitFor(() => expect(admin.created).toEqual([{ schema: 'northwind/v1', update: true, project: 'Crm', element: { name: 'warm', type: 'task', on: 'start', expression: 'console("b")' }, expected: { name: 'warm', type: 'task', on: 'start', expression: 'console("a")' } }]))
	})

	test('a listener: an expression left empty is not written, and it is transactional unless it says no', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent:\n  - { name: sync, type: listener, on: [insert], before: "a()", after: "b()" }\n', version: 'v1' }
		show(admin)
		await waitFor(() => expect(row('application')).toBeTruthy())
		unfold(row('application'))
		unfold(await rowSoon('Crm'))
		fireEvent.click(await rowSoon('sync'))
		fireEvent.click(await screen.findByRole('tab', { name: 'Definition' }))
		await press('Edit')
		const transactional = screen.getByRole('checkbox', { name: /transaction/i }) as HTMLInputElement
		expect(transactional.checked).toBe(true)
		fireEvent.click(transactional)
		fireEvent.change(screen.getByLabelText('Before', { selector: 'textarea' }), { target: { value: '' } })
		await press('Save')
		await waitFor(() => expect(admin.created.map((c: any) => c.element)).toEqual([{ name: 'sync', type: 'listener', on: ['insert'], after: 'b()', transactional: false }]))
	})
})

describe('new and removed schemas', () => {
	const openWizard = async () => {
		await waitFor(() => expect(within(addMenu()).getByRole('menuitem', { name: 'New schema' })).toBeTruthy())
		fireEvent.click(screen.getByRole('menuitem', { name: 'New schema' }))
		// in a tab, not in a dialog
		expect(await screen.findByRole('tab', { name: /New schema/ })).toBeTruthy()
		expect(screen.queryByRole('dialog')).toBeNull()
	}
	const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
	const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

	test('a new schema, step by step: its route, what it starts from, and at the end what it has; a refused route says why', async () => {
		const admin = new FakeAdmin()
		show(admin)
		await openWizard()
		const next = () => screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement
		expect(next().disabled).toBe(true)
		// the route of another one
		fill('route', 'northwind/v1')
		expect(screen.getByText('There is already a schema with this route')).toBeTruthy()
		expect(next().disabled).toBe(true)
		fill('route', 'admin')
		click('Next')
		click('Empty')
		click('Create and continue')
		await screen.findByText('segment "admin" is reserved')
		// nothing was created: its route can be another
		click('Back')
		fill('route', 'sales/v1')
		fill('Name', 'Sales')
		fill('Description', 'Orders and invoices')
		click('Next')
		click('A copy of another schema')
		fill('start from', 'northwind/v1')
		click('Create and continue')
		const summary = await screen.findByRole('table', { name: 'Summary' })
		expect(admin.calls).toContain('create sales/v1 northwind/v1 name=Sales description=Orders and invoices')
		expect(within(summary).getByText('/sales/v1')).toBeTruthy()
		expect(within(summary).getByText('Sales')).toBeTruthy()
		// it is there: no way back to its route
		expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
		expect(screen.getByRole('button', { name: 'Open the schema' })).toBeTruthy()
	})

	test('a new schema from a database: created, then the steps of its source; left for later, the summary offers it', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain:\n  entities: []\ninfrastructure:\n  sources: []\n'
		Object.assign(admin, { wizardStructure: async () => ({}) })
		show(admin)
		await openWizard()
		fill('route', 'sales')
		click('Next')
		click('A database or a known product')
		click('Create and continue')
		// its steps go on in the same line
		await screen.findByRole('button', { name: 'Unknown' })
		expect(admin.calls).toContain('create sales')
		expect(screen.getAllByRole('listitem').filter(x => /Schema|Origin/.test(x.textContent ?? '')).length).toBeGreaterThanOrEqual(2)
		click('Later')
		await screen.findByText(/It has no source yet/)
		click('Add a source')
		expect(await screen.findByRole('button', { name: 'Unknown' })).toBeTruthy()
	})

	test('with a schema at the root, a new one can’t be created: the wizard says why', async () => {
		class RootApi extends FakeApi { async schemas () { return [{ path: '', status: 'ready' }] as any } }
		render(<Workspace api={new RootApi()} admin={new FakeAdmin()} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await openWizard()
		fill('route', 'sales')
		expect(screen.getByText(/move it to a folder of the workspace/)).toBeTruthy()
		expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)
	})

	test('the wizard of a source: applied in its tab, the tree shows the new source and its mapping at once', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain:\n  entities: []\ninfrastructure:\n  mappings: []\n  sources: []\n  stages: []\n'
		const written = 'domain:\n  entities: [ { name: Rnas } ]\ninfrastructure:\n  mappings: [ { name: rfam-map } ]\n  sources: [ { name: rfam, dialect: PostgreSQL, mapping: rfam-map } ]\n  stages: []\n'
		Object.assign(admin, {
			wizardStructure: async () => ({ source: 'rfam', dialect: 'PostgreSQL', mapping: 'rfam-map', stage: 'default', readAt: '', entities: [{ name: 'Rnas', mapping: 'rna', properties: [{ name: 'id', mapping: 'id' }] }] }),
			wizardPreview: async () => ({ text: written, version: (await admin.readSchema('northwind/v1')).version, stage: 'default', source: 'rfam', mapping: 'rfam-map', entities: [{ name: 'Rnas', new: true, properties: 1 }], warnings: [], diff: { added: 1, removed: 0, hunks: [] } })
		})
		show(admin)
		for (const name of ['infrastructure', 'out']) unfold(await rowSoon(name))
		fireEvent.click(within(await rowSoon('sources')).getByRole('button', { name: /^New in / }))
		// in a tab, not in a dialog
		expect(await screen.findByRole('tab', { name: /New source/ })).toBeTruthy()
		expect(screen.queryByRole('dialog')).toBeNull()
		// this gateway doesn't know the known schemas
		expect((await screen.findByRole('button', { name: 'Known' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(screen.getByRole('button', { name: 'Unknown' }))
		await waitFor(() => expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		fireEvent.click(await screen.findByRole('button', { name: 'PostgreSQL' }))
		fireEvent.change(await screen.findByLabelText('source name'), { target: { value: 'rfam' } })
		fireEvent.change(screen.getByLabelText('host'), { target: { value: 'db' } })
		const next = screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement
		await waitFor(() => expect(next.disabled).toBe(false))
		fireEvent.click(next)
		fireEvent.click(await screen.findByLabelText('rna'))
		fireEvent.click(screen.getByRole('button', { name: 'Next' }))
		fireEvent.click(await screen.findByRole('button', { name: 'Next' }))
		fireEvent.click(await screen.findByRole('button', { name: 'Apply' }))
		// the gateway doesn't say here that the schema was reloaded: its file is read again anyway, both unfolded
		// the wizard of a source is in its tab Actions, not in its row
		expect(within(await rowSoon('rfam')).queryByRole('button', { name: /Entities from a database/ })).toBeNull()
		await rowSoon('rfam-map')
		expect(screen.queryByRole('tab', { name: /New source/ })).toBeNull()
		// written without a connection: the tree says so
		expect(within(await rowSoon('rfam')).getByRole('img', { name: 'Disconnected' })).toBeTruthy()
	})

	test('a source removed: the tree shows it at once, without its mapping', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain:\n  entities: []\ninfrastructure:\n  mappings: [ { name: rfam-map } ]\n  sources: [ { name: rfam, dialect: PostgreSQL, mapping: rfam-map } ]\n  stages: []\n'
		Object.assign(admin, {
			sourceRelated: async () => ({ source: 'rfam', version: 'v1', stages: [], entities: [], relations: [], mapping: 'rfam-map', mappingUsedBy: [], views: [], projects: [], sharedProjects: [] }),
			removeSource: async () => { admin.text = 'domain:\n  entities: []\ninfrastructure:\n  mappings: []\n  sources: []\n  stages: []\n'; return { version: 'v2' } }
		})
		show(admin)
		for (const name of ['infrastructure', 'out']) unfold(await rowSoon(name))
		for (const name of ['mappings', 'sources']) unfold(await rowSoon(name))
		await rowSoon('rfam-map')
		fireEvent.click(await rowSoon('rfam'))
		await waitFor(() => expect(screen.getAllByRole('button', { name: /^(Remove|Delete)$/ }).length).toBeGreaterThan(0))
		fireEvent.click(screen.getAllByRole('button', { name: /^(Remove|Delete)$/ })[0])
		const dialog = await screen.findByRole('dialog')
		fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
		// the gateway of this test doesn't say that the schema was reloaded
		await waitFor(() => { expect(findRow('rfam')).toBeUndefined(); expect(findRow('rfam-map')).toBeUndefined() })
	})

	test('removed only once its route is typed again', async () => {
		const admin = new FakeAdmin()
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		// its Remove is in its view, next to Edit
		fireEvent.doubleClick(row('northwind/v1'))
		await press('Delete')
		const dialog = screen.getByRole('dialog')
		const remove = within(dialog).getByRole('button', { name: 'Remove' }) as HTMLButtonElement
		expect(remove.disabled).toBe(true)
		fireEvent.change(within(dialog).getByLabelText('confirm route'), { target: { value: 'northwind/v1' } })
		expect(remove.disabled).toBe(false)
		fireEvent.click(remove)
		await screen.findByText('Schema northwind/v1 removed (its workspace is in .trash)')
		expect(admin.calls).toContain('remove northwind/v1')
	})
})

describe('the REST adapter of the administration', () => {
	test('the route in one segment, the version as If-Match, the details of an error', async () => {
		const seen: { url: string, init: any }[] = []
		const fetcher = (async (url: string, init: any) => {
			seen.push({ url, init })
			if (init.method === 'PUT') return new Response(JSON.stringify({ error: 'PreconditionFailedError', message: 'changed', details: { version: 'b', text: 'x' } }), { status: 412 })
			if (url.endsWith('/admin')) return new Response('{"error":"NotFoundError","message":"no"}', { status: 404 })
			return new Response(JSON.stringify({ text: 't', version: 'a' }), { status: 200 })
		}) as unknown as typeof fetch
		const api = new RestAdminApi('http://g/', () => ({ 'X-Api-Key': 'k' }), fetcher)
		expect(await api.capabilities()).toBeUndefined()
		await api.readSchema('iot/v1')
		expect(seen[1].url).toBe('http://g/admin/workspaces/iot%2Fv1/schema')
		await expect(api.writeSchema('', 'x', 'a')).rejects.toMatchObject({ status: 412, details: { version: 'b' } })
		expect(seen[2]).toMatchObject({ url: 'http://g/admin/workspaces/~/schema', init: { method: 'PUT', headers: { 'If-Match': '"a"', 'X-Api-Key': 'k' } } })
	})
})

describe('what is saved, in the workspaces of the gateway', () => {
	class SharedAdmin extends FakeAdmin {
		public items: any[] = [{ id: 'f1', kind: 'folder', schema: 'northwind/v1', name: 'shared reports', createdAt: 'a', updatedAt: 'a', version: 'x1' }]
		public puts: any[][] = []
		public reject = false
		async workbench (version?: string) {
			const all = `${this.items.length}:${this.items.map(i => i.version).join(',')}`
			return version === all ? undefined : { version: all, items: this.items }
		}

		async putItems (items: any[]) {
			this.puts.push(items)
			if (this.reject) throw status(412, '"x" changed since they were read', { ids: [items[0].id] })
			for (const item of items) this.items = [...this.items.filter(i => i.id !== item.id), { ...item, version: `v-${item.id}` }]
			return { items: items.map(i => ({ id: i.id, version: `v-${i.id}` })) }
		}

		async removeItems (ids: string[]) { this.items = this.items.filter(i => !ids.includes(i.id)); return { removed: ids } }
	}

	test('a project and a folder inside it are told apart by their icon', async () => {
		const admin = new SharedAdmin()
		admin.items = [...admin.items, { id: 'f2', kind: 'folder', schema: 'northwind/v1', parentId: 'f1', name: 'monthly', createdAt: 'a', updatedAt: 'a', version: 'x2' }]
		// without a store of its own: what is saved is in the gateway
		render(<Workspace api={new FakeApi()} admin={admin} history={false} locale="en" refreshMs={0} />)
		unfold(await rowSoon('workbench'))
		const project = await rowSoon('shared reports')
		unfold(project)
		const folder = await rowSoon('monthly')
		expect(project.querySelector('.lw-tree-icon svg.lucide-briefcase-business')).toBeTruthy()
		expect(folder.querySelector('.lw-tree-icon svg.lucide-folder')).toBeTruthy()
	})

	test('with workbenchWrite: the items of the gateway, and each change sent with the version it read', async () => {
		const { GatewayWorkspaceStore } = await import('../src/infrastructure/gatewayWorkspaceStore')
		const admin = new SharedAdmin()
		const store = new GatewayWorkspaceStore(admin)
		const items = await store.all()
		expect(items).toEqual([expect.objectContaining({ id: 'f1', name: 'shared reports' })])
		expect((items[0] as any).version).toBeUndefined()
		expect(await store.changed()).toBe(false)
		await store.put([{ ...items[0], name: 'renamed' } as any])
		expect(admin.puts[0][0]).toMatchObject({ id: 'f1', name: 'renamed', version: 'x1' })
		admin.items = [...admin.items, { id: 'other', kind: 'folder', schema: 'northwind/v1', name: 'by someone else', version: 'o1' }]
		expect(await store.changed()).toBe(true)
		admin.reject = true
		await expect(store.put([{ ...items[0], name: 'again' } as any])).rejects.toMatchObject({ status: 412, message: expect.stringMatching(/someone else changed it/) })
		await expect(store.clear()).rejects.toThrow(/shared/)
	})

	test('the explorer shows what is saved in the workspace and saves there', async () => {
		const admin = new SharedAdmin()
		render(<Workspace api={new FakeApi()} admin={admin} history={false} locale="en" refreshMs={0} />)
		// what is saved lives in the projects of the schema: a project is a folder at its top
		await waitFor(() => expect(row('workbench')).toBeTruthy())
		fireEvent.click(row('workbench'))
		await waitFor(() => expect(row('shared reports')).toBeTruthy())
		fireEvent.click(within(row('workbench')).getByRole('button', { name: 'Add' }))
		fireEvent.click(screen.getByRole('menuitem', { name: /New project/ }))
		// its dialog says what it creates: a project, not a folder
		expect(screen.getByRole('dialog', { name: 'New project' })).toBeTruthy()
		fireEvent.change(screen.getByLabelText('name'), { target: { value: 'mine' } })
		fireEvent.click(screen.getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(admin.puts.some(p => p[0].name === 'mine' && p[0].version === undefined)).toBe(true))
		await waitFor(() => expect(row('mine')).toBeTruthy())
	})

	test('without workbenchWrite what is saved stays in this browser', async () => {
		const admin = new SharedAdmin({ ...ALL, workbenchWrite: false })
		render(<Workspace api={new FakeApi()} admin={admin} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		expect(screen.queryByText('shared reports')).toBeNull()
	})
})

/** the tabs of the workspace (not those inside one) */
const openTabs = () => within(screen.getByRole('tablist', { name: 'tabs' })).getAllByRole('tab')

/** the tab Actions of what is open: its list */
const showActions = async () => {
	fireEvent.click(await screen.findByRole('tab', { name: 'Actions' }))
	return screen.findByRole('list', { name: 'Actions' })
}

const STAGES_SCHEMA = 'domain:\n  entities: []\ninfrastructure:\n  stages:\n    - name: default\n      sources: [{ name: main }]\n    - name: test\n      sources: [{ name: main }]\n'

describe('the commands of a workspace', () => {
	/** the tab of a stage, opened from the tree: its commands over its form */
	const openStage = async (admin: FakeAdmin, stage = 'default') => {
		admin.text = STAGES_SCHEMA
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		unfold(await rowSoon('infrastructure'))
		fireEvent.click(await rowSoon('stages'))
		fireEvent.click(await rowSoon(stage))
		return showActions()
	}
	/** the tab of the schema */
	const openCommands = async (admin: FakeAdmin) => {
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.doubleClick(row('northwind/v1'))
		return showActions()
	}
	const names = (list: HTMLElement) => within(list).getAllByRole('button').map(b => b.textContent?.trim())

	test('the actions in a tab of their own, each at its level with its explanation: the schema, what is of all of it; a stage, what works on its data and its databases', async () => {
		const ofSchema = await openCommands(new FakeAdmin())
		expect(names(ofSchema).filter(n => n !== 'build…')).toEqual(['test', 'version'])
		cleanup()
		const ofStage = await openStage(new FakeAdmin())
		expect(names(ofStage).filter(n => n !== 'export → data/')).toEqual(['fetch', 'push…', 'pull…', 'drop…', 'export', 'import…', 'seed…', 'migrations'])
		expect(within(ofStage).getByText('Apply the model to the databases')).toBeTruthy()
		// its form is in the other tab, kept
		const form = document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms')!
		expect(form.closest('[hidden]')).toBeTruthy()
		fireEvent.click(screen.getByRole('tab', { name: 'Information' }))
		expect(form.closest('[hidden]')).toBeNull()
		// the buttons of the form are in the header, next to the tabs; from Actions, Edit brings the form
		const header = document.querySelector('[role=tabpanel]:not([hidden]) .lw-header') as HTMLElement
		expect(within(header).queryAllByRole('button')).toHaveLength(0)
		for (const name of ['Edit', 'Rename', 'Delete']) expect(tool(name).disabled).toBe(false)
		await showActions()
		await press('Edit')
		expect(form.closest('[hidden]')).toBeNull()
		expect(tool('Edit').disabled).toBe(true)
		expect(screen.queryByRole('list', { name: 'Actions' })).toBeNull()
	})

	test('a source: Information (dialect, mapping, description) and Connection, each edited and saved on its own, the buttons next to the tabs', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain:\n  entities: []\ninfrastructure:\n  mappings: [{ name: shop }]\n  sources:\n    - { name: main, dialect: PostgreSQL, mapping: shop, connection: "${SHOP_CNX}" }\n  stages:\n    - { name: default, sources: [{ name: main }] }\n'
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		unfold(await rowSoon('infrastructure'))
		fireEvent.click(await rowSoon('sources'))
		fireEvent.click(await rowSoon('main'))
		const tabs = await screen.findByRole('tablist', { name: 'main' })
		await waitFor(() => expect(within(tabs).getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'Connection', expect.stringMatching(/^List/), 'Diagram', 'Actions']))
		const header = tabs.closest('.lw-header') as HTMLElement
		const go = (name: string) => fireEvent.click(within(tabs).getByRole('tab', { name }))
		await waitFor(() => expect(tool('Edit').disabled).toBe(false))
		// Edit in Information: only what is there
		await press('Edit')
		fireEvent.change(screen.getByLabelText('dialect'), { target: { value: 'MySQL' } })
		fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The shop' } })
		// Connection has no dialect, and is not being edited: its own Edit
		go('Connection')
		expect(screen.queryByLabelText('dialect')).toBeNull()
		// the tab says what it is: no frame with its title
		expect(screen.getByRole('group', { name: 'connection' }).querySelector('legend')).toBeNull()
		expect(tool('Save').disabled).toBe(true)
		await press('Edit')
		expect(tool('Save').disabled).toBe(true)
		await press('Cancel')
		expect(tool('Edit').disabled).toBe(false)
		// what was half written in Information is still there, and is saved without the connection
		go('Information')
		expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('The shop')
		await press('Save')
		await waitFor(() => expect(admin.patches[0]).toMatchObject({ op: 'set', at: ['infrastructure', 'sources', 'main'], value: { name: 'main', dialect: 'MySQL', mapping: 'shop', connection: '${SHOP_CNX}', description: 'The shop' } }))
	})

	test('the role of λORM and the stage it works with: next to the schema in the tree, chosen in its tab among its own (by name); the tree of the schema read again', async () => {
		class ScopedAdmin extends FakeAdmin {
			public chosen: { view?: string, stage?: string } = {}
			async scope () {
				const view = this.chosen.view ?? 'crm.auditor'
				return { view, views: ['crm.company', 'crm.auditor', 'default.owner'], stage: this.chosen.stage ?? (view === 'crm.company' ? 'test' : 'default'), stages: view === 'crm.company' ? ['test', 'default'] : ['default'] }
			}

			async choose (_schema: string, choice: { view?: string, stage?: string }) { this.calls.push(`choose ${choice.view} ${choice.stage ?? ''}`); this.chosen = choice }
		}
		const admin = new ScopedAdmin()
		class CountingApi extends FakeApi { public reads = 0; async domain () { this.reads++; return { entities: [{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }], relations: [] }], enums: [] } as any } }
		const api = new CountingApi()
		render(<Workspace api={api} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		// the tree: its name, its role of λORM and its stage
		await waitFor(() => expect(findRow('northwind/v1 crm.auditor · default')).toBeTruthy())
		fireEvent.doubleClick(findRow('northwind/v1 crm.auditor · default')!)
		const view = await screen.findByLabelText('view') as HTMLSelectElement
		await waitFor(() => expect(view.value).toBe('crm'))
		const role = () => screen.getByLabelText('role') as HTMLSelectElement
		expect([...view.options].map(o => o.value)).toEqual(['crm', 'default'])
		expect([role().value, ...[...role().options].map(o => o.value)]).toEqual(['auditor', 'auditor', 'company'])
		// in its information, in this order; none next to its tabs
		expect([...document.querySelectorAll('[role=tabpanel]:not([hidden]) .lw-information select')].map(s => s.getAttribute('aria-label'))).toEqual(['view', 'role', 'stage'])
		expect(document.querySelector('[role=tabpanel]:not([hidden]) .lw-header select')).toBeNull()
		// its domain read, as the role sees it
		unfold(await rowSoon('domain'))
		await waitFor(() => expect(api.reads).toBe(1))
		fireEvent.change(role(), { target: { value: 'company' } })
		await waitFor(() => expect(admin.calls).toContain('choose crm.company '))
		// another role: the tree of the schema reads its domain again
		await waitFor(() => expect(api.reads).toBe(2))
		// its stages are those of the role chosen; the tree follows
		await waitFor(() => expect((screen.getByLabelText('stage') as HTMLSelectElement).value).toBe('test'))
		await waitFor(() => expect(findRow('northwind/v1 crm.company · test')).toBeTruthy())
		fireEvent.change(screen.getByLabelText('stage'), { target: { value: 'default' } })
		await waitFor(() => expect(admin.calls).toContain('choose crm.company default'))
		await waitFor(() => expect(findRow('northwind/v1 crm.company · default')).toBeTruthy())
		// another view: its roles, the first one (it has no company)
		fireEvent.change(view, { target: { value: 'default' } })
		await waitFor(() => expect(admin.calls).toContain('choose default.owner '))
		await waitFor(() => expect([...role().options].map(o => o.value)).toEqual(['owner']))
		// the tests run on that stage
		await showActions()
		fireEvent.click(screen.getByRole('button', { name: 'test' }))
		await waitFor(() => expect(admin.calls).toContain('run test default'))
	})

	test('the role and the stage chosen elsewhere (the options of a query): its combos follow', async () => {
		class ScopedAdmin extends FakeAdmin {
			public chosen: { view?: string, stage?: string } = {}
			async scope () { return { view: this.chosen.view ?? 'crm.auditor', views: ['crm.company', 'crm.auditor'], stage: this.chosen.stage ?? 'default', stages: ['default', 'test'] } }
			async choose (_schema: string, choice: { view?: string, stage?: string }) { this.chosen = choice }
		}
		const admin = new ScopedAdmin()
		const { rerender } = render(<CommandsPanel admin={admin} schema="northwind/v1" locale="en" scopeRevision={0} />)
		await waitFor(() => expect((screen.getByLabelText('role') as HTMLSelectElement).value).toBe('auditor'))
		expect((screen.getByLabelText('stage') as HTMLSelectElement).value).toBe('default')
		await admin.choose('northwind/v1', { view: 'crm.company', stage: 'test' })
		rerender(<CommandsPanel admin={admin} schema="northwind/v1" locale="en" scopeRevision={1} />)
		await waitFor(() => expect((screen.getByLabelText('role') as HTMLSelectElement).value).toBe('company'))
		expect((screen.getByLabelText('stage') as HTMLSelectElement).value).toBe('test')
	})

	test('a stage chosen in the options of a query: the schema works with it (its session), the tree says it', async () => {
		class ScopedAdmin extends FakeAdmin {
			public chosen: { view?: string, stage?: string } = {}
			async scope () { return { view: this.chosen.view ?? 'crm.auditor', views: ['crm.company', 'crm.auditor'], stage: this.chosen.stage ?? 'default', stages: ['default', 'test'] } }
			async choose (_schema: string, choice: { view?: string, stage?: string }) { this.calls.push(`choose ${choice.view ?? ''} ${choice.stage ?? ''}`); this.chosen = choice }
		}
		const admin = new ScopedAdmin()
		class ScopedApi extends FakeApi {
			async whoami (schema: string) { return { name: 'ana', permissions: ['read'], schema, scripts: false, view: admin.chosen.view ?? 'crm.auditor', stage: admin.chosen.stage ?? 'default', views: ['crm.company', 'crm.auditor'], stages: ['default', 'test'], roles: [] } }
		}
		render(<Workspace api={new ScopedApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(findRow('northwind/v1 crm.auditor · default')).toBeTruthy())
		fireEvent.click(await rowSoon('workbench'))
		fireEvent.click(within(row('workbench')).getByRole('button', { name: 'Add' }))
		fireEvent.click(screen.getByRole('menuitem', { name: /New query/ }))
		fireEvent.click(await screen.findByRole('button', { name: /^options/i }))
		const stage = () => screen.getByLabelText('options · stage') as HTMLSelectElement
		await waitFor(() => expect(stage().options?.[0]?.text).toBe('default (default)'))
		fireEvent.change(stage(), { target: { value: 'test' } })
		await waitFor(() => expect(admin.calls).toContain('choose crm.auditor test'))
		await waitFor(() => expect(findRow('northwind/v1 crm.auditor · test')).toBeTruthy())
	})

	test('fetch runs at once; the result says the databases are in step', async () => {
		const admin = new FakeAdmin()
		await openStage(admin)
		fireEvent.click(await screen.findByRole('button', { name: 'fetch' }))
		await screen.findByText('No differences: the databases are in step with the model')
		expect(admin.calls).toContain('run fetch default')
		expect(screen.getAllByText('done').length).toBeGreaterThan(0)
	})

	test('push shows its sentences first and runs that preview, on its stage', async () => {
		const admin = new FakeAdmin()
		await openStage(admin, 'test')
		fireEvent.click(screen.getByRole('button', { name: 'push…' }))
		await screen.findByText(/CREATE TABLE Categories/)
		expect(screen.getByText('What push will run on stage test')).toBeTruthy()
		fireEvent.click(screen.getByLabelText(/tryAllCan/))
		// on test it can lose data: it runs only once that is allowed
		expect(screen.getByText('These changes can lose data:')).toBeTruthy()
		expect(screen.getByText('Categories.name: length 80 to 40')).toBeTruthy()
		const run = screen.getByRole('button', { name: 'Run push' }) as HTMLButtonElement
		expect(run.disabled).toBe(true)
		fireEvent.click(screen.getByLabelText('apply also the changes that can lose data'))
		fireEvent.click(run)
		await waitFor(() => expect(admin.calls).toContain('run push test p-push force allowDestructive'))
	})

	test('migrations lists the history; migrate goes back to a version from it, after its preview', async () => {
		const admin = new FakeAdmin()
		await openStage(admin)
		fireEvent.click(await screen.findByRole('button', { name: 'migrations' }))
		const table = await screen.findByRole('table', { name: 'migrations' })
		expect(table.textContent).toContain('261125120000')
		// only the older one can be gone back to
		const back = screen.getAllByRole('button', { name: 'go back here' })
		expect(back).toHaveLength(1)
		fireEvent.click(back[0])
		await screen.findByText(/DROP COLUMN code/)
		expect(admin.calls).toContain('preview migrate default')
		expect(screen.getByText('main · 261125120000')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Run migrate' }))
		await waitFor(() => expect(admin.calls).toContain('run migrate default p-migrate'))
	})

	test('test runs the tests of the functions of the projects: each function on each dialect, with its error', async () => {
		const admin = new FakeAdmin()
		await openCommands(admin)
		fireEvent.click(await screen.findByRole('button', { name: 'test' }))
		const table = await screen.findByRole('table', { name: 'tests' })
		expect([...table.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent))).toEqual([
			['Crm.fullName', '3xpr', 'passed'],
			['Crm.fullName', 'Oracle', 'failed: simpleName: ORA-00909']
		])
		expect(admin.calls).toContain('run test default')
	})

	test('test also checks every query of the projects, what fails first; an older gateway answers only the functions', async () => {
		const admin = new FakeAdmin()
		await openCommands(admin)
		fireEvent.click(await screen.findByRole('button', { name: 'test' }))
		const table = await screen.findByRole('table', { name: 'queries' })
		expect([...table.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent))).toEqual([
			['crm.old', 'Crm', 'failed: the entity Old not found'],
			['crm.all', 'Crm', 'passed']
		])
		expect(screen.getByText('1 of 2 queries valid')).toBeTruthy()
		cleanup()
		const older = new FakeAdmin()
		older.checksQueries = false
		await openCommands(older)
		fireEvent.click(await screen.findByRole('button', { name: 'test' }))
		expect(await screen.findByRole('table', { name: 'tests' })).toBeTruthy()
		expect(screen.queryByRole('table', { name: 'queries' })).toBeNull()
	})

	test('seed shows its files and runs that', async () => {
		const admin = new FakeAdmin()
		await openStage(admin)
		fireEvent.click(await screen.findByRole('button', { name: 'seed…' }))
		expect(await screen.findByText('data/categories.json')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Run seed' }))
		await waitFor(() => expect(admin.calls).toContain('run seed default p-seed'))
	})

	test('drop runs only once its stage is typed again', async () => {
		const admin = new FakeAdmin()
		await openStage(admin)
		fireEvent.click(await screen.findByRole('button', { name: 'drop…' }))
		await screen.findByText(/DROP TABLE Categories/)
		const run = screen.getByRole('button', { name: 'Run drop' }) as HTMLButtonElement
		expect(run.disabled).toBe(true)
		fireEvent.change(screen.getByLabelText('confirm stage'), { target: { value: 'default' } })
		expect(run.disabled).toBe(false)
		fireEvent.click(run)
		await waitFor(() => expect(admin.calls).toContain('run drop default p-drop'))
	})
})

describe('commands that change the schema', () => {
	test('pull shows what changes in the lambdaORM.yaml and runs that', async () => {
		const admin = new FakeAdmin()
		render(<CommandsPanel admin={admin} schema="northwind/v1" stageName="default" locale="en" />)
		await waitFor(() => expect((screen.getByRole('button', { name: 'pull…' }) as HTMLButtonElement).disabled).toBe(false))
		fireEvent.click(screen.getByRole('button', { name: 'pull…' }))
		await screen.findByText('What pull will change in lambdaORM.yaml (stage default)')
		expect(screen.getByText('+2 −0 lines; the rest of the file (and its comments) stays as it is')).toBeTruthy()
		const added = [...document.querySelectorAll('.lw-diff span')].find(s => s.textContent === '+  - name: Suppliers')!
		expect(added.className).toBe('lw-diff-add')
		expect(screen.queryByLabelText(/tryAllCan/)).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'Run pull' }))
		await waitFor(() => expect(admin.calls).toContain('run pull default p-pull'))
	})

	test('an action its role does not let: said, and its button off', async () => {
		class ReadsOnly extends FakeAdmin { async commands () { const all = await super.commands(); return { ...all, can: { ...all.can, push: false } } } }
		render(<CommandsPanel admin={new ReadsOnly()} schema="northwind/v1" stageName="default" locale="en" />)
		await screen.findByText('Your role doesn\'t allow it')
		expect((screen.getByRole('button', { name: 'push…' }) as HTMLButtonElement).disabled).toBe(true)
		expect((screen.getByRole('button', { name: 'fetch' }) as HTMLButtonElement).disabled).toBe(false)
	})
})

describe('the schema as forms', () => {
	const FORMS_SCHEMA = 'domain:\n  entities:\n    - name: Products\n      primaryKey: [id]\n      properties:\n        - { name: id, type: integer }\n  enums:\n    - name: States\n      description: Of a product\n      values: [{ name: on, value: 1, description: For sale }]\ninfrastructure:\n  sources:\n    - { name: main, dialect: PostgreSQL }\n  stages:\n    - name: default\n      sources: [{ name: main }]\n'
	class FormsApi extends FakeApi {
		async domain () { return { entities: [{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }], relations: [] }], enums: [{ name: 'States', values: [] }] } as any }
	}
	const openForms = async (admin: FakeAdmin) => {
		admin.text = FORMS_SCHEMA
		render(<Workspace api={new FormsApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('domain')).toBeTruthy())
	}
	/** an entity of the tree, opened, and the Edit of its view: its form opens in edit (Cancel, Save) */
	const editEntity = async (name: string) => {
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		fireEvent.click(await rowSoon(name))
		const view = await waitFor(() => { const v = document.querySelector('[role=tabpanel]:not([hidden]) .lw-entity-view'); expect(v).toBeTruthy(); return v as HTMLElement })
		await press('Edit')
		await waitFor(() => expect(tool('Edit').disabled).toBe(true))
	}

	test('a click on an entity opens it as before (properties, relations, keys, data, diagram); its Edit opens its form', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		fireEvent.click(await rowSoon('Products'))
		const tabs = await screen.findByRole('tablist', { name: 'Products' })
		expect(within(tabs).getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'Properties (1)', 'Relations (0)', 'Keys and indexes', 'Constraints (0)', 'Data', 'Diagram'])
		fireEvent.click(within(tabs).getByRole('tab', { name: 'Properties (1)' }))
		// the search box of the bar: of the rows of the section shown
		const search = () => within(screen.getByRole('toolbar', { name: 'Actions of the tab' })).getAllByRole('searchbox')[0] as HTMLInputElement
		const listed = () => document.querySelectorAll('[role=tabpanel]:not([hidden]) .lw-entity-view .lw-form-table tbody tr').length
		expect(listed()).toBe(1)
		fireEvent.change(search(), { target: { value: 'nothing like this' } })
		expect(listed()).toBe(0)
		fireEvent.change(search(), { target: { value: 'ID' } })
		expect(listed()).toBe(1)
		// another section: nothing to look for there
		fireEvent.click(within(tabs).getByRole('tab', { name: 'Keys and indexes' }))
		expect(search().disabled).toBe(true)
		await press('Edit')
		// its form, in a tab of its own, already in edit: Cancel and Save
		const form = await waitFor(() => { const found = document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms'); expect(found).toBeTruthy(); return found as HTMLElement })
		expect(tool('Cancel').disabled).toBe(false)
		// nothing changed yet
		expect(tool('Save').disabled).toBe(true)
		expect(tool('Edit').disabled).toBe(true)
		// its parts in tabs
		expect(within(form).getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'Properties (1)', 'Relations (0)', 'Keys and indexes', 'Constraints (0)'])
		expect(screen.getAllByRole('tab').filter(t => t.textContent?.trim() === 'Products')).toHaveLength(2)
	})

	test('a property with expressions: ƒ Expression in its row, and under the table its expressions in colors', async () => {
		class ExpressionsApi extends FakeApi {
			async domain () { return { entities: [{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'code', readValue: 'decrypt(code,"k")', writeValue: 'encrypt(code,"k")' }], relations: [] }], enums: [] } as any }
		}
		const admin = new FakeAdmin()
		admin.text = FORMS_SCHEMA
		render(<Workspace api={new ExpressionsApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('domain')).toBeTruthy())
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		fireEvent.click(await rowSoon('Products'))
		fireEvent.click(await screen.findByRole('tab', { name: /^Properties/ }))
		const toggles = await screen.findAllByRole('button', { name: 'ƒ Expression' })
		expect(toggles).toHaveLength(1)
		expect(toggles[0].getAttribute('title')).toBe('readValue, writeValue')
		fireEvent.click(toggles[0])
		const detail = screen.getByRole('region', { name: 'Expressions of code' })
		// each one: its name and what it does, and under it the expression
		const labels = [...detail.querySelectorAll('.lw-expression-label')].map(d => d.textContent)
		expect(labels.map(l => l?.split(':')[0])).toEqual(['readValue', 'writeValue'])
		expect(labels[0]).toMatch(/^readValue: Transforms each value after reading it/)
		expect(detail.querySelector('.lw-expression-item .lw-expression-view')).toBeTruthy()
		expect(detail.querySelector('.lw-expression-item .lw-tok-variable')?.textContent).toBe('code')
		fireEvent.click(toggles[0])
		expect(screen.queryByRole('region', { name: 'Expressions of code' })).toBeNull()
	})

	test('the validations: their own tab, and under a property those whose condition uses it', async () => {
		class ValidationsApi extends FakeApi {
			async domain () {
				return { entities: [{ name: 'Products', primaryKey: ['id'], relations: [],
					properties: [{ name: 'id', type: 'integer' }, { name: 'price', type: 'decimal' }, { name: 'cost', type: 'decimal' }],
					constraints: [{ message: 'price is not negative', condition: 'isNull(price) || price >= 0' }, { message: 'cost is not over price', condition: 'cost <= price' }] }], enums: [] } as any
			}
		}
		const admin = new FakeAdmin()
		admin.text = FORMS_SCHEMA
		render(<Workspace api={new ValidationsApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('domain')).toBeTruthy())
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		fireEvent.click(await rowSoon('Products'))
		// a property with validations has its button, though it has no expressions; id has none
		fireEvent.click(await screen.findByRole('tab', { name: /^Properties/ }))
		const toggles = await screen.findAllByRole('button', { name: 'ƒ Expression' })
		// by name at first: cost, then price; as declared, price first, and # is its place as declared
		expect(toggles.map(b => b.getAttribute('title'))).toEqual(['Constraints (1)', 'Constraints (2)'])
		const names = () => [...document.querySelectorAll('.lw-form-table tbody tr')].map(r => [...r.querySelectorAll('td')].slice(0, 2).map(td => td.textContent).join(' '))
		expect(names()).toEqual(['3 cost', '1 id', '2 price'])
		fireEvent.change(screen.getByRole('combobox', { name: 'Order of the fields' }), { target: { value: 'declared' } })
		expect(names()).toEqual(['1 id', '2 price', '3 cost'])
		fireEvent.click(screen.getAllByRole('button', { name: 'ƒ Expression' })[1])
		const detail = screen.getByRole('region', { name: 'Expressions of cost' })
		expect([...detail.querySelectorAll('.lw-validations .lw-constraint-message')].map(d => d.textContent)).toEqual(['cost is not over price'])
		// the tab: each validation, its condition in colors and the properties it uses
		fireEvent.click(screen.getByRole('tab', { name: 'Constraints (2)' }))
		const table = screen.getByRole('table', { name: 'Constraints' })
		const rows = within(table).getAllByRole('row').slice(1)
		expect(rows.map(r => r.querySelectorAll('td')[1].textContent)).toEqual(['price is not negative', 'cost is not over price'])
		expect([...rows[1].querySelectorAll('.lw-uses')].map(c => c.textContent)).toEqual(['cost', 'price'])
		expect(rows[1].querySelector('.lw-tok-variable')?.textContent).toBe('cost')
	})

	test('a validation of the form: its message in the row, its condition in an editor under the table', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		await editEntity('Products')
		fireEvent.click(await screen.findByRole('tab', { name: 'Constraints (0)' }))
		const constraints = await screen.findByRole('table', { name: 'constraints' })
		fireEvent.click(within(constraints).getByRole('button', { name: 'Add' }))
		fireEvent.change(within(constraints).getByLabelText('0 message'), { target: { value: 'id is positive' } })
		fireEvent.click(within(constraints).getByRole('button', { name: '0 condition' }))
		const detail = await screen.findByRole('region', { name: 'id is positive' })
		fireEvent.change(within(detail).getByLabelText('id is positive condition', { selector: 'textarea' }), { target: { value: 'id > 0' } })
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0].value.constraints).toEqual([{ message: 'id is positive', condition: 'id > 0' }])
	})

	test('opened by Edit, its Cancel and its Save go back to the view of the entity', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		fireEvent.click(await rowSoon('Products'))
		const activeView = () => document.querySelector('[role=tabpanel]:not([hidden])') as HTMLElement
		const edit = async () => {
			await press('Edit')
			await waitFor(() => expect(activeView().querySelector('.lw-schema-forms')).toBeTruthy())
		}
		await edit()
		await press('Cancel')
		// the form closed: the view of the entity, its tabs
		await waitFor(() => expect(within(activeView()).getByRole('tablist', { name: 'Products' })).toBeTruthy())
		expect(document.querySelectorAll('.lw-schema-forms')).toHaveLength(0)
		await edit()
		// the keys are with the indexes, as in the view of the entity
		fireEvent.click(within(activeView()).getByRole('tab', { name: 'Keys and indexes' }))
		fireEvent.change(within(activeView()).getByLabelText('primaryKey'), { target: { value: 'id, code' } })
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		await waitFor(() => expect(within(activeView()).getByRole('tablist', { name: 'Products' })).toBeTruthy())
		expect(document.querySelectorAll('.lw-schema-forms')).toHaveLength(0)
	})

	test('an entity is removed from its view: what uses it, the confirmation, and its tabs close', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		// its row has no actions: they are in its view
		expect((await rowSoon('Products')).querySelector('.lw-tree-actions')).toBeNull()
		fireEvent.click(row('Products'))
		const view = await waitFor(() => { const v = document.querySelector('[role=tabpanel]:not([hidden]) .lw-entity-view'); expect(v).toBeTruthy(); return v as HTMLElement })
		await press('Delete')
		// its form asks to confirm (and says what uses it)
		const confirm = await screen.findByRole('alert')
		fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }))
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toMatchObject({ op: 'remove', at: ['domain', 'entities', 'Products'] })
		// the form and the view of the entity closed
		await waitFor(() => expect(screen.queryAllByRole('tab').filter(t => t.textContent?.trim() === 'Products')).toHaveLength(0))
	})

	test('the views of infrastructure: each one its entities and its roles; a role read, then Edit, Save and Remove', async () => {
		const admin = new FakeAdmin()
		admin.text = FORMS_SCHEMA + '  views:\n    - name: crm\n      entities:\n        - { name: Products, childs: true }\n        - { name: "Prod*" }\n      roles:\n        - name: auditor\n          entities: [{ name: "*", read: true }]\n        - name: company\n          extends: auditor\n          entities: [{ name: Products, readExp: "id > 0" }]\n'
		render(<Workspace api={new FormsApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('infrastructure')).toBeTruthy())
		fireEvent.click(row('infrastructure'))
		fireEvent.click(await rowSoon('views'))
		fireEvent.click(within(await rowSoon('crm')).getByRole('button', { name: 'Expand' }))
		fireEvent.click(await rowSoon('Entities'))
		expect(await rowSoon('Products + childs')).toBeTruthy()
		expect(row('Prod*')).toBeTruthy()
		fireEvent.click(row('Roles'))
		expect(await rowSoon('auditor')).toBeTruthy()
		fireEvent.click(row('company · extends auditor'))
		// its form, read: Edit and Remove; the tab says view.role
		await waitFor(() => expect(screen.getAllByRole('tab').some(t => t.textContent?.includes('crm.company'))).toBe(true))
		fireEvent.click(await screen.findByRole('tab', { name: /^List \(/ }))
		const entities = await screen.findByRole('table', { name: 'entities' })
		expect((within(entities).getByLabelText('Products read') as HTMLInputElement).disabled).toBe(true)
		expect(tool('Delete').disabled).toBe(false)
		await press('Edit')
		fireEvent.click(within(entities).getByLabelText('Products write'))
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toMatchObject({
			op: 'set',
			at: ['infrastructure', 'views', 'crm', 'roles', 'company'],
			value: { name: 'company', extends: 'auditor', entities: [{ name: 'Products', readExp: 'id > 0', write: true }] },
			expected: { name: 'company', extends: 'auditor', entities: [{ name: 'Products', readExp: 'id > 0' }] }
		})
		await press('Delete')
		const confirm = await screen.findByRole('alert')
		fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }))
		await waitFor(() => expect(admin.patches).toHaveLength(2))
		expect(admin.patches[1]).toMatchObject({ op: 'remove', at: ['infrastructure', 'views', 'crm', 'roles', 'company'] })
	})

	test('a view: its chevron unfolds it, a click on its name opens its form (Entities, Diagram), read, then Edit, Save with its roles kept, and Remove', async () => {
		const admin = new FakeAdmin()
		admin.text = FORMS_SCHEMA + '  views:\n    - name: crm\n      entities:\n        - { name: Products, childs: true }\n      roles:\n        - name: auditor\n          entities: [{ name: "*", read: true }]\n'
		render(<Workspace api={new FormsApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('infrastructure')).toBeTruthy())
		fireEvent.click(row('infrastructure'))
		fireEvent.click(await rowSoon('views'))
		// its chevron unfolds and folds it, without its form
		const crm = await rowSoon('crm')
		fireEvent.click(within(crm).getByRole('button', { name: 'Expand' }))
		expect(await rowSoon('Roles')).toBeTruthy()
		expect(screen.queryAllByRole('tab').some(t => t.textContent?.trim().startsWith('crm'))).toBe(false)
		fireEvent.click(within(row('crm')).getByRole('button', { name: 'Collapse' }))
		await waitFor(() => expect(findRow('Roles')).toBeFalsy())
		// a click on its name: its form, folded as it was
		fireEvent.click(row('crm'))
		await waitFor(() => expect(screen.getAllByRole('tab').some(t => t.textContent?.trim().startsWith('crm'))).toBe(true))
		expect(findRow('Roles')).toBeFalsy()
		// its tabs: Config, List and Diagram
		expect(screen.getAllByRole('tab').map(t => t.textContent).filter(t => ['Diagram', 'List (1)', 'Config'].includes(t ?? ''))).toEqual(['Config', 'List (1)', 'Diagram'])
		// no note: Help, in the bar, with what the wiki says of a view
		fireEvent.click(screen.getByRole('button', { name: 'Help' }))
		const helps = within(screen.getByRole('menu', { name: 'Help' })).getAllByRole('menuitem') as HTMLAnchorElement[]
		expect(helps.map(h => h.textContent)).toEqual(['Views and roles', 'The diagram of a view or of a role', 'Views', 'Roles', 'Open the wiki'])
		expect(helps[2].href).toBe('https://lambda-orm.github.io/wiki/schema/Views/')
		expect(helps[2].target).toBe('_blank')
		fireEvent.keyDown(document, { key: 'Escape' })
		fireEvent.click(await screen.findByRole('tab', { name: /^List \(/ }))
		const entities = await screen.findByRole('table', { name: 'entities' })
		expect((within(entities).getByLabelText('Products childs') as HTMLInputElement).disabled).toBe(true)
		expect(tool('Delete').disabled).toBe(false)
		await press('Edit')
		fireEvent.click(within(entities).getByLabelText('Products childs'))
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toMatchObject({
			op: 'set',
			at: ['infrastructure', 'views', 'crm'],
			value: { name: 'crm', entities: [{ name: 'Products' }], roles: [{ name: 'auditor', entities: [{ name: '*', read: true }] }] }
		})
		await press('Delete')
		const confirm = await screen.findByRole('alert')
		fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }))
		await waitFor(() => expect(admin.patches).toHaveLength(2))
		expect(admin.patches[1]).toMatchObject({ op: 'remove', at: ['infrastructure', 'views', 'crm'] })
	})

	test('an entity: a property added and saved as one change, with the entity as it was read', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		await editEntity('Products')
		fireEvent.click(await within(document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms') as HTMLElement).findByRole('tab', { name: /^Properties/ }))
		const properties = await screen.findByRole('table', { name: 'properties' })
		fireEvent.click(within(properties).getByRole('button', { name: 'Add' }))
		fireEvent.change(within(properties).getByLabelText('1 name'), { target: { value: 'price' } })
		fireEvent.change(within(properties).getByLabelText('price type'), { target: { value: 'decimal' } })
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toEqual({
			op: 'set',
			at: ['domain', 'entities', 'Products'],
			value: { name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'price', type: 'decimal' }] },
			expected: { name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }] }
		})
	})

	test('a property: its expressions under the table, written in an editor and saved with it', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		await editEntity('Products')
		fireEvent.click(await within(document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms') as HTMLElement).findByRole('tab', { name: /^Properties/ }))
		const properties = await screen.findByRole('table', { name: 'properties' })
		// no type: string, as λORM takes it
		expect((within(properties).getByLabelText('id type') as HTMLSelectElement).selectedOptions[0].textContent).toBe('integer')
		fireEvent.click(within(properties).getByRole('button', { name: 'id expressions' }))
		const detail = await screen.findByRole('region', { name: 'Expressions of id' })
		const writeValue = within(detail).getByLabelText('id writeValue', { selector: 'textarea' })
		fireEvent.change(writeValue, { target: { value: 'encrypt(id,"${KEY}")' } })
		expect(within(properties).getByRole('button', { name: 'id expressions' }).textContent).toContain('ƒ 1')
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0].value.properties).toEqual([{ name: 'id', type: 'integer', writeValue: 'encrypt(id,"${KEY}")' }])
	})

	test('someone else changed the same element: the form shows what it has now', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		await editEntity('Products')
		fireEvent.click(await screen.findByRole('tab', { name: 'Keys and indexes' }))
		fireEvent.change(await screen.findByLabelText('primaryKey'), { target: { value: 'id, code' } })
		admin.conflictOnce = true
		await press('Save')
		await screen.findByText('Someone else changed it meanwhile: this is what it has now')
		fireEvent.click(screen.getByRole('tab', { name: /^Properties/ }))
		expect((screen.getByLabelText('price name') as HTMLInputElement).value).toBe('price')
	})

	test('a stage: its sources with their conditions in colors; a condition written in its own form, checked; the order kept', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		admin.text = FORMS_SCHEMA.replace('    - { name: main, dialect: PostgreSQL }\n', '    - { name: main, dialect: PostgreSQL }\n    - { name: replica, dialect: MySQL }\n')
		fireEvent.click(row('infrastructure'))
		fireEvent.click(await rowSoon('stages'))
		fireEvent.click(await rowSoon('default'))
		fireEvent.click(await screen.findByRole('tab', { name: 'Rules' }))
		// read: the source and its condition (none: the rest)
		expect((await screen.findByLabelText('source 1')).textContent).toBe('main')
		expect(screen.getByLabelText('Condition 1').textContent).toBe('no condition: the rest')
		// its edit button opens the form of the condition (and the stage goes to edit)
		fireEvent.click(screen.getByRole('button', { name: 'Edit the condition of main' }))
		const dialog = await screen.findByRole('dialog', { name: 'Condition of main' })
		expect(within(dialog).getByRole('complementary', { name: 'Variables of the sentence' }).textContent).toContain('entity')
		const editor = within(dialog).getByLabelText('Condition', { selector: 'textarea' })
		fireEvent.change(editor, { target: { value: 'entity.in(["Products"]) && foo' } })
		expect(await within(dialog).findByText('foo: not a variable of a sentence (entity, read)')).toBeTruthy()
		fireEvent.change(editor, { target: { value: 'entity.in(["Products"]) && ' } })
		// a variable of the panel goes into the expression
		fireEvent.click(within(dialog).getByRole('button', { name: 'read' }))
		expect((editor as HTMLTextAreaElement).value).toBe('entity.in(["Products"]) && read')
		await waitFor(() => expect(within(dialog).queryByText(/not a variable/)).toBeNull())
		fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
		// shown in colors: the variables, the function, the string
		const condition = screen.getByLabelText('Condition 1')
		expect(condition.textContent).toBe('entity.in(["Products"]) && read')
		expect([...condition.querySelectorAll('.lw-tok-variable')].map(e => e.textContent)).toEqual(['entity', 'read'])
		expect(condition.querySelector('.lw-tok-function')?.textContent).toBe('in')
		expect(condition.querySelector('.lw-tok-string')?.textContent).toBe('"Products"')
		fireEvent.click(screen.getByRole('button', { name: 'Add source' }))
		expect((screen.getByLabelText('source 2') as HTMLSelectElement).value).toBe('replica')
		expect((screen.getByRole('button', { name: 'Add source' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(screen.getByRole('button', { name: 'Move up 2' }))
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toEqual({
			op: 'set',
			at: ['infrastructure', 'stages', 'default'],
			value: { name: 'default', sources: [{ name: 'replica' }, { name: 'main', condition: 'entity.in(["Products"]) && read' }] },
			expected: { name: 'default', sources: [{ name: 'main' }] }
		})
	})

	test('a stage: Information (its name and its description), Rules, Config (its YAML) and Actions', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		const together = vi.fn(async (_schema: string, _patches: any[]) => ({ version: 'v', references: [], added: 1, removed: 1 }))
		Object.assign(admin, { patchSchemaAll: together })
		fireEvent.click(row('infrastructure'))
		fireEvent.click(await rowSoon('stages'))
		fireEvent.click(await rowSoon('default'))
		const name = await screen.findByLabelText('name') as HTMLInputElement
		const tabs = within(screen.getByRole('tablist', { name: 'Stage default' })).getAllByRole('tab')
		expect(tabs.map(t => t.textContent)).toEqual(['Information', 'Rules', 'Config', 'Actions'])
		expect([name.value, name.readOnly]).toEqual(['default', true])
		expect(screen.queryByLabelText('source 1')).toBeNull()
		// the description: the rest of the stage as it was
		await press('Edit')
		fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Production' } })
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toEqual({
			op: 'set', at: ['infrastructure', 'stages', 'default'],
			value: { name: 'default', description: 'Production', sources: [{ name: 'main' }] },
			expected: { name: 'default', sources: [{ name: 'main' }] }
		})
		// its YAML: all of it, and what is changed there is in the other tabs
		await press('Edit')
		fireEvent.click(tabs[2])
		const yaml = await screen.findByLabelText('Config default', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(yaml.value).toContain('sources:')
		fireEvent.change(yaml, { target: { value: 'name: [' } })
		expect(await screen.findByRole('alert')).toBeTruthy()
		expect(tool('Save').disabled).toBe(true)
		fireEvent.change(yaml, { target: { value: 'name: live\ndescription: Real\nsources:\n  - name: main\n    condition: read\n' } })
		expect(screen.queryByRole('alert')).toBeNull()
		fireEvent.click(tabs[1])
		expect(screen.getByLabelText('Condition 1').textContent).toBe('read')
		fireEvent.click(tabs[0])
		expect((screen.getByLabelText('name') as HTMLInputElement).value).toBe('live')
		expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Real')
		// one edition of the whole stage: cancelled, it is as it was
		await press('Cancel')
		expect((screen.getByLabelText('name') as HTMLInputElement).value).toBe('default')
		fireEvent.click(tabs[1])
		expect(screen.getByLabelText('Condition 1').textContent).toBe('no condition: the rest')
		fireEvent.click(tabs[0])
		await press('Edit')
		// another name and description: one write
		fireEvent.change(screen.getByLabelText('name'), { target: { value: ' ' } })
		expect(tool('Save').disabled).toBe(true)
		fireEvent.change(screen.getByLabelText('name'), { target: { value: 'production' } })
		fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Live' } })
		await press('Save')
		await waitFor(() => expect(together).toHaveBeenCalledTimes(1))
		expect(together.mock.calls[0][1]).toMatchObject([
			{ op: 'rename', at: ['infrastructure', 'stages', 'default'], to: 'production' },
			{ op: 'set', at: ['infrastructure', 'stages', 'production'], value: { name: 'production', description: 'Live', sources: [{ name: 'main' }] } }
		])
	})

	test('a mapping extends several mappings (λORM ≥ 5): a list, as the extends of an entity', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		fireEvent.click(row('infrastructure'))
		fireEvent.click(within(await rowSoon('mappings')).getByRole('button', { name: 'New in Mappings' }))
		fireEvent.change(screen.getByLabelText('name'), { target: { value: 'crm' } })
		fireEvent.change(screen.getByLabelText('extends'), { target: { value: 'postal, geo' } })
		await press('Save')
		await waitFor(() => expect(admin.patches[0]).toEqual({ op: 'add', at: ['infrastructure', 'mappings'], value: { name: 'crm', extends: ['postal', 'geo'] } }))
	})

	test('an enum: Information (its description), Config (its YAML) and List (its values), and its buttons', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Enums'))
		fireEvent.click(await rowSoon('States'))
		await waitFor(() => expect(screen.getAllByRole('tab').map(t => t.textContent).filter(t => ['Information', 'Config', 'List (1)'].includes(t ?? ''))).toEqual(['Information', 'Config', 'List (1)']))
		expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy()
		for (const name of ['Rename', 'Delete', 'Edit']) expect(tool(name).disabled).toBe(false)
		expect((await screen.findByLabelText('Description') as HTMLTextAreaElement).value).toBe('Of a product')
		fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
		const config = screen.getByLabelText('Config States') as HTMLTextAreaElement
		expect(config.value).toContain('description: Of a product')
		expect(config.value).toContain('For sale')
		fireEvent.click(screen.getByRole('tab', { name: /^List \(/ }))
		const values = screen.getByRole('table', { name: 'values' })
		expect(within(values).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['name', 'value', 'description'])
		await press('Edit')
		fireEvent.click(screen.getByRole('tab', { name: 'Information' }))
		fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The states of a product' } })
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(1))
		expect(admin.patches[0]).toMatchObject({ op: 'set', at: ['domain', 'enums', 'States'], value: { name: 'States', description: 'The states of a product', values: [{ name: 'on', value: 1, description: 'For sale' }] } })
	})

	test('a new source, a rename, and a remove that first says who uses the element', async () => {
		const admin = new FakeAdmin()
		await openForms(admin)
		fireEvent.click(row('infrastructure'))
		fireEvent.click(within(await rowSoon('sources')).getByRole('button', { name: 'New in Sources' }))
		fireEvent.change(screen.getByLabelText('name'), { target: { value: 'replica' } })
		fireEvent.change(screen.getByLabelText('dialect'), { target: { value: 'MySQL' } })
		await press('Save')
		await waitFor(() => expect(admin.patches[0]).toEqual({ op: 'add', at: ['infrastructure', 'sources'], value: { name: 'replica', dialect: 'MySQL' } }))
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Enums'))
		fireEvent.click(await rowSoon('States'))
		await press('Rename')
		fireEvent.change(screen.getByRole('textbox', { name: 'Rename' }), { target: { value: 'Status' } })
		fireEvent.click(screen.getAllByRole('button', { name: 'Rename' }).at(-1)!)
		await waitFor(() => expect(admin.patches.at(-1)).toMatchObject({ op: 'rename', at: ['domain', 'enums', 'States'], to: 'Status' }))
		fireEvent.click(row('States'))
		await press('Delete')
		await screen.findByText('domain/entities/Products/properties/state')
		fireEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1)!)
		await waitFor(() => expect(admin.patches.at(-1)).toMatchObject({ op: 'remove', at: ['domain', 'enums', 'States'] }))
	})
})

describe('the diagram of a stage', () => {
	const SCHEMA = 'domain:\n  entities:\n    - name: Products\n      primaryKey: [id]\n      properties:\n        - { name: id, type: integer }\ninfrastructure:\n  sources:\n    - { name: main, dialect: PostgreSQL }\n  stages:\n    - name: default\n      sources: [{ name: main }]\n'
	test('opened from its stage, turned and saved with a name in a project; its stage opens the one saved, as it was left', async () => {
		const admin = new FakeAdmin()
		admin.text = SCHEMA
		render(<Workspace api={new FakeApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('infrastructure')).toBeTruthy())
		fireEvent.click(row('infrastructure'))
		fireEvent.click(await rowSoon('stages'))
		fireEvent.click(within(await rowSoon('default')).getByRole('button', { name: 'Diagram of the stage: default' }))
		expect(await screen.findByRole('img', { name: 'Stage default' })).toBeTruthy()
		// not saved yet, and not changed: no mark
		expect(screen.getByRole('tab', { name: /Stage default/ }).textContent).not.toContain('•')
		fireEvent.click(tool('View'))
		fireEvent.click(screen.getByRole('menuitemradio', { name: 'the gateway on the left, the sources on the right' }))
		await waitFor(() => expect(screen.getByRole('tab', { name: /Stage default/ }).textContent).toContain('•'))
		await press('Save')
		const dialog = await screen.findByRole('dialog', { name: 'Diagram of the stage' })
		expect((within(dialog).getByRole('textbox', { name: 'name' }) as HTMLInputElement).value).toBe('Stage default')
		fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
		await waitFor(() => expect(screen.getByRole('tab', { name: /Stage default/ }).textContent).not.toContain('•'))
		expect(tool('Save').disabled).toBe(true)
		// closed, and opened again from its stage: the one saved, turned as it was left
		fireEvent.click(screen.getByRole('button', { name: 'close Stage default' }))
		await waitFor(() => expect(screen.queryByRole('img', { name: 'Stage default' })).toBeNull())
		fireEvent.click(within(row('default')!).getByRole('button', { name: 'Diagram of the stage: default' }))
		await screen.findByRole('img', { name: 'Stage default' })
		fireEvent.click(tool('View'))
		await waitFor(() => expect(screen.getByRole('menuitemradio', { name: 'the gateway on the left, the sources on the right' }).getAttribute('aria-checked')).toBe('true'))
	})
})

describe('the variables of the connections and the code of the domain', () => {
	test('a variable is set without ever being shown', async () => {
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\ninfrastructure:\n  sources:\n    - { name: main, connection: ${SHOP_CNX} }\n'
		show(admin)
		await waitFor(() => expect(row('infrastructure')).toBeTruthy())
		fireEvent.click(row('infrastructure'))
		fireEvent.click(await rowSoon('variables (.env)'))
		fireEvent.click(await screen.findByRole('tab', { name: /^List \(/ }))
		await screen.findByText('not in .env')
		// each column says what it is
		expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['variable', 'state', 'used in', 'value', ''])
		fireEvent.change(screen.getByLabelText('SHOP_CNX New value (not shown again)'), { target: { value: '{"host":"db"}' } })
		fireEvent.click(screen.getByRole('button', { name: 'Set' }))
		await screen.findByText('defined')
		expect(admin.env).toEqual({ SHOP_CNX: '{"host":"db"}' })
		expect((screen.getByLabelText('SHOP_CNX New value (not shown again)') as HTMLInputElement).value).toBe('')
		expect(screen.queryByText('{"host":"db"}')).toBeNull()
	})

	test('build writes the code in src/ and says what stayed', async () => {
		const admin = new FakeAdmin({ ...ALL, sourceCodeWrite: true })
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.doubleClick(row('northwind/v1'))
		await showActions()
		fireEvent.click(await screen.findByRole('button', { name: 'build…' }))
		fireEvent.click(await screen.findByRole('button', { name: 'Write in src/ of the workspace' }))
		await screen.findByText('src/domain/model.ts')
		expect(screen.getByText(/created and updated: 1/)).toBeTruthy()
	})
})

describe('the explorer as the workspace is', () => {
	test('each section of the schema with its permission: only domain.write, only its domain (to change), nothing else', async () => {
		const admin = new FakeAdmin({ schemaRead: true, schemaAdmin: false, workbenchRead: true, workbenchWrite: false, domainRead: true, domainWrite: true })
		admin.text = 'domain:\n  entities: []\n'
		show(admin)
		await waitFor(() => expect(row('domain')).toBeTruthy())
		const level = (n: number) => screen.getAllByRole('treeitem').filter(r => r.getAttribute('aria-level') === String(n)).map(r => r.querySelector('.lw-tree-label')?.textContent)
		expect(level(3)).toEqual(['domain', 'workbench'])
		expect(findRow('infrastructure')).toBeFalsy()
		expect(findRow('state')).toBeFalsy()
		expect(findRow('source code')).toBeFalsy()
		unfold(row('domain'))
		// its entities can be added
		expect(within(await rowSoon('Entities')).getByRole('button', { name: /New in/ })).toBeTruthy()
	})

	test('in infrastructure: config (the lambdaORM.yaml), the state (its data) and the source code (a folder for each language, its zip); a file opens read only; application as YAML; the schema opens its commands', async () => {
		const admin = new FakeAdmin({ ...ALL, sourceCodeWrite: true })
		admin.text = 'domain: {}\napplication:\n  projects: []\n'
		globalThis.URL.createObjectURL ??= (() => 'blob:zip') as any
		globalThis.URL.revokeObjectURL ??= (() => undefined) as any
		render(<Workspace api={new FakeApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('state')).toBeTruthy())
		const level = (n: number) => screen.getAllByRole('treeitem').filter(r => r.getAttribute('aria-level') === String(n)).map(r => r.querySelector('.lw-tree-label')?.textContent)
		// under the node Schemas, the schema: its application, domain and infrastructure, and its projects
		expect(level(3)).toEqual(['application', 'domain', 'infrastructure', 'workbench'])
		// infrastructure: in (what the schema reads) and out (what it gives), each in lowercase as the rest of the tree
		expect(level(4)).toEqual(['in', 'out'])
		expect(level(5)).toEqual(['views', 'source code', 'state', 'config', 'mappings', 'sources', 'stages', 'variables (.env)'])
		fireEvent.click(row('config'))
		await waitFor(() => expect(level(6)).toEqual(['lambdaORM.yaml']))
		fireEvent.click(row('state'))
		fireEvent.click(await rowSoon('data'))
		fireEvent.click(await rowSoon('seed.sql'))
		fireEvent.click(await screen.findByRole('tab', { name: 'Content' }))
		const file = await screen.findByLabelText('data/seed.sql', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(file.value).toBe('INSERT INTO x VALUES (1);')
		expect(file.readOnly).toBe(true)
		// the source code: a node for each code, named by its language (and its build: node); its files; its zip
		fireEvent.click(row('source code'))
		await rowSoon('TypeScript · node')
		expect(row('Kotlin')).toBeTruthy()
		// code written before each language had its folder: by its language
		expect(row('TypeScript')).toBeTruthy()
		fireEvent.click(row('TypeScript · node'))
		expect(await rowSoon('domain/model.ts')).toBeTruthy()
		fireEvent.click(within(row('Kotlin')!).getByRole('button', { name: 'Download Kotlin as .zip' }))
		await waitFor(() => expect(admin.calls).toContain('zip northwind/v1 src/kotlin'))
		// built again (a build of the gateway: node), or deleted after asking; the code written before has no build again
		expect(within(row('TypeScript')!).queryByRole('button', { name: 'Build TypeScript again' })).toBeNull()
		fireEvent.click(within(row('TypeScript · node')!).getByRole('button', { name: 'Build TypeScript · node again' }))
		// its dialog, on its language: only the model (-m)
		const again = await screen.findByRole('dialog', { name: 'Code (build)' })
		expect((within(again).getByLabelText('language') as HTMLSelectElement).value).toBe('node')
		fireEvent.click(within(again).getByRole('checkbox', { name: /repositories/ }))
		// at least one: the model can't be left out now
		expect((within(again).getByRole('checkbox', { name: /model/ }) as HTMLInputElement).disabled).toBe(true)
		fireEvent.click(within(again).getByRole('button', { name: 'Write in src/ of the workspace' }))
		await waitFor(() => expect(admin.calls).toContain('build node -m'))
		expect(await screen.findByText('TypeScript · node built again: 1 files written (the repositories already there stay)')).toBeTruthy()
		fireEvent.click(within(row('Kotlin')!).getByRole('button', { name: 'Delete Kotlin' }))
		const confirm = await screen.findByRole('dialog', { name: 'Delete Kotlin' })
		expect(confirm.textContent).toContain('the repositories written by hand too')
		fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
		await waitFor(() => expect(admin.calls).toContain('remove code northwind/v1 src/kotlin'))
		// its build, from the source code too
		fireEvent.click(within(row('source code')!).getByRole('button', { name: 'Code (build): northwind/v1' }))
		expect(await screen.findByRole('dialog', { name: 'Code (build)' })).toBeTruthy()
		fireEvent.click(within(screen.getByRole('dialog', { name: 'Code (build)' })).getByRole('button', { name: 'Cancel' }))
		fireEvent.click(row('application'))
		fireEvent.click(await within(await screen.findByRole('tablist', { name: 'application — northwind/v1' })).findByRole('tab', { name: 'Config' }))
		const app = await screen.findByLabelText('application', { selector: 'textarea' }) as HTMLTextAreaElement
		expect(app.value).toContain('projects: []')
		expect(app.readOnly).toBe(true)
		// selecting the schema (folded) opens its tab, with the commands
		fireEvent.click(row('northwind/v1'))
		fireEvent.click(row('northwind/v1'))
		await showActions()
		expect(await screen.findByRole('button', { name: 'version' })).toBeTruthy()
		expect(screen.getAllByText('Schema northwind/v1').length).toBe(2) // its tab and its heading
	})
})

describe('what the schema is, and the tabs', () => {
	test('name, description and version: read first, then each change saved as one set, an emptied one removed', async () => {
		const admin = new FakeAdmin()
		admin.text = 'name: Shop\nversion: 1.0.0\ndomain: {}\n'
		show(admin)
		// what the schema is: in its tab, under the toolbar of its commands
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.doubleClick(row('northwind/v1'))
		await screen.findByRole('tab', { name: 'Actions' })
		const name = await screen.findByLabelText('Name') as HTMLInputElement
		await waitFor(() => expect(name.value).toBe('Shop'))
		expect(name.readOnly).toBe(true)
		await press('Edit')
		fireEvent.change(screen.getByLabelText('Name'), { target: { value: '' } })
		fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The shop' } })
		fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.1.0' } })
		await press('Save')
		await waitFor(() => expect(admin.patches).toHaveLength(3))
		expect(admin.patches).toEqual([
			{ op: 'remove', at: ['name'], expected: 'Shop' },
			{ op: 'set', at: ['description'], value: 'The shop', expected: undefined },
			{ op: 'set', at: ['version'], value: '1.1.0', expected: '1.0.0' }
		])
	})

	test('a tab closes, the others close, all close', async () => {
		show(new FakeAdmin())
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.doubleClick(row('northwind/v1'))
		await screen.findByRole('tab', { name: 'Actions' })
		await newTab('New query', 'one')
		const tabs = () => openTabs().map(t => t.textContent)
		expect(tabs()).toHaveLength(3)
		// the menu of the second tab: close the others
		fireEvent.contextMenu(openTabs()[1].parentElement!)
		fireEvent.click(screen.getByRole('menuitem', { name: 'Close others' }))
		expect(tabs()).toHaveLength(1)
		expect(openTabs()[0].getAttribute('aria-selected')).toBe('true')
		await newTab('New script', 'two')
		// no button for them: the right click of a tab
		expect(screen.queryByRole('button', { name: 'tab actions' })).toBeNull()
		fireEvent.contextMenu(openTabs()[0].parentElement!)
		fireEvent.click(screen.getByRole('menuitem', { name: 'Close all' }))
		expect(screen.queryAllByRole('tab')).toHaveLength(0)
	})
})

describe('the + of the bar', () => {
	const items = (menu: HTMLElement) => Object.fromEntries(within(menu).getAllByRole('group').map(g => [g.getAttribute('aria-label'), within(g).getAllByRole('menuitem').map(b => b.textContent?.trim())]))
	const text = `application:
  projects:
    - name: Crm
      file: ./projects/crm.yaml
    - name: Sales
      content: []
infrastructure:
  views:
    - name: default
    - name: crm
`
	const withProjects = () => {
		const admin = new FakeAdmin()
		admin.text = text
		admin.projectTexts['projects/crm.yaml'] = { version: 'v1', text: 'content:\n  - name: customers\n    type: folder\n    content: []\n' }
		return admin
	}

	test('everything that can be created, by where it goes; with the explorer hidden too', async () => {
		show(new FakeAdmin())
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.click(screen.getByRole('button', { name: 'hide the explorer' }))
		const menu = addMenu()
		expect(items(menu)).toEqual({
			application: ['project', 'folder', 'query', 'script', 'dashboard', 'listener', 'task', 'expressionFunction', 'dialectFunction', 'transformationFunction'],
			domain: ['entity', 'abstract', 'enum'],
			infrastructure: ['view', 'role', 'mapping', 'source', 'stage'],
			workbench: ['New folder', 'New query', 'New script', 'New diagram', 'New dashboard']
		})
		expect(menu.textContent).toContain('/northwind/v1')
		fireEvent.click(within(menu).getByRole('menuitem', { name: 'entity' }))
		expect(screen.queryByRole('menu')).toBeNull()
		expect(openTabs().find(t => t.getAttribute('aria-selected') === 'true')?.textContent).toContain('New in Entities')
	})

	test('only what the credential may write', async () => {
		show(new FakeAdmin({ ...ALL, applicationWrite: false, domainWrite: false, infrastructureWrite: false, schemaAdmin: false } as AdminCapabilities))
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		const menu = addMenu()
		expect(Object.keys(items(menu))).toEqual(['workbench'])
		expect(within(menu).queryByRole('menuitem', { name: 'New schema' })).toBeNull()
	})

	test('an element of a project asks which one, and its folder; a folder is created at once', async () => {
		const admin = withProjects()
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.click(within(within(addMenu()).getByRole('group', { name: 'application' })).getByRole('menuitem', { name: 'folder' }))
		const dialog = await screen.findByRole('dialog')
		const project = () => within(dialog).getByRole('combobox', { name: 'project' }) as HTMLSelectElement
		await waitFor(() => expect([...project().options].map(o => o.value)).toEqual(['Crm', 'Crm / customers', 'Sales']))
		fireEvent.change(project(), { target: { value: 'Crm / customers' } })
		fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'vip' } })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(admin.created).toEqual([{ schema: 'northwind/v1', project: 'Crm', folders: ['customers'], element: { name: 'vip', type: 'folder', content: [] } }]))
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
		// a query: its form in a tab, created by its Save
		fireEvent.click(within(within(addMenu()).getByRole('group', { name: 'application' })).getByRole('menuitem', { name: 'query' }))
		const other = await screen.findByRole('dialog')
		await waitFor(() => expect((within(other).getByRole('combobox', { name: 'project' }) as HTMLSelectElement).value).toBe('Crm'))
		fireEvent.change(within(other).getByRole('textbox', { name: 'Name' }), { target: { value: 'top' } })
		fireEvent.click(within(other).getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(openTabs().find(t => t.getAttribute('aria-selected') === 'true')?.textContent).toContain('Crm.top'))
		expect(admin.created).toHaveLength(1)
	})

	test('without projects, an element can’t be created; a project can', async () => {
		const admin = new FakeAdmin()
		show(admin)
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.click(within(addMenu()).getByRole('menuitem', { name: 'task' }))
		const dialog = await screen.findByRole('dialog')
		await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'project' }).textContent).toBe('(empty)'))
		fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'x' } })
		expect((within(dialog).getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
		fireEvent.click(within(addMenu()).getByRole('menuitem', { name: 'project' }))
		const project = await screen.findByRole('dialog')
		fireEvent.change(within(project).getByRole('textbox', { name: 'Name' }), { target: { value: 'Crm' } })
		fireEvent.click(within(project).getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(admin.created).toEqual([{ schema: 'northwind/v1', name: 'Crm' }]))
	})

	test('export has all that what the tab shows can be saved as, on the right with the search', async () => {
		const saved: { name: string, text: Promise<string> }[] = []
		let blob: Blob | undefined
		URL.createObjectURL = (b: any) => { blob = b; return 'blob:x' }
		URL.revokeObjectURL = () => undefined
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, text: new Response(blob).text() }) })
		try {
			show(withProjects())
			await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
			const bar = within(screen.getByRole('toolbar', { name: 'Actions of the tab' }))
			const button = () => bar.getByRole('button', { name: 'export' }) as HTMLButtonElement
			await newTab('New query', 'top sales')
			// an empty query: nothing to save yet
			const options = () => {
				if (!screen.queryByRole('menu', { name: 'export' })) fireEvent.click(button())
				return within(screen.getByRole('menu', { name: 'export' })).getAllByRole('menuitem') as HTMLButtonElement[]
			}
			await waitFor(() => expect(button().disabled).toBe(false))
			expect(options().map(o => [o.textContent, o.disabled])).toEqual([['TXT', true]])
			const panel = screen.getAllByRole('tabpanel').find(p => !p.hidden)!
			fireEvent.change(within(panel).getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
			await waitFor(() => expect(options()[0].disabled).toBe(false))
			fireEvent.click(options()[0])
			expect(saved.map(s => s.name)).toEqual(['top-sales.txt'])
			// a form without a name yet: another tab, its own
			expect(screen.queryByRole('menu')).toBeNull()
			fireEvent.click(within(addMenu()).getByRole('menuitem', { name: 'stage' }))
			await waitFor(() => expect(options().map(o => o.textContent)).toEqual(['YAML']))
			expect(screen.getByRole('group', { name: 'Definition' })).toBeTruthy()
		} finally { vi.restoreAllMocks() }
	})

	test('what the application creates too is there, even without a connection', async () => {
		const onClick = vi.fn()
		render(<Workspace locale="en" history={false} connections={[]} newItems={[{ label: 'New connection', onClick }]} />)
		const menu = addMenu()
		expect(within(menu).getAllByRole('menuitem').map(b => b.textContent?.trim())).toEqual(['New connection'])
		fireEvent.click(within(menu).getByRole('menuitem', { name: 'New connection' }))
		expect(onClick).toHaveBeenCalledTimes(1)
		expect(screen.queryByRole('menu')).toBeNull()
	})

	test('the administration of the connection of the tab is there, for its schema', async () => {
		const made: string[] = []
		const of = (id: string) => ({
			id, name: id, api: new FakeApi(), admin: false as const, store: new MemoryWorkspaceStore([], true),
			administration: { title: 'Administration', nodes: [], create: (schema?: string) => [{ label: 'New user', onClick: () => { made.push(`${id}:${schema}`) } }] }
		})
		const pages = { mine: { title: 'Users of b', of: { connection: 'b' }, render: () => <p>its users</p> } }
		const view = (openPage?: { key: string, at: number }) => <Workspace locale="en" refreshMs={0} history={false} connections={connections} pages={pages} openPage={openPage} />
		const connections = [of('a'), of('b')]
		const { rerender } = render(view())
		await waitFor(() => expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(0))
		const add = () => fireEvent.click(within(within(addMenu()).getByRole('group', { name: 'Administration' })).getByRole('menuitem', { name: 'New user' }))
		add()
		rerender(view({ key: 'mine', at: 1 }))
		await screen.findByText('its users')
		add()
		expect(made.map(x => x.split(':')[0])).toEqual(['a', 'b'])
		expect(made[1]).not.toBe('b:undefined')
	})

	test('the node of the schemas opens their list, as a grid or cards by the View; Import and Export are its actions', async () => {
		localStorage.removeItem('lambdaorm.schemas.view')
		const admin = new FakeAdmin()
		admin.text = 'description: Orders and invoices\ndomain:\n  entities: [{ name: Orders }]\n'
		const store = new MemoryWorkspaceStore([], true)
		render(<Workspace api={new FakeApi()} admin={admin} store={store} history={false} locale="en" refreshMs={0} />)
		const node = await waitFor(() => screen.getAllByRole('treeitem').find(r => r.textContent?.trim() === 'Schemas')!)
		expect(within(node).queryAllByRole('button').filter(b => /import|export|new schema/i.test(b.getAttribute('aria-label') ?? ''))).toEqual([])
		expect(tool('Import').disabled).toBe(true)
		fireEvent.click(node)
		const grid = await screen.findByRole('table', { name: 'Schemas' })
		await within(grid).findAllByText('Orders and invoices')
		fireEvent.click(tool('View'))
		expect(screen.getByRole('menuitemradio', { name: 'Grid' }).getAttribute('aria-checked')).toBe('true')
		fireEvent.click(screen.getByRole('menuitemradio', { name: 'Cards' }))
		expect(screen.queryByRole('menu')).toBeNull()
		expect(screen.queryByRole('table', { name: 'Schemas' })).toBeNull()
		expect(within(screen.getByRole('list', { name: 'Schemas' })).getAllByText('Orders and invoices').length).toBeGreaterThan(0)
		fireEvent.click(screen.getByRole('tab', { name: 'Actions' }))
		expect(screen.getByText(/Downloads a JSON file/)).toBeTruthy()
		expect(screen.getByText(/Reads a JSON file/)).toBeTruthy()
		expect(tool('View').disabled).toBe(true)
		expect(tool('Import').disabled).toBe(false)
		const file = new File([JSON.stringify({ version: 1, items: [] })], 'w.json', { type: 'application/json' })
		Object.defineProperty(file, 'text', { value: async () => '{}' })
		fireEvent.change(screen.getByLabelText('Import', { selector: 'input' }), { target: { files: [file] } })
		expect(await screen.findByRole('dialog')).toBeTruthy()
	})

	test('the menu of the application starts the bar; the connections have no title, count nor refresh of all', async () => {
		const connection = { id: 'a', name: 'local', api: new FakeApi(), admin: false as const, store: new MemoryWorkspaceStore([], true) }
		render(<Workspace locale="en" refreshMs={0} history={false} connections={[connection]} connectionsHeading={{ title: 'Connections', lead: <button>the app</button> }} />)
		await waitFor(() => expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(0))
		const bar = screen.getByRole('toolbar', { name: 'Actions of the tab' })
		expect(within(bar).getAllByRole('button')[0].textContent).toBe('the app')
		expect(screen.queryByText('Connections')).toBeNull()
		expect(screen.queryByRole('button', { name: /^Refresh Connections/ })).toBeNull()
		// each connection has its own
		expect(screen.getByRole('button', { name: /^Refresh local/ })).toBeTruthy()
	})

	test('a role asks its view', async () => {
		show(withProjects())
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		fireEvent.click(within(addMenu()).getByRole('menuitem', { name: 'role' }))
		const dialog = await screen.findByRole('dialog')
		await waitFor(() => expect((within(dialog).getByRole('combobox', { name: 'view' }) as HTMLSelectElement).value).toBe('default'))
		fireEvent.change(within(dialog).getByRole('combobox', { name: 'view' }), { target: { value: 'crm' } })
		fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
		await waitFor(() => expect(openTabs().find(t => t.getAttribute('aria-selected') === 'true')?.textContent).toContain('crm · Roles'))
	})
})

describe('where the workspace was', () => {
	class MemorySession {
		public saved: any[] = []
		constructor (private readonly kept: unknown) {}
		async load () { return this.kept }
		async save (session: unknown) { this.saved.push(session) }
	}

	test('a reload starts where it was: its tabs (the text of a query as it was typed), the active one, what was unfolded', async () => {
		const session = new MemorySession({
			version: 1,
			tabs: [{ kind: 'query', title: 'Prices', schema: 'northwind/v1', initial: { mode: 'query', query: 'Products.map(p => p.price)', data: '{}', options: '{}' } }, { kind: 'schema', title: 'Schema northwind/v1', schema: 'northwind/v1' }],
			active: 1,
			expanded: ['s:northwind/v1', 'md:northwind/v1'],
			collapsed: false
		})
		render(<Workspace api={new FakeApi()} admin={new FakeAdmin()} session={session} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(openTabs().map(t => t.textContent?.trim())).toEqual(['Prices', 'Schema northwind/v1']))
		expect(openTabs()[1].getAttribute('aria-selected')).toBe('true')
		await screen.findByRole('tab', { name: 'Actions' })
		// the metadata of the schema, unfolded as it was
		expect(findRow('domain')).toBeTruthy()
		fireEvent.click(openTabs()[0])
		expect((screen.getAllByLabelText('query', { selector: 'textarea' })[0] as HTMLTextAreaElement).value).toBe('Products.map(p => p.price)')
		// and it is kept as it changes
		await waitFor(() => expect(session.saved.at(-1)?.active).toBe(0), { timeout: 2000 })
		expect(session.saved.at(-1)).toMatchObject({ version: 1, expanded: expect.arrayContaining(['md:northwind/v1']), tabs: [{ kind: 'query', initial: { query: 'Products.map(p => p.price)' } }, { kind: 'schema' }] })
	})

	test('a reload with a project of the application unfolded: its file read again, its elements there (not loading)', async () => {
		const session = new MemorySession({ version: 1, tabs: [], expanded: ['s:northwind/v1', 'app:northwind/v1', 'app:Crm:northwind/v1'], collapsed: false })
		const admin = new FakeAdmin()
		admin.text = 'domain: {}\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n'
		admin.projectTexts['projects/crm.yaml'] = { text: 'name: Crm\ncontent:\n  - { name: fullName, type: query, body: Customers }\n', version: 'v1' }
		render(<Workspace api={new FakeApi()} admin={admin} session={session} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(findRow('fullName')).toBeTruthy())
		expect(findRow('Loading…')).toBeFalsy()
	})

	test('the schema opens by a click: its tab, with its commands; its row has only its Refresh', async () => {
		show(new FakeAdmin())
		await waitFor(() => expect(row('northwind/v1')).toBeTruthy())
		// its chevron unfolds it; its only action, Refresh
		expect(within(row('northwind/v1')).queryAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Collapse', 'Refresh northwind/v1: read again what changed elsewhere'])
		fireEvent.doubleClick(row('northwind/v1'))
		expect(await screen.findByRole('tab', { name: 'Actions' })).toBeTruthy()
	})
})


describe('the pages of the application', () => {
	test('a page opens in a tab, asked again shows the same one; a restored page tab stays only if the application has it', async () => {
		const pages = { account: { title: 'Account', render: () => <p>the account of modeler</p> } }
		const session = { saved: [] as any[], load: async () => ({ version: 1, tabs: [{ kind: 'page', title: 'Old', page: 'gone' }, { kind: 'query', title: 'Q' }], active: 0, expanded: [], collapsed: false }), save: async (s: any) => { session.saved.push(s) } }
		const { rerender } = render(<Workspace api={new FakeApi()} admin={new FakeAdmin()} session={session} pages={pages} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(screen.getAllByRole('tab').map(t => t.textContent?.trim())).toEqual(['Q']))
		rerender(<Workspace api={new FakeApi()} admin={new FakeAdmin()} session={session} pages={pages} openPage={{ key: 'account', at: 1 }} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		expect(await screen.findByText('the account of modeler')).toBeTruthy()
		expect(screen.getAllByRole('tab').map(t => t.textContent?.trim())).toEqual(['Q', 'Account'])
		fireEvent.click(screen.getAllByRole('tab')[0])
		rerender(<Workspace api={new FakeApi()} admin={new FakeAdmin()} session={session} pages={pages} openPage={{ key: 'account', at: 2 }} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(screen.getAllByRole('tab')[1].getAttribute('aria-selected')).toBe('true'))
		expect(screen.getAllByRole('tab')).toHaveLength(2)
	})
})

describe('several data-gateways', () => {
	test('Refresh: the connection, a schema or all of them read again what changed elsewhere (another IDE, another user)', async () => {
		let reads = 0
		class CountingApi extends FakeApi { async domain (schema: string) { reads++; return super.domain(schema) } }
		const a = { id: 'a', name: 'local', api: new CountingApi(), admin: false as const, store: new MemoryWorkspaceStore([], true) }
		render(<Workspace locale="en" refreshMs={0} history={false} connections={[a]} connectionsHeading={{ title: 'Connections' }} />)
		await waitFor(() => expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(0))
		unfold(await rowSoon('domain'))
		fireEvent.click(await rowSoon('Entities'))
		await waitFor(() => expect(reads).toBeGreaterThan(0))
		let before = reads
		const readAgain = async () => { await waitFor(() => expect(reads).toBeGreaterThan(before)); before = reads }
		// the connection
		fireEvent.click(screen.getByRole('button', { name: 'Refresh local: read again what changed elsewhere' }))
		await readAgain()
		// a schema, on its row
		fireEvent.click(screen.getAllByRole('button').find(b => b.getAttribute('aria-label')?.startsWith('Refresh ') && !b.getAttribute('aria-label')?.includes('local') && !b.getAttribute('aria-label')?.includes('Connections'))!)
		await readAgain()
		// all the connections
		fireEvent.click(screen.getByRole('button', { name: 'Refresh Connections: read again what changed elsewhere' }))
		await readAgain()
	})

	test('its key entered after it opened: what the credential may do and its domains are read again', async () => {
		// without its key the gateway refuses; with it (the same admin, the same fetch) it answers
		const key = { entered: false }
		class KeyedAdmin extends FakeAdmin { async capabilities () { if (!key.entered) throw new Error('401'); return super.capabilities() } }
		class KeyedApi extends FakeApi { async domain () { if (!key.entered) throw new Error('Its key'); return { entities: [{ name: 'Products', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }], relations: [] }], enums: [] } as any } }
		const admin = new KeyedAdmin()
		const api = new KeyedApi()
		const of = (problem?: string) => ({ id: 'a', name: 'local', api, admin, store: new MemoryWorkspaceStore([], true), ...(problem ? { problem } : {}) })
		const { rerender } = render(<Workspace locale="en" refreshMs={0} history={false} connections={[of('Its key: open the connection to enter it')]} />)
		unfold(await rowSoon('domain'))
		fireEvent.click(await rowSoon('Entities'))
		await rowSoon('Its key')
		expect(row('lambdaORM.yaml')).toBeFalsy()
		key.entered = true
		rerender(<Workspace locale="en" refreshMs={0} history={false} connections={[of()]} />)
		await rowSoon('lambdaORM.yaml')
		await rowSoon('Products')
		expect(row('Its key')).toBeFalsy()
	})

	test('a connection opens its page by a click on its name (its edit and remove are there)', async () => {
		let opened = 0
		const a = { id: 'a', name: 'local', description: 'http://localhost:8097/data-gateway', api: new FakeApi(), admin: false as const, store: new MemoryWorkspaceStore([], true), onOpen: () => { opened++ } }
		const b = { id: 'b', name: 'staging', api: new FakeApi(), admin: false as const, store: new MemoryWorkspaceStore([], true) }
		render(<Workspace locale="en" refreshMs={0} history={false} connections={[a, b]} />)
		fireEvent.click(await screen.findByRole('button', { name: 'local' }))
		expect(opened).toBe(1)
		// without onOpen, its name is not a button
		expect(screen.queryByRole('button', { name: 'staging' })).toBeNull()
	})

	test('each connection with its heading and its schemas; a tab of the second runs on its gateway and says which', async () => {
		class SalesApi extends FakeApi { async schemas () { return [{ path: 'sales', status: 'ready' }] as any } }
		const first = new FakeApi()
		const second = new SalesApi()
		const session = { saved: [] as any[], load: async () => ({ version: 1, tabs: [{ kind: 'query', title: 'Orders', schema: 'sales', connection: 'b', initial: { mode: 'query', query: 'Orders.page(1, 2)', data: '{}', options: '{}' } }], active: 0, expanded: ['b␟s:sales'], collapsed: false }), save: async (s: any) => { session.saved.push(s) } }
		const a = { id: 'a', name: 'local', description: 'http://localhost:8097/data-gateway', api: first, admin: false as const, store: new MemoryWorkspaceStore([], true) }
		const b = { id: 'b', name: 'staging', description: 'https://staging/data-gateway', api: second, admin: false as const, store: new MemoryWorkspaceStore([], true) }
		const { rerender } = render(<Workspace locale="en" refreshMs={0} history={false} session={session} connections={[a, b]} />)
		// a heading per connection, its schemas under it
		const local = await screen.findByRole('region', { name: 'local' })
		const staging = screen.getByRole('region', { name: 'staging' })
		expect(within(local).getByText('http://localhost:8097/data-gateway')).toBeTruthy()
		await waitFor(() => expect(within(local).getAllByRole('treeitem').map(r => r.querySelector('.lw-tree-label')?.textContent)).toContain('northwind/v1'))
		await waitFor(() => expect(within(staging).getAllByRole('treeitem').map(r => r.querySelector('.lw-tree-label')?.textContent)).toContain('sales'))
		// the restored tab is of staging: it says so, and runs there
		await waitFor(() => expect(screen.getAllByRole('tab').map(t => t.textContent?.trim().replace(' •', ''))).toEqual(['Orders · staging']))
		fireEvent.click(await screen.findByRole('button', { name: 'run' }))
		await waitFor(() => expect(second.calls.some(c => c.operation === 'execute' && c.args[0] === 'sales')).toBe(true))
		expect(first.calls.some(c => c.operation === 'execute')).toBe(false)
		// a connection folds
		fireEvent.click(within(staging).getByRole('button', { name: /staging$/ }))
		expect(within(staging).queryAllByRole('treeitem')).toHaveLength(0)
		// a connection removed: its section and its tabs go
		rerender(<Workspace locale="en" refreshMs={0} history={false} session={session} connections={[a]} />)
		await waitFor(() => expect(screen.queryAllByRole('tab')).toHaveLength(0))
		expect(screen.queryByRole('region', { name: 'staging' })).toBeNull()
	})
})

describe('what an entity inherits from the abstract one it extends', () => {
	// Customers extends Audited: createdAt comes from it, createdBy is redefined (required); the completed domain no
	// longer says extends, the lambdaORM.yaml does
	const SCHEMA = 'domain:\n  entities:\n    - name: Audited\n      abstract: true\n      properties:\n        - { name: createdAt, type: dateTime }\n        - { name: createdBy, length: 128 }\n    - name: Customers\n      extends: Audited\n      primaryKey: [id]\n      properties:\n        - { name: id, type: integer }\n        - { name: createdBy, required: true }\n'
	class InheritedApi extends FakeApi {
		async domain () {
			return { entities: [{ name: 'Customers', primaryKey: ['id'], relations: [],
				properties: [{ name: 'id', type: 'integer' }, { name: 'createdBy', length: 128, required: true }, { name: 'createdAt', type: 'dateTime' }] }], enums: [] } as any
		}
	}
	const openCustomers = async () => {
		const admin = new FakeAdmin()
		admin.text = SCHEMA
		render(<Workspace api={new InheritedApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('domain')).toBeTruthy())
		unfold(row('domain'))
		fireEvent.click(await rowSoon('Entities'))
		fireEvent.click(await rowSoon('Customers'))
		return waitFor(() => { const v = document.querySelector('[role=tabpanel]:not([hidden]) .lw-entity-view'); expect(v).toBeTruthy(); return v as HTMLElement })
	}

	test('its view: extends Audited, and where each property comes from', async () => {
		const view = await openCustomers()
		await within(view).findByText('extends Audited')
		fireEvent.click(within(view).getByRole('tab', { name: /^Properties/ }))
		const table = view.querySelector('.lw-form-table') as HTMLElement
		expect([...table.querySelectorAll('th')].map(th => th.textContent).at(-1)).toBe('Inherited')
		const origin = (name: string) => [...table.querySelectorAll('tbody tr')].find(tr => tr.children[1]?.textContent === name)?.lastElementChild?.textContent
		expect(origin('id')).toBe('')
		expect(origin('createdBy')).toBe('redefines Audited')
		expect(origin('createdAt')).toBe('Audited')
	})

	test('its form: the inherited ones read only, apart; the own ones editable, the redefined one says so', async () => {
		const view = await openCustomers()
		await press('Edit')
		const form = await waitFor(() => { const f = document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms'); expect(f).toBeTruthy(); return f as HTMLElement })
		await waitFor(() => expect(tool('Edit').disabled).toBe(true))
		expect(within(form).getAllByRole('tab').map(t => t.textContent).slice(0, 2)).toEqual(['Information', 'Properties (2 + 1)'])
		fireEvent.click(within(form).getByRole('tab', { name: 'Properties (2 + 1)' }))
		const inherited = within(form).getByRole('group', { name: 'properties Inherited from Audited' })
		expect(inherited.textContent).toContain('Read only here: it is changed in Audited.')
		const name = within(inherited).getByRole('textbox', { name: 'createdAt name' }) as HTMLInputElement
		expect(name.readOnly).toBe(true)
		expect(within(inherited).queryByRole('button', { name: /^remove/ })).toBeNull()
		expect(within(inherited).queryByRole('button', { name: 'Add' })).toBeNull()
		// the own ones: editable, the redefined one with its note
		const own = within(form).getByRole('table', { name: 'properties' })
		expect((within(own).getByRole('textbox', { name: 'id name' }) as HTMLInputElement).readOnly).toBe(false)
		expect(within(own).getByText('redefines Audited')).toBeTruthy()
		expect(within(own).queryByRole('textbox', { name: 'createdAt name' })).toBeNull()
	})

	// the abstract isn't in the completed domain: its view is made from the lambdaORM.yaml, as an entity's
	const viewOf = (name: string) => waitFor(() => {
		const v = document.querySelector('[role=tabpanel]:not([hidden]) .lw-entity-view')
		expect(v?.querySelector('.lw-entity-title')?.textContent).toBe(name)
		return v as HTMLElement
	})
	const formOf = (name: string) => waitFor(() => {
		const f = document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms')
		expect(f?.textContent).toContain(`Entities / ${name}`)
		return f as HTMLElement
	})

	test('its view opens the view of the abstract it extends: the same, without data nor diagram; Edit as an entity', async () => {
		const view = await openCustomers()
		fireEvent.click(await within(view).findByRole('button', { name: 'extends Audited' }))
		const abstract = await viewOf('Audited')
		expect(within(abstract).getByText('abstract')).toBeTruthy()
		expect(within(abstract).getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'Properties (2)', 'Relations (0)', 'Keys and indexes', 'Constraints (0)', 'Extended by (1)'])
		fireEvent.click(within(abstract).getByRole('tab', { name: 'Properties (2)' }))
		expect(within(abstract).queryByRole('button', { name: 'Query' })).toBeNull()
		const table = abstract.querySelector('.lw-form-table') as HTMLElement
		expect([...table.querySelectorAll('tbody tr')].map(tr => [tr.children[1]?.textContent, tr.children[2]?.textContent])).toEqual([['createdAt', 'dateTime'], ['createdBy', 'string']])
		await press('Edit')
		const form = await formOf('Audited')
		await waitFor(() => expect(tool('Edit').disabled).toBe(true))
		// in the tab its view was in
		expect(within(form).getByRole('tab', { name: /^Properties/ }).getAttribute('aria-selected')).toBe('true')
		fireEvent.click(within(form).getByRole('tab', { name: 'Information' }))
		expect((within(form).getByRole('checkbox', { name: 'abstract' }) as HTMLInputElement).checked).toBe(true)
	})

	test('its form opens the form of the abstract in a tab of its own, keeping what is being edited', async () => {
		const view = await openCustomers()
		await press('Edit')
		const form = await formOf('Customers')
		fireEvent.click(await within(form).findByRole('tab', { name: 'Properties (2 + 1)' }))
		fireEvent.click(within(within(form).getByRole('group', { name: 'properties Inherited from Audited' })).getByRole('button', { name: 'Open Audited' }))
		await formOf('Audited')
		expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Customers'), expect.stringContaining('Audited')]))
	})

	const openDomain = async () => {
		const admin = new FakeAdmin()
		admin.text = SCHEMA
		render(<Workspace api={new InheritedApi()} admin={admin} store={new MemoryWorkspaceStore([], true)} history={false} locale="en" refreshMs={0} />)
		await waitFor(() => expect(row('domain')).toBeTruthy())
		unfold(row('domain'))
		return admin
	}

	test('the domain lists its abstracts apart, from the lambdaORM.yaml, by name', async () => {
		const admin = await openDomain()
		admin.text = 'domain:\n  entities:\n    - { name: Located, abstract: true, extends: Audited }\n    - { name: Customers, extends: Catalog }\n    - { name: Audited, abstract: true }\n    - { name: Catalog, abstract: true, extends: Audited }\n'
		fireEvent.click(await rowSoon('Abstracts'))
		await rowSoon('Located')
		const names = screen.getAllByRole('treeitem').map(r => r.querySelector('.lw-tree-label')?.textContent)
		// in the domain the abstract ones go first: the entities extend them
		const sections = names.filter(n => ['Abstracts', 'Entities', 'Enums'].includes(n ?? ''))
		expect(sections).toEqual(['Abstracts', 'Entities', 'Enums'])
		const at = names.indexOf('Abstracts')
		expect(names.slice(at + 1, at + 4)).toEqual(['Audited', 'Catalog', 'Located'])
	})

	test('the domain lists its abstracts apart, as its entities: each opens its view, unfolded its properties', async () => {
		await openDomain()
		fireEvent.click(await rowSoon('Entities'))
		await rowSoon('Customers')
		expect(row('Audited')).toBeFalsy()
		fireEvent.click(await rowSoon('Abstracts'))
		fireEvent.click(await rowSoon('Audited'))
		await viewOf('Audited')
		unfold(row('Audited'))
		fireEvent.click(await rowSoon('Properties (2)'))
		// each with the icon of its type (its whole type as its title) before its name, as an entity's
		await waitFor(() => expect(screen.getAllByRole('treeitem').map(r => r.querySelector('.lw-tree-label')?.textContent)).toEqual(expect.arrayContaining(['dateTimecreatedAt', 'string(128)createdBy'])))
	})

	test('an abstract one lists the entities that extend it, also through another abstract one; each opens its view', async () => {
		const admin = await openDomain()
		admin.text = 'domain:\n  entities:\n    - { name: Audited, abstract: true, properties: [{ name: createdAt, type: dateTime }] }\n    - { name: Located, abstract: true, extends: Audited, properties: [{ name: locationId }] }\n    - { name: Zones, extends: Located, properties: [{ name: code }] }\n    - { name: Customers, extends: Audited, properties: [{ name: id }] }\n    - { name: Areas, extends: Located, properties: [{ name: code }] }\n    - { name: Notes, properties: [{ name: id }] }\n'
		fireEvent.click(await rowSoon('Abstracts'))
		fireEvent.click(await rowSoon('Audited'))
		const view = await viewOf('Audited')
		fireEvent.click(within(view).getByRole('tab', { name: 'Extended by (4)' }))
		const table = within(view).getByRole('table', { name: 'Extended by' })
		expect([...table.querySelectorAll('tbody tr')].map(tr => [tr.children[1].textContent, tr.children[2].textContent])).toEqual([
			['Areas', 'Located'], ['Customers', 'Audited'], ['Located abstract', 'Audited'], ['Zones', 'Located']
		])
		fireEvent.click(within(table).getAllByRole('button', { name: 'Located' })[0])
		await viewOf('Located')
	})

	test('a new abstract goes to domain.abstracts (λORM ≥ 5): no abstract to check there', async () => {
		const admin = await openDomain()
		fireEvent.click(within(await rowSoon('Abstracts')).getByRole('button', { name: 'New in Abstracts' }))
		const form = await waitFor(() => { const f = document.querySelector('[role=tabpanel]:not([hidden]) .lw-schema-forms'); expect(f).toBeTruthy(); return f as HTMLElement })
		expect(within(form).queryByRole('checkbox', { name: 'abstract' })).toBeNull()
		fireEvent.change(within(form).getByLabelText('name'), { target: { value: 'Located' } })
		fireEvent.change(within(form).getByLabelText('extends'), { target: { value: 'Audited, Tagged' } })
		await press('Save')
		await waitFor(() => expect(admin.patches[0]).toMatchObject({ op: 'add', at: ['domain', 'abstracts'], value: { name: 'Located', extends: ['Audited', 'Tagged'] } }))
	})
})
