import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ALL_OPERATIONS, Operation } from '../domain/operations'
import { FileSinkPort, QueryApiPort } from '../application/ports'
import { WorkbenchController } from '../application/workbench'
import { localize, Locale, messagesOf } from '../domain/i18n'
import { planMessagesOf } from '../domain/planI18n'
import { traceMessagesOf } from '../domain/traceI18n'
import { applySuggestion, HistoryEntry } from '../domain/workspace'
import { StorageChoice, storagePathOf } from '../domain/backups'
import { DEFAULT_SAVE, MB, saveBaseName, saveExtension, SaveOptions, validSave } from '../domain/resultFiles'
import { BrowserFileSinks, cleanSpool } from '../infrastructure/browserFileSinks'
import { CodeEditor } from './CodeEditor'
import { ExecutionHistory } from './ExecutionHistory'
import { OptionsForm, OptionsGroup, optionsSummary } from './OptionsForm'
import { QueryPlanView } from './QueryPlanView'
import { ResultViewer } from './ResultViewer'
import { SaveToFileOptions } from './SaveToFileOptions'
import { optionsGroupOf } from '../domain/optionsGroupsI18n'
import { TraceView } from './TraceView'

export interface QueryDockProps {
	/** the query (or the script) it works on, its data, its options and its results */
	controller: WorkbenchController
	api: QueryApiPort
	operations?: Operation[]
	/** set to what runs the query (Ctrl+Enter in its editor) */
	runner?: React.MutableRefObject<(() => void) | undefined>
	/** it takes all the room of what holds it: neither folded nor resized (a tab of its own) */
	fill?: boolean
	/** not shown now (another tab over it): it asks for no plan meanwhile */
	hidden?: boolean
	/** what is run, after the buttons of Execute */
	note?: React.ReactNode
	theme?: 'light' | 'dark'
	locale?: Locale
	culture?: string
	maxViewRows?: number
	files?: FileSinkPort | false
	/** its tab History */
	history?: boolean
	onScopeChoose?: (schema: string, choice: { view?: string, stage?: string }) => void
	scopeRevision?: number
	/** a suggestion of an error taken: the query with it; without it, none is offered */
	onQueryChange?: (query: string) => void
	/** an execution of the history chosen */
	onRestore: (entry: HistoryEntry) => void
}

const LABELS: Record<Operation, string> = {
	plan: 'plan', execute: 'run', executeQueued: 'execute queued', executeScript: 'execute script'
}

/** the tabs under the query: its data, its options, run and its result, its plan, its history */
type DockTab = 'data' | 'options' | 'execute' | 'plan' | 'trace' | 'history'
/** the panel under the query (Data, Options, Execute): its height and whether it is folded, kept in this browser */
const DOCK_KEY = 'lambdaorm-ui:query-dock'
const clampDock = (height: number) => Math.min(900, Math.max(120, Math.round(height)))
/** its height before anyone drags it: some less than half of the window, so a large screen shows more rows */
const firstDock = (): number => clampDock(Math.max(320, Math.round(window.innerHeight * 0.45)))
const readDock = (): { height: number, folded: boolean } => {
	try {
		const raw = JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}')
		return { height: typeof raw.height === 'number' ? clampDock(raw.height) : firstDock(), folded: raw.folded === true }
	} catch { return { height: firstDock(), folded: false } }
}
const writeDock = (dock: { height: number, folded: boolean }) => { try { localStorage.setItem(DOCK_KEY, JSON.stringify(dock)) } catch { /* only a convenience */ } }

/** what "save to file…" chose the last time (gzip, in several files), kept in this browser */
const SAVE_KEY = 'lambdaorm-ui:save-to-file'
const readSave = (): SaveOptions => {
	try {
		const raw = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}')
		const split = raw.split?.by === 'rows' && raw.split.rows > 0
			? { by: 'rows' as const, rows: Number(raw.split.rows) }
			: raw.split?.by === 'size' && raw.split.bytes > 0 ? { by: 'size' as const, bytes: Number(raw.split.bytes) } : DEFAULT_SAVE.split
		return { gzip: raw.gzip === true, split, ask: raw.ask === true, inStorage: raw.inStorage === true, ...(storagePathOf(raw.storage) ? { storage: storagePathOf(raw.storage) } : {}) }
	} catch { return DEFAULT_SAVE }
}
const writeSave = (save: SaveOptions) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)) } catch { /* only a convenience */ } }

/**
 * What goes with a query (or a script), under its editor or in a tab of its own: its data, its options, run and its
 * result, its plan, its trace and its history, each in a tab.
 */
export const QueryDock: React.FC<QueryDockProps> = ({ controller, api, operations = ALL_OPERATIONS, runner, fill = false, hidden = false, note, theme = 'light', locale, culture, maxViewRows, files: sinks, history = true, onScopeChoose, scopeRevision, onQueryChange, onRestore }) => {
	const m = messagesOf(locale)
	const pm = planMessagesOf(locale)
	const tm = traceMessagesOf(locale)
	const s = useSyncExternalStore(controller.subscribe, controller.getState)
	// the data folds while it is empty (more room for the query); it opens when something fills it (parameters, a saved query)
	const emptyData = (text: string) => text.replace(/\s+/g, '') === '{}' || text.trim() === ''
	// the panel under the query: Data, Options and Execute as tabs; it folds to its tabs and its height is dragged
	// (in a tab of its own, always open)
	const [dock, setDock] = useState(() => fill ? { ...readDock(), folded: false } : readDock())
	useEffect(() => { if (!fill) writeDock(dock) }, [dock, fill])
	const [dockTab, setDockTab] = useState<DockTab>('execute')
	const files = useMemo(() => sinks === false ? undefined : sinks ?? new BrowserFileSinks(), [sinks])
	/** without asking where: to the downloads of the browser */
	const downloads = useMemo(() => new BrowserFileSinks(undefined, true), [])
	useEffect(() => { if (!sinks) cleanSpool().catch(() => undefined) }, [sinks])
	const [saveOptions, setSaveOptions] = useState(readSave)
	// no file was chosen: said, with what was asked to download it instead
	const [unsaved, setUnsaved] = useState<SaveOptions>()
	// what the plan shown was asked for (the query and its options): opening Plan asks again only when they changed
	const plannedFor = useRef<string | undefined>(undefined)
	const queryActions = operations.filter(o => o !== 'executeScript')
	const actions: Operation[] = s.mode === 'query' ? queryActions : operations.filter(o => o === 'executeScript')
	const main: Operation = s.mode === 'query' ? 'execute' : 'executeScript'
	const summary = optionsSummary(s.options, locale)
	// run (execute, execute queued, execute script) executes: its rows are in Execute; plan asks λORM for the plan and
	// the metadata of the query, in its own tab
	const isExecution = (operation: Operation) => operation === 'execute' || operation === 'executeQueued' || operation === 'executeScript'
	const executions = actions.filter(isExecution)
	const canPlan = s.mode === 'query' && actions.includes('plan')
	const planned = s.inspection?.operation === 'plan' ? s.inspection : undefined
	const planKey = `${s.schema}\u0000${s.query}\u0000${s.options}`
	const shown = dockTab === 'plan' ? planned : controller.lastExecution()
	const run = (operation: Operation) => {
		setUnsaved(undefined)
		setDockTab(isExecution(operation) ? 'execute' : 'plan')
		setDock(d => d.folded ? { ...d, folded: false } : d)
		if (operation === 'plan') plannedFor.current = planKey
		return controller.run(operation)
	}
	if (runner) runner.current = () => { run(main) }
	const planEnabled = canPlan && controller.available('plan').enabled && s.schema !== undefined && s.running === undefined && s.query.trim() !== ''
	// Plan open: the plan of the query as it is now, asked again when the query or its options changed (after a pause
	// in the typing, not at every key)
	useEffect(() => {
		if (hidden || dockTab !== 'plan' || dock.folded || !planEnabled || plannedFor.current === planKey) return
		const first = plannedFor.current === undefined || planned === undefined
		const timer = setTimeout(() => {
			plannedFor.current = planKey
			controller.run('plan').catch(() => undefined)
		}, first ? 0 : 500)
		return () => clearTimeout(timer)
	}, [hidden, dockTab, dock.folded, planEnabled, planKey, controller, planned])
	// trace: a check next to run (only a query, run executes it); with it, the tab Trace between Plan and History
	const canTrace = s.mode === 'query' && executions.includes('execute')
	const tracing = canTrace && s.trace === true
	// a tab that is not there in this mode (Plan in script, Trace unchecked): Execute
	useEffect(() => { if ((dockTab === 'plan' && !canPlan) || (dockTab === 'trace' && !tracing)) setDockTab('execute') }, [dockTab, canPlan, tracing])
	const startResize = (e: React.PointerEvent) => {
		e.preventDefault()
		const start = e.clientY
		const from = dock.height
		const move = (ev: PointerEvent) => { if (Number.isFinite(ev.clientY)) setDock(d => ({ ...d, height: clampDock(from + start - ev.clientY) })) }
		const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
	}
	const resizeByKey = (e: React.KeyboardEvent) => {
		const step = e.key === 'ArrowUp' ? 30 : e.key === 'ArrowDown' ? -30 : 0
		if (step) { e.preventDefault(); setDock(d => ({ ...d, height: clampDock(d.height + step) })) }
	}
	// save to file: the query read in streaming into one file or several, as the dialog says
	const canSave = !!files && s.mode === 'query' && !!api.stream && executions.includes('execute')
	const saveEnabled = canSave && controller.available('execute').enabled && s.schema !== undefined && s.running === undefined
	// to a storage of the gateway: who may, where there is one
	const mayExport = canSave && !!api.exports && !!s.whoami?.permissions.includes('export')
	const [storages, setStorages] = useState<StorageChoice[]>([])
	useEffect(() => {
		let live = true
		setStorages([])
		if (mayExport && s.schema !== undefined) api.exports!.storages(s.schema).then(list => { if (live) setStorages(list) }, () => undefined)
		return () => { live = false }
	}, [api, mayExport, s.schema])
	const toStorage = saveOptions.inStorage && storages.some(of => of.name === saveOptions.storage?.storage)
	// one chosen in another gateway, or before the permission was taken: as if it wasn't
	const saving: SaveOptions = toStorage ? saveOptions : { ...saveOptions, inStorage: false }
	const changeSave = (options: SaveOptions) => { setSaveOptions(options); if (validSave(options)) writeSave(options) }
	// to the downloads of the browser, or asking where when that was chosen and it can; the desktop IDE always asks
	const asks = !!sinks || (files instanceof BrowserFileSinks && files.asks)
	const saveReady = saveEnabled && validSave(saving)
	const save = (chosen?: FileSinkPort) => {
		const to = chosen ?? (files && !sinks && !saveOptions.ask ? downloads : files)
		const options = saveOptions
		setUnsaved(undefined)
		setDockTab('execute')
		if (toStorage && !chosen) controller.saveToStorage(saving).catch(() => undefined)
		else if (to) controller.saveToFile(to, options).then(result => { if (!result) setUnsaved(options) })
	}
	// its button says what it does and how: download .jsonl.gz · rows per file: 100000
	const saveLabel = optionsGroupOf(files && !sinks && !saveOptions.ask && !toStorage ? 'downloadRun' : 'saveRun', locale) + ' ' + [toStorage ? ['.jsonl →', [saving.storage?.storage, saving.storage?.path].filter(Boolean).join('/')].join(' ') : saveExtension(saveOptions.gzip),
		saveOptions.split.by === 'rows' ? `${m.saveByRows}: ${saveOptions.split.rows}` : saveOptions.split.by === 'size' ? `${m.saveBySize}: ${Math.round(saveOptions.split.bytes / MB)}` : ''].filter(Boolean).join(' · ')
	const dockTabButton = (key: DockTab, label: string, mark?: boolean) => (
		<button type="button" aria-pressed={dockTab === key} className={dockTab === key ? 'lw-active' : ''}
			onClick={() => { setDockTab(key); setDock(d => d.folded ? { ...d, folded: false } : d) }}>{label}{mark ? ' •' : ''}</button>
	)

	return (
		<>
			<section className={`lw-query-dock${dock.folded ? ' lw-folded' : ''}${fill ? ' lw-fill' : ''}`} style={dock.folded || fill ? undefined : { height: dock.height }} aria-label={`${m.data}, ${m.options}, ${m.executeTab}, ${LABELS.plan}`}>
				{!dock.folded && !fill && (
					<div role="separator" aria-orientation="horizontal" aria-label={m.dockResize} title={m.dockResize} tabIndex={0} aria-valuenow={dock.height}
						className="lw-query-dock-resize" onPointerDown={startResize} onKeyDown={resizeByKey} />
				)}
				<div className="lw-toolbar lw-query-dock-tabs" role="group" aria-label={`${m.data}, ${m.options}, ${m.executeTab}, ${LABELS.plan}`}>
					{dockTabButton('data', m.data, !emptyData(s.data))}
					{dockTabButton('options', m.options, !summary.invalid && summary.text !== '' && s.options.trim() !== '' && s.options.trim() !== '{}')}
					{dockTabButton('execute', m.executeTab)}
					{canPlan && dockTabButton('plan', LABELS.plan)}
					{tracing && dockTabButton('trace', tm.check)}
					{history && dockTabButton('history', `${m.history}${s.history.length > 0 ? ` (${s.history.length})` : ''}`)}
					<span className="lw-spacer" />
					{dock.folded && shown && <span className={shown.ok ? 'lw-ok' : 'lw-error'}>{shown.status ?? (shown.ok ? 200 : 'error')}</span>}
					{!fill && <button type="button" className="lw-icon" aria-label={dock.folded ? m.dockUnfold : m.dockFold} title={dock.folded ? m.dockUnfold : m.dockFold}
						aria-expanded={!dock.folded} onClick={() => setDock(d => ({ ...d, folded: !d.folded }))}>{dock.folded ? '▴' : '▾'}</button>}
				</div>
				{!dock.folded && (
					<div className="lw-query-dock-body">
						{dockTab === 'data' && (
							<div className="lw-data-pane">
								{s.mode === 'query' && (
									<div className="lw-data-tools">
										{/* the parameters the query asks for (POST /parameters), into the data */}
										<button type="button" title={pm.fillParametersHint} disabled={!controller.available('plan').enabled || s.schema === undefined || !s.query.trim()}
											onClick={() => { controller.fillParameters().catch(() => undefined) }}>{pm.fillParameters}</button>
									</div>
								)}
								<CodeEditor ariaLabel="data" language="json" theme={theme} value={s.data} onChange={data => controller.update({ data })} height="100%" />
							</div>
						)}
						{dockTab === 'options' && (
							<div className="lw-query-options">
								<OptionsForm label={m.options} heading={false} value={s.options} onChange={options => controller.update({ options })} api={api} schema={s.schema} mode={s.mode} theme={theme} locale={locale}
									onChoose={onScopeChoose && s.schema !== undefined ? choice => onScopeChoose!(s.schema!, choice) : undefined} scopeRevision={scopeRevision}>
									{canSave && (
										<OptionsGroup title={optionsGroupOf('save', locale)}>
											<SaveToFileOptions storages={storages} value={saving} onChange={changeSave} baseName={saveBaseName(s.query, new Date(), s.schema)} asks={asks} downloads={!sinks} inMemory={!downloads.direct} locale={locale} />
										</OptionsGroup>
									)}
									{s.mode === 'query' && operations.includes('executeQueued') && (
										<OptionsGroup title={optionsGroupOf('queue', locale)}>
									<div className="lw-queue">
										<input aria-label="topic" placeholder={m.topic} value={s.topic} onChange={e => controller.update({ topic: e.target.value })} />
										<input aria-label="chunk" placeholder={m.chunk} inputMode="numeric" value={s.chunk} onChange={e => controller.update({ chunk: e.target.value })} />
									</div>
										</OptionsGroup>
									)}
								</OptionsForm>
								{summary.invalid && <p className="lw-error-text">{summary.text}</p>}
							</div>
						)}
						{dockTab === 'execute' && (
							<>
								<div className="lw-actions">
									{/* run executes (its rows: result) | the views: result, plan */}
									{[main, ...executions.filter(o => o !== main)].filter(o => executions.includes(o)).map(operation => {
										const { enabled, reason } = controller.available(operation)
										return (
											<button key={operation} className={operation === main ? 'lw-primary' : ''} disabled={!enabled || s.schema === undefined || s.running !== undefined}
												title={enabled ? (operation === main ? m.runShortcut : undefined) : localize(reason, m)} onClick={() => run(operation)}>
												{s.running === operation ? `${LABELS[operation]}…` : LABELS[operation]}
											</button>
										)
									})}
									{canSave && (() => {
										const { enabled, reason } = controller.available('execute')
										return (
											<span className="lw-save-file">
												<button disabled={!saveReady} title={!enabled ? localize(reason, m) : validSave(saving) ? m.saveToFileHint : m.saveInvalid} onClick={() => save()}>{saveLabel}</button>
											</span>
										)
									})()}
									{canTrace && (
										<label className="lw-trace-check" title={tm.checkHint}>
											<input type="checkbox" checked={s.trace === true} disabled={s.running !== undefined} onChange={e => controller.setTrace(e.target.checked)} />
											{tm.check}
										</label>
									)}
									{note}
								</div>
								{unsaved && (
									<div className="lw-notice" role="status">
										{m.saveNoFile} {!sinks && <button type="button" disabled={!saveEnabled} onClick={() => save(downloads)}>{m.saveDownload}</button>}
									</div>
								)}
								<ResultViewer result={shown} maxRows={maxViewRows} locale={locale} theme={theme} culture={culture} fileName={shown ? `${(s.schema || 'root').replace(/\//g, '-')}-${shown.operation}` : undefined}
									onSuggestion={s.mode === 'query' && onQueryChange ? (name, replacement) => onQueryChange(applySuggestion(s.query, name, replacement)) : undefined}
									onStop={s.streaming ? () => controller.stop() : undefined}
									onSaveAll={canSave && saveReady ? () => save() : undefined}
									onClear={s.running === undefined ? () => controller.clearResults() : undefined} />
							</>
						)}
						{dockTab === 'plan' && canPlan && (
							<div className="lw-plan-pane">
								{planned?.ok
									? <QueryPlanView value={planned.value} theme={theme} locale={locale} who={s.whoami?.name} fileName={`${(s.schema || 'root').replace(/\//g, '-')}-plan`} />
									: planned
										? <ResultViewer result={planned} locale={locale} theme={theme} culture={culture}
											onSuggestion={onQueryChange ? (name, replacement) => onQueryChange(applySuggestion(s.query, name, replacement)) : undefined} />
										: <p className="lw-hint">{s.running === 'plan' ? pm.drawing : pm.empty}</p>}
							</div>
						)}
						{dockTab === 'trace' && tracing && (
							<TraceView spans={s.traceSpans} running={s.running === 'execute'} startedAt={s.traceStartedAt} missing={s.traceMissing} locale={locale} />
						)}
						{dockTab === 'history' && (
							<ExecutionHistory entries={s.history} locale={locale} onClear={() => controller.clearHistory()}
								onRestore={onRestore} />
						)}
					</div>
				)}
			</section>
		</>
	)
}
