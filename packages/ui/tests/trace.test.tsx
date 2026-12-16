// options.trace (docs/TRACE.md): the trace of a run, whole or live, its tree, and the check and tab of the workbench.
import { describe, expect, test, vi } from 'vitest'
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { applyTraceEvent, formatMs, spanDetail, traceOf, traceRows, traceSummary, traceTree, TraceEvent, TraceSpan } from '../src/domain/trace'
import { WorkbenchController } from '../src/application/workbench'
import { RestQueryApi } from '../src/infrastructure/restQueryApi'
import { TraceView } from '../src/components/TraceView'
import { FakeApi, WHO_READS } from './fakes'

const SPANS: TraceSpan[] = [
	{ id: 1, name: 'execute', startMs: 0, durationMs: 10, attributes: { expression: 'Authors.include(p => p.books)', rows: 2 } },
	{ id: 2, parent: 1, name: 'compile', startMs: 0.1, durationMs: 0.2, attributes: { cacheHit: true, entity: 'Authors', action: 'select' } },
	{ id: 3, parent: 1, name: 'sentence', startMs: 1, durationMs: 8, attributes: { entity: 'Authors', action: 'select', source: 'main', dialect: 'SQLite', sentence: 'SELECT a.id FROM Authors a', rows: 2 } },
	{ id: 4, parent: 3, name: 'includes', startMs: 4, durationMs: 4, attributes: { includes: ['books'], parents: 2, mode: 'sequential' } },
	{ id: 5, parent: 4, name: 'sentence', startMs: 4.5, durationMs: 3, attributes: { entity: 'Books', action: 'select', source: 'main', dialect: 'SQLite', sentence: 'SELECT b.id FROM Books b', parameters: { LambdaOrmParentId: [1, 2] }, rows: 6 } }
]

describe('the trace as a domain', () => {
	test('events build the spans: a start adds one, an end closes it with what it learned', () => {
		const events: TraceEvent[] = [
			{ event: 'start', id: 1, name: 'execute', startMs: 0, attributes: { expression: 'Q' } },
			{ event: 'start', id: 2, parent: 1, name: 'sentence', startMs: 1, attributes: { entity: 'Authors' } },
			{ event: 'end', id: 2, durationMs: 3, attributes: { rows: 4 } },
			{ event: 'end', id: 1, durationMs: 5, error: 'boom' }
		]
		let spans: TraceSpan[] = []
		const seen: TraceSpan[][] = []
		for (const event of events) { spans = applyTraceEvent(spans, event); seen.push(spans) }
		expect(seen[1][1].durationMs).toBeUndefined()
		expect(spans).toEqual([
			{ id: 1, name: 'execute', startMs: 0, durationMs: 5, attributes: { expression: 'Q' }, error: 'boom' },
			{ id: 2, parent: 1, name: 'sentence', startMs: 1, durationMs: 3, attributes: { entity: 'Authors', rows: 4 } }
		])
		// each event a new list: what was shown is not changed
		expect(seen[0]).not.toBe(seen[1])
	})

	test('a tree in the order they started; folded spans hide their children; its summary', () => {
		const roots = traceTree([...SPANS].reverse())
		expect(roots.map(r => r.span.id)).toEqual([1])
		expect(traceRows(roots).map(n => [n.span.id, n.depth])).toEqual([[1, 0], [2, 1], [3, 1], [4, 2], [5, 3]])
		expect(traceRows(roots, new Set([3])).map(n => n.span.id)).toEqual([1, 2, 3])
		expect(traceSummary(SPANS)).toEqual({ totalMs: 10, sentences: 2, connections: 0, errors: 0, running: 0 })
		expect(spanDetail(SPANS[2])).toBe('Authors.select · main (SQLite) · 2 rows')
		expect(spanDetail(SPANS[3])).toBe('books · 2 parents · sequential')
		expect(formatMs(0.123)).toBe('0.12 ms')
		expect(formatMs(1250)).toBe('1.25 s')
		expect(traceOf([{ nope: 1 }])).toBeUndefined()
		expect(traceOf(SPANS)).toHaveLength(5)
	})
})

describe('the trace through the gateway', () => {
	test('RestQueryApi.stream: the lines @trace go to onTrace, never among the rows', async () => {
		const text = '{"@trace":{"event":"start","id":1,"name":"execute","startMs":0,"attributes":{}}}\n{"id":1}\n{"@trace":{"event":"end","id":1,"durationMs":2}}\n{"@end":{"rows":1}}\n'
		const fetcher = vi.fn(async () => new Response(text, { status: 200, headers: { 'content-type': 'application/x-ndjson' } }))
		const rows: unknown[] = []
		const events: TraceEvent[] = []
		const outcome = await new RestQueryApi('http://gw', () => ({}), fetcher as any).stream('s', 'Q', {}, { trace: true }, b => rows.push(...b), undefined, false, e => events.push(e))
		expect(rows).toEqual([{ id: 1 }])
		expect(outcome.rows).toBe(1)
		expect(events.map(e => e.event)).toEqual(['start', 'end'])
		expect(JSON.parse((fetcher.mock.calls[0] as any)[1].body).options).toEqual({ trace: true })
	})

	test('without the check, run asks for no trace: its options as they are', async () => {
		const api = new FakeApi() as any
		let asked: unknown = 'none'
		api.stream = async (_s: string, _q: string, _d: unknown, options: unknown, onRows: (rows: unknown[]) => void, _signal?: AbortSignal, _lines?: boolean, onTrace?: unknown) => {
			asked = { options, onTrace }
			onRows([{ id: 1 }])
			return { rows: 1, bytes: 9 }
		}
		const wb = new WorkbenchController(api, undefined, { schema: 's', whoami: WHO_READS, query: 'Products' })
		await wb.run('execute')
		expect(asked).toEqual({ options: undefined, onTrace: undefined })
		expect(wb.getState().traceSpans).toBeUndefined()
	})

	test('the check and the option trace are one: checked it is in the options, written in them it checks', () => {
		const wb = new WorkbenchController(new FakeApi() as any, undefined, { schema: 's', whoami: WHO_READS, query: 'Products', options: '{"stage":"default"}' })
		expect(wb.getState().trace).toBe(false)
		wb.setTrace(true)
		expect(JSON.parse(wb.getState().options)).toEqual({ stage: 'default', trace: true })
		wb.update({ options: '{"stage":"default"}' })
		expect(wb.getState().trace).toBe(false)
		wb.update({ options: '{"trace":true}' })
		expect(wb.getState().trace).toBe(true)
		wb.setTrace(false)
		expect(wb.getState().options).toBe('{}')
		// one kept with trace (a saved query, the history) starts checked
		expect(new WorkbenchController(new FakeApi() as any, undefined, { options: '{"trace":true}' }).getState().trace).toBe(true)
	})

	test('with the check, run streams its trace live, beside its rows', async () => {
		const api = new FakeApi() as any
		let asked: unknown
		api.stream = async (_s: string, _q: string, _d: unknown, options: unknown, onRows: (rows: unknown[]) => void, _signal?: AbortSignal, _lines?: boolean, onTrace?: (e: TraceEvent) => void) => {
			asked = options
			onTrace!({ event: 'start', id: 1, name: 'execute', startMs: 0, attributes: {} })
			onRows([{ id: 1 }])
			onTrace!({ event: 'end', id: 1, durationMs: 2, attributes: { rows: 1 } })
			return { rows: 1, bytes: 9 }
		}
		const wb = new WorkbenchController(api, undefined, { schema: 's', whoami: WHO_READS, query: 'Products', options: '{"stage":"default"}' })
		wb.setTrace(true)
		const result = await wb.run('execute')
		expect(asked).toEqual({ stage: 'default', trace: true })
		expect(result).toMatchObject({ ok: true, rows: 1 })
		expect(wb.getState().traceSpans).toEqual([{ id: 1, name: 'execute', startMs: 0, durationMs: 2, attributes: { rows: 1 } }])
		expect(wb.getState().traceMissing).toBeUndefined()
	})

	test('executed whole (no streaming): { result, trace } is its result and its trace; a failure keeps its trace', async () => {
		const api = new FakeApi() as any
		delete api.stream
		api.execute = async (_s: string, query: string, _d: unknown, options: any) => {
			if (query === 'Bad') throw Object.assign(new Error('unique'), { name: 'ExecutionError', status: 409, details: { trace: SPANS.slice(0, 1) } })
			return options?.trace ? { result: [{ id: 1 }, { id: 2 }], trace: SPANS } : [{ id: 1 }]
		}
		const wb = new WorkbenchController(api, undefined, { schema: 's', whoami: WHO_READS, query: 'Authors' })
		wb.setTrace(true)
		expect(await wb.run('execute')).toMatchObject({ ok: true, rows: 2, value: [{ id: 1 }, { id: 2 }] })
		expect(wb.getState().traceSpans).toHaveLength(5)
		wb.update({ query: 'Bad' })
		expect(await wb.run('execute')).toMatchObject({ ok: false, error: { name: 'ExecutionError' } })
		expect(wb.getState().traceSpans).toHaveLength(1)
		// an older gateway: the rows as they came, and it says there is no trace
		api.execute = async () => [{ id: 1 }]
		wb.update({ query: 'Authors' })
		expect(await wb.run('execute')).toMatchObject({ ok: true, rows: 1 })
		expect(wb.getState().traceMissing).toBe(true)
	})
})

describe('TraceView', () => {
	test('its rows, a span chosen shows its sentence and parameters; folding hides its children', () => {
		render(<TraceView spans={SPANS} />)
		expect(screen.getAllByRole('treeitem')).toHaveLength(5)
		expect(screen.getByRole('status').textContent).toContain('10.0 ms')
		fireEvent.click(screen.getAllByRole('treeitem')[4])
		expect(screen.getByText('SELECT b.id FROM Books b')).toBeTruthy()
		expect(screen.getByText(/LambdaOrmParentId/)).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'collapse all' }))
		expect(screen.getAllByRole('treeitem')).toHaveLength(1)
	})

	test('empty, tracing and without a trace', () => {
		const { rerender } = render(<TraceView spans={[]} />)
		expect(screen.getByText(/Run the query/)).toBeTruthy()
		rerender(<TraceView spans={[]} running />)
		expect(screen.getByText('tracing…')).toBeTruthy()
		rerender(<TraceView spans={[]} missing locale="es" />)
		expect(screen.getByText(/no dio el trace/)).toBeTruthy()
	})
})
