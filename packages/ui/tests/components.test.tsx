// The components with Testing Library: Monaco doesn't load in jsdom, so the editors are their text areas.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryWorkbench } from '../src/components/QueryWorkbench'
import { ResultViewer } from '../src/components/ResultViewer'
import { measure } from '../src/domain/results'
import { FakeApi, WHO_READS } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

const button = (name: string) => screen.getByRole('button', { name })

/** jsdom's Blob has no text() */
const read = (blob: Blob): Promise<string> => new Promise(resolve => {
	const reader = new FileReader()
	reader.onload = () => resolve(String(reader.result))
	reader.readAsText(blob)
})

describe('QueryWorkbench', () => {
	test('choose a schema, write, execute (Ctrl+Enter too) and see the table', async () => {
		const api = new FakeApi()
		const onResult = vi.fn()
		render(<QueryWorkbench api={api} history={false} onResult={onResult} />)
		const select = await screen.findByRole('combobox', { name: 'schema' })
		expect(within(select).getAllByRole('option').map(o => o.textContent)).toEqual(['choose…', 'northwind/v1'])
		// the only ready schema is chosen by itself
		await screen.findByText(/backend ·/)
		expect((select as HTMLSelectElement).value).toBe('northwind/v1')
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
		fireEvent.click(button('run'))
		await screen.findByText('3 rows')
		fireEvent.click(screen.getByRole('tab', { name: 'table' }))
		expect(screen.getByRole('table')).toBeTruthy()
		expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['id', 'name'])
		expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ operation: 'execute', ok: true }))
		fireEvent.keyDown(screen.getByRole('textbox', { name: 'query' }), { key: 'Enter', ctrlKey: true })
		await waitFor(() => expect(api.calls.filter(c => c.operation === 'execute')).toHaveLength(2))
	})

	test('save to file: the rows to a JSON Lines file; the history tab shows the execution with its times and its file', async () => {
		const api = new FakeApi() as any
		api.stream = async (_s: string, _q: string, _d: unknown, _o: unknown, onRows: (rows: unknown[], bytes: number) => unknown, _signal?: AbortSignal, asLines?: boolean) => {
			const rows = [{ id: 1 }, { id: 2 }]
			await onRows(asLines ? rows.map(r => JSON.stringify(r)) : rows, 20)
			return { rows: 2, bytes: 20 }
		}
		let text = ''
		const files = { direct: true, open: async (name: string) => ({ name: `picked-${name}`, path: `/data/picked-${name}`, write: async (t: string) => { text += t }, close: async () => undefined, abort: async () => undefined }) }
		const saved: Record<string, any> = {}
		const history = { load: (k: string) => saved[k] ?? [], save: (k: string, e: unknown) => { saved[k] = e }, clear: (k: string) => { delete saved[k] } }
		render(<QueryWorkbench api={api} schema="northwind/v1" history={history} files={files} />)
		await screen.findByText(/backend ·/)
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
		fireEvent.click(button('save .jsonl'))
		// at once, without a dialog of its own: one file named after the entity and the date
		expect(screen.queryByRole('dialog')).toBeNull()
		await screen.findByText(/^\/data\/picked-Products_\d{8}-\d{6}\.jsonl$/)
		expect(text).toBe('{"id":1}\n{"id":2}\n')
		fireEvent.click(button('history (1)'))
		const table = screen.getByRole('table')
		// the whole path, and a button that copies it
		expect(within(table).getByText(/^\/data\/picked-Products_\d{8}-\d{6}\.jsonl$/)).toBeTruthy()
		const writeText = vi.fn(async () => undefined)
		Object.assign(navigator, { clipboard: { writeText } })
		fireEvent.click(within(table).getByRole('button', { name: 'copy the path' }))
		expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^\/data\/picked-Products_\d{8}-\d{6}\.jsonl$/))
		fireEvent.click(within(table).getByRole('button', { name: 'Products' }))
		expect((screen.getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement).value).toBe('Products')
		fireEvent.click(button('clear history'))
		expect(screen.getByText('No execution yet.')).toBeTruthy()
	})

	test('save to file in several files: by rows or by size, the names they will have, a folder chosen once', async () => {
		localStorage.clear()
		const api = new FakeApi() as any
		api.stream = async (_s: string, _q: string, _d: unknown, _o: unknown, onRows: (rows: unknown[], bytes: number) => unknown, _signal?: AbortSignal, asLines?: boolean) => {
			const rows = Array.from({ length: 5 }, (_, id) => ({ id }))
			await onRows(asLines ? rows.map(r => JSON.stringify(r)) : rows, 50)
			return { rows: 5, bytes: 50 }
		}
		const written: Record<string, string> = {}
		const files = {
			direct: true,
			open: async () => { throw new Error('a folder for several files') },
			openFolder: async () => ({
				name: 'exports',
				create: async (name: string) => ({ name, write: async (t: string) => { written[name] = (written[name] ?? '') + t }, close: async () => undefined, abort: async () => undefined })
			})
		}
		render(<QueryWorkbench api={api} schema="northwind/v1" history={false} files={files} />)
		await screen.findByText(/backend ·/)
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products.filter(p => p.id >= 0)' } })
		// how it is saved is in Options, in its group
		const options = () => { fireEvent.click(screen.getByRole('button', { name: /^options/ })); return screen.getByRole('group', { name: 'Save to file' }) }
		let group = options()
		fireEvent.click(within(group).getByRole('checkbox', { name: 'compress (gzip)' }))
		fireEvent.click(within(group).getByRole('checkbox', { name: 'split into several files' }))
		expect(within(group).getByLabelText('file names').textContent).toMatch(/^Products_\d{8}-\d{6}_1\.jsonl\.gz, Products_\d{8}-\d{6}_2\.jsonl\.gz…$/)
		// by size: MB per file, before gzip
		fireEvent.click(within(group).getByRole('radio', { name: /MB per file/ }))
		expect((within(group).getByRole('textbox', { name: 'MB per file' }) as HTMLInputElement).value).toBe('100')
		fireEvent.change(within(group).getByRole('textbox', { name: 'MB per file' }), { target: { value: '0' } })
		expect(within(group).getByRole('alert').textContent).toBe('a whole number greater than 0')
		fireEvent.click(button('execute'))
		expect((screen.getByRole('button', { name: /^save \.jsonl/ }) as HTMLButtonElement).disabled).toBe(true)
		group = options()
		// by rows
		fireEvent.click(within(group).getByRole('radio', { name: /rows per file/ }))
		fireEvent.change(within(group).getByRole('textbox', { name: 'rows per file' }), { target: { value: '2' } })
		fireEvent.click(within(group).getByRole('checkbox', { name: 'compress (gzip)' }))
		fireEvent.click(button('execute'))
		fireEvent.click(button('save .jsonl · rows per file: 2'))
		expect(await screen.findByText(/^Saved 5 rows in 3 files to/)).toBeTruthy()
		expect(screen.getByText(/^exports\/Products_\d{8}-\d{6}_\[1-3\]\.jsonl$/)).toBeTruthy()
		expect(Object.keys(written).map(name => name.replace(/_\d{8}-\d{6}/, ''))).toEqual(['Products_1.jsonl', 'Products_2.jsonl', 'Products_3.jsonl'])
		expect(Object.values(written)).toEqual(['{"id":0}\n{"id":1}\n', '{"id":2}\n{"id":3}\n', '{"id":4}\n'])
		// the choice is kept for the next time
		group = options()
		expect((within(group).getByRole('checkbox', { name: 'split into several files' }) as HTMLInputElement).checked).toBe(true)
		expect((within(group).getByRole('textbox', { name: 'rows per file' }) as HTMLInputElement).value).toBe('2')
		localStorage.clear()
	})

	test('save to file straight to the downloads of the browser: it doesn’t ask for a file', async () => {
		localStorage.clear()
		const api = new FakeApi() as any
		api.stream = async (_s: string, _q: string, _d: unknown, _o: unknown, onRows: (rows: unknown[], bytes: number) => unknown) => { await onRows(['{"id":1}'], 8); return { rows: 1, bytes: 8 } }
		const w = window as any
		w.showSaveFilePicker = vi.fn()
		Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
		const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
		try {
			render(<QueryWorkbench api={api} schema="northwind/v1" history={false} />)
			await screen.findByText(/backend ·/)
			fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
			fireEvent.click(screen.getByRole('button', { name: /^options/ }))
			expect(screen.getAllByRole('group').map(g => g.querySelector('legend')?.textContent).filter(Boolean)).toEqual(
				['Where, and with which role', 'What a read gives', 'Writes and errors', 'Performance and limits', 'Follow it: trace and headers', 'Save to file', 'Execute queued'])
			// so by default
			expect((screen.getByRole('radio', { name: 'straight to the downloads of the browser' }) as HTMLInputElement).checked).toBe(true)
			fireEvent.click(button('execute'))
			fireEvent.click(button('download .jsonl'))
			expect(await screen.findByText(/^Saved 1 rows to/)).toBeTruthy()
			expect(w.showSaveFilePicker).not.toHaveBeenCalled()
			expect(clicked).toHaveBeenCalledTimes(1)
		} finally {
			delete w.showSaveFilePicker
			clicked.mockRestore()
			localStorage.clear()
		}
	})

	test('save to file: no file chosen is said, and it can be downloaded', async () => {
		localStorage.clear()
		const api = new FakeApi() as any
		api.stream = async (_s: string, _q: string, _d: unknown, _o: unknown, onRows: (rows: unknown[], bytes: number) => unknown) => { await onRows(['{"id":1}'], 8); return { rows: 1, bytes: 8 } }
		const w = window as any
		w.showSaveFilePicker = async () => { await new Promise(resolve => setTimeout(resolve, 350)); throw Object.assign(new Error('no'), { name: 'AbortError' }) }
		const createObjectURL = vi.fn(() => 'blob:x')
		Object.assign(URL, { createObjectURL, revokeObjectURL: () => undefined })
		const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
		try {
			render(<QueryWorkbench api={api} schema="northwind/v1" history={false} />)
			await screen.findByText(/backend ·/)
			fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
			fireEvent.click(screen.getByRole('button', { name: /^options/ }))
			fireEvent.click(screen.getByRole('radio', { name: 'ask for the file (or the folder) each time' }))
			fireEvent.click(button('execute'))
			fireEvent.click(button('save .jsonl'))
			expect((await screen.findByText(/^Nothing was saved/)).textContent).toContain('download it')
			fireEvent.click(button('download it'))
			expect(await screen.findByText(/^Saved 1 rows to/)).toBeTruthy()
			expect(screen.queryByText(/^Nothing was saved/)).toBeNull()
			expect(clicked).toHaveBeenCalledTimes(1)
		} finally {
			delete w.showSaveFilePicker
			clicked.mockRestore()
			localStorage.clear()
		}
	})

	test('actions the credential cannot use are disabled with the reason; parameters (in Data) fills the data', async () => {
		const api = new FakeApi()
		api.who = WHO_READS
		render(<QueryWorkbench api={api} schema="northwind/v1" history={false} />)
		await screen.findByText(/agent ·/)
		expect((button('execute queued') as HTMLButtonElement).disabled).toBe(true)
		expect(button('execute queued').title).toBe('"agent" has no queue permission')
		// Plan is a tab of a query, not of a script
		expect(screen.getByRole('button', { name: /^plan$/ })).toBeTruthy()
		fireEvent.click(screen.getByRole('radio', { name: 'script' }))
		expect(screen.queryByRole('button', { name: /^plan$/ })).toBeNull()
		expect((button('execute script') as HTMLButtonElement).disabled).toBe(true)
		expect(button('execute script').title).toBe('scripts are disabled on this schema')
		fireEvent.click(screen.getByRole('radio', { name: 'query' }))
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products.filter(p => p.price > minPrice)' } })
		// the parameters the query asks for: a button of the tab Data, that fills it
		fireEvent.click(screen.getByRole('button', { name: /^data/ }))
		fireEvent.click(button('parameters'))
		await waitFor(() => expect(JSON.parse((screen.getByRole('textbox', { name: 'data' }) as HTMLTextAreaElement).value)).toEqual({ minPrice: 0, entity: { name: '' } }))
		expect(api.calls.some(c => c.operation === 'metadata')).toBe(false)
	})

	test('tabs data, options, execute, plan, history: execute shows the result; plan asks for the plan when it is opened', async () => {
		const api = new FakeApi()
		render(<QueryWorkbench api={api} schema="northwind/v1" />)
		await screen.findByText(/backend ·/)
		const tabs = Array.from(document.querySelectorAll('.lw-query-dock-tabs > button[aria-pressed]')).map(b => b.textContent)
		expect(tabs).toEqual(['data', 'options', 'execute', 'plan', 'history'])
		// execute: its actions and the result, without views to choose
		const actions = Array.from(document.querySelectorAll('.lw-actions button')).map(b => b.textContent)
		expect(actions.slice(0, 2)).toEqual(['run', 'execute queued'])
		expect(actions).not.toContain('result')
		expect(screen.queryByRole('button', { name: /^metadata$/ })).toBeNull()
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products' } })
		fireEvent.click(button('run'))
		await screen.findByText('3 rows')
		// Plan: asked for when opened, the plan and the metadata together
		fireEvent.click(screen.getByRole('button', { name: /^plan$/ }))
		fireEvent.click(await screen.findByRole('tab', { name: 'YAML' }))
		await waitFor(() => expect((screen.getByRole('textbox', { name: 'plan yaml' }) as HTMLTextAreaElement).value).toContain('readExp: upper(name)'))
		expect(api.calls.filter(c => c.operation === 'plan')).toHaveLength(1)
		expect(api.calls.filter(c => c.operation === 'metadata')).toHaveLength(1)
		// back and again to Plan: the query didn't change, it is not asked again; it changed, it is
		fireEvent.click(screen.getByRole('button', { name: /^execute$/ }))
		await screen.findByText('3 rows')
		fireEvent.click(screen.getByRole('button', { name: /^plan$/ }))
		await screen.findByRole('tab', { name: 'YAML' })
		expect(api.calls.filter(c => c.operation === 'plan')).toHaveLength(1)
		expect(screen.queryByRole('button', { name: 'ask again' })).toBeNull()
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Products.map(p => p.name)' } })
		await waitFor(() => expect(api.calls.filter(c => c.operation === 'plan')).toHaveLength(2))
		expect(api.calls.filter(c => c.operation === 'execute')).toHaveLength(1)
		localStorage.clear()
	})

	test('an error of λORM is shown with its name and status', async () => {
		render(<QueryWorkbench api={new FakeApi()} schema="northwind/v1" history={false} />)
		await screen.findByText(/backend ·/)
		fireEvent.change(screen.getByRole('textbox', { name: 'query' }), { target: { value: 'Nope' } })
		fireEvent.click(screen.getByRole('button', { name: /^plan$/ }))
		expect((await screen.findByRole('alert')).textContent).toBe('SchemaError: Entity Nope not found')
		expect(screen.getByRole('status').textContent).toMatch(/^400plan/)
	})
})

describe('QueryWorkbench suggestions', () => {
	test('an error with a suggestion offers it; a click replaces the name in the query', async () => {
		const api = new FakeApi()
		render(<QueryWorkbench api={api} history={false} />)
		await screen.findByText(/backend ·/)
		const editor = screen.getByRole('textbox', { name: 'query' }) as HTMLTextAreaElement
		fireEvent.change(editor, { target: { value: "Products.filter(p => p.nme == 'p.nme').map(p => p.nme)" } })
		fireEvent.click(screen.getByRole('button', { name: /^plan$/ }))
		expect((await screen.findByRole('alert')).textContent).toContain('did you mean name?')
		fireEvent.click(button('use name'))
		// every p.nme as a word, not the text in quotes
		await waitFor(() => expect(editor.value).toBe("Products.filter(p => p.name == 'p.nme').map(p => p.name)"))
	})
})

describe('QueryWorkbench schemas', () => {
	test('with several ready schemas none is chosen by itself', async () => {
		class TwoSchemas extends FakeApi { async schemas () { return [{ path: 'northwind/v1', status: 'ready' }, { path: 'northwind/v2', status: 'ready' }] } }
		const api = new TwoSchemas()
		render(<QueryWorkbench api={api} history={false} />)
		const select = await screen.findByRole('combobox', { name: 'schema' })
		await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3))
		expect(api.calls.filter(c => c.operation === 'whoami')).toHaveLength(0)
		expect(screen.queryByText(/backend ·/)).toBeNull()
	})
})

describe('ResultViewer', () => {
	test('views (tree, json, yaml), a limit of rows with notice, downloads of everything', async () => {
		const rows = Array.from({ length: 5 }, (_, id) => ({ id, name: `p${id}` }))
		const created: Blob[] = []
		URL.createObjectURL = vi.fn((blob: Blob) => { created.push(blob); return 'blob:x' }) as any
		URL.revokeObjectURL = vi.fn()
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
		render(<ResultViewer result={measure('execute', rows, 3)} maxRows={2} fileName="products" />)
		expect(screen.getByText('First 2 rows of 5')).toBeTruthy()
		fireEvent.click(screen.getByRole('tab', { name: 'yaml' }))
		// in an editor (Monaco; its text area in the tests): the first rows only, the banner still above
		expect((screen.getByLabelText('result yaml', { selector: 'textarea' }) as HTMLTextAreaElement).value).toMatch(/- id: 0[\s\S]*name: p1\n$/)
		expect((screen.getByLabelText('result yaml', { selector: 'textarea' }) as HTMLTextAreaElement).readOnly).toBe(true)
		expect(screen.getByText('First 2 rows of 5')).toBeTruthy()
		fireEvent.click(screen.getByRole('tab', { name: 'json' }))
		expect(JSON.parse((screen.getByLabelText('result json', { selector: 'textarea' }) as HTMLTextAreaElement).value)).toEqual(rows.slice(0, 2))
		const exportAs = (name: string) => {
			fireEvent.click(button('export ▾'))
			fireEvent.click(screen.getByRole('menuitem', { name }))
			expect(screen.queryByRole('menu')).toBeNull()
		}
		exportAs('JSON')
		exportAs('YAML')
		exportAs('TXT (tab-separated)')
		expect(click).toHaveBeenCalledTimes(3)
		expect(JSON.parse(await read(created[0]))).toHaveLength(5)
		expect(await read(created[1])).toMatch(/- id: 4\n {2}name: p4/)
		expect(await read(created[2])).toBe('id\tname\n0\tp0\n1\tp1\n2\tp2\n3\tp3\n4\tp4\n')
		fireEvent.click(button('export ▾'))
		fireEvent.keyDown(document, { key: 'Escape' })
		expect(screen.queryByRole('menu')).toBeNull()
		click.mockRestore()
	})

	test('a large result: every view shows its first rows (20 to start, as many as chosen) under a banner that offers all of them', async () => {
		const rows = Array.from({ length: 20000 }, (_, id) => ({ id, name: `p${id}` }))
		const created: Blob[] = []
		URL.createObjectURL = vi.fn((blob: Blob) => { created.push(blob); return 'blob:x' }) as any
		URL.revokeObjectURL = vi.fn()
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
		const onSaveAll = vi.fn()
		const { rerender } = render(<ResultViewer result={measure('execute', rows, 3)} onSaveAll={onSaveAll} />)
		expect(screen.getByText('First 20 rows of 20,000')).toBeTruthy()
		const choice = screen.getByRole('combobox', { name: 'rows to show' }) as HTMLSelectElement
		expect([...choice.options].map(o => o.textContent)).toEqual(['20', '50', '100', '500', '1,000', '5,000', 'all'])
		fireEvent.change(choice, { target: { value: '1000' } })
		expect(screen.getByText('First 1,000 rows of 20,000')).toBeTruthy()
		fireEvent.click(screen.getByRole('tab', { name: 'table' }))
		const drawn = document.querySelectorAll('.lw-vtable tbody tr:not([aria-hidden])')
		expect(drawn.length).toBeGreaterThan(0)
		expect(drawn.length).toBeLessThan(100)
		// the rows out of sight take their place: the scroll is that of the first 1,000
		const after = document.querySelectorAll('.lw-vtable tbody tr[aria-hidden]')
		const scrolled = Number.parseInt((after[after.length - 1] as HTMLElement).style.height)
		expect(scrolled).toBeGreaterThan(900 * 20)
		expect(scrolled).toBeLessThan(1000 * 26)
		fireEvent.click(screen.getByRole('tab', { name: 'json' }))
		const json = JSON.parse((screen.getByLabelText('result json', { selector: 'textarea' }) as HTMLTextAreaElement).value)
		expect(json).toHaveLength(1000)
		expect(screen.getByText('First 1,000 rows of 20,000')).toBeTruthy()
		// all of them: downloaded, or saved to files (the query again)
		fireEvent.click(button('download all ▾'))
		fireEvent.click(screen.getByRole('menuitem', { name: 'JSON' }))
		expect(JSON.parse(await read(created[0]))).toHaveLength(20000)
		fireEvent.click(button('save to file(s)'))
		expect(onSaveAll).toHaveBeenCalled()
		// in another language, its numbers too
		rerender(<ResultViewer result={measure('execute', rows, 3)} locale="es" culture="es-AR" />)
		expect(screen.getByText('Primeras 1.000 filas de 20.000')).toBeTruthy()
		expect(screen.queryByRole('button', { name: 'grabar en archivo(s)' })).toBeNull()
		click.mockRestore()
	})

	test('the text of a result, not past maxTextBytes: of the whole one, or of its first rows', () => {
		const rows = Array.from({ length: 500 }, (_, id) => ({ id, name: `p${id}` }))
		const { rerender } = render(<ResultViewer result={measure('execute', rows, 3)} maxTextBytes={1000} initialView="json" />)
		fireEvent.change(screen.getByRole('combobox', { name: 'rows to show' }), { target: { value: 'all' } })
		expect(screen.getByText(/too large to show here. Show fewer rows/)).toBeTruthy()
		expect(screen.queryByLabelText('result json', { selector: 'textarea' })).toBeNull()
		rerender(<ResultViewer result={measure('execute', rows, 3)} maxRows={10} maxTextBytes={1000} initialView="json" />)
		expect(screen.queryByText(/too large to show here/)).toBeNull()
		expect(JSON.parse((screen.getByLabelText('result json', { selector: 'textarea' }) as HTMLTextAreaElement).value)).toHaveLength(10)
	})

	test('a read in streaming: its rows so far and a button to stop it; how it ended', () => {
		const rows = [{ id: 1 }, { id: 2 }]
		const onStop = vi.fn()
		const { rerender } = render(<ResultViewer result={{ ...measure('execute', rows, 3), streaming: true }} onStop={onStop} />)
		expect(screen.getByText('reading… 2 rows')).toBeTruthy()
		fireEvent.click(button('stop'))
		expect(onStop).toHaveBeenCalled()
		rerender(<ResultViewer result={{ ...measure('execute', rows, 3), stopped: 'cut' }} />)
		expect(screen.getByText(/Stopped at 2 rows, the most the workbench keeps/)).toBeTruthy()
		expect(screen.queryByText('stop')).toBeNull()
	})

	test('saved to a file: where, how many rows and the times, never a view of rows; incomplete after an error', () => {
		const saved = { operation: 'execute' as const, ok: true, status: 200, durationMs: 4620, firstRowsMs: 54, bytes: 1000, rows: 25, saved: { file: 'e.jsonl', gzip: false, complete: true } }
		const { rerender } = render(<ResultViewer result={saved} />)
		expect(screen.getByRole('note').textContent).toBe('Saved 25 rows to e.jsonl')
		// a browser gives only the name: it says so, and the button copies the name
		expect(screen.getByText('e.jsonl').getAttribute('title')).toMatch(/only the name of the file/)
		expect(button('copy the name')).toBeTruthy()
		expect(screen.getByText('4.62 s')).toBeTruthy()
		expect(screen.getByText('first rows 54 ms')).toBeTruthy()
		expect(screen.queryByRole('tab', { name: 'tree' })).toBeNull()
		rerender(<ResultViewer result={{ ...saved, ok: false, status: 500, error: { name: 'ConnectionError', message: 'gone' }, saved: { ...saved.saved, path: '/home/me/e.jsonl', complete: false } }} />)
		expect(screen.getByText(/^Incomplete: 25 rows saved before the error to/).textContent).toContain('/home/me/e.jsonl')
		const writeText = vi.fn(async () => undefined)
		Object.assign(navigator, { clipboard: { writeText } })
		fireEvent.click(button('copy the path'))
		expect(writeText).toHaveBeenCalledWith('/home/me/e.jsonl')
		expect(screen.getByRole('alert').textContent).toContain('ConnectionError')
	})

	test('the tree draws the children of a node only while it is open, 100 at a time', () => {
		const rows = Array.from({ length: 3 }, (_, id) => ({ id, orders: Array.from({ length: 250 }, (_, n) => ({ n, lines: [{ deep: `d${id}-${n}` }] })) }))
		const { container } = render(<ResultViewer result={measure('execute', rows, 3)} />)
		// depth 0 and 1 open: the rows and their keys; the orders (depth 2) folded and not drawn
		expect(screen.getAllByText('[250]')).toHaveLength(3)
		expect(screen.queryByText('"d0-0"')).toBeNull()
		const orders = screen.getAllByText('[250]')[0].closest('details')!
		orders.open = true
		fireEvent(orders, new Event('toggle'))
		expect(within(orders).getAllByText('{2}')).toHaveLength(100)
		fireEvent.click(within(orders).getByRole('button', { name: 'show 100 more' }))
		expect(within(orders).getAllByText('{2}')).toHaveLength(200)
		fireEvent.click(within(orders).getByRole('button', { name: 'show 50 more' }))
		expect(within(orders).getAllByText('{2}')).toHaveLength(250)
		expect(within(orders).queryByRole('button', { name: /more/ })).toBeNull()
		expect(container.querySelectorAll('details').length).toBeLessThan(300)
	})

	test('a button lets go of the result, not while it is streaming', () => {
		const onClear = vi.fn()
		const rows = [{ id: 1 }]
		const { rerender } = render(<ResultViewer result={{ ...measure('execute', rows, 3), streaming: true }} onClear={onClear} />)
		expect(screen.queryByRole('button', { name: 'clear' })).toBeNull()
		rerender(<ResultViewer result={measure('execute', rows, 3)} onClear={onClear} />)
		fireEvent.click(screen.getByRole('button', { name: 'clear' }))
		expect(onClear).toHaveBeenCalledTimes(1)
	})

	test('no result yet; a scalar has no table', () => {
		const { rerender } = render(<ResultViewer />)
		expect(screen.getByText('Run an action to see its result.')).toBeTruthy()
		rerender(<ResultViewer result={measure('executeScript', 7, 1)} />)
		expect(screen.queryByRole('tab', { name: 'table' })).toBeNull()
		expect(screen.getByText('7')).toBeTruthy()
	})
})

describe('QueryTabs', () => {
	test('several queries in tabs: each keeps its own text; add, rename, close (the last one stays)', async () => {
		const { QueryTabs } = await import('../src/components/QueryTabs')
		render(<QueryTabs api={new FakeApi()} schema="northwind/v1" history={false} maxTabs={3} />)
		await screen.findByText(/backend ·/)
		const query = () => screen.getAllByRole('textbox', { name: 'query' }).find(e => !e.closest('[hidden]')) as HTMLTextAreaElement
		fireEvent.change(query(), { target: { value: 'Products' } })
		fireEvent.click(button('new tab'))
		expect(screen.getByRole('tab', { name: 'Query 2' }).getAttribute('aria-selected')).toBe('true')
		await waitFor(() => expect(screen.getAllByText(/backend ·/)).toHaveLength(2))
		expect(query().value).toBe('')
		fireEvent.change(query(), { target: { value: 'Orders' } })
		fireEvent.click(screen.getByRole('tab', { name: 'Query 1' }))
		expect(query().value).toBe('Products')
		fireEvent.doubleClick(screen.getByRole('tab', { name: 'Query 1' }))
		const name = screen.getByRole('textbox', { name: 'tab name' })
		fireEvent.change(name, { target: { value: 'products' } })
		fireEvent.keyDown(name, { key: 'Enter' })
		expect(screen.getByRole('tab', { name: 'products' })).toBeTruthy()
		fireEvent.click(button('new tab'))
		expect((button('new tab') as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(button('close Query 3'))
		fireEvent.click(button('close Query 2'))
		expect(screen.getAllByRole('tab')).toHaveLength(1)
		expect(screen.queryByRole('button', { name: 'close products' })).toBeNull()
	})
})

describe('locale', () => {
	test('the labels and the reasons in Spanish; the actions keep their names', async () => {
		const api = new FakeApi()
		api.who = WHO_READS
		render(<QueryWorkbench api={api} schema="northwind/v1" history={false} locale="es" />)
		await screen.findByText(/agent ·/)
		expect(screen.getByRole('radio', { name: 'consulta' })).toBeTruthy()
		expect(screen.getByText('datos')).toBeTruthy()
		expect(screen.getByText('Ejecutá una acción para ver su resultado.')).toBeTruthy()
		expect(button('execute queued').title).toBe('"agent" no tiene el permiso queue')
	})

	test('an unknown locale is English', async () => {
		const { messagesOf, localize } = await import('../src/domain/i18n')
		expect(messagesOf('xx').query).toBe('query')
		expect(messagesOf('pt-BR').query).toBe('consulta')
		expect(localize('something else', messagesOf('fr'))).toBe('something else')
	})
})

describe('copy', () => {
	test('the icon copies the view and says so', async () => {
		const writeText = vi.fn(() => Promise.resolve())
		Object.assign(navigator, { clipboard: { writeText } })
		render(<ResultViewer result={measure('execute', [{ id: 1, name: 'a\tb' }], 3)} />)
		fireEvent.click(screen.getByRole('tab', { name: 'table' }))
		fireEvent.click(button('copy'))
		expect(writeText).toHaveBeenCalledWith('id\tname\n1\ta b\n')
		await screen.findByRole('button', { name: 'copied' })
	})
})

describe('ResultViewer in another language', () => {
	test('its tabs are translated, but json and yaml (names of formats)', () => {
		render(<ResultViewer result={measure('execute', [{ id: 1 }], 1)} locale="es" />)
		expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['árbol', 'tabla', 'json', 'yaml'])
	})
})

describe('who calls, with its view', () => {
	test('the workbench says the view of the credential (gateway 4.1.0)', async () => {
		const { QueryWorkbench } = await import('../src/components/QueryWorkbench')
		const api = new FakeApi()
		api.who = { ...api.who, name: 'ann', permissions: ['read'], view: 'support' }
		render(<QueryWorkbench api={api} history={false} />)
		expect((await screen.findByText(/ann · read/)).textContent).toBe('ann · read · view support')
	})
})
