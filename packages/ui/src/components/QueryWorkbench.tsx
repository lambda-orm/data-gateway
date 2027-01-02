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
import { setSchemaTypings } from '../infrastructure/monaco/monacoSetup'
import { CodeEditor, EditorHistory } from './CodeEditor'
import { useFillHeight } from './useFillHeight'
import { queryTokens } from '../domain/queryTokens'
import { QueryDock } from './QueryDock'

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
	/** its schema and whether it is a query or a script were chosen when it was created: neither is asked here */
	decided?: boolean
	/** the application has copy and format in its own bar */
	hideTextTools?: boolean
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

const NONE = '\u0000none'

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
	const runner = useRef<() => void>()
	const root = useRef<HTMLDivElement>(null)
	const fillHeight = useFillHeight(root, 360, 0)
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

	// the query in colors: its functions (count, upper…) and its parameters (the variables of its data) apart
	const queryDecorations = useMemo(() => queryTokens(s.query, (domain?.entities ?? []).map(e => e.name)), [s.query, domain])
	return (
		<div ref={root} className={`lw-workbench lw-query-layout lw-${theme}`} style={{ height: fillHeight ?? '75vh' }}>
			{!(props.decided && !props.toolbar && !props.tools && props.hideTextTools && props.showWho === false) && <div className="lw-header">
				{props.toolbar}
				{!props.decided && fixedSchema === undefined && <SchemaSelector schemas={s.schemas} value={s.schema} onChange={schema => controller.selectSchema(schema)} locale={locale} />}
				{!props.decided && <div className="lw-modes" role="radiogroup" aria-label="mode" title={m.mode}>
					<button role="radio" aria-checked={s.mode === 'query'} className={s.mode === 'query' ? 'lw-active' : ''} onClick={() => controller.update({ mode: 'query' })}>{m.query}</button>
					{operations.includes('executeScript') && (
						<button role="radio" aria-checked={s.mode === 'script'} className={s.mode === 'script' ? 'lw-active' : ''} onClick={() => controller.update({ mode: 'script' })}>{m.script}</button>
					)}
				</div>}
				{!props.hideTextTools && <span className="lw-tool-group">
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
				</span>}
				{props.tools}
				{s.whoami && props.showWho !== false && <span className="lw-who">{s.whoami.name} · {s.whoami.permissions.join(', ')}{s.whoami.view ? ` · view ${s.whoami.view}` : ''}</span>}
			</div>}
			{s.notice && <div className="lw-notice" role="alert">{localize(s.notice, m)}</div>}
			{/* the query takes the room the panel under it leaves */}
			<div className="lw-query-editor">
				{s.mode === 'query'
					? <CodeEditor searchable locale={locale} ariaLabel="query" language="typescript" theme={theme} value={s.query} markers={s.markers} lambda completion={suggest} triggerCharacters={['.']}
						decorations={queryDecorations} onChange={query => { controller.update({ query }); controller.scheduleValidation() }} onRun={() => runner.current?.()} height="100%" history={props.editorHistory} />
					: <CodeEditor searchable locale={locale} ariaLabel="script" language="javascript" theme={theme} value={s.script} lambda completion={suggest} triggerCharacters={['.']} onChange={script => controller.update({ script })} onRun={() => runner.current?.()} height="100%" history={props.editorHistory} />}
			</div>
			<QueryDock controller={controller} api={api} operations={operations} runner={runner} theme={theme} locale={locale} culture={props.culture} maxViewRows={maxViewRows}
				files={props.files} history={props.history !== false} onScopeChoose={props.onScopeChoose} scopeRevision={props.scopeRevision}
				onQueryChange={query => { controller.update({ query }); controller.scheduleValidation() }}
				onRestore={entry => { controller.restore(entry); controller.scheduleValidation() }} />
		</div>
	)
}
