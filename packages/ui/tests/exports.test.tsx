// @vitest-environment jsdom
/* The rows of a query to files of a storage of the gateway: what is asked of it, how it goes and how it ends */
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SaveToFileOptions } from '../src/components/SaveToFileOptions'
import { WorkbenchController } from '../src/application/workbench'
import { DEFAULT_SAVE, namesAsOne, SaveOptions, validSave } from '../src/domain/resultFiles'
import { RestQueryApi } from '../src/infrastructure/restQueryApi'
import { WHO_ALL } from './fakes'

afterEach(cleanup)

const done = { place: 'disk/open/shop/exports', files: ['Orders_1.jsonl.zst', 'Orders_2.jsonl.zst'], rows: 15, bytes: 99, stopped: false, compression: { algorithm: 'zstd', level: 3 }, encrypted: false, elapsedMs: 5 }
const text = (...events: unknown[]) => events.map(e => JSON.stringify(e) + '\n').join('')
const inDisk: SaveOptions = { gzip: false, split: { by: 'rows', rows: 10 }, inStorage: true, storage: { storage: 'disk', path: 'open', folder: ' monthly/ ' } }

/** a gateway whose POST /exports answers this */
const workbench = async (answer: () => Response) => {
	const asked: { url: string, body: any }[] = []
	const fetcher = (async (url: string, init: any) => {
		asked.push({ url, body: init?.body ? JSON.parse(init.body) : undefined })
		if (url.endsWith('/whoami')) return new Response(JSON.stringify({ ...WHO_ALL, permissions: ['read', 'export'] }))
		return url.endsWith('/exports') ? answer() : new Response('{}')
	}) as unknown as typeof fetch
	const wb = new WorkbenchController(new RestQueryApi('http://gw', undefined, fetcher), { load: () => [], save: () => undefined, clear: () => undefined })
	await wb.selectSchema('shop')
	wb.update({ query: 'Orders' })
	return { wb, asked: (end: string) => asked.filter(a => a.url.endsWith(end)) }
}

describe('a query to a storage', () => {
	test('what is asked, and where its files are', async () => {
		const { wb, asked } = await workbench(() => new Response(text({ '@start': { id: 'e1' } }, { '@progress': { rows: 10, files: 1 } }, { '@end': done })))
		const result = await wb.saveToStorage(inDisk)
		expect(asked('/exports')[0].body).toMatchObject({ query: 'Orders', to: { storage: 'disk', path: 'open', folder: 'monthly' }, split: { rows: 10 }, name: expect.stringMatching(/^Orders_\d{8}-\d{6}$/) })
		expect(asked('/exports')[0].body).not.toHaveProperty('encrypt')
		expect(result).toMatchObject({ ok: true, rows: 15, bytes: 99, saved: { path: 'disk/open/shop/exports/Orders_[1-2].jsonl.zst', parts: 2, complete: true } })
		expect(wb.getState().history[0].outcome?.file).toMatchObject({ complete: true, parts: 2 })
	})

	test('one that fails halfway says what there is; a refusal, only its error', async () => {
		const halfway = await workbench(() => new Response(text({ '@start': { id: 'e1' } }, { '@error': { status: 502, error: 'ConnectionError', message: 'gone', saved: { ...done, rows: 10, files: ['Orders_1.jsonl'] } } })))
		expect(await halfway.wb.saveToStorage(inDisk)).toMatchObject({ ok: false, status: 502, rows: 10, error: { name: 'ConnectionError' }, saved: { complete: false } })
		const refused = await workbench(() => new Response(JSON.stringify({ error: 'ConflictError', message: 'the storage only keeps encrypted files' }), { status: 409 }))
		const result = await refused.wb.saveToStorage(inDisk)
		expect(result).toMatchObject({ ok: false, status: 409 })
		expect(result?.saved).toBeUndefined()
	})

	test('stop asks the gateway by its id, and the end says the rows there are', async () => {
		let out!: ReadableStreamDefaultController<Uint8Array>
		const { wb, asked } = await workbench(() => new Response(new ReadableStream({ start: c => { out = c } })))
		const running = wb.saveToStorage(inDisk)
		await vi.waitFor(() => expect(out).toBeDefined())
		out.enqueue(new TextEncoder().encode(text({ '@start': { id: 'e1' } }, { '@progress': { rows: 7, files: 0 } })))
		await vi.waitFor(() => expect(wb.getState().result?.rows).toBe(7))
		wb.stop()
		await vi.waitFor(() => expect(asked('/exports/e1/stop')).toHaveLength(1))
		out.enqueue(new TextEncoder().encode(text({ '@end': { ...done, rows: 9, stopped: true } })))
		out.close()
		expect(await running).toMatchObject({ ok: true, rows: 9, stopped: 'stopped', saved: { complete: false } })
		expect(wb.getState().running).toBeUndefined()
	})

	test('it is chosen in the options, with what the storage says', () => {
		const storages = [
			{ name: 'disk', type: 'file', paths: ['open'], compression: { algorithm: 'gzip' as const, level: 1 }, pathCompression: { open: { algorithm: 'zstd' as const, level: 3 } } },
			{ name: 'safe', type: 's3', paths: [], encryption: { encrypts: true, required: true } }
		]
		let value: SaveOptions = DEFAULT_SAVE
		const ui = () => <SaveToFileOptions value={value} onChange={next => { value = next; view.rerender(ui()) }} baseName="Orders" storages={storages} asks downloads inMemory={false} />
		const view = render(ui())
		expect(screen.queryByLabelText('export storage')).toBeNull()
		fireEvent.click(screen.getByRole('radio', { name: 'in a storage of the gateway' }))
		expect(value).toMatchObject({ inStorage: true, storage: { storage: 'disk', path: 'open' } })
		expect(screen.queryByRole('checkbox', { name: /gzip/ })).toBeNull()
		expect(screen.getByLabelText('export compression').textContent).toContain('zstd 3')
		fireEvent.change(screen.getByLabelText('export folder'), { target: { value: '../out' } })
		expect(validSave(value)).toBe(false)
		fireEvent.change(screen.getByLabelText('export storage'), { target: { value: 'safe' } })
		expect(value.storage).toEqual({ storage: 'safe', path: undefined })
		expect((screen.getByLabelText('export encryption') as HTMLSelectElement).disabled).toBe(true)
		fireEvent.click(screen.getByRole('radio', { name: 'straight to the downloads of the browser' }))
		expect(value.inStorage).toBe(false)
	})

	test('several names as one', () => {
		expect(namesAsOne(['Orders_20261213-1a2b_1.jsonl.gz.age', 'b', 'c'])).toBe('Orders_20261213-1a2b_[1-3].jsonl.gz.age')
		expect([namesAsOne(['a.jsonl']), namesAsOne([])]).toEqual(['a.jsonl', ''])
	})
})
