import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { functionsOf, lambdaCompletions, QueryCall } from '../domain/lambdaCompletion'
import { queryCallsFromList } from '../domain/queryCalls'
import { formatQuery } from '../domain/queryFormat'
import { Icons } from './dialogs'
import type { DomainInfo } from '../domain/diagram'
import { QUERYABLE_DECLARATIONS } from '../infrastructure/monaco/queryableDeclarations.generated'

/** the functions of the λORM expressions, as the editor declares them */
const LAMBDA_FUNCTIONS = functionsOf(QUERYABLE_DECLARATIONS)
import { ALL_OPERATIONS, Operation } from '../domain/operations'
import { QueryResult } from '../domain/results'
import { FileSinkPort, HistoryPort, QueryApiPort } from '../application/ports'
import { WorkbenchController } from '../application/workbench'
import { localize, Locale, messagesOf } from '../domain/i18n'
import { SavedQueryContent } from '../domain/savedItems'
import { HeadersProvider, RestQueryApi } from '../infrastructure/restQueryApi'
import { LocalStorageHistory } from '../infrastructure/localStorageHistory'
import { BrowserFileSinks } from '../infrastructure/browserFileSinks'
import { ExecutionHistory } from './ExecutionHistory'
import { setSchemaTypings } from '../infrastructure/monaco/monacoSetup'
import { CodeEditor, EditorHistory } from './CodeEditor'
import { OptionsForm, optionsSummary } from './OptionsForm'
import { useFillHeight } from './useFillHeight'
import { queryTokens } from '../domain/queryTokens'
import { ResultViewer } from './ResultViewer'
import { QueryPlanView } from './QueryPlanView'
import { TraceView } from './TraceView'
import { traceMessagesOf } from '../domain/traceI18n'
import { planMessagesOf } from '../domain/planI18n'
import { applySuggestion } from '../domain/workspace'
import { DEFAULT_SAVE, saveBaseName, SaveOptions } from '../domain/resultFiles'
import { SaveToFileDialog } from './SaveToFileDialog'

export interface QueryWorkbenchProps {
	/** The domain of a schema, for the suggestions (the Workspace gives the one it keeps); by default api.domain */
	loadDomain?: (schema: string) => Promise<DomainInfo>
	/** The culture of the numbers and dates of the results (es-AR, en-US…); without it, as they came */
	culture?: string
	/** URL of the data-gateway (its REST transport); or api */
	baseUrl?: string
	/** Another way to reach the gateway (a backend of your own) */
	api?: QueryApiPort
	/** Fixed schema; without it, a selector of the ready schemas */
	schema?: string
	/** How to authenticate every request; the library keeps no credential */
	headers?: HeadersProvider
	/** Actions offered (all by default) */
	operations?: Operation[]
	theme?: 'light' | 'dark'
	/** History per schema; false to keep none */
	history?: HistoryPort | false
	/** The first rows the views of a result show (FIRST_ROWS by default): the downloads and "save to file…" have all */
	maxViewRows?: number
	onResult?: (result: QueryResult) => void
	/** First text of the query editor */
	initialQuery?: string
	/** Schema chosen at the start in the selector (it can be changed); schema fixes one instead */
	initialSchema?: string
	/** Changes when a schema is added, removed or reloaded (the Workspace watches /schemas): the list and typings again */
	schemasRevision?: string
	/** First content of the editors (a saved query); initialQuery is the query alone */
	initial?: Partial<SavedQueryContent>
	/** Every change of the content or the schema (to save it, to know it changed) */
	onContentChange?: (content: SavedQueryContent & { schema?: string }) => void
	/** a stage or a view chosen in its options: the schema works with them too (the Workspace: its session, its tab and the tree) */
	onScopeChoose?: (schema: string, choice: { view?: string, stage?: string }) => void
	/** changes when a stage or a view of a schema is chosen elsewhere: the default of its options is read again */
	scopeRevision?: number
	/** Buttons of the application at the start of the bar (Save, Save as, Undo, Redo) */
	toolbar?: React.ReactNode
	/** Buttons of the application after its own (the wizard) */
	tools?: React.ReactNode
	/** set to the undo and the redo of the editor shown (the query or the script) */
	editorHistory?: React.MutableRefObject<EditorHistory | undefined>
	/** Who the credential is, next to the mode (default true; false when the application shows it) */
	showWho?: boolean
	/** Language of the labels and messages (default English); the names of the actions stay the API's */
	locale?: Locale
	/**
	 * Where "save to file" writes a query read in streaming (JSON Lines, in one file or several); by default the files of
	 * the browser. false: no such action
	 */
	files?: FileSinkPort | false
}

const LABELS: Record<Operation, string> = {
	plan: 'plan', execute: 'run', executeQueued: 'execute queued', executeScript: 'execute script'
}

const NONE = '\u0000none'

/** the tabs under the query: its data, its options, run and its result, its plan, its history */
type DockTab = 'data' | 'options' | 'execute' | 'plan' | 'trace' | 'history'
/** the panel under the query (Data, Options, Execute): its height and whether it is folded, kept in this browser */
const DOCK_KEY = 'lambdaorm-ui:query-dock'
const clampDock = (height: number) => Math.min(900, Math.max(120, Math.round(height)))
const readDock = (): { height: number, folded: boolean } => {
	try {
		const raw = JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}')
		return { height: typeof raw.height === 'number' ? clampDock(raw.height) : 320, folded: raw.folded === true }
	} catch { return { height: 320, folded: false } }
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
		return { gzip: raw.gzip === true, split }
	} catch { return DEFAULT_SAVE }
}
const writeSave = (save: SaveOptions) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)) } catch { /* only a convenience */ } }

export const SchemaSelector: React.FC<{ schemas: { path: string }[], value?: string, onChange: (schema: string) => void, locale?: Locale }> = ({ schemas, value, onChange, locale }) => (
	<label className="lw-field">
		<span>{messagesOf(locale).schema}</span>
		{/* the schema at the root has the path "": the placeholder needs another value */}
		<select aria-label="schema" value={value ?? NONE} onChange={e => onChange(e.target.value)}>
			<option value={NONE} disabled>{messagesOf(locale).choose}</option>
			{schemas.map(s => <option key={s.path} value={s.path}>{s.path || '/'}</option>)}
		</select>
	</label>
)

/**
 * Write, check and run λORM queries and scripts against a schema of a data-gateway: editor with the domain's
 * autocompletion, data and options, the eight actions (enabled by the credential's permissions) and the result.
 */
export const QueryWorkbench: React.FC<QueryWorkbenchProps> = props => {
	const { schema: fixedSchema, operations = ALL_OPERATIONS, theme = 'light', maxViewRows, onResult, locale } = props
	const m = messagesOf(locale)
	const pm = planMessagesOf(locale)
	const tm = traceMessagesOf(locale)
	const api = useMemo(() => props.api ?? new RestQueryApi(props.baseUrl ?? '', props.headers), [props.api, props.baseUrl, props.headers])
	const controller = useMemo(
		() => new WorkbenchController(api, props.history === false ? undefined : props.history ?? new LocalStorageHistory(), { query: props.initialQuery ?? '', ...props.initial }, onResult),
		// a new gateway (or credential) is a new workbench
		[api]
	)
	const s = useSyncExternalStore(controller.subscribe, controller.getState)
	// what the editor suggests: the domain of the schema (its entities, the types of their properties) and the functions
	const [domain, setDomain] = useState<DomainInfo>()
	// the queries of the projects a query starts from (crm.byName(name).include(…), λORM ≥ 7.1)
	const [queryCalls, setQueryCalls] = useState<QueryCall[]>([])
	const [copied, setCopied] = useState(false)
	// the data folds while it is empty (more room for the query); it opens when something fills it (parameters, a saved query)
	const emptyData = (text: string) => text.replace(/\s+/g, '') === '{}' || text.trim() === ''
	// the panel under the query: Data, Options and Execute as tabs; it folds to its tabs and its height is dragged
	const [dock, setDock] = useState(readDock)
	useEffect(() => writeDock(dock), [dock])
	const [dockTab, setDockTab] = useState<DockTab>('execute')
	const files = useMemo(() => props.files === false ? undefined : props.files ?? new BrowserFileSinks(), [props.files])
	const [saveOptions, setSaveOptions] = useState(readSave)
	// the dialog of "save to file…": the name of its files is taken when it opens
	const [saving, setSaving] = useState<{ baseName: string }>()
	// what the plan shown was asked for (the query and its options): opening Plan asks again only when they changed
	const plannedFor = useRef<string | undefined>(undefined)
	const root = useRef<HTMLDivElement>(null)
	const fillHeight = useFillHeight(root)
	useEffect(() => {
		setDomain(undefined)
		const read = props.loadDomain ?? (api.domain ? (schema: string) => api.domain!(schema) : undefined)
		if (s.schema === undefined || !read) return
		let alive = true
		read(s.schema).then(d => { if (alive) setDomain(d) }, () => undefined)
		return () => { alive = false }
	}, [api, s.schema, props.loadDomain])
	useEffect(() => {
		setQueryCalls([])
		if (s.schema === undefined || !api.queries) return
		let alive = true
		api.queries(s.schema).then(list => { if (alive) setQueryCalls(queryCallsFromList(list)) }, () => undefined)
		return () => { alive = false }
	}, [api, s.schema, props.schemasRevision])
	const suggest = useCallback((text: string, line: number, column: number) => {
		const lines = text.split('\n')
		const before = [...lines.slice(0, line - 1), (lines[line - 1] ?? '').slice(0, column - 1)].join('\n')
		return lambdaCompletions(before, domain, LAMBDA_FUNCTIONS, queryCalls)
	}, [domain, queryCalls])

	useEffect(() => {
		if (fixedSchema !== undefined) controller.selectSchema(fixedSchema)
		else {
			controller.loadSchemas().then(() => {
				const { schemas, schema } = controller.getState()
				if (props.initialSchema !== undefined) controller.selectSchema(props.initialSchema)
				// a single ready schema: nothing to choose
				else if (schema === undefined && schemas.length === 1) controller.selectSchema(schemas[0].path)
			})
		}
		// the initial schema only counts at the start
	}, [controller, fixedSchema])

	// the schemas changed (one added, removed or reloaded): the list again, and the typings of the one chosen
	const revisionSeen = useRef(props.schemasRevision)
	useEffect(() => {
		if (revisionSeen.current === props.schemasRevision) return
		revisionSeen.current = props.schemasRevision
		if (fixedSchema === undefined) controller.loadSchemas()
		controller.refreshSchema()
	}, [controller, fixedSchema, props.schemasRevision])

	useEffect(() => { setSchemaTypings(s.typings).catch(() => undefined) }, [s.typings])
	const contentChange = props.onContentChange
	useEffect(() => {
		contentChange?.({ mode: s.mode, query: s.query, script: s.script, data: s.data, options: s.options, schema: s.schema })
	}, [contentChange, s.mode, s.query, s.script, s.data, s.options, s.schema])

	const queryActions = operations.filter(o => o !== 'executeScript')
	const actions: Operation[] = s.mode === 'query' ? queryActions : operations.filter(o => o === 'executeScript')
	const main: Operation = s.mode === 'query' ? 'execute' : 'executeScript'
	const summary = optionsSummary(s.options, locale)
	// the query in colors: its functions (count, upper…) and its parameters (the variables of its data) apart
	const queryDecorations = useMemo(() => queryTokens(s.query, (domain?.entities ?? []).map(e => e.name)), [s.query, domain])
	// run (execute, execute queued, execute script) executes: its rows are in Execute; plan asks λORM for the plan and
	// the metadata of the query, in its own tab
	const isExecution = (operation: Operation) => operation === 'execute' || operation === 'executeQueued' || operation === 'executeScript'
	const executions = actions.filter(isExecution)
	const canPlan = s.mode === 'query' && actions.includes('plan')
	const planned = s.inspection?.operation === 'plan' ? s.inspection : undefined
	const planKey = `${s.schema}\u0000${s.query}\u0000${s.options}`
	const shown = dockTab === 'plan' ? planned : controller.lastExecution()
	const run = (operation: Operation) => {
		setDockTab(isExecution(operation) ? 'execute' : 'plan')
		setDock(d => d.folded ? { ...d, folded: false } : d)
		if (operation === 'plan') plannedFor.current = planKey
		return controller.run(operation)
	}
	const planEnabled = canPlan && controller.available('plan').enabled && s.schema !== undefined && s.running === undefined && s.query.trim() !== ''
	// Plan open: the plan of the query as it is now, asked again when the query or its options changed (after a pause
	// in the typing, not at every key)
	useEffect(() => {
		if (dockTab !== 'plan' || dock.folded || !planEnabled || plannedFor.current === planKey) return
		const first = plannedFor.current === undefined || planned === undefined
		const timer = setTimeout(() => {
			plannedFor.current = planKey
			controller.run('plan').catch(() => undefined)
		}, first ? 0 : 500)
		return () => clearTimeout(timer)
	}, [dockTab, dock.folded, planEnabled, planKey, controller, planned])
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
	const openSave = () => setSaving({ baseName: saveBaseName(s.query, new Date(), s.schema) })
	const save = (options: SaveOptions) => {
		setSaving(undefined)
		setSaveOptions(options)
		writeSave(options)
		setDockTab('execute')
		if (files) controller.saveToFile(files, options)
	}
	const dockTabButton = (key: DockTab, label: string, mark?: boolean) => (
		<button type="button" aria-pressed={dockTab === key} className={dockTab === key ? 'lw-active' : ''}
			onClick={() => { setDockTab(key); setDock(d => d.folded ? { ...d, folded: false } : d) }}>{label}{mark ? ' •' : ''}</button>
	)

	return (
		<div ref={root} className={`lw-workbench lw-query-layout lw-${theme}`} style={{ height: fillHeight ?? '75vh' }}>
			<div className="lw-header">
				{props.toolbar}
				{fixedSchema === undefined && <SchemaSelector schemas={s.schemas} value={s.schema} onChange={schema => controller.selectSchema(schema)} locale={locale} />}
				<div className="lw-modes" role="radiogroup" aria-label="mode" title={m.mode}>
					<button role="radio" aria-checked={s.mode === 'query'} className={s.mode === 'query' ? 'lw-active' : ''} onClick={() => controller.update({ mode: 'query' })}>{m.query}</button>
					{operations.includes('executeScript') && (
						<button role="radio" aria-checked={s.mode === 'script'} className={s.mode === 'script' ? 'lw-active' : ''} onClick={() => controller.update({ mode: 'script' })}>{m.script}</button>
					)}
				</div>
				<span className="lw-tool-group">
					<button className="lw-tool" aria-label={m.copyQuery} title={copied ? m.copiedQuery : m.copyQuery} disabled={!(s.mode === 'query' ? s.query : s.script).trim()}
						onClick={() => navigator.clipboard?.writeText(s.mode === 'query' ? s.query : s.script).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => undefined)}>
						<Icons.copy size={18} />
					</button>
					{s.mode === 'query' && (
						<button className="lw-tool" aria-label={m.formatQueryText} title={m.formatQueryText} disabled={!s.query.trim()}
							onClick={() => { controller.update({ query: formatQuery(s.query) }); controller.scheduleValidation() }}>
							<Icons.format size={18} />
						</button>
					)}
					{copied && <span className="lw-type" role="status">{m.copiedQuery}</span>}
				</span>
				{props.tools}
				{s.whoami && props.showWho !== false && <span className="lw-who">{s.whoami.name} · {s.whoami.permissions.join(', ')}{s.whoami.view ? ` · view ${s.whoami.view}` : ''}</span>}
			</div>
			{s.notice && <div className="lw-notice" role="alert">{localize(s.notice, m)}</div>}
			{/* the query takes the room the panel under it leaves */}
			<div className="lw-query-editor">
				{s.mode === 'query'
					? <CodeEditor ariaLabel="query" language="typescript" theme={theme} value={s.query} markers={s.markers} lambda completion={suggest} triggerCharacters={['.']}
						decorations={queryDecorations} onChange={query => { controller.update({ query }); controller.scheduleValidation() }} onRun={() => run(main)} height="100%" history={props.editorHistory} />
					: <CodeEditor ariaLabel="script" language="javascript" theme={theme} value={s.script} lambda completion={suggest} triggerCharacters={['.']} onChange={script => controller.update({ script })} onRun={() => run(main)} height="100%" history={props.editorHistory} />}
			</div>
			<section className={dock.folded ? 'lw-query-dock lw-folded' : 'lw-query-dock'} style={dock.folded ? undefined : { height: dock.height }} aria-label={`${m.data}, ${m.options}, ${m.executeTab}, ${LABELS.plan}`}>
				{!dock.folded && (
					<div role="separator" aria-orientation="horizontal" aria-label={m.dockResize} title={m.dockResize} tabIndex={0} aria-valuenow={dock.height}
						className="lw-query-dock-resize" onPointerDown={startResize} onKeyDown={resizeByKey} />
				)}
				<div className="lw-toolbar lw-query-dock-tabs" role="group" aria-label={`${m.data}, ${m.options}, ${m.executeTab}, ${LABELS.plan}`}>
					{dockTabButton('data', m.data, !emptyData(s.data))}
					{dockTabButton('options', m.options, !summary.invalid && summary.text !== '' && s.options.trim() !== '' && s.options.trim() !== '{}')}
					{dockTabButton('execute', m.executeTab)}
					{canPlan && dockTabButton('plan', LABELS.plan)}
					{tracing && dockTabButton('trace', tm.check)}
					{props.history !== false && dockTabButton('history', `${m.history}${s.history.length > 0 ? ` (${s.history.length})` : ''}`)}
					<span className="lw-spacer" />
					{dock.folded && shown && <span className={shown.ok ? 'lw-ok' : 'lw-error'}>{shown.status ?? (shown.ok ? 200 : 'error')}</span>}
					<button type="button" className="lw-icon" aria-label={dock.folded ? m.dockUnfold : m.dockFold} title={dock.folded ? m.dockUnfold : m.dockFold}
						aria-expanded={!dock.folded} onClick={() => setDock(d => ({ ...d, folded: !d.folded }))}>{dock.folded ? '▴' : '▾'}</button>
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
									onChoose={props.onScopeChoose && s.schema !== undefined ? choice => props.onScopeChoose!(s.schema!, choice) : undefined} scopeRevision={props.scopeRevision} />
								{s.mode === 'query' && operations.includes('executeQueued') && (
									<div className="lw-queue">
										<input aria-label="topic" placeholder={m.topic} value={s.topic} onChange={e => controller.update({ topic: e.target.value })} />
										<input aria-label="chunk" placeholder={m.chunk} inputMode="numeric" value={s.chunk} onChange={e => controller.update({ chunk: e.target.value })} />
									</div>
								)}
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
												<button disabled={!saveEnabled} title={enabled ? m.saveToFileHint : localize(reason, m)} onClick={openSave}>{m.saveToFile}</button>
											</span>
										)
									})()}
									{canTrace && (
										<label className="lw-trace-check" title={tm.checkHint}>
											<input type="checkbox" checked={s.trace === true} disabled={s.running !== undefined} onChange={e => controller.setTrace(e.target.checked)} />
											{tm.check}
										</label>
									)}
								</div>
								<ResultViewer result={shown} maxRows={maxViewRows} locale={locale} theme={theme} culture={props.culture} fileName={shown ? `${(s.schema || 'root').replace(/\//g, '-')}-${shown.operation}` : undefined}
									onSuggestion={s.mode === 'query' ? (name, replacement) => { controller.update({ query: applySuggestion(s.query, name, replacement) }); controller.scheduleValidation() } : undefined}
									onStop={s.streaming ? () => controller.stop() : undefined}
									onSaveAll={canSave && saveEnabled ? openSave : undefined}
									onClear={s.running === undefined ? () => controller.clearResults() : undefined} />
							</>
						)}
						{dockTab === 'plan' && canPlan && (
							<div className="lw-plan-pane">
								{planned?.ok
									? <QueryPlanView value={planned.value} theme={theme} locale={locale} who={s.whoami?.name} fileName={`${(s.schema || 'root').replace(/\//g, '-')}-plan`} />
									: planned
										? <ResultViewer result={planned} locale={locale} theme={theme} culture={props.culture}
											onSuggestion={(name, replacement) => { controller.update({ query: applySuggestion(s.query, name, replacement) }); controller.scheduleValidation() }} />
										: <p className="lw-hint">{s.running === 'plan' ? pm.drawing : pm.empty}</p>}
							</div>
						)}
						{dockTab === 'trace' && tracing && (
							<TraceView spans={s.traceSpans} running={s.running === 'execute'} startedAt={s.traceStartedAt} missing={s.traceMissing} locale={locale} />
						)}
						{dockTab === 'history' && (
							<ExecutionHistory entries={s.history} locale={locale} onClear={() => controller.clearHistory()}
								onRestore={entry => { controller.restore(entry); controller.scheduleValidation() }} />
						)}
					</div>
				)}
			</section>
			{saving && <SaveToFileDialog initial={saveOptions} baseName={saving.baseName} locale={locale} theme={theme} onSave={save} onClose={() => setSaving(undefined)} />}
		</div>
	)
}
