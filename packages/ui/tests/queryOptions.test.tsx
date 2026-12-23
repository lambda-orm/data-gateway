// The options of a query as a form: the JSON stays what is kept (read and written by domain/queryOptions), the form
// offers the stages of the schema (not its views: the gateway decides the view), says what is valid, keeps what it doesn't know, and can be written as JSON.
import React, { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { optionsFieldsOf, optionsTextOf, validCount, validSize, tracedIn, withTrace, EMPTY_OPTIONS } from '../src/domain/queryOptions'
import { OptionsForm } from '../src/components/OptionsForm'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

describe('the options as fields', () => {
	test('read: the known ones as fields, the others kept; an invalid text says so', () => {
		const read = optionsFieldsOf('{"stage":"test","chunkSize":500,"tryAllCan":true,"includeNull":true,"headers":[["tenant","a"]],"timeout":2000,"other":{"x":1}}')
		expect(read.fields).toEqual({ ...EMPTY_OPTIONS, stage: 'test', chunkSize: '500', tryAllCan: 'true', includeNull: 'true', headers: [['tenant', 'a']], timeout: '2000' })
		// λORM ≥ 5: includeNull and includeEmpty, written only when said
		expect(JSON.parse(optionsTextOf({ ...EMPTY_OPTIONS, includeNull: 'true', includeEmpty: 'false' }))).toEqual({ includeNull: true, includeEmpty: false })
		expect(read.extra).toEqual({ other: { x: 1 } })
		// the view: one of those of the roles of the credential (data-gateway 4.4)
		expect(optionsFieldsOf('{"view":"public"}').fields.view).toBe('public')
		expect(JSON.parse(optionsTextOf({ ...EMPTY_OPTIONS, view: 'support' }))).toEqual({ view: 'support' })
		expect(optionsFieldsOf('').fields).toEqual(EMPTY_OPTIONS)
		expect(optionsFieldsOf('{ nope').error).toBe('invalid')
		expect(optionsFieldsOf('[1]').error).toBe('invalid')
	})

	test('write: only what has a value, numbers only when valid, the kept ones too', () => {
		expect(optionsTextOf(EMPTY_OPTIONS)).toBe('{}')
		expect(JSON.parse(optionsTextOf({ ...EMPTY_OPTIONS, stage: ' test ', chunkSize: '500', tryAllCan: 'false', headers: [['tenant', 'a'], ['', 'ignored']] }, { other: 1 })))
			.toEqual({ other: 1, stage: 'test', chunkSize: 500, tryAllCan: false, headers: [['tenant', 'a']] })
		// a number being typed, not valid yet, is left out (the form keeps it and says what is valid)
		expect(JSON.parse(optionsTextOf({ ...EMPTY_OPTIONS, chunkSize: '5a', timeout: '0' }))).toEqual({})
		expect(validCount('')).toBe(true)
		expect(validCount('12')).toBe(true)
		expect(validCount('0')).toBe(false)
		expect(validCount('-3')).toBe(false)
		expect(validCount('1.5')).toBe(false)
	})
})

describe('every option of λORM the workbench can give', () => {
	test('read and written: the reads, the connections, the transaction, the trace and the script', () => {
		const all = { maxRows: 100, includeCacheSize: 0, transactional: false, maxConnections: 4, maxConnectionsPerSource: 2, trace: true, rollback: true }
		const read = optionsFieldsOf(JSON.stringify(all))
		expect(read.extra).toEqual({})
		expect(read.fields).toEqual({ ...EMPTY_OPTIONS, maxRows: '100', includeCacheSize: '0', transactional: 'false', maxConnections: '4', maxConnectionsPerSource: '2', trace: 'true', rollback: 'true' })
		expect(JSON.parse(optionsTextOf(read.fields))).toEqual(all)
		// includeCacheSize: 0 is none; the others are greater than 0
		expect(validSize('0')).toBe(true)
		expect(validSize('-1')).toBe(false)
		expect(JSON.parse(optionsTextOf({ ...EMPTY_OPTIONS, maxConnections: '0', includeCacheSize: '0' }))).toEqual({ includeCacheSize: 0 })
	})

	test('the trace of the check is the option trace: added and taken away, the others kept', () => {
		expect(withTrace('{"stage":"default"}', true)).toBe(JSON.stringify({ stage: 'default', trace: true }, null, 2))
		expect(tracedIn(withTrace('{}', true))).toBe(true)
		expect(withTrace(withTrace('{"stage":"default"}', true), false)).toBe(JSON.stringify({ stage: 'default' }, null, 2))
		expect(withTrace('{"trace":true}', false)).toBe('{}')
		// an invalid text stays as it is
		expect(withTrace('{ nope', true)).toBe('{ nope')
		expect(tracedIn('{ nope')).toBe(false)
	})
})

class ChoicesApi extends FakeApi {
	async stages () { return ['default', 'test'] }
}

/** The form with its JSON in a state, as the workbench keeps it */
const Harness: React.FC<{ initial: string, mode?: 'query' | 'script', onText?: (text: string) => void }> = ({ initial, mode = 'query', onText }) => {
	const [text, setText] = useState(initial)
	// one api, as the workbench keeps it (another one would read the stages again)
	const [api] = useState(() => new ChoicesApi())
	return <OptionsForm label="options" value={text} onChange={t => { setText(t); onText?.(t) }} api={api} schema="northwind/v1" mode={mode} theme="light" />
}

class RolesApi extends ChoicesApi {
	async whoami (schema: string) { return { name: 'ana', permissions: ['read'], schema, scripts: false, view: 'support', stage: 'default', views: ['support', 'public'], stages: ['default', 'reporting'], roles: ['analyst'] } }
}

describe('OptionsForm', () => {
	test('with roles (data-gateway 4.4): the stages and the views they allow', async () => {
		const texts: string[] = []
		const Roles: React.FC = () => {
			const [text, setText] = useState('{}')
			const [api] = useState(() => new RolesApi())
			return <OptionsForm label="options" value={text} onChange={t => { setText(t); texts.push(t) }} api={api} schema="shop" mode="query" theme="light" />
		}
		render(<Roles />)
		await waitFor(() => expect((screen.getByLabelText('options · stage') as HTMLElement).tagName).toBe('SELECT'))
		expect([...(screen.getByLabelText('options · stage') as HTMLSelectElement).options].map(o => o.value)).toEqual(['', 'default', 'reporting'])
		const view = screen.getByLabelText('options · view') as HTMLSelectElement
		expect([...view.options].map(o => o.value)).toEqual(['', 'support', 'public'])
		fireEvent.change(view, { target: { value: 'public' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ view: 'public' })
	})

	test('the view and the role in it, apart: the option view has both; without any, those of the credential', async () => {
		class ViewRolesApi extends ChoicesApi {
			async whoami (schema: string) { return { name: 'ana', permissions: ['read'], schema, scripts: false, view: 'science.curator', views: ['science.curator', 'science.visitor', 'crm.seller', 'default'], stage: 'default', stages: ['default'] } }
		}
		const texts: string[] = []
		const Roles: React.FC = () => {
			const [text, setText] = useState('{}')
			const [api] = useState(() => new ViewRolesApi())
			return <OptionsForm label="options" value={text} onChange={t => { setText(t); texts.push(t) }} api={api} schema="shop" mode="query" theme="light" />
		}
		render(<Roles />)
		const select = (name: string) => screen.getByLabelText(`options · ${name}`) as HTMLSelectElement
		const textsOf = (name: string) => [...select(name).options].map(o => o.text)
		await waitFor(() => expect(textsOf('view')).toEqual(['science (default)', 'science', 'crm', 'default']))
		expect(textsOf('role')).toEqual(['curator (default)', 'curator', 'visitor'])
		// a role alone: in the view it has by default
		fireEvent.change(select('role'), { target: { value: 'visitor' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ view: 'science.visitor' })
		expect(select('view').value).toBe('science')
		// another view: a role of it, and only its roles
		fireEvent.change(select('view'), { target: { value: 'crm' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ view: 'crm.seller' })
		expect(textsOf('role')).toEqual(['seller'])
		// the whole schema: default, its owner
		fireEvent.change(select('view'), { target: { value: 'default' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ view: 'default' })
		expect(select('role').value).toBe('owner')
		fireEvent.change(select('view'), { target: { value: '' } })
		expect(texts.at(-1)).toBe('{}')
	})

	test('empty, the stage and the view of the schema (named); one chosen, the schema works with it too; chosen elsewhere, read again', async () => {
		class ScopeApi extends RolesApi {
			public stage = 'reporting'
			async whoami (schema: string) { return { ...(await super.whoami(schema)), stage: this.stage } }
		}
		const chosen: { view?: string, stage?: string }[] = []
		const Scoped: React.FC<{ revision: number, api: ScopeApi }> = ({ revision, api }) => {
			const [text, setText] = useState('{}')
			return <OptionsForm label="options" value={text} onChange={setText} api={api} schema="shop" mode="query" theme="light" onChoose={c => chosen.push(c)} scopeRevision={revision} />
		}
		const api = new ScopeApi()
		const { rerender } = render(<Scoped revision={0} api={api} />)
		const stage = () => screen.getByLabelText('options · stage') as HTMLSelectElement
		await waitFor(() => expect(stage().options[0]?.text).toBe('reporting (default)'))
		expect((screen.getByLabelText('options · view') as HTMLSelectElement).options[0].text).toBe('support (default)')
		expect(screen.getByText(/choosing one chooses it in the schema too/)).toBeTruthy()
		// chosen in the query: the schema too, with its view as it is
		fireEvent.change(stage(), { target: { value: 'default' } })
		expect(chosen).toEqual([{ stage: 'default', view: 'support' }])
		fireEvent.change(screen.getByLabelText('options · view'), { target: { value: 'public' } })
		expect(chosen.at(-1)).toEqual({ view: 'public', stage: 'default' })
		// the empty one takes the schema's: nothing chosen
		fireEvent.change(stage(), { target: { value: '' } })
		expect(chosen).toHaveLength(2)
		// chosen in the tab of the schema: its default says it
		api.stage = 'default'
		rerender(<Scoped revision={1} api={api} />)
		await waitFor(() => expect(stage().options[0].text).toBe('default (default)'))
	})

	test('stage offers those of the schema, and there is no view; each field says what is valid; an empty one is no option', async () => {
		const texts: string[] = []
		render(<Harness initial="{}" onText={t => texts.push(t)} />)
		// a text field until the stages arrive, then their combo
		await waitFor(() => expect((screen.getByLabelText('options · stage') as HTMLElement).tagName).toBe('SELECT'))
		const stage = screen.getByLabelText('options · stage') as HTMLSelectElement
		expect([...stage.options].map(o => o.value)).toEqual(['', 'default', 'test'])
		expect(screen.queryByLabelText('options · view')).toBeNull()
		// only of the query: nothing is said of the schema
		expect(screen.getByText('where it runs; empty, the default stage')).toBeTruthy()
		fireEvent.change(stage, { target: { value: 'test' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ stage: 'test' })
		fireEvent.change(screen.getByLabelText('options · stage'), { target: { value: '' } })
		expect(texts.at(-1)).toBe('{}')
		// the script options only for a script; trace and the options of a read only for a query
		expect(screen.queryByLabelText('options · timeout (ms)')).toBeNull()
		expect(screen.queryByLabelText('options · rollback')).toBeNull()
		for (const label of ['max rows', 'keep null', 'trace', 'include cache', 'transactional', 'max connections', 'max connections per source']) {
			expect(screen.getByLabelText(`options · ${label}`)).toBeTruthy()
		}
		fireEvent.change(screen.getByLabelText('options · transactional'), { target: { value: 'false' } })
		fireEvent.change(screen.getByLabelText('options · max connections per source'), { target: { value: '1' } })
		fireEvent.change(screen.getByLabelText('options · trace'), { target: { value: 'true' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ transactional: false, maxConnectionsPerSource: 1, trace: true })
	})

	test('a number not valid yet stays in its field, says what is valid, and doesn\'t reach the JSON', async () => {
		const texts: string[] = []
		render(<Harness initial="{}" onText={t => texts.push(t)} />)
		const chunk = await screen.findByLabelText('options · chunk size') as HTMLInputElement
		fireEvent.change(chunk, { target: { value: '5a' } })
		expect(chunk.value).toBe('5a')
		expect(chunk.getAttribute('aria-invalid')).toBe('true')
		expect(screen.getByText('a whole number greater than 0')).toBeTruthy()
		expect(texts.at(-1)).toBe('{}')
		fireEvent.change(chunk, { target: { value: '500' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ chunkSize: 500 })
	})

	test('a header is added, named and given its value; the options it doesn\'t know are kept and listed', async () => {
		const texts: string[] = []
		render(<Harness initial='{"custom":true}' mode="script" onText={t => texts.push(t)} />)
		expect(await screen.findByText('Other options, kept as they are: custom')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: '+ add a header' }))
		fireEvent.change(screen.getByLabelText('options · headers · name'), { target: { value: 'tenant' } })
		fireEvent.change(screen.getByLabelText('options · headers · value'), { target: { value: 'acme' } })
		fireEvent.change(screen.getByLabelText('options · max iterations'), { target: { value: '1000' } })
		expect(JSON.parse(texts.at(-1)!)).toEqual({ custom: true, maxIterations: 1000, headers: [['tenant', 'acme']] })
		// a script: rollback, and no trace (execute of a query gives it)
		expect(screen.queryByLabelText('options · trace')).toBeNull()
		fireEvent.change(screen.getByLabelText('options · rollback'), { target: { value: 'true' } })
		expect(JSON.parse(texts.at(-1)!)).toMatchObject({ rollback: true })
	})

	test('as JSON, and an invalid JSON can only be fixed as JSON', async () => {
		render(<Harness initial="{ nope" />)
		expect(await screen.findByText('The options are not a JSON object: fix them in JSON.')).toBeTruthy()
		expect((screen.getByRole('radio', { name: 'form' }) as HTMLButtonElement).disabled).toBe(true)
		expect(screen.getByRole('textbox', { name: 'options' })).toBeTruthy()
	})
})

describe('the data, the options and the result of the workbench, as tabs', () => {
	test('Data, Options and Execute as tabs under the query: Execute first; the options as a form or JSON in their tab', async () => {
		const { QueryWorkbench } = await import('../src/components/QueryWorkbench')
		render(<QueryWorkbench api={new ChoicesApi()} history={false} initial={{ options: '{"stage":"test","chunkSize":500}' }} />)
		const tab = (name: RegExp) => screen.getByRole('button', { name })
		await waitFor(() => expect(tab(/^execute$/i).getAttribute('aria-pressed')).toBe('true'))
		// the options say they are set
		expect(tab(/^options/i).textContent).toBe('options •')
		fireEvent.click(tab(/^options/i))
		expect(screen.getByRole('radio', { name: 'form' })).toBeTruthy()
		expect(screen.getByRole('radio', { name: 'JSON' })).toBeTruthy()
		fireEvent.change(screen.getByLabelText('options · chunk size'), { target: { value: '' } })
		// keep the properties null of a read (λORM ≥ 5)
		fireEvent.change(screen.getByLabelText('options · keep null'), { target: { value: 'true' } })
		expect(screen.getByLabelText('options · keep empty')).toBeTruthy()
		// the data: its editor, whole
		fireEvent.click(tab(/^data/i))
		expect(screen.getByRole('textbox', { name: 'data' })).toBeTruthy()
		expect(screen.queryByRole('radio', { name: 'form' })).toBeNull()
	})

	test('the panel folds to its tabs (more room for the query) and its height is dragged or set with the arrows; an action unfolds it on Result', async () => {
		const { QueryWorkbench } = await import('../src/components/QueryWorkbench')
		render(<QueryWorkbench api={new ChoicesApi()} history={false} initial={{ query: 'Products.map(p => p.name)' }} />)
		const separator = await screen.findByRole('separator', { name: /height/ })
		const before = Number(separator.getAttribute('aria-valuenow'))
		fireEvent.keyDown(separator, { key: 'ArrowUp' })
		expect(Number(screen.getByRole('separator').getAttribute('aria-valuenow'))).toBe(before + 30)
		fireEvent.click(screen.getByRole('button', { name: 'fold' }))
		expect(screen.queryByRole('separator')).toBeNull()
		expect(screen.queryByRole('button', { name: 'run' })).toBeNull()
		// Ctrl+Enter runs it: the panel unfolds on Result
		fireEvent.click(screen.getByRole('button', { name: 'unfold' }))
		await waitFor(() => expect(screen.getByRole('button', { name: 'run' })).toBeTruthy())
	})
})
