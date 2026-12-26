import { describe, expect, test } from 'vitest'
import { addStep, changeStep, compareReports, duplicateStep, durationOf, layoutOf, moveStep, peakOf, PerfReport, planOf, projectTargets, ratioOf, readTest, removeStep, savedTargets, sleepOf, stepNamesOf, StoredReport, writesOf, writeTest } from '../src/domain/performanceTest'
import { SavedItem, parseExport, toExport } from '../src/domain/savedItems'
import { MemoryWorkspaceStore } from '../src/infrastructure/workspaceStores'
import { GatewayWorkspaceStore } from '../src/infrastructure/gatewayWorkspaceStore'
import { MemoryPerformanceReports, performanceRunner, REPORTS_KEPT, SharedPerformanceReports, WithLocalTests } from '../src/infrastructure/performanceStores'
import { WorkspaceController } from '../src/application/workspaceController'

const at = '2026-12-25T10:00:00.000Z'
const saved = (id: string, name: string, more: object = {}): SavedItem => ({ id, kind: 'query', schema: 's', name, mode: 'query', query: 'Orders', script: '', data: '{"id":1}', options: '{"timeout":5}', createdAt: at, updatedAt: at, ...more }) as SavedItem
const ITEMS: SavedItem[] = [
	{ id: 'f', kind: 'folder', schema: 's', name: 'Reports', createdAt: at, updatedAt: at },
	saved('q', 'Sales', { parentId: 'f' }), saved('w', 'Close', { mode: 'script', query: '', script: 'orm.execute("Orders.update(p => ({ open: false }))")' }), saved('o', 'Other', { schema: 't' })
]
const CONTENT = [{ type: 'folder', name: 'x', content: [
	{ type: 'query', name: 'byId', signature: 'shop.byId(id:integer)', body: 'Orders.filter(p => p.id == id)' },
	{ type: 'script', name: 'rename', signature: 'shop.rename(id:integer, name:string):integer', body: 'orm.execute("Orders.update(…)")' }] }]
const TARGETS = [...projectTargets([{ name: 'shop.byId', writes: false }, { name: 'list' }], [CONTENT]), ...savedTargets(ITEMS, 's')]
const TEXT = `
stage: test
limits: { p95: 200ms, errors: 1% }
steps:
  - run: shop.byId
    data: [{ id: 1 }, { id: 2 }]
    times: 20
    warmup: true
  - sleep: 100ms..2s
  - name: load
    mode: cycle
    concurrency: [1, 10]
    duration: 30s
    steps:
      - saved: Reports/Sales
      - mode: parallel
        steps:
          - run: shop.rename
          - { saved: Close, concurrency: 3 }
`

describe('the text of a performance test', () => {
	test('times, sleeps and proportions', () => {
		expect(['500ms', '2s', '1.5m', '1h', 250, 'x', '0s', -1].map(durationOf)).toEqual([500, 2000, 90000, 3600000, 250, undefined, undefined, undefined])
		expect(sleepOf('100ms..2s')).toEqual({ minMs: 100, maxMs: 2000 })
		expect(sleepOf('2s..1s')).toBeUndefined()
		expect(['1%', '0.5', 0, '200%'].map(ratioOf)).toEqual([0.01, 0.5, 0, undefined])
	})

	test('read without problems, written and read again the same; the calls at once', () => {
		const { test: read, problems } = readTest(TEXT, TARGETS)
		expect(problems).toEqual([])
		expect(readTest(writeTest(read!), TARGETS)).toEqual({ test: read, problems: [] })
		expect(peakOf(read!.steps)).toBe(40)
		expect(readTest('')).toEqual({ test: { steps: [] }, problems: [] })
	})

	test('what is wrong, by its step', () => {
		const wrong = (text: string) => readTest(text, TARGETS).problems.map(p => `${p.step ?? ''}: ${p.message}`).join('\n')
		expect(wrong('steps: [')).toMatch(/^: /)
		expect(wrong('step: []')).toContain('step is not one of')
		expect(wrong('steps: [{ run: nope }]')).toBe('0: nope is not a query or a script of a project')
		expect(wrong('steps: [{ run: list, saved: Close }]')).toContain('0: a call has run')
		expect(wrong('steps: [{ mode: cycle, steps: [{ sleep: soon }] }]')).toContain('0.0: sleep: a time')
		expect(wrong('steps: [{ mode: loop, steps: [] }]')).toMatch(/mode is one of[\s\S]*a group has steps/)
		expect(wrong('steps: [{ concurrency: [1, 2], steps: [{ run: list, concurrency: [1, 2] }] }]')).toContain('0.0: a ramp')
		expect(wrong('steps: [hello]')).toContain('0: a step is an object')
		expect(wrong('limits: { p95: fast, errors: 3 }\nsteps: []')).toMatch(/limits.p95[\s\S]*limits.errors/)
	})

	test('the plan: each call its request; the stage of the test over the options of the query', () => {
		const plan = planOf(readTest(TEXT, TARGETS).test!, 's', TARGETS)
		const options = { stage: 'test' }
		expect(plan.limits).toEqual({ p95: 200, errors: 0.01 })
		expect(plan.steps[0]).toEqual({ id: '0', kind: 'call', concurrency: [1], times: 20, warmup: true, request: { path: '/s/queries/shop.byId', bodies: [{ data: { id: 1 }, options }, { data: { id: 2 }, options }] } })
		expect(plan.steps[1]).toEqual({ id: '1', kind: 'sleep', minMs: 100, maxMs: 2000 })
		const load = plan.steps[2] as any
		expect(load).toMatchObject({ mode: 'cycle', concurrency: [1, 10], durationMs: 30000 })
		expect(load.steps[0].request).toEqual({ path: '/s/execute', bodies: [{ query: 'Orders', data: { id: 1 }, options: { timeout: 5, stage: 'test' } }] })
		expect(load.steps[1].steps[0].request).toEqual({ path: '/s/script', bodies: [{ script: 'orm.executeQuery("shop.rename", { id: id, name: name })', data: {}, options }] })
		expect(load.steps[1].steps[1].request.path).toBe('/s/script')
	})

	test('what writes, or may: by what the gateway says, by its text; one that is not known, may', () => {
		expect(TARGETS.map(t => [t.name, t.writes])).toEqual([['list', true], ['shop.byId', false], ['shop.rename', true], ['Close', true], ['Reports/Sales', false]])
		expect(writesOf(readTest(TEXT).test!, TARGETS)).toEqual(['shop.rename', 'Close'])
	})
})

describe('its steps changed in the tree', () => {
	const steps = [{ run: 'a' }, { mode: 'cycle' as const, steps: [{ run: 'b' }, { run: 'c' }] }]
	const text = (list: any[]): string => list.map(s => s.steps ? `(${text(s.steps)})` : s.run ?? s.sleep).join(' ')
	test('added after the chosen one, or in the chosen group; moved, duplicated and removed', () => {
		const added = (at?: string) => { const r = addStep(steps, { run: 'x' }, at); return [text(r.steps), r.id] }
		expect(added()).toEqual(['a (b c) x', '2'])
		expect(added('0')).toEqual(['a x (b c)', '1'])
		expect(added('1')).toEqual(['a (b c x)', '1.2'])
		expect(added('1.0')).toEqual(['a (b x c)', '1.1'])
		expect(text(moveStep(steps, '1.1', -1)!.steps)).toBe('a (c b)')
		expect(moveStep(steps, '1.1', 1)).toBeUndefined()
		expect(text(duplicateStep(steps, '1').steps)).toBe('a (b c) (b c)')
		expect(text(removeStep(steps, '1.0'))).toBe('a (c)')
		expect(text(changeStep(steps, '1.0', { run: 'z' }))).toBe('a (z c)')
		expect(text(steps)).toBe('a (b c)')
	})

	test('the diagram: down in a sequence, side by side at once, a group around what it has', () => {
		const { nodes } = layoutOf([{ run: 'a' }, { mode: 'parallel', steps: [{ run: 'b' }, { run: 'c' }] }])
		const [b, c] = nodes[1].children
		expect(nodes[1].y).toBeGreaterThan(nodes[0].y + nodes[0].height)
		expect([b.y === c.y, c.x > b.x + b.width]).toEqual([true, true])
		expect(nodes[1].x + nodes[1].width).toBeGreaterThan(c.x + c.width)
	})
})

const summary = (p95: number) => ({ count: 10, errors: 0, bytes: 0, perSecond: 5, min: 1, mean: 2, p50: 2, p95, p99: p95, max: p95 })
const report = (id: string, startedAt: string, steps: any[], definition = TEXT): StoredReport => ({
	id, test: 't', definition, schema: 's', steps: stepNamesOf(readTest(definition).test!),
	report: { startedAt, ms: 1, status: 'done', totals: summary(1), warmups: 0, steps, limits: [], ramps: [], timeline: { intervalMs: 1000, points: [] }, failures: [] } as PerfReport
})

describe('the reports', () => {
	test('compared by the names of the steps and their level, though one moved', () => {
		const now = report('b', '2', [{ id: '1', level: 1, ...summary(20) }, { id: '1', level: 10, ...summary(40) }], 'steps: [{ run: new }, { run: a }]')
		const before = report('a', '1', [{ id: '0', level: 1, ...summary(10) }, { id: '1', ...summary(5) }], 'steps: [{ run: a }, { run: gone }]')
		expect(compareReports(now, before).map(r => [r.name, r.level, r.now?.p95, r.before?.p95])).toEqual([['a', 1, 20, 10], ['a', 10, 40, undefined], ['gone', undefined, undefined, 5]])
	})

	test('the last one first; only the last ones are kept', async () => {
		const store = new MemoryPerformanceReports()
		for (let i = 0; i < REPORTS_KEPT + 3; i++) await store.put(report(`r${i}`, String(1000 + i), []))
		const kept = await store.of('t')
		expect([kept.length, kept[0].id]).toEqual([REPORTS_KEPT, `r${REPORTS_KEPT + 2}`])
	})

	test('the runner: its progress, then its report; what the backend refuses, said', async () => {
		const seen: number[] = []
		const answer = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch
		const run = (f: typeof fetch) => performanceRunner('http://ide/perf/x', f)({ limits: {}, steps: [] }, p => seen.push(p.ms), new AbortController().signal)
		expect(await run(answer('{"type":"started"}\n{"type":"progress","ms":5}\n{"type":"report","report":{"ms":9}}\n'))).toEqual({ ms: 9 })
		expect(seen).toEqual([5])
		await expect(run(answer('{"message":"600 calls at once"}', 400))).rejects.toThrow('600 calls at once')
		await expect(run(answer('{"type":"progress","ms":5}\n'))).rejects.toThrow('cut')
	})
})

test('kept in the browser and the rest in the workbench of the gateway; removed, its reports go too', async () => {
	const [gateway, browser, reports] = [new MemoryWorkspaceStore([ITEMS[0]], true), new MemoryWorkspaceStore([], true), new MemoryPerformanceReports()]
	const controller = new WorkspaceController(new WithLocalTests(gateway, browser, reports))
	await controller.load()
	const made = await controller.createPerformanceTest({ schema: 's', parentId: 'f', name: 'Load' }, TEXT)
	await controller.createQuery({ schema: 's', name: 'Q' }, { mode: 'query', query: 'A', script: '', data: '{}', options: '{}' })
	await reports.put({ ...report('r', '1', []), test: made.id })
	expect([(await gateway.all()).map(i => i.name), (await browser.all()).map(i => i.name)]).toEqual([['Reports', 'Q'], ['Load']])
	expect(parseExport(JSON.stringify(toExport([made])))![0]).toMatchObject({ kind: 'performanceTest', definition: TEXT })
	// its folder removed by someone else: it is at the top, not lost
	await gateway.remove(['f'])
	await controller.load()
	expect(controller.getState().items.find(i => i.id === made.id)?.parentId).toBeUndefined()
	await controller.remove(made.id)
	expect([await browser.all(), await reports.of(made.id)]).toEqual([[], []])
})

describe('with a gateway that keeps the performance tests', () => {
	/** A gateway in memory, as its answers */
	const gatewayOf = (kinds?: string[]) => {
		const items = new Map<string, any>([['f', { ...ITEMS[0], version: '1' }]])
		const kept: any[] = []
		const admin = {
			workbench: async () => ({ version: String(items.size), items: [...items.values()].map(i => ({ ...i })), kinds }),
			putItems: async (list: any[]) => {
				if (list.some(i => i.schema === 'gone')) throw new Error('no schema gone')
				for (const i of list) items.set(i.id, { ...i, version: 'v' })
				return { items: list.map(i => ({ id: i.id, version: 'v' })) }
			},
			removeItems: async (ids: string[]) => { for (const id of ids) items.delete(id); return { removed: ids } },
			reports: async (_: string, test: string) => kept.filter(r => r.test === test),
			putReport: async (r: any) => { kept.push(r) },
			removeReports: async (_: string, test: string, ids?: string[]) => { for (const r of [...kept]) if (r.test === test && (!ids || ids.includes(r.id))) kept.splice(kept.indexOf(r), 1) }
		}
		return { admin: admin as any, items, kept }
	}
	const ALL_KINDS = ['folder', 'query', 'diagram', 'panel', 'performanceTest']
	const stores = (admin: any) => {
		const [browser, local] = [new MemoryWorkspaceStore([], true), new MemoryPerformanceReports()]
		const gateway = new GatewayWorkspaceStore(admin)
		const reports = new SharedPerformanceReports(gateway, admin, local)
		return { browser, local, reports, controller: new WorkspaceController(new WithLocalTests(gateway, browser, reports, local)) }
	}

	test('they are kept there with their reports, and removed they go together', async () => {
		const { admin, items, kept } = gatewayOf(ALL_KINDS)
		const { browser, reports, controller } = stores(admin)
		await controller.load()
		const made = await controller.createPerformanceTest({ schema: 's', parentId: 'f', name: 'Load' }, TEXT)
		await reports.put({ ...report('r1', '1', []), test: made.id })
		await reports.put({ ...report('r2', '2', []), test: made.id })
		expect([items.get(made.id)?.definition, (await browser.all()).length, (await reports.of(made.id)).map(r => r.id)]).toEqual([TEXT, 0, ['r2', 'r1']])
		await reports.remove(['r1'])
		expect(kept.map(r => r.id)).toEqual(['r2'])
		await controller.remove(made.id)
		expect([items.has(made.id), kept]).toEqual([false, []])
	})

	test('the ones there were in this browser go to it; one that can\'t, stays', async () => {
		const { admin, items, kept } = gatewayOf(ALL_KINDS)
		const { browser, local, controller } = stores(admin)
		const base = { kind: 'performanceTest' as const, definition: TEXT, createdAt: '1', updatedAt: '1' }
		await browser.put([{ ...base, id: 'a', schema: 's', name: 'Mine', parentId: 'nowhere' }, { ...base, id: 'b', schema: 'gone', name: 'Other' }])
		await local.put({ ...report('r1', '1', []), test: 'a' })
		await controller.load()
		expect([items.get('a')?.name, items.get('a')?.parentId, kept.map(r => r.id)]).toEqual(['Mine', undefined, ['r1']])
		expect([(await browser.all()).map(i => i.id), await local.of('a')]).toEqual([['b'], []])
		expect(controller.getState().items.map(i => i.id).sort()).toEqual(['a', 'b', 'f'])
	})

	test('a gateway before 9.41 doesn\'t keep them: this browser', async () => {
		const { admin, items, kept } = gatewayOf()
		const { browser, local, reports, controller } = stores(admin)
		await controller.load()
		const made = await controller.createPerformanceTest({ schema: 's', name: 'Load' }, TEXT)
		await reports.put({ ...report('r1', '1', []), test: made.id })
		expect([items.has(made.id), kept, (await browser.all()).length, (await local.of(made.id)).length]).toEqual([false, [], 1, 1])
	})
})
