// The wizard of a source (docs/SOURCE.md §11): what is chosen of the tables of its database, and its four steps: nothing
// is written until the last one, and a password goes to the .env, not to the lambdaORM.yaml.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SourceWizard } from '../src/components/SourceWizard'
import { AdminApiPort, SourceStructure } from '../src/application/ports'
import { emptyChoice, flipTable, knownTables, newColumns, relatedTables, selectionOf, withColumns } from '../src/domain/sourceWizard'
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
		for (const locale of ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']) for (const text of Object.values(sourceWizardMessagesOf(locale))) expect(text).toBeTruthy()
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
	const open = async (admin: AdminApiPort, source?: string, onDone = vi.fn()) => {
		render(<SourceWizard admin={admin} schema="shop" source={source} locale="en" onClose={vi.fn()} onDone={onDone} />)
		await waitFor(() => expect((screen.getByLabelText('source') as HTMLSelectElement).options.length).toBe(2))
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

test('the structure of a source, as the gateway in Rust answers it (by mapping)', async () => {
	const answer = { source: 's', stage: 'default', readAt: '', mappings: [{ name: 'm', dbSchema: 'rnacen', entities: structure.entities }] }
	const fetch = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } }))
	const api = new RestAdminApi('http://x', () => ({}), fetch)
	expect(await api.sourceStructure('shop', 's')).toMatchObject({ mapping: 'm', dbSchema: 'rnacen', entities: structure.entities })
})
