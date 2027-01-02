// A performance test in the workspace: created, written in its tree, run and compared
import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Workspace } from '../src/components/Workspace'
import { PerformanceRunner } from '../src/application/ports'
import { PerfReport } from '../src/domain/performanceTest'
import { MemoryWorkspaceStore } from '../src/infrastructure/workspaceStores'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const SCHEMA = 'northwind/v1'
const at = '2026-12-25T10:00:00.000Z'
const item = (name: string, query: string): any => ({ id: name, kind: 'query', schema: SCHEMA, name, mode: 'query', query, script: '', data: '{}', options: '{}', createdAt: at, updatedAt: at })
const totals = (p95: number) => ({ count: 8, errors: 1, bytes: 1, perSecond: 4, min: 1, mean: 2, p50: 2, p95, p99: p95, max: p95 })
const reportOf = (p95: number, n: number): PerfReport => ({
	startedAt: `2026-12-25T10:0${n}:00.000Z`, ms: 2000, status: p95 > 50 ? 'failed' : 'passed', totals: totals(p95), warmups: 0, steps: [{ id: '0', ...totals(p95) }], limits: [{ limit: 'p95', wanted: 50, got: p95, ok: p95 <= 50 }],
	ramps: [{ step: '0', best: 10, levels: [{ level: 40, ok: false, ...totals(p95) }] }], timeline: { intervalMs: 1000, points: [{ count: 4, errors: 0, p50: 1, p95 }, { count: 4, errors: 1, p50: 1, p95 }] }, failures: [{ step: '0', status: 429, message: 'too many', count: 1 }]
})
const panel = () => screen.getAllByRole('tabpanel').find(p => !p.hidden)!
const tab = (name: string) => fireEvent.click(within(panel()).getByRole('tab', { name }))
const bar = () => within(screen.getByRole('toolbar', { name: 'Actions of the tab' }))

const open = async (runner: PerformanceRunner | undefined, items: any[] = [item('Sales', 'Products'), item('Fix', 'Products.update(p => ({ price: 1 }))')]) => {
	const store = new MemoryWorkspaceStore(items, true)
	render(<Workspace connections={[{ id: 'c', name: 'local', api: new FakeApi(), store, performance: runner }]} session={false} history={false} locale="en" refreshMs={0} />)
	await waitFor(() => expect(screen.getAllByText(new RegExp(SCHEMA)).length).toBeGreaterThan(0))
	return store
}
const create = async () => {
	await waitFor(() => { fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]); expect(screen.getByRole('menuitem', { name: /New performance test/ })).toBeTruthy() })
	fireEvent.click(screen.getByRole('menuitem', { name: /New performance test/ }))
	const dialog = await screen.findByRole('dialog')
	fireEvent.change(within(dialog).getByRole('textbox', { name: 'name' }), { target: { value: 'Load' } })
	fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
	await waitFor(() => expect(within(panel()).getByRole('tree')).toBeTruthy())
}

test('created, written in its tree and saved as YAML; run twice, and the two reports compared', async () => {
	const runs = [30, 60]
	const plans: any[] = []
	const store = await open(async (plan, onProgress) => { plans.push(plan); onProgress({ ms: 1, warmups: 0, totals: totals(1), steps: [] }); return reportOf(runs[plans.length - 1], plans.length) })
	await create()
	expect(within(within(panel()).getByRole('tablist')).getAllByRole('tab').map(t => t.textContent)).toEqual(['Information', 'Config', 'Tree', 'Diagram', 'Results'])

	fireEvent.click(within(panel()).getByRole('button', { name: 'Call' }))
	const what = await within(panel()).findByLabelText('Query or script') as HTMLSelectElement
	await waitFor(() => expect([...what.options].map(o => o.value)).toEqual(['saved:Fix', 'saved:Sales']))
	fireEvent.change(what, { target: { value: 'saved:Sales' } })
	const concurrency = within(panel()).getByLabelText(/^At once/)
	fireEvent.change(concurrency, { target: { value: '1, 10' } })
	fireEvent.blur(concurrency)
	expect(panel().textContent).toContain('up to 10 calls at once')
	fireEvent.click(await waitFor(() => { const save = bar().getByRole('button', { name: 'Save' }) as HTMLButtonElement; expect(save.disabled).toBe(false); return save }))
	await waitFor(async () => expect((await store.all()).find(i => i.kind === 'performanceTest')).toMatchObject({ name: 'Load', definition: 'steps:\n  - saved: Sales\n    concurrency:\n      - 1\n      - 10\n' }))

	tab('Diagram')
	expect(within(panel()).getByRole('button', { name: 'Sales' })).toBeTruthy()

	// run from the diagram, it is followed there; its results are in their tab
	fireEvent.click(within(panel()).getByRole('button', { name: 'Run' }))
	await waitFor(() => expect(within(panel()).getByRole('status').textContent).toMatch(/^Passed · .* · 8 Calls · p95 30 ms/))
	expect(within(panel()).getByRole('tab', { name: 'Diagram' }).getAttribute('aria-selected')).toBe('true')
	tab('Results')
	expect(plans[0].steps[0]).toMatchObject({ kind: 'call', concurrency: [1, 10], request: { path: `/${SCHEMA}/execute` } })
	expect(panel().textContent).toContain('Sales: held 10 at once · Sales: did not keep the limits with 40 at once')
	expect(within(panel()).getByRole('table', { name: 'Errors' }).textContent).toContain('too many')
	fireEvent.click(within(panel()).getByRole('button', { name: 'Run' }))
	await waitFor(() => expect(within(panel()).getAllByText('Failed').length).toBeGreaterThan(0))
	const against = within(panel()).getByLabelText('Compare with') as HTMLSelectElement
	fireEvent.change(against, { target: { value: against.options[1].value } })
	expect(within(panel()).getByRole('table', { name: 'Steps' }).textContent).toContain('60 (30 · +100 %)')
})

test('what writes is asked before; stopped, what was measured is its report', async () => {
	const runner = vi.fn<PerformanceRunner>((_plan, onProgress, signal) => new Promise((_resolve, reject) => {
		onProgress({ ms: 7, warmups: 0, totals: totals(3), steps: [] })
		signal.addEventListener('abort', () => reject(new Error('aborted')))
	}))
	await open(runner, [item('Fix', 'Products.update(p => ({ price: 1 }))'), { ...item('Load', ''), id: 'p', kind: 'performanceTest', definition: 'stage: test\nsteps: [{ saved: Fix }]' }])
	fireEvent.click(await waitFor(() => { for (const r of screen.queryAllByRole('treeitem', { expanded: false })) fireEvent.click(r.querySelector('.lw-chevron-button') ?? r); return screen.getByText('Load') }))
	await waitFor(() => expect(within(panel()).getByRole('tab', { name: 'Information' }).getAttribute('aria-selected')).toBe('true'))
	tab('Config')
	fireEvent.click(await waitFor(() => { const b = within(panel()).getByRole('button', { name: 'Run' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b }))
	const dialog = await screen.findByRole('dialog')
	expect(dialog.textContent).toMatch(/stage "test"[\s\S]*Fix/)
	expect(runner).not.toHaveBeenCalled()
	fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }))
	fireEvent.click(await within(panel()).findByRole('button', { name: 'Stop' }))
	await waitFor(() => expect(within(panel()).getAllByText('Stopped').length).toBeGreaterThan(0))
})

test('on the diagram, what runs is marked while it does', async () => {
	let say: (running?: Record<string, number>) => void = () => undefined
	let end: () => void = () => undefined
	await open((_plan, onProgress) => new Promise(resolve => {
		say = running => onProgress({ ms: 7, warmups: 0, totals: totals(3), steps: [], running })
		end = () => resolve(reportOf(30, 1))
	}), [item('Sales', 'Products'), item('Stock', 'Products'), { ...item('Load', ''), id: 'p', kind: 'performanceTest', definition: 'steps: [{ saved: Sales }, { name: Both, steps: [{ saved: Stock, concurrency: 4 }] }]' }])
	fireEvent.click(await waitFor(() => { for (const r of screen.queryAllByRole('treeitem', { expanded: false })) fireEvent.click(r.querySelector('.lw-chevron-button') ?? r); return screen.getByText('Load') }))
	await waitFor(() => expect(within(panel()).getByRole('tab', { name: 'Diagram' })).toBeTruthy())
	tab('Diagram')
	fireEvent.click(await waitFor(() => { const b = within(panel()).getByRole('button', { name: 'Run' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b }))
	await within(panel()).findByRole('button', { name: 'Stop' })
	const marked = () => within(panel()).queryAllByRole('button', { name: / · Running$/ }).map(b => b.textContent)
	await waitFor(() => { say({ 0: 1 }); expect(marked()).toEqual([expect.stringContaining('▶ 1')]) })
	expect(panel().querySelectorAll('.lw-perf-running').length).toBe(1)
	await waitFor(() => { say({ 1: 1, '1.0': 4 }); expect(marked()).toEqual([expect.stringContaining('Both'), expect.stringContaining('▶ 4')]) })
	// a backend of before doesn't say it
	await waitFor(() => { say(); expect(marked()).toEqual([]) })
	say({ 0: 1 })
	end()
	await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Run' })).toBeTruthy())
	expect(panel().querySelector('.lw-perf-running')).toBeNull()
})

test('without who runs them, they are not offered', async () => {
	await open(undefined)
	fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0])
	expect(await screen.findByRole('menuitem', { name: /New dashboard/ })).toBeTruthy()
	expect(screen.queryByRole('menuitem', { name: /New performance test/ })).toBeNull()
})
