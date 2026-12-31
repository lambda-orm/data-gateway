import YAML from 'js-yaml'
import { callNameOf, parseSignature } from './functionSignature'
import type { SavedItem, SavedQuery } from './savedItems'

/**
 * A performance test: steps that run queries and scripts that already exist (of a project, by the name they are called;
 * of the workbench, by their folder and name). A step is a call, a sleep or a group of steps, which may have groups in
 * it: sequence (one after another), parallel (all at once) or cycle (each turn takes the next one and, after the last,
 * the first again). A call or a group is repeated: `times` or for a `duration`, `concurrency` at once; several values of
 * concurrency are a ramp, level after level, up to the first that doesn't keep the limits.
 */
export type GroupMode = 'sequence' | 'parallel' | 'cycle'
export const GROUP_MODES: GroupMode[] = ['sequence', 'parallel', 'cycle']
export type StepKind = 'call' | 'sleep' | 'group'

export interface PerfStep {
	name?: string
	/** a query or a script of a project, by the name it is called ([namespace.]name) */
	run?: string
	/** a query or a script of the workbench: Folder/Name */
	saved?: string
	/** 2s, or between two: 100ms..500ms */
	sleep?: string | number
	mode?: GroupMode
	steps?: PerfStep[]
	/** the parameters: one object, or a list whose items are taken in turn */
	data?: unknown
	concurrency?: number | number[]
	times?: number
	duration?: string | number
	/** it runs, but it is not measured */
	warmup?: boolean
}

export interface PerfLimits { p50?: string | number, p95?: string | number, p99?: string | number, errors?: string | number, perSecond?: number }
export const LIMITS: (keyof PerfLimits)[] = ['p50', 'p95', 'p99', 'errors', 'perSecond']

export interface PerfTest {
	stage?: string
	view?: string
	/** how long a call may take */
	timeout?: string | number
	limits?: PerfLimits
	steps: PerfStep[]
}

export interface PerfProblem { /** the id of the step (0.1), none: of the test */ step?: string, message: string }

/** A query or a script a step may run */
export interface PerfTarget {
	ref: 'run' | 'saved'
	name: string
	kind: 'query' | 'script'
	/** it changes data, or it may: a script whose text can't be told */
	writes: boolean
	params: string[]
	item?: SavedQuery
}

export const EMPTY_TEST = 'steps: []\n'

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)

/** 500ms, 2s, 1.5m, 1h; a number, ms */
export const durationOf = (value: unknown): number | undefined => {
	if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined
	const found = typeof value === 'string' ? /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h)?\s*$/.exec(value) : null
	if (!found) return undefined
	const ms = Number(found[1]) * ({ ms: 1, s: 1000, m: 60000, h: 3600000 }[found[2] ?? 'ms']!)
	return ms > 0 ? ms : undefined
}

/** 2s, or 100ms..500ms */
export const sleepOf = (value: unknown): { minMs: number, maxMs: number } | undefined => {
	const parts = typeof value === 'string' && value.includes('..') ? value.split('..') : [value, value]
	const [minMs, maxMs] = parts.map(durationOf)
	return parts.length === 2 && minMs !== undefined && maxMs !== undefined && minMs >= 1 && maxMs >= minMs ? { minMs, maxMs } : undefined
}

/** 1% or 0.01 */
export const ratioOf = (value: unknown): number | undefined => {
	const found = typeof value === 'string' ? /^\s*(\d+(?:\.\d+)?)\s*(%)?\s*$/.exec(value) : null
	const n = typeof value === 'number' ? value : found ? Number(found[1]) / (found[2] ? 100 : 1) : NaN
	return n >= 0 && n <= 1 ? n : undefined
}

export const levelsOf = (value: unknown): number[] | undefined => {
	const list = value === undefined ? [1] : Array.isArray(value) ? value : [value]
	return list.length && list.every(n => Number.isInteger(n) && n > 0) ? list : undefined
}

export const kindOfStep = (step: PerfStep): StepKind => step.sleep !== undefined ? 'sleep' : step.steps !== undefined || step.mode !== undefined ? 'group' : 'call'

/** What a step is called where it is shown */
export const labelOfStep = (step: PerfStep): string => step.name || step.run || step.saved || (step.sleep !== undefined ? `sleep ${step.sleep}` : step.steps ? step.mode ?? 'sequence' : '?')

/** Every step with its id (0, 0.1…), from the first */
export const eachStep = (steps: PerfStep[], visit: (step: PerfStep, id: string, parents: PerfStep[]) => void, at = '', parents: PerfStep[] = []): void =>
	steps.forEach((step, i) => {
		const id = at ? `${at}.${i}` : String(i)
		visit(step, id, parents)
		if (Array.isArray(step.steps)) eachStep(step.steps, visit, id, [...parents, step])
	})

/** The calls there may be at once */
export const peakOf = (steps: PerfStep[], mode: GroupMode = 'sequence'): number => {
	const each = steps.map(step => {
		if (step.sleep !== undefined) return 0
		return Math.max(...(levelsOf(step.concurrency) ?? [1])) * (kindOfStep(step) === 'group' ? peakOf(step.steps ?? [], step.mode) : 1)
	})
	return mode === 'parallel' ? each.reduce((a, b) => a + b, 0) : Math.max(0, ...each)
}

const TEST_KEYS = ['stage', 'view', 'timeout', 'limits', 'steps']
const KEYS: Record<StepKind, string[]> = {
	call: ['name', 'run', 'saved', 'data', 'concurrency', 'times', 'duration', 'warmup'],
	sleep: ['name', 'sleep'],
	group: ['name', 'mode', 'steps', 'concurrency', 'times', 'duration', 'warmup']
}

/** The text of a test, read and checked; targets: what its calls may run (undefined while it is not known) */
export const readTest = (text: string, targets?: PerfTarget[]): { test?: PerfTest, problems: PerfProblem[] } => {
	let raw: unknown
	try { raw = YAML.load(text) } catch (e: any) { return { problems: [{ message: e?.message ?? String(e) }] } }
	if (raw === undefined || raw === null) raw = { steps: [] }
	if (!isObject(raw)) return { problems: [{ message: 'a performance test is an object with steps' }] }
	const problems: PerfProblem[] = []
	const say = (message: string, step?: string) => { problems.push({ ...(step !== undefined ? { step } : {}), message }) }
	for (const key of Object.keys(raw)) if (!TEST_KEYS.includes(key)) say(`${key} is not one of ${TEST_KEYS.join(', ')}`)
	if (raw.timeout !== undefined && durationOf(raw.timeout) === undefined) say('timeout: a time (500ms, 10s)')
	if (raw.limits !== undefined && !isObject(raw.limits)) say('limits is an object')
	for (const [name, value] of Object.entries(isObject(raw.limits) ? raw.limits : {})) {
		if (!LIMITS.includes(name as keyof PerfLimits)) say(`limits.${name} is not one of ${LIMITS.join(', ')}`)
		else if (name === 'errors' ? ratioOf(value) === undefined : name === 'perSecond' ? !(typeof value === 'number' && value > 0) : durationOf(value) === undefined) {
			say(`limits.${name}: ${name === 'errors' ? 'a proportion (1%)' : name === 'perSecond' ? 'a number' : 'a time (200ms)'}`)
		}
	}
	// a shape the views can't show (a step that is not an object) stops here
	const shaped = (steps: unknown, at: string): steps is PerfStep[] => {
		if (!Array.isArray(steps)) { say('steps is a list', at || undefined); return false }
		return steps.map((step, i) => {
			const id = at ? `${at}.${i}` : String(i)
			if (!isObject(step)) { say('a step is an object: run, saved, sleep or steps', id); return false }
			return step.steps === undefined || shaped(step.steps, id)
		}).every(Boolean)
	}
	if (!shaped(raw.steps ?? [], '')) return { problems }
	const test = { ...raw, steps: raw.steps ?? [] } as PerfTest
	eachStep(test.steps, (step, id, parents) => {
		const kind = kindOfStep(step)
		for (const key of Object.keys(step)) if (!KEYS[kind].includes(key)) say(`${key} is not of a ${kind}: ${KEYS[kind].join(', ')}`, id)
		if (kind === 'sleep') {
			if (!sleepOf(step.sleep)) say('sleep: a time (2s), or between two (100ms..500ms)', id)
			return
		}
		const levels = levelsOf(step.concurrency)
		if (!levels) say('concurrency: a whole number, or a list of them (a ramp)', id)
		else if (levels.length > 1 && parents.some(p => (levelsOf(p.concurrency)?.length ?? 1) > 1)) say('a ramp of concurrency can\'t be inside another', id)
		if (step.times !== undefined && !(Number.isInteger(step.times) && step.times > 0)) say('times: a whole number', id)
		if (step.duration !== undefined && durationOf(step.duration) === undefined) say('duration: a time (30s, 2m)', id)
		if (kind === 'group') {
			if (step.mode !== undefined && !GROUP_MODES.includes(step.mode)) say(`mode is one of ${GROUP_MODES.join(', ')}`, id)
			if (!step.steps?.length) say('a group has steps', id)
			return
		}
		if (!step.run === !step.saved) { say('a call has run (a query or a script of a project) or saved (one of the workbench)', id); return }
		if (step.data !== undefined && !isObject(step.data) && !(Array.isArray(step.data) && step.data.length && step.data.every(isObject))) say('data: an object, or a list of them', id)
		if (targets && !targetOfStep(step, targets)) say(`${step.run ?? step.saved} is not a query or a script of ${step.run ? 'a project' : 'the workbench'}`, id)
	})
	return { test, problems }
}

export const writeTest = (test: PerfTest): string => {
	const ordered = (step: PerfStep): PerfStep => {
		const kind = kindOfStep(step)
		const out: Record<string, unknown> = {}
		for (const key of [...KEYS[kind].filter(k => k !== 'steps'), 'steps']) {
			const value = (step as Record<string, unknown>)[key]
			if (value === undefined || value === '' || value === false) continue
			out[key] = key === 'steps' ? (value as PerfStep[]).map(ordered) : value
		}
		return out as PerfStep
	}
	const limits = Object.fromEntries(Object.entries(test.limits ?? {}).filter(([, v]) => v !== undefined && v !== ''))
	return YAML.dump({
		...(test.stage ? { stage: test.stage } : {}),
		...(test.view ? { view: test.view } : {}),
		...(test.timeout ? { timeout: test.timeout } : {}),
		...(Object.keys(limits).length ? { limits } : {}),
		steps: test.steps.map(ordered)
	}, { lineWidth: 120, noRefs: true })
}

// ─── the steps, changed in the tree ───
const indexesOf = (id: string) => id.split('.').map(Number)

export const stepAt = (steps: PerfStep[], id: string): PerfStep | undefined => {
	let list: PerfStep[] | undefined = steps
	let found: PerfStep | undefined
	for (const i of indexesOf(id)) { found = list?.[i]; list = found?.steps }
	return found
}

/** The list a step is in, changed (with where it is there) */
const inList = (steps: PerfStep[], path: number[], change: (list: PerfStep[], i: number) => PerfStep[]): PerfStep[] => path.length === 1
	? change([...steps], path[0])
	: steps.map((s, i) => i === path[0] ? { ...s, steps: inList(s.steps ?? [], path.slice(1), change) } : s)

export const changeStep = (steps: PerfStep[], id: string, patch: Partial<PerfStep>): PerfStep[] =>
	inList(steps, indexesOf(id), (list, i) => { list[i] = { ...list[i], ...patch }; return list })

export const removeStep = (steps: PerfStep[], id: string): PerfStep[] => inList(steps, indexesOf(id), (list, i) => { list.splice(i, 1); return list })

/** At the end of a group, after any other step, or at the end; with the id it has there */
export const addStep = (steps: PerfStep[], step: PerfStep, at?: string): { steps: PerfStep[], id: string } => {
	const target = at === undefined ? undefined : stepAt(steps, at)
	if (at === undefined || !target) return { steps: [...steps, step], id: String(steps.length) }
	if (kindOfStep(target) === 'group') return { steps: changeStep(steps, at, { steps: [...target.steps ?? [], step] }), id: `${at}.${target.steps?.length ?? 0}` }
	return insertAfter(steps, at, step)
}

const insertAfter = (steps: PerfStep[], id: string, step: PerfStep) => {
	const path = indexesOf(id)
	return { steps: inList(steps, path, (list, i) => { list.splice(i + 1, 0, step); return list }), id: [...path.slice(0, -1), path[path.length - 1] + 1].join('.') }
}

export const duplicateStep = (steps: PerfStep[], id: string) => insertAfter(steps, id, JSON.parse(JSON.stringify(stepAt(steps, id))))

/** One place up or down among those of its group; undefined when it can't */
export const moveStep = (steps: PerfStep[], id: string, by: -1 | 1): { steps: PerfStep[], id: string } | undefined => {
	const path = indexesOf(id)
	const to = path[path.length - 1] + by
	const siblings = path.length === 1 ? steps : stepAt(steps, path.slice(0, -1).join('.'))?.steps ?? []
	if (to < 0 || to >= siblings.length) return undefined
	return { steps: inList(steps, path, (list, i) => { [list[i], list[to]] = [list[to], list[i]]; return list }), id: [...path.slice(0, -1), to].join('.') }
}

// ─── what the calls run ───
const WRITES = /\.\s*(insert|bulkInsert|update|updateAll|bulkUpdate|delete|deleteAll|bulkDelete|upsert|bulkUpsert|merge|bulkMerge|truncate)\s*\(/
const textWrites = (kind: 'query' | 'script', text: string) => WRITES.test(text) || (kind === 'script' && /\bexecuteQuery\b|\bexecute\s*\((?!\s*["'`])/.test(text))

/** The queries and the scripts of the workbench of a schema, by their folder and name */
export const savedTargets = (items: SavedItem[], schema: string): PerfTarget[] => {
	const byId = new Map(items.map(i => [i.id, i]))
	const pathOf = (item: SavedItem): string => {
		const parent = item.parentId ? byId.get(item.parentId) : undefined
		return parent ? `${pathOf(parent)}/${item.name}` : item.name
	}
	return items.filter((i): i is SavedQuery => i.kind === 'query' && i.schema === schema)
		.map(item => ({ ref: 'saved' as const, name: pathOf(item), kind: item.mode, writes: textWrites(item.mode, item.mode === 'script' ? item.script : item.query), params: [], item }))
		.sort((a, b) => a.name.localeCompare(b.name))
}

/** Those of the projects: the queries the gateway lists, and what their contents have (the scripts are only there) */
export const projectTargets = (listed: { name: string, signature?: string, writes?: boolean }[], contents: unknown[]): PerfTarget[] => {
	const found = new Map<string, PerfTarget>()
	const visit = (content: unknown): void => {
		for (const e of Array.isArray(content) ? content : []) {
			if (e?.type === 'folder') visit(e.content)
			if ((e?.type !== 'query' && e?.type !== 'script') || typeof e.name !== 'string') continue
			const signature = typeof e.signature === 'string' ? e.signature : undefined
			const name = callNameOf(signature, e.name)
			found.set(name, { ref: 'run', name, kind: e.type, writes: textWrites(e.type, String(e.body ?? '')), params: signature ? parseSignature(signature)?.params.map(p => p.name) ?? [] : [] })
		}
	}
	contents.forEach(visit)
	for (const q of listed) {
		// the gateway knows whether it writes; one that doesn't say it, only by its text
		const known = found.get(q.name)
		found.set(q.name, { ref: 'run', name: q.name, kind: 'query', writes: q.writes ?? known?.writes ?? true, params: known?.params ?? (q.signature ? parseSignature(q.signature)?.params.map(p => p.name) ?? [] : []) })
	}
	return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const targetOfStep = (step: PerfStep, targets: PerfTarget[]): PerfTarget | undefined =>
	step.run ? targets.find(t => t.ref === 'run' && t.name === step.run) : step.saved ? targets.find(t => t.ref === 'saved' && t.name === step.saved) : undefined

/** The names of what a test runs that writes */
export const writesOf = (test: PerfTest, targets: PerfTarget[]): string[] => {
	const names = new Set<string>()
	eachStep(test.steps, step => { const target = targetOfStep(step, targets); if (target?.writes) names.add(target.name) })
	return [...names]
}

// ─── the plan the runner takes: every call resolved to its request ───
export type PlanStep =
	| { id: string, kind: 'sleep', minMs: number, maxMs: number }
	| { id: string, kind: 'call', request: { path: string, bodies: unknown[] }, concurrency: number[], times?: number, durationMs?: number, warmup?: boolean }
	| { id: string, kind: 'group', mode: GroupMode, steps: PlanStep[], concurrency: number[], times?: number, durationMs?: number, warmup?: boolean }

export interface PerfPlan { timeoutMs?: number, limits: { p50?: number, p95?: number, p99?: number, errors?: number, perSecond?: number }, steps: PlanStep[] }

const jsonOf = (text: string, what: string): Record<string, unknown> => {
	if (!text.trim()) return {}
	let value: unknown
	try { value = JSON.parse(text) } catch (e: any) { throw new Error(`${what} is not JSON: ${e?.message ?? e}`) }
	if (!isObject(value)) throw new Error(`${what} is not an object`)
	return value
}

/** A test without problems, as the runner takes it */
export const planOf = (test: PerfTest, schema: string, targets: PerfTarget[]): PerfPlan => {
	const base = schema ? `/${schema}` : ''
	const chosen = { ...(test.stage ? { stage: test.stage } : {}), ...(test.view ? { view: test.view } : {}) }
	const requestOf = (step: PerfStep) => {
		const target = targetOfStep(step, targets)
		if (!target) throw new Error(`${step.run ?? step.saved} is not there`)
		const { item } = target
		const given = step.data === undefined ? undefined : Array.isArray(step.data) ? step.data : [step.data]
		const list = given ?? [item ? jsonOf(item.data, `the data of ${target.name}`) : {}]
		const options = { ...(item ? jsonOf(item.options, `the options of ${target.name}`) : {}), ...chosen }
		if (item) return { path: `${base}${item.mode === 'script' ? '/script' : '/execute'}`, bodies: list.map(data => item.mode === 'script' ? { script: item.script, data, options } : { query: item.query, data, options }) }
		// a script of a project is called from a script, by its name
		if (target.kind === 'script') return { path: `${base}/script`, bodies: list.map(data => ({ script: `orm.executeQuery(${JSON.stringify(target.name)}, { ${target.params.map(p => `${p}: ${p}`).join(', ')} })`, data, options })) }
		return { path: `${base}/queries/${encodeURIComponent(target.name)}`, bodies: list.map(data => ({ data, options })) }
	}
	const stepsOf = (steps: PerfStep[], at: string): PlanStep[] => steps.map((step, i) => {
		const id = at ? `${at}.${i}` : String(i)
		const kind = kindOfStep(step)
		if (kind === 'sleep') return { id, kind, ...sleepOf(step.sleep)! }
		const repeated = {
			concurrency: levelsOf(step.concurrency) ?? [1],
			...(step.times ? { times: step.times } : {}),
			...(step.duration !== undefined ? { durationMs: durationOf(step.duration) } : {}),
			...(step.warmup ? { warmup: true } : {})
		}
		return kind === 'group'
			? { id, kind, mode: step.mode ?? 'sequence', steps: stepsOf(step.steps ?? [], id), ...repeated }
			: { id, kind, request: requestOf(step), ...repeated }
	})
	const limits = Object.fromEntries(Object.entries(test.limits ?? {}).map(([name, value]) => [name, name === 'errors' ? ratioOf(value) : name === 'perSecond' ? value : durationOf(value)]))
	return { ...(test.timeout !== undefined ? { timeoutMs: durationOf(test.timeout) } : {}), limits, steps: stepsOf(test.steps, '') }
}

// ─── the reports ───
export interface PerfSummary { count: number, errors: number, bytes: number, perSecond: number, min: number, mean: number, p50: number, p95: number, p99: number, max: number }
export interface PerfStepSummary extends PerfSummary { id: string, level?: number }
export interface PerfProgress {
	ms: number
	warmups: number
	totals: PerfSummary
	steps: PerfStepSummary[]
	/** the steps that ran since the progress before, by their id, with the most each had at once; not said by a runner of before */
	running?: Record<string, number>
}
export interface PerfReport {
	startedAt: string
	ms: number
	/** done: without limits, it neither passes nor fails */
	status: 'passed' | 'failed' | 'stopped' | 'done'
	totals: PerfSummary
	warmups: number
	steps: PerfStepSummary[]
	limits: { limit: keyof PerfLimits, wanted: number, got: number, ok: boolean }[]
	/** best: the last level that kept the limits */
	ramps: { step: string, best?: number, levels: ({ level: number, ok: boolean } & PerfSummary)[] }[]
	timeline: { intervalMs: number, points: { count: number, errors: number, p50: number, p95: number }[] }
	failures: { step: string, status?: number, message: string, count: number }[]
}

/** A run, kept: its report, and the test as it was (its text, the names of its steps) */
export interface StoredReport {
	id: string
	/** the saved test it is of */
	test: string
	definition: string
	schema: string
	stage?: string
	view?: string
	/** by the id of each step: its names from the top (load / Orders.byId), and what it is */
	steps: Record<string, { name: string, kind: StepKind }>
	report: PerfReport
}

export const stepNamesOf = (test: PerfTest): StoredReport['steps'] => {
	const names: StoredReport['steps'] = {}
	eachStep(test.steps, (step, id, parents) => { names[id] = { name: [...parents, step].map(labelOfStep).join(' / '), kind: kindOfStep(step) } })
	return names
}

export interface ComparedRow { name: string, kind: StepKind, level?: number, now?: PerfSummary, before?: PerfSummary }

const byId = (a: string, b: string): number => {
	const [x, y] = [indexesOf(a), indexesOf(b)]
	for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i]
	return x.length - y.length
}

/** The steps of a report next to those of another: the same by their names and level, though one moved */
export const compareReports = (now: StoredReport, before?: StoredReport): ComparedRow[] => {
	const rowsOf = (stored: StoredReport) => {
		const seen = new Map<string, number>()
		// as they are written, each step with its levels together
		return [...stored.report.steps].sort((a, b) => byId(a.id, b.id) || (a.level ?? 0) - (b.level ?? 0)).map(summary => {
			const { name, kind } = stored.steps[summary.id] ?? { name: summary.id, kind: 'call' as const }
			const same = `${name}|${summary.level ?? ''}`
			const n = seen.get(same) ?? 0
			seen.set(same, n + 1)
			return { key: `${same}|${n}`, name, kind, ...(summary.level !== undefined ? { level: summary.level } : {}), summary }
		})
	}
	const others = new Map((before ? rowsOf(before) : []).map(r => [r.key, r]))
	const rows: ComparedRow[] = rowsOf(now).map(({ key, summary, ...row }) => {
		const other = others.get(key)
		others.delete(key)
		return { ...row, now: summary, ...(other ? { before: other.summary } : {}) }
	})
	return [...rows, ...[...others.values()].map(({ name, kind, level, summary }) => ({ name, kind, ...(level !== undefined ? { level } : {}), before: summary }))]
}

/** How much more (0.1) or less (-0.1) it is than before; undefined without a before */
export const changeOf = (now: number | undefined, before: number | undefined): number | undefined =>
	now === undefined || before === undefined || before === 0 ? undefined : (now - before) / before

// ─── the diagram ───
export interface DiagramNode { id: string, kind: StepKind, mode?: GroupMode, step: PerfStep, x: number, y: number, width: number, height: number, children: DiagramNode[] }
export const BOX = { width: 220, height: 48, gap: 28, pad: 16, title: 30 }

/** The boxes of the steps: a sequence and a cycle downwards, what is at once side by side, a group around its steps */
export const layoutOf = (steps: PerfStep[], mode: GroupMode = 'sequence', at = '', x = 0, y = 0): { nodes: DiagramNode[], width: number, height: number } => {
	const across = mode === 'parallel'
	const nodes: DiagramNode[] = []
	let end = 0
	let wide = 0
	steps.forEach((step, i) => {
		const id = at ? `${at}.${i}` : String(i)
		const kind = kindOfStep(step)
		const from = across ? { x: x + end, y } : { x, y: y + end }
		const inner = kind === 'group' ? layoutOf(step.steps ?? [], step.mode, id, from.x + BOX.pad, from.y + BOX.title) : undefined
		// room on the right of a cycle for the arrow that goes back
		const back = step.mode === 'cycle' ? 24 : 0
		const width = inner ? Math.max(BOX.width, inner.width + BOX.pad * 2 + back) : BOX.width
		const height = inner ? inner.height + BOX.title + BOX.pad : BOX.height
		nodes.push({ id, kind, ...(kind === 'group' ? { mode: step.mode ?? 'sequence' } : {}), step, ...from, width, height, children: inner?.nodes ?? [] })
		end += (across ? width : height) + BOX.gap
		wide = Math.max(wide, across ? height : width)
	})
	const long = Math.max(0, end - BOX.gap)
	return { nodes, width: across ? long : wide, height: across ? wide : long }
}
