import React, { useEffect, useMemo, useRef, useState } from 'react'
import { PerformanceReports, PerformanceRunner, QueryApiPort } from '../application/ports'
import { format, Locale } from '../domain/i18n'
import { performanceMessagesOf } from '../domain/performanceI18n'
import { peakOf, PerfProgress, PerfReport, PerfSummary, PerfTarget, PerfTest, planOf, projectTargets, readTest, savedTargets, stepNamesOf, StoredReport, writesOf, writeTest } from '../domain/performanceTest'
import { formatDuration } from '../domain/results'
import { newId, SavedItem } from '../domain/savedItems'
import { CodeEditor } from './CodeEditor'
import { ConfirmDialog, Icons } from './dialogs'
import { saveText, useBarExports } from './Exports'
import { PerformanceDiagram } from './PerformanceDiagram'
import { PerformanceResults, statusClass } from './PerformanceResults'
import { PerformanceTree } from './PerformanceTree'
import { useTabActions } from './TabActionsContext'

export type PerformancePart = 'config' | 'tree' | 'diagram' | 'results'
export const PERFORMANCE_PARTS: PerformancePart[] = ['config', 'tree', 'diagram', 'results']

export interface PerformanceViewProps {
	/** the saved test: its id, for its reports */
	id: string
	name: string
	definition: string
	schema: string
	part: PerformancePart
	/** it started a run: its results are shown, unless it is followed on the diagram */
	onPart: (part: PerformancePart) => void
	api: QueryApiPort
	/** what is saved in the workbench: its queries and scripts */
	items: SavedItem[]
	/** the contents of the projects of the schema: their scripts are only there */
	projects?: () => Promise<unknown[]>
	/** when it changes, what the calls may run is read again */
	revision?: string
	/** who runs it; without one, it is only written */
	runner?: PerformanceRunner
	reports: PerformanceReports
	/** keeps its text; why it couldn't, if so */
	onSave: (definition: string) => Promise<string | undefined>
	theme?: 'light' | 'dark'
	locale?: Locale
	culture?: string
}

/** A performance test: its text (Config), its steps as a tree with their forms, as a diagram, and what its runs measured */
export const PerformanceView: React.FC<PerformanceViewProps> = ({ id, name, definition, schema, part, onPart, api, items, projects, revision, runner, reports: store, onSave, theme = 'light', locale, culture }) => {
	const m = performanceMessagesOf(locale)
	// its text is what counts: the tree changes it; the ones before and after, for undo and redo
	const [text, setText] = useState(definition)
	const [past, setPast] = useState<string[]>([])
	const [future, setFuture] = useState<string[]>([])
	const typed = useRef(0)
	const change = (next: string, typing = false) => {
		if (next === text) return
		const now = Date.now()
		if (!typing || now - typed.current > 800) setPast(p => [...p, text].slice(-100))
		typed.current = typing ? now : 0
		setFuture([])
		setText(next)
	}
	const kept = useRef(definition)
	useEffect(() => {
		// saved somewhere else: taken when nothing was changed here
		const before = kept.current
		kept.current = definition
		if (before !== definition) setText(now => now === before ? definition : now)
	}, [definition])

	const [ofProjects, setOfProjects] = useState<PerfTarget[]>()
	useEffect(() => {
		let live = true
		Promise.all([api.queries?.(schema).catch(() => []) ?? [], projects?.().catch(() => []) ?? []]).then(([listed, contents]) => { if (live) setOfProjects(projectTargets(listed, contents)) })
		return () => { live = false }
	}, [api, schema, revision])
	const [stages, setStages] = useState<string[]>([])
	const [views, setViews] = useState<string[]>([])
	useEffect(() => {
		let live = true
		api.stages?.(schema).then(names => { if (live) setStages(names) }, () => undefined)
		api.views?.(schema).then(names => { if (live) setViews(names) }, () => undefined)
		return () => { live = false }
	}, [api, schema])
	const targets = useMemo(() => [...ofProjects ?? [], ...savedTargets(items, schema)], [ofProjects, items, schema])
	const { test, problems } = useMemo(() => readTest(text, ofProjects && targets), [text, ofProjects, targets])
	const [selected, setSelected] = useState<string>()
	const setTest = (next: PerfTest) => change(writeTest(next))

	const [stored, setStored] = useState<StoredReport[]>([])
	const [shown, setShown] = useState<string>()
	const [against, setAgainst] = useState<string>()
	const [error, setError] = useState<string>()
	const said = (e: any) => setError(e?.message ?? String(e))
	const readReports = () => store.of(id).then(setStored, said)
	useEffect(() => { readReports() }, [store, id])

	const [progress, setProgress] = useState<PerfProgress>()
	const [stop, setStop] = useState<AbortController>()
	const [confirming, setConfirming] = useState<string[]>()
	const running = !!stop
	const mounted = useRef(true)
	const current = useRef<AbortController>()
	// closed, its run stops
	useEffect(() => { mounted.current = true; return () => { mounted.current = false; current.current?.abort() } }, [])

	const run = async () => {
		if (!runner || !test || running) return
		setConfirming(undefined)
		setError(undefined)
		const controller = new AbortController()
		current.current = controller
		let last: PerfProgress | undefined
		const startedAt = new Date().toISOString()
		setProgress(undefined)
		setStop(controller)
		if (part !== 'diagram') onPart('results')
		try {
			const plan = planOf(test, schema, targets)
			// a session that ended begins again here, not in each call
			await api.whoami(schema)
			let report: PerfReport | undefined
			try {
				report = await runner(plan, now => { last = now; if (mounted.current) setProgress(now) }, controller.signal)
			} catch (e) {
				if (!controller.signal.aborted) throw e
			}
			// stopped: what was measured until then
			if (!report && last) report = { startedAt, ms: last.ms, status: 'stopped', totals: last.totals, warmups: last.warmups, steps: last.steps, limits: [], ramps: [], timeline: { intervalMs: 1000, points: [] }, failures: [] }
			if (!report) return
			const made: StoredReport = { id: newId(), test: id, definition: text, schema, ...(test.stage ? { stage: test.stage } : {}), ...(test.view ? { view: test.view } : {}), steps: stepNamesOf(test), report }
			await store.put(made)
			if (!mounted.current) return
			setShown(made.id)
			await readReports()
		} catch (e) {
			if (mounted.current) said(e)
		} finally {
			if (mounted.current) { setStop(undefined); setProgress(undefined) }
		}
	}
	const ask = () => {
		if (!test) return
		const writes = writesOf(test, targets)
		if (writes.length) setConfirming(writes)
		else void run()
	}

	const [saving, setSaving] = useState(false)
	const changed = text !== definition
	const save = async (): Promise<boolean> => {
		setSaving(true)
		const problem = await onSave(text).catch(e => String(e?.message ?? e))
		setSaving(false)
		setError(problem)
		return problem === undefined
	}
	const step = (back: boolean) => {
		const to = back ? past[past.length - 1] : future[0]
		if (to === undefined) return
		setPast(back ? past.slice(0, -1) : [...past, text])
		setFuture(back ? [text, ...future] : future.slice(1))
		typed.current = 0
		setText(to)
	}
	const barred = useTabActions({
		save: { run: () => { void save() }, disabled: !changed || saving },
		undo: { run: () => step(true), disabled: !past.length },
		redo: { run: () => step(false), disabled: !future.length },
		...(changed ? { pending: save } : {})
	})
	const report = stored.find(r => r.id === shown) ?? stored[0]
	useBarExports([
		{ of: 'definition', label: 'YAML', run: () => saveText(text, name, 'yaml') },
		{ of: 'result', label: 'JSON', disabled: !report, run: () => saveText(JSON.stringify(report, null, 2), `${name}-${report.report.startedAt.slice(0, 19).replace(/:/g, '')}`, 'json', 'application/json') }
	])
	// on the diagram: the run in course, else the report shown, if it is of the test as it is now
	const measured = useMemo(() => {
		const from = running ? progress?.steps : report?.definition === text ? report.report.steps : undefined
		return Object.fromEntries((from ?? []).map(s => [s.id, s])) as Record<string, PerfSummary>
	}, [running, progress, report, text])
	const runnable = !!runner && !!test?.steps.length && !problems.length && !!ofProjects

	return (
		<div className={`lw-workbench lw-perf lw-${theme}`}>
			<div className="lw-header">
				{running
					? <button type="button" className="lw-danger" onClick={() => stop!.abort()}><Icons.close /> {m.stop}</button>
					: runner && <button type="button" className="lw-primary" disabled={!runnable} title={problems.length ? m.fixFirst : undefined} onClick={ask}><Icons.run /> {m.run}</button>}
				{!barred && <button type="button" disabled={!changed || saving} onClick={() => { void save() }}><Icons.check /></button>}
				{test && <span className="lw-type">{m.stage}: {test.stage ?? m.byDefault} · {format(m.peak, { n: peakOf(test.steps) })}</span>}
				{running && (
					<span role="status">
						{m.running}{progress && ` · ${formatDuration(progress.ms)} · ${progress.totals.count} ${m.calls} · ${progress.totals.perSecond}/s · p95 ${progress.totals.p95} ms · ${progress.totals.errors} ${m.errors}`}
					</span>
				)}
				{!running && part === 'diagram' && report?.definition === text && (
					<span role="status"><span className={statusClass(report.report.status)}>{m[report.report.status]}</span>{` · ${formatDuration(report.report.ms)} · ${report.report.totals.count} ${m.calls} · p95 ${report.report.totals.p95} ms · ${report.report.totals.errors} ${m.errors}`}</span>
				)}
			</div>
			{error && <div className="lw-notice lw-error-text" role="alert">{error}</div>}
			{part === 'config' && (
				<>
					{problems.length > 0 && <ul className="lw-markers" role="alert">{problems.map((p, i) => <li key={i}>{p.step !== undefined ? `${m.step} ${p.step.split('.').map(n => Number(n) + 1).join('.')}: ` : ''}{p.message}</li>)}</ul>}
					<CodeEditor searchable locale={locale} ariaLabel={m.config} language="yaml" value={text} onChange={next => change(next, true)} theme={theme} height="fill" />
				</>
			)}
			{part !== 'config' && part !== 'results' && !test && <div className="lw-notice" role="alert">{m.fixFirst}: {problems[0]?.message}</div>}
			{part === 'tree' && test && <PerformanceTree {...{ test, selected, targets, problems, stages, views, locale }} onChange={setTest} onSelect={setSelected} />}
			{part === 'diagram' && test && (test.steps.length ? <PerformanceDiagram steps={test.steps} measured={measured} running={running ? progress?.running : undefined} runningLabel={m.running} selected={selected} onSelect={setSelected} theme={theme} label={name} /> : <p className="lw-muted">{m.noSteps}</p>)}
			{part === 'results' && (!running || stored.length > 0) && (
				<PerformanceResults reports={stored} shown={shown} against={against} onShow={setShown} onCompare={setAgainst} locale={locale} culture={culture}
					onRemove={gone => { store.remove([gone]).then(readReports, said) }} />
			)}
			{part === 'results' && store.inBrowser && <p className="lw-hint">{m.kept}</p>}
			{confirming && (
				<ConfirmDialog title={m.writesTitle} message={format(m.writesText, { stage: test?.stage ?? m.byDefault, names: confirming.join(', ') })} confirm={m.run} cancel={m.cancel} theme={theme}
					onConfirm={() => { void run() }} onClose={() => setConfirming(undefined)} />
			)}
		</div>
	)
}
