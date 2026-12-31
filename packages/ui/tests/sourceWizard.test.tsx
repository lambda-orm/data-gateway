// The wizard of a source (docs/SOURCE.md §11): what is chosen of the tables of its database, and its four steps: nothing
// is written until the last one, and a password goes to the .env, not to the lambdaORM.yaml.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SourceWizard } from '../src/components/SourceWizard'
import { AdminApiPort, SourceStructure } from '../src/application/ports'
import { emptyChoice, flipTable, knownTables, newColumns, relatedTables, selectionOf, withColumns } from '../src/domain/sourceWizard'
import { schemaWizardMessagesOf } from '../src/domain/schemaWizardI18n'
import { sourceWizardMessagesOf } from '../src/domain/sourceWizardI18n'
import { RestAdminApi } from '../src/infrastructure/restAdminApi'

afterEach(cleanup)

const structure: SourceStructure = {
	source: 'rnacentral', dialect: 'PostgreSQL', mapping: 'default', stage: 'default', dbSchema: 'rnacen', readAt: '',
	entities: [
		{ name: 'Rnas', mapping: 'rna', primaryKey: ['urs'], properties: [{ name: 'urs', mapping: 'urs', dbType: 'varchar', length: 30, primaryKey: true }, { name: 'len', mapping: 'len', dbType: 'int4' }, { name: 'seqLong', mapping: 'seq_long', dbType: 'text' }] },
		{ name: 'Xrefs', mapping: 'xref', properties: [{ name: 'urs', mapping: 'urs' }, { name: 'ac', mapping: 'ac' }], relations: [{ name: 'rna', from: 'urs', entity: 'Rnas', to: 'urs' }] }
	]
}
const doc = {
	domain: { entities: [{ name: 'Rna', properties: [{ name: 'urs' }, { name: 'size' }] }] },
	infrastructure: {
		mappings: [{ name: 'm', entities: [{ name: 'Rna', mapping: 'rna', properties: [{ name: 'size', mapping: 'len' }] }] }],
		sources: [{ name: 'rnacentral', dialect: 'PostgreSQL', mapping: 'm' }], stages: [{ name: 'default', sources: [{ name: 'rnacentral' }] }]
	}
}

describe('what is chosen', () => {
	const [rna, xref] = structure.entities
	test('all the columns by default, always with the primary key; only what is left out is said', () => {
		let choice = flipTable(emptyChoice(), 'rna')
		expect(selectionOf(structure, choice, {})).toEqual({ entities: ['rna'] })
		choice = withColumns(choice, rna, ['len'])
		choice = { ...choice, names: { rna: ' Rna ', 'rna.len': 'size', 'rna.seq_long': 'sequence' }, tablePrefix: 'rnc_' }
		// the name of a column left out is not sent
		expect(selectionOf(structure, choice, {})).toEqual({ entities: ['rna'], columns: { rna: ['urs', 'len'] }, names: { rna: 'Rna', 'rna.len': 'size' }, tablePrefix: 'rnc_' })
	})
	test('of a table of the schema, only its new columns', () => {
		const known = knownTables(doc, 'rnacentral')
		expect(known).toEqual({ rna: { entity: 'Rna', columns: { urs: 'urs', len: 'size' } } })
		expect(newColumns(rna, known.rna)).toEqual(['seq_long'])
		expect(selectionOf(structure, flipTable(emptyChoice(), 'rna'), known)).toEqual({ entities: ['rna'], columns: { rna: ['seq_long'] } })
	})
	test('the tables it relates to that are not chosen', () => {
		const choice = flipTable(emptyChoice(), xref.mapping)
		expect(relatedTables(structure, choice, {})).toEqual(['rna'])
		expect(relatedTables(structure, choice, knownTables(doc, 'rnacentral'))).toEqual([])
	})
	test('every text in every language', () => {
		for (const locale of ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']) for (const text of [...Object.values(sourceWizardMessagesOf(locale)), ...Object.values(schemaWizardMessagesOf(locale))]) expect(text).toBeTruthy()
		expect(sourceWizardMessagesOf('es').title).toBe('Entidades desde una base de datos')
	})
})

const adminOf = () => {
	const calls = {
		readSchema: vi.fn(async () => ({ text: JSON.stringify(doc), version: 'v1' })),
		variables: vi.fn(async () => ({ variables: [] })),
		setVariables: vi.fn(async () => ({ variables: [] })),
		writeSchema: vi.fn(async () => ({ version: 'v2', issues: [] })),
		wizardStructure: vi.fn(async (_request: any) => structure),
		wizardPreview: vi.fn(async (_request: any) => ({
			text: 'the yaml', stage: 'default', source: 'rnacentral', mapping: 'default', warnings: ['without a primary key: Xrefs'],
			version: 'v1', entities: [{ name: 'Rnas', new: true, properties: 3 }],
			diff: { added: 1, removed: 0, hunks: [{ oldStart: 1, newStart: 1, lines: [{ op: '+', text: '- name: Rnas' }] }] }
		}))
	}
	return { admin: calls as unknown as AdminApiPort, calls }
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))

describe('the steps', () => {
	const open = async (admin: AdminApiPort, source?: string, onDone = vi.fn(), engine = 'PostgreSQL') => {
		render(<SourceWizard admin={admin} schema="shop" source={source} locale="en" onClose={vi.fn()} onDone={onDone} />)
		if (source) await waitFor(() => expect((screen.getByLabelText('source') as HTMLSelectElement).options.length).toBe(2))
		else {
			fireEvent.click(screen.getByRole('button', { name: 'Unknown' }))
			await waitFor(() => expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(false))
			next()
			// its engine, by its card: looked for, as it may be on another page
			type('Search by name, type or license', engine)
			fireEvent.click(screen.getByRole('button', { name: engine }))
		}
	}

	test('a new connection: nothing is written until the end, its password in a variable', async () => {
		const { admin, calls } = adminOf()
		const done = vi.fn()
		await open(admin, undefined, done)
		expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)
		type('host', 'db')
		// the name of a source of the schema is taken
		type('source name', 'rnacentral')
		expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)
		type('source name', 'rfam')
		type('password', 'secret')
		expect(screen.getByText(/ORM_RFAM_PASSWORD/)).toBeTruthy()
		next()
		fireEvent.click(await screen.findByLabelText('xref'))
		expect(screen.getByText(/not chosen/)).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Add them' }))
		next()
		// the primary key can't be left out
		fireEvent.click(await screen.findByRole('button', { name: /^rna/ }))
		expect((screen.getByLabelText('rna.urs') as HTMLInputElement).disabled).toBe(true)
		fireEvent.click(screen.getByLabelText('rna.seq_long'))
		next()
		await screen.findByText('without a primary key: Xrefs')
		const asked = calls.wizardPreview.mock.calls[0][0]
		expect(asked).toMatchObject({ schema: 'shop', source: { name: 'rfam', connection: { host: 'db', password: '${ORM_RFAM_PASSWORD}' } }, entities: ['xref', 'rna'], columns: { rna: ['urs', 'len'] } })
		expect(asked.variables).toEqual({ ORM_RFAM_PASSWORD: 'secret' })
		expect(calls.setVariables).not.toHaveBeenCalled()
		expect(calls.writeSchema).not.toHaveBeenCalled()
		fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
		await waitFor(() => expect(done).toHaveBeenCalled())
		expect(calls.setVariables).toHaveBeenCalledWith('shop', { set: { ORM_RFAM_PASSWORD: 'secret' } })
		expect(calls.writeSchema).toHaveBeenCalledWith('shop', 'the yaml', 'v1')
	})

	test('a REST API: its OpenAPI document by its URL or a file, and where it is, from the document', async () => {
		const { admin, calls } = adminOf()
		const found: SourceStructure = {
			...structure, dialect: 'Http', url: 'https://api.shop/v1', warnings: ['the API gives these in pages'],
			entities: [{ name: 'Customers', mapping: '/customers', primaryKey: ['id'], properties: [{ name: 'id', mapping: 'id', type: 'integer', primaryKey: true }] }]
		}
		calls.wizardStructure.mockResolvedValue(found)
		await open(admin, undefined, undefined, 'REST API (OpenAPI)')
		type('source name', 'crm')
		const able = () => !(screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled
		expect(able()).toBe(false)
		type('openapi', 'https://api.shop/openapi.json')
		expect(able()).toBe(true)
		next()
		expect(await screen.findByText('the API gives these in pages')).toBeTruthy()
		expect(calls.wizardStructure.mock.calls[0][0]).toMatchObject({ source: { name: 'crm', dialect: 'Http' }, openapi: { url: 'https://api.shop/openapi.json' } })
		fireEvent.click(screen.getByLabelText('/customers'))
		// back: the url of the connection is the one of the document, and it is not read again
		fireEvent.click(screen.getByRole('button', { name: 'Back' }))
		expect((screen.getByLabelText('url') as HTMLInputElement).value).toBe('https://api.shop/v1')
		next()
		await screen.findByLabelText('/customers')
		expect(calls.wizardStructure).toHaveBeenCalledTimes(1)
		next()
		await screen.findByRole('button', { name: /customers/ })
		next()
		await screen.findByText(/the API is not called/)
		expect(calls.wizardPreview.mock.calls[0][0]).toMatchObject({ source: { connection: { url: 'https://api.shop/v1' } }, openapi: { url: 'https://api.shop/openapi.json' }, entities: ['/customers'] })
	})

	test('the engines: 20 by page, with their license; they are looked for by name, kind and license', async () => {
		const { admin } = adminOf()
		await open(admin)
		fireEvent.click(screen.getByRole('button', { name: 'Choose another' }))
		const cards = () => screen.getAllByRole('listitem').filter(li => li.closest('.lw-known-cards'))
		expect(cards()).toHaveLength(20)
		expect(screen.getByRole('button', { name: 'PostgreSQL' }).getAttribute('aria-pressed')).toBe('true')
		fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
		expect(screen.queryByRole('button', { name: 'PostgreSQL' })).toBeNull()
		const search = (text: string) => type('Search by name, type or license', text)
		search('key-value bsd')
		expect(cards()).toHaveLength(1)
		expect(cards()[0].textContent).toContain('BSD-3-Clause')
		expect(cards()[0].textContent).toContain('Open source')
		expect(screen.getByRole('link', { name: 'Website: Valkey' }).getAttribute('href')).toBe('https://valkey.io')
		search('no such engine')
		expect(screen.getByText('No engine has that.')).toBeTruthy()
	})

	test('an engine without tables to read: only its source is added, its token in a variable', async () => {
		const { admin, calls } = adminOf()
		calls.wizardPreview.mockResolvedValue({ text: 'the yaml', stage: 'default', source: 'metrics', mapping: 'metrics', warnings: [], version: 'v1', entities: [], diff: { added: 1, removed: 0, hunks: [] } })
		await open(admin, undefined, undefined, 'InfluxDB 3')
		type('source name', 'metrics')
		type('url', 'http://influx:8181')
		type('token', 'abc')
		expect(screen.getByText(/ORM_METRICS_TOKEN/)).toBeTruthy()
		expect(screen.getByText(/only its source is added/)).toBeTruthy()
		next()
		await screen.findByText(/no database is read/)
		expect(calls.wizardStructure).not.toHaveBeenCalled()
		const asked = calls.wizardPreview.mock.calls[0][0]
		expect(asked).toMatchObject({ onlySource: true, source: { name: 'metrics', dialect: 'InfluxDB', connection: { url: 'http://influx:8181', token: '${ORM_METRICS_TOKEN}' } }, variables: { ORM_METRICS_TOKEN: 'abc' } })
		expect(asked.entities).toBeUndefined()
	})

	test('a document from a file, that doesn\'t say where the API is', async () => {
		const { admin, calls } = adminOf()
		calls.wizardStructure.mockResolvedValue({ ...structure, dialect: 'Http' })
		await open(admin, undefined, undefined, 'REST API (OpenAPI)')
		type('source name', 'crm')
		const file = Object.assign(new File(['x'], 'shop.yaml'), { text: async () => 'openapi: 3.0.0' })
		fireEvent.change(screen.getByLabelText('openapi file'), { target: { files: [file] } })
		await waitFor(() => expect((screen.getByLabelText('openapi') as HTMLInputElement).value).toBe('shop.yaml'))
		next()
		expect(await screen.findByText(/fill in the url of the connection/)).toBeTruthy()
		type('url', 'https://api.shop')
		next()
		await screen.findByLabelText('rna')
		expect(calls.wizardStructure.mock.calls[1][0]).toMatchObject({ source: { connection: { url: 'https://api.shop' } }, openapi: { text: 'openapi: 3.0.0' } })
	})

	test('back keeps what was chosen; the database is read again only when the source changes', async () => {
		const { admin, calls } = adminOf()
		await open(admin, 'rnacentral')
		next()
		fireEvent.click(await screen.findByLabelText('rna'))
		fireEvent.click(screen.getByRole('button', { name: 'Back' }))
		next()
		expect((await screen.findByLabelText('rna') as HTMLInputElement).checked).toBe(true)
		expect(calls.wizardStructure).toHaveBeenCalledTimes(1)
	})

	test('a source of the schema: what the schema has of it marked, written with the version read', async () => {
		const { admin, calls } = adminOf()
		const done = vi.fn()
		await open(admin, 'rnacentral', done)
		expect((screen.getByLabelText('source') as HTMLSelectElement).value).toBe('rnacentral')
		next()
		expect(await screen.findByText(/in the schema · 1 new columns/)).toBeTruthy()
		fireEvent.click(screen.getByLabelText('rna'))
		next()
		expect((await screen.findByLabelText('rna.len') as HTMLInputElement).disabled).toBe(true)
		next()
		fireEvent.click(await screen.findByRole('button', { name: 'Apply' }))
		await waitFor(() => expect(done).toHaveBeenCalled())
		expect(calls.wizardPreview.mock.calls[0][0]).toMatchObject({ schema: 'shop', source: { name: 'rnacentral' }, columns: { rna: ['seq_long'] } })
		expect(calls.writeSchema).toHaveBeenCalledWith('shop', 'the yaml', 'v1')
		expect(calls.setVariables).not.toHaveBeenCalled()
	})

	test('a database that can\'t be read: said, in its step', async () => {
		const { admin, calls } = adminOf()
		calls.wizardStructure.mockRejectedValue(new Error('no password'))
		await open(admin, 'rnacentral')
		next()
		expect((await screen.findByRole('alert')).textContent).toBe('no password')
		expect(screen.getByLabelText('source')).toBeTruthy()
	})
})

describe('a known product', () => {
	const PROJECT = {
		name: 'RNA',
		description: 'Its queries',
		content: [{ name: 'Main', type: 'folder', content: [
			{ name: 'all', type: 'query', signature: 'rna.all()', body: 'LabRnas', ok: true },
			{ name: 'refs', type: 'query', signature: 'rna.refs(id:string)', body: 'Xrefs', ok: false, error: 'the entity Xrefs is not chosen' }
		] }]
	}
	const knownAdmin = () => {
		const { admin, calls } = adminOf()
		const more = {
			knownSchemas: vi.fn(async () => [
				{ name: 'keycloak', version: '26.0.0', category: 'identity', description: 'Keycloak 26.0.0 — Identidad y acceso único (PostgreSQL, MySQL)' },
				{ name: 'rna_db', version: '1.0', category: 'science_bio', description: 'RNA DB 1.0 — Secuencias (PostgreSQL)' },
				{ name: 'rna_db', version: '2.0', category: 'science_bio', description: 'RNA DB 2.0 — Secuencias génicas (PostgreSQL, SQLite)', website: 'https://rna.example', repository: 'javascript:alert(1)', license: 'Apache-2.0', icon: '<svg xmlns="http://www.w3.org/2000/svg"/>', prefix: 'Rna' }
			]),
			knownSchema: vi.fn(async (name: string, version?: string) => ({ name, version: version ?? '2.0', category: 'science_bio', description: '', dialects: [{ dialect: 'PostgreSQL', entities: 2 }, { dialect: 'SQLjs', entities: 2 }] })),
			knownProject: vi.fn(async (_request: any) => PROJECT),
			createProject: vi.fn(async () => ({ name: 'RNA', file: 'projects/RNA.yaml', version: 'v3' }))
		}
		Object.assign(admin, more)
		return { admin, calls: { ...calls, ...more } }
	}

	test('its sample data: marked in the catalogue, chosen in the place of its database, made before the schema is written', async () => {
		localStorage.clear()
		const { admin, calls } = knownAdmin()
		const all = await calls.knownSchemas()
		calls.knownSchemas.mockResolvedValue(all.map(s => s.name === 'rna_db' ? { ...s, dialects: ['PostgreSQL', 'Mock'] } : s))
		const one = calls.knownSchema.getMockImplementation()!
		calls.knownSchema.mockImplementation(async (name: string, version?: string) => ({ ...await one(name, version), mock: { entities: 2 } }))
		const createMock = vi.fn(async (_schema: string, _known: unknown) => ({ connection: { file: '/w/shop/data/mock/rna_db-2.0.sqlite' }, created: true }))
		Object.assign(admin, { createMock })
		const done = vi.fn()
		render(<SourceWizard admin={admin} schema="shop" locale="en" onClose={vi.fn()} onDone={done} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Known' }))
		// marked; and only those that have it
		expect(within((await screen.findByRole('button', { name: 'RNA DB' })).closest('li')!).getByText('Mock')).toBeTruthy()
		expect(within(screen.getByRole('button', { name: 'Keycloak' }).closest('li')!).queryByText('Mock')).toBeNull()
		fireEvent.click(screen.getByLabelText('Mock (sample data) (1)'))
		expect(screen.queryByRole('button', { name: 'Keycloak' })).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'RNA DB' }))
		// its database unless the sample data is chosen: then there is no dialect nor connection to give
		expect(await screen.findByLabelText('dialect')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Mock (sample data)' }))
		expect(screen.queryByLabelText('dialect')).toBeNull()
		type('Prefix of its entities', 'Lab')
		next()
		await screen.findByRole('button', { name: 'Columns: rna' })
		fireEvent.click(screen.getAllByRole('button', { name: 'All' })[0])
		next()
		await screen.findByLabelText('rna.refs')
		next()
		expect(await screen.findByText(/a SQLite with the sample data is made/)).toBeTruthy()
		const asked = calls.wizardPreview.mock.calls[0][0]
		expect(asked.source).toEqual({ name: 'rna_db' })
		expect(asked.known).toEqual({ name: 'rna_db', version: '2.0', dialect: 'Mock' })
		expect(createMock).not.toHaveBeenCalled()
		fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
		await waitFor(() => expect(done).toHaveBeenCalled())
		expect(createMock).toHaveBeenCalledWith('shop', { name: 'rna_db', version: '2.0' })
		expect(createMock.mock.invocationCallOrder[0]).toBeLessThan(calls.writeSchema.mock.invocationCallOrder[0])
	})

	test('a public source: marked in the catalogue, and its connection is proposed', async () => {
		localStorage.clear()
		const { admin, calls } = knownAdmin()
		const all = await calls.knownSchemas()
		calls.knownSchemas.mockResolvedValue(all.map(s => s.name === 'rna_db' ? { ...s, public: true } : s))
		const one = calls.knownSchema.getMockImplementation()!
		const connection = { host: 'db.rna.example', port: 5432, database: 'rna' }
		calls.knownSchema.mockImplementation(async (name: string, version?: string) => {
			const found = await one(name, version)
			return name === 'rna_db' ? { ...found, dialects: [{ dialect: 'PostgreSQL', entities: 2, connection }] } : found
		})
		render(<SourceWizard admin={admin} schema="shop" locale="en" onClose={vi.fn()} onDone={vi.fn()} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Known' }))
		// marked; and only those that are
		expect(within((await screen.findByRole('button', { name: 'RNA DB' })).closest('li')!).getByText('Public')).toBeTruthy()
		expect(within(screen.getByRole('button', { name: 'Keycloak' }).closest('li')!).queryByText('Public')).toBeNull()
		fireEvent.click(screen.getByLabelText('Public sources (1)'))
		expect(screen.queryByRole('button', { name: 'Keycloak' })).toBeNull()
		fireEvent.click(screen.getByRole('button', { name: 'RNA DB' }))
		await screen.findByLabelText('dialect')
		next()
		await screen.findByRole('button', { name: 'Columns: rna' })
		fireEvent.click(screen.getAllByRole('button', { name: 'All' })[0])
		next()
		await screen.findByLabelText('rna.refs')
		next()
		// nothing to fill in, nor left for later
		expect(await screen.findByText(/the connection that whoever runs it publishes/)).toBeTruthy()
		expect((screen.getByLabelText('Leave the connection for later') as HTMLInputElement).checked).toBe(false)
		next()
		await waitFor(() => expect(calls.wizardPreview).toHaveBeenCalled())
		expect(calls.wizardPreview.mock.calls[0][0]).toMatchObject({ source: { name: 'rna_db', dialect: 'PostgreSQL', connection }, known: { name: 'rna_db', version: '2.0', dialect: 'PostgreSQL' } })
	})

	test('a gateway that marks it but can\'t make it: its database, as before', async () => {
		localStorage.clear()
		const { admin, calls } = knownAdmin()
		const one = calls.knownSchema.getMockImplementation()!
		calls.knownSchema.mockImplementation(async (name: string, version?: string) => ({ ...await one(name, version), mock: { entities: 2 } }))
		render(<SourceWizard admin={admin} schema="shop" locale="en" onClose={vi.fn()} onDone={vi.fn()} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Known' }))
		fireEvent.click(await screen.findByRole('button', { name: 'RNA DB' }))
		expect(await screen.findByLabelText('dialect')).toBeTruthy()
		expect(screen.queryByRole('button', { name: 'Mock (sample data)' })).toBeNull()
	})

	test('chosen in cards or in a list, its version and database, its entities, its project, without its connection', async () => {
		localStorage.clear()
		const { admin, calls } = knownAdmin()
		const done = vi.fn()
		render(<SourceWizard admin={admin} schema="shop" locale="en" onClose={vi.fn()} onDone={done} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Known' }))
		// one by product, with its newest version; searched without accents, in its name, category and description
		expect(await screen.findByRole('button', { name: 'Keycloak' })).toBeTruthy()
		const search = screen.getByRole('searchbox')
		fireEvent.change(search, { target: { value: 'genicas SCIENCE' } })
		expect(screen.queryByRole('button', { name: 'Keycloak' })).toBeNull()
		const card = screen.getByRole('button', { name: 'RNA DB' }).closest('li')!
		expect(card.textContent).toContain('2.0 · +1')
		// its logo in an image, its links in another tab; only those of the web
		expect(card.querySelector('img')!.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
		expect(within(card).getByTitle('License: Apache-2.0').textContent).toBe('Apache-2.0')
		expect(within(card).getAllByRole('link').map(a => [a.getAttribute('href'), a.getAttribute('rel')])).toEqual([['https://rna.example', 'noopener noreferrer']])
		fireEvent.click(screen.getByRole('button', { name: 'List' }))
		expect(within(screen.getByRole('table', { name: 'Known' })).getAllByRole('row')).toHaveLength(2)
		fireEvent.click(screen.getByRole('button', { name: 'RNA DB' }))
		// its version and its database, of the ones it has
		const version = await screen.findByLabelText('Version') as HTMLSelectElement
		expect([...version.options].map(o => o.value)).toEqual(['2.0', '1.0'])
		expect([...(screen.getByLabelText('dialect') as HTMLSelectElement).options].map(o => o.textContent)).toEqual(['PostgreSQL · 2 entities', 'SQLite · 2 entities'])
		expect((screen.getByLabelText('source name') as HTMLInputElement).value).toBe('rna_db')
		fireEvent.change(screen.getByLabelText('dialect'), { target: { value: 'SQLjs' } })
		const prefix = screen.getByLabelText('Prefix of its entities') as HTMLInputElement
		// empty until one wants it: the suggested one, by a click
		expect(prefix.value).toBe('')
		fireEvent.click(screen.getByRole('button', { name: 'Use Rna, the suggested one' }))
		expect(prefix.value).toBe('Rna')
		expect(screen.queryByRole('button', { name: /the suggested one/ })).toBeNull()
		fireEvent.change(prefix, { target: { value: '' } })
		next()
		// its entities and its properties, in one step
		fireEvent.click(await screen.findByRole('button', { name: 'Columns: rna' }))
		fireEvent.click(screen.getByLabelText('rna.seq_long'))
		const table = screen.getByRole('checkbox', { name: 'rna' }) as HTMLInputElement
		expect(table.checked).toBe(true)
		fireEvent.click(table)
		fireEvent.click(screen.getAllByRole('button', { name: 'All' })[0])
		// one would be called as an entity of another source: a prefix for all of them
		type('Entity rna', 'Rna')
		expect(screen.getByText(/already has entities/)).toBeTruthy()
		expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true)
		type('Prefix of its entities', '1 Lab-')
		expect(screen.queryByText(/already has entities/)).toBeNull()
		expect(screen.getByText(/2 of 2/)).toBeTruthy()
		next()
		// a query whose plan can't be made can't be added
		const refs = await screen.findByLabelText('rna.refs') as HTMLInputElement
		expect(refs.disabled).toBe(true)
		expect(screen.getByText(/the entity Xrefs is not chosen/)).toBeTruthy()
		expect(calls.knownProject.mock.calls[0][0]).toMatchObject({ known: { name: 'rna_db', version: '2.0', dialect: 'SQLjs' }, entityPrefix: 'Lab' })
		fireEvent.click(screen.getByRole('button', { name: 'All' }))
		expect(refs.checked).toBe(false)
		next()
		// the connection, for later
		expect((screen.getByLabelText(/for later/) as HTMLInputElement).checked).toBe(true)
		next()
		expect(await screen.findByText('Project RNA: 1 queries')).toBeTruthy()
		const asked = calls.wizardPreview.mock.calls[0][0]
		expect(asked.source).toEqual({ name: 'rna_db' })
		expect(asked).toMatchObject({ known: { name: 'rna_db', version: '2.0', dialect: 'SQLjs' }, entityPrefix: 'Lab' })
		// its project fails once: the schema is not written again
		calls.createProject.mockRejectedValueOnce(new Error('busy'))
		fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
		expect((await screen.findByRole('alert')).textContent).toBe('busy')
		fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
		await waitFor(() => expect(done).toHaveBeenCalled())
		expect(calls.writeSchema).toHaveBeenCalledTimes(1)
		expect(calls.createProject).toHaveBeenLastCalledWith('shop', { name: 'RNA', description: 'Its queries', content: [{ name: 'Main', type: 'folder', content: [{ name: 'all', type: 'query', signature: 'rna.all()', body: 'LabRnas' }] }] })
	})

	test('by pages: a search starts at the first one, and back from the version, the page of the one chosen', async () => {
		localStorage.clear()
		const { admin, calls } = knownAdmin()
		calls.knownSchemas.mockResolvedValue(Array.from({ length: 60 }, (_, i) => String(i + 1).padStart(2, '0')).map(n => ({ name: `p${n}`, version: '1.0', category: n === '60' ? 'crm' : 'identity', description: `P${n} 1.0 — Product (PostgreSQL)` })))
		render(<SourceWizard admin={admin} schema="shop" locale="en" onClose={vi.fn()} onDone={vi.fn()} />)
		fireEvent.click(await screen.findByRole('button', { name: 'Known' }))
		const pager = within(await screen.findByRole('navigation', { name: 'Pages' }))
		const cards = () => screen.getAllByRole('button', { name: /^P\d\d$/ }).map(b => b.textContent)
		expect(cards()).toHaveLength(24)
		expect(pager.getByText('1–24 of 60')).toBeTruthy()
		expect((pager.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(pager.getByRole('button', { name: 'Page 3' }))
		expect(cards()[0]).toBe('P49')
		expect(pager.getByText('49–60 of 60')).toBeTruthy()
		expect((pager.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true)
		// what is found is in every page
		fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'crm' } })
		expect(cards()).toEqual(['P60'])
		expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull()
		fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
		expect(cards()[0]).toBe('P01')
		// one of the second page: back to it, by the step that is done
		fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
		fireEvent.click(screen.getByRole('button', { name: 'P30' }))
		await screen.findByLabelText('Version')
		const steps = screen.getAllByRole('listitem').filter(li => li.closest('.lw-steps'))
		expect(steps.map(li => li.getAttribute('aria-current'))).toEqual([null, 'step', null, null, null, null])
		fireEvent.click(within(steps[0]).getByRole('button', { name: 'Origin' }))
		expect(cards()[0]).toBe('P25')
		// more by page: the first one shown stays in sight, and it is kept
		fireEvent.change(screen.getByLabelText('Per page'), { target: { value: '48' } })
		expect(cards()).toHaveLength(48)
		expect(cards()).toContain('P25')
		expect(localStorage.getItem('lambdaorm.knownSchemas.pageSize')).toBe('48')
	})
})

test('the structure of a source, as the gateway in Rust answers it (by mapping)', async () => {
	const answer = { source: 's', stage: 'default', readAt: '', mappings: [{ name: 'm', dbSchema: 'rnacen', entities: structure.entities }] }
	const fetch = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } }))
	const api = new RestAdminApi('http://x', () => ({}), fetch)
	expect(await api.sourceStructure('shop', 's')).toMatchObject({ mapping: 'm', dbSchema: 'rnacen', entities: structure.entities })
})
