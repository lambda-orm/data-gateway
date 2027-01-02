import { HistoryView } from './HistoryView'
import { PanelView } from './PanelView'
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { QueryApiPort, SchemaInfo, SessionStorePort, WorkspaceStore, WorkspaceChangeEvent } from '../application/ports'
import { readSession, WorkspaceSession } from '../domain/session'
import { BrowserSessionStore, FallbackSessionStore, GatewaySessionStore } from '../infrastructure/sessionStores'
import { WorkspaceController, WorkspaceState } from '../application/workspaceController'
import { DomainInfo, edgesOf } from '../domain/diagram'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { Locale, messagesOf } from '../domain/i18n'
import { toYaml } from '../domain/results'
import { contentOfPanel, DiagramDetail, SavedDiagram, SavedItem, SavedQuery, SavedQueryContent, folderPaths, toExport } from '../domain/savedItems'
import { FieldOrder, HiddenFields, hiddenFieldsIn } from '../domain/diagramFields'
import { CreateDialog, CreateMenu, Creating } from './CreateMenu'
import { ALL_OPERATIONS } from '../domain/operations'
import { formatQuery } from '../domain/queryFormat'
import { FIXED_ACTIONS, shapeOfActions, TabActions, TabExport, TabImport, TabView, TEXT_ACTIONS } from '../domain/tabActions'
import { HeadersProvider, RestQueryApi } from '../infrastructure/restQueryApi'
import { IndexedDbWorkspaceStore } from '../infrastructure/workspaceStores'
import { CodeEditor, EditorHistory } from './CodeEditor'
import { ActionBar } from './ActionBar'
import { ImportButton, ViewButton } from './BarMenu'
import { BarPlaceContext, HIDDEN_PLACE } from './BarPlace'
import { SchemasView } from './SchemasView'
import { HelpTopic, helpTopicsOf } from '../domain/wikiHelp'
import { ExportButton } from './Exports'
import { HelpButton } from './HelpButton'
import { informationMessagesOf } from '../domain/informationI18n'
import { Fact, Information, InformationTab, namesFact } from './Information'
import { SavedInformation } from './SavedInformation'
import { GiveTabActions, TabActionsContext } from './TabActionsContext'
import { ConfirmDialog, DiagramDialog, Icons, ItemDialog, RemoveSchemaDialog } from './dialogs'
import { DomainDiagram } from './DomainDiagram'
import { EntityView } from './EntityView'
import { AdministrationNode, AdministrationTree, Explorer, problemText } from './Explorer'
import { QueryWorkbench, QueryWorkbenchProps } from './QueryWorkbench'
import { SchemaEditor } from './SchemaEditor'
import { CommandsPanel } from './CommandsPanel'
import { FormFocus, SchemaForms } from './SchemaForms'
import { FileView } from './FileView'
import { ProjectFileView } from './ProjectFileView'
import { AppElementView } from './AppElementView'
import type { AppElementRef } from '../domain/appProjects'
import { QueryWizard } from './QueryWizard'
import { MappingView } from './MappingView'
import { StageDiagram, StageView } from './StageDiagram'
import { SourceView, SourceViewState } from './SourceView'
import { WizardStart, WizardState, wizardOf, wizardStartOf } from '../domain/queryWizard'
import { wizardMessagesOf } from '../domain/wizardI18n'
import { fromYaml } from '../domain/results'
import { problemsOfElement, schemaProblemsOf } from '../domain/schemaProblems'
import { RestAdminApi } from '../infrastructure/restAdminApi'
import { GatewayWorkspaceStore } from '../infrastructure/gatewayWorkspaceStore'
import { adminMessagesOf, format } from '../domain/adminI18n'
import { sourceWizardMessagesOf } from '../domain/sourceWizardI18n'
import { SchemaWizard } from './SchemaWizard'
import { SourceWizard } from './SourceWizard'
import { performanceMessagesOf } from '../domain/performanceI18n'
import { EMPTY_TEST } from '../domain/performanceTest'
import { IndexedDbPerformanceReports, MemoryPerformanceReports, SharedPerformanceReports, WithLocalTests } from '../infrastructure/performanceStores'
import { PERFORMANCE_PARTS, PerformancePart, PerformanceView } from './PerformanceView'
import { recentTab, rememberTab, useRecentTab } from './useRecentTab'
import { AdminApiPort, AdminCapabilities, canSection, sectionOfElement, PerformanceReports, PerformanceRunner } from '../application/ports'


/** a role of λORM or a stage chosen in a schema (its tab), of a connection (detail: its id): its tree follows */
const SCOPE_CHOSEN = 'lambdaorm-ui:scope-chosen'
export interface WorkspaceProps extends Omit<QueryWorkbenchProps, 'initial' | 'onContentChange' | 'toolbar' | 'initialSchema' | 'schema'> {
	/** Where the saved items are kept; by default IndexedDB of the browser under workspaceKey */
	store?: WorkspaceStore
	/** Separates the saved items (for example the gateway and the user): the same key, the same items */
	workspaceKey?: string
	/** At most this many tabs (default 20) */
	maxTabs?: number
	/**
	 * How often the schemas are read again, in ms (default 5000; 0: never): a schema added, removed or reloaded on the
	 * gateway (orm.watch) shows without reloading the page
	 */
	refreshMs?: number
	/**
	 * The administration of the workspaces (admin.enabled on the gateway): the lambdaORM.yaml editable, new and removed
	 * schemas. By default the gateway's own at {baseUrl}/admin (with the given api, none unless it is given); false: none
	 */
	admin?: AdminApiPort | false
	/**
	 * Where the workspace was (its tabs, what is unfolded), to start there after a reload: by default the gateway keeps it
	 * for the credential (and this browser when the gateway can't); false keeps nothing
	 */
	session?: SessionStorePort | false
	/** Pages of the application shown as tabs (an account, the preferences): their title, icon and content */
	pages?: Record<string, { title: string, icon?: React.ReactNode, render: () => React.ReactNode, /** what its Help offers of the wiki */ help?: HelpTopic[], /** the connection (and the schema) it is of: where the + of the bar creates */ of?: { connection: string, schema?: string } }>
	/** Opens one of the pages in a tab (or shows the one open): a new value each time, { key, at: Date.now() } */
	openPage?: { key: string, at: number }
	/**
	 * The data-gateways it works with, each with its schemas (an IDE connected to several; the gateway's own UI to the
	 * current one). Without it, one: baseUrl / headers / api / admin / store of these props, and no heading
	 */
	connections?: WorkspaceConnection[]
	/**
	 * its title and its actions, over the connections; with lead (the menu of the app), they have no root: lead
	 * starts the bar over the workspace, and the actions are with its buttons, after the one that creates
	 */
	connectionsHeading?: { title: string, lead?: React.ReactNode, actions?: React.ReactNode }
	/** what the application can create too, in the + of the bar (an IDE: a new connection) */
	newItems?: { label: string, icon?: React.ReactNode, onClick: () => void }[]
}

/** A data-gateway the workspace is connected to: its workspaces stay in it (the IDE only connects) */
export interface WorkspaceConnection {
	id: string
	name: string
	/** what is shown under its name (its URL) */
	description?: string
	/** the one the page is served by (the gateway's own UI) */
	current?: boolean
	baseUrl?: string
	headers?: HeadersProvider
	api?: QueryApiPort
	admin?: AdminApiPort | false
	/** where its saved items are kept when the gateway doesn't keep them (by default this browser, under workspaceKey) */
	store?: WorkspaceStore
	workspaceKey?: string
	/** buttons of its heading */
	actions?: React.ReactNode
	/** Its page (edit, remove): opened by a click on its name */
	onOpen?: () => void
	/** it can't be reached now: why (its explorer says it) */
	problem?: string
	/**
	 * How its requests are made (by default fetch): the IDE puts its session in them and logs in again when it ends
	 * (docs/DATA_GATEWAY_SESSIONS_PLAN.md). Used by the API, the administration and the store of where it was
	 */
	fetch?: typeof fetch
	/**
	 * The gateway says something changed (its WebSocket of events: schema.statusChanged, workspace.changed): the schemas
	 * and what is saved are read again at once. A subscription; it answers how to unsubscribe
	 */
	changes?: (listener: (event?: WorkspaceChangeEvent) => void) => () => void
	/** How often its schemas are read again while `changes` works (it replaces refreshMs of the workspace) */
	refreshMs?: number
	/** Runs its performance tests (performanceRunner, a backend of the host): without it they are not offered */
	performance?: PerformanceRunner
	/** the id of the session of this IDE in the gateway: a change of another session is announced, with a Refresh */
	session?: () => string | undefined
	/** where to see the traces of an entity (Grafana / Tempo filtered by lambdaorm.entity), when the connection has it */
	tracesUrl?: (schema: string, entity: string) => string | undefined
	/** the administration of the gateway, above its schemas (an IDE: roles, sessions, observability…): its title and nodes */
	administration?: {
		title: string
		nodes: AdministrationNode[]
		/** what the + of the bar creates in it; the schema is the one the + works with */
		create?: (schema?: string) => { label: string, icon?: React.ReactNode, onClick: () => void }[]
	}
	/** what the host adds inside each of its schemas (an IDE: its Security, with its roles and permissions) */
	schemaAdministration?: (schema: string) => AdministrationNode[]
}

/** A flag of this browser (a convenience: without storage it is never set) */
const readFlag = (key: string): boolean => { try { return globalThis.localStorage?.getItem(key) === '1' } catch { return false } }
const writeFlag = (key: string): void => { try { globalThis.localStorage?.setItem(key, '1') } catch { /* no storage */ } }

/** What tells that the schemas changed: their routes, states and the version each serves */
const revisionOf = (schemas: SchemaInfo[]): string => schemas.map(s => `${s.path}|${s.status}|${s.since ?? ''}|${s.pending ?? ''}|${s.reason ?? ''}`).join('\n')

type TabKind = 'query' | 'domain' | 'entity' | 'diagram' | 'schemaFile' | 'projectFile' | 'viewFile' | 'appElement' | 'schema' | 'element' | 'file' | 'page' | 'stageDiagram' | 'panel' | 'performanceTest' | 'mapping' | 'wizard' | 'sourceWizard' | 'schemaWizard' | 'schemas'

interface DiagramDraft { entities: string[], positions?: Record<string, { x: number, y: number }>, bends?: Record<string, number>, compact: boolean, detail?: DiagramDetail, relationNames: boolean, descriptions?: boolean, fieldOrder?: FieldOrder, hiddenFields?: HiddenFields }

interface Tab {
	id: number
	kind: TabKind
	/** The title of a new query; a saved one takes its name */
	title: string
	schema?: string
	/** The saved query or diagram it shows */
	savedId?: string
	/** Of a saved item, its tab Information is the one shown (none: what it is, its query or its diagram) */
	information?: boolean
	/** Of a performance test, which of its tabs is shown */
	part?: PerformancePart
	/** The folder a new query is saved in by default */
	parentId?: string
	initial?: Partial<SavedQueryContent>
	/** The entity of an entity tab */
	entity?: string
	/** A saved diagram as it is now on the screen */
	draft?: DiagramDraft
	/** The element of an element tab (an entity, a source, the application section…) */
	focus?: FormFocus
	/** When its form was asked to edit (Edit, not a click to read it): it opens in edit, Cancel and Save */
	editRequest?: number
	/** When its removal was asked (Remove in the view of the element) */
	removeRequest?: number
	/** The file of a file tab (data/…, src/…) */
	file?: string
	/** The mapping of a mapping tab (its entities with their tables, its diagram) */
	mapping?: string
	/** The element of a project of an appElement tab (λORM ≥ 6): a new one until its Save creates it */
	appElement?: AppElementRef
	/** The stage of a diagram of a stage, and how it was left (turned, what it shows, its boxes moved) */
	stage?: string
	stageView?: StageView
	/** How the view of a source was left: its tab, the stage of its diagram, physical or logical */
	sourceView?: SourceViewState
	/** The source a source wizard starts with; none: a new connection (the tab is not kept with the workspace) */
	source?: string
	/** The page of the application of a page tab (account, preferences) */
	page?: string
	/** The connection it belongs to (by default the first) */
	connection?: string
	/** A query written by the wizard: the wizard as it was left, to open it again on the query */
	wizard?: WizardState
	/** The query rewritten in place (by the wizard): its editor starts again with the new text */
	rev?: number
	/** A wizard tab: the query tab it was opened from, and what it starts with (not kept with the workspace) */
	wizardOf?: { source: number, domain: DomainInfo } & WizardStart
}

/** How a diagram of a stage is shown, as compared: what is not set is the default */
const viewKey = (v: StageView | undefined) => ({ orientation: v?.orientation ?? 'top', detail: v?.detail ?? 'tables', positions: v?.positions ?? {} })

/** what the tab Information of a saved item can do, apart from what its content does: the key of its actions */
const informationId = (id: number) => -1 - id

/** the tab of a saved item that has its content, next to Information: Query, Script, Diagram or Panel */
const contentTabOf = (kind: string, mode?: string) => kind === 'panel' ? 'panel' : kind !== 'query' ? 'diagram' : mode === 'script' ? 'script' : 'query'

const PART_ICONS: Record<PerformancePart, React.ReactNode> = { config: <Icons.config size={14} />, tree: <Icons.steps size={14} />, diagram: <Icons.diagram size={14} />, results: <Icons.performance size={14} /> }

/** The contents of the projects of a schema: each one in its file, or in the lambdaORM.yaml */
const projectContents = async (admin: AdminApiPort, schema: string): Promise<unknown[]> => {
	const doc: any = fromYaml((await admin.readSchema(schema, true)).text)
	const projects: any[] = Array.isArray(doc?.application?.projects) ? doc.application.projects : []
	return Promise.all(projects.map(async p => {
		if (!p?.file || !admin.projectFile) return p?.content
		const read: any = await admin.projectFile(schema, String(p.file).replace(/^\.\//, '')).then(f => fromYaml(f.text), () => undefined)
		return read?.content ?? p.content
	}))
}

/** a tab kept with the workspace: a wizard half done is not */
const isKept = (tab: Tab) => tab.kind !== 'wizard' && tab.kind !== 'sourceWizard' && tab.kind !== 'schemaWizard'

const SAME = (a: SavedQueryContent, b: SavedQueryContent) => a.mode === b.mode && a.query === b.query && a.script === b.script && a.data === b.data && a.options === b.options
const contentOf = (q: SavedQuery): SavedQueryContent => ({ mode: q.mode, query: q.query, script: q.script, data: q.data, options: q.options })
const draftOf = (d: SavedDiagram): DiagramDraft => ({ entities: d.entities, positions: d.positions, bends: d.bends, compact: d.compact ?? false, detail: d.detail ?? (d.compact ? 'name' : 'all'), relationNames: d.relationNames ?? false, descriptions: d.descriptions ?? false, fieldOrder: d.fieldOrder, hiddenFields: d.hiddenFields })
const sameDraft = (a: DiagramDraft, b: DiagramDraft) => a.compact === b.compact && (a.detail ?? 'all') === (b.detail ?? 'all') && a.relationNames === b.relationNames && (a.descriptions ?? false) === (b.descriptions ?? false) && (a.fieldOrder ?? 'alphabetical') === (b.fieldOrder ?? 'alphabetical') && a.entities.join('\n') === b.entities.join('\n') &&
	JSON.stringify(a.positions ?? null) === JSON.stringify(b.positions ?? null) && JSON.stringify(a.bends ?? null) === JSON.stringify(b.bends ?? null) &&
	JSON.stringify(a.hiddenFields ?? null) === JSON.stringify(b.hiddenFields ?? null)

/**
 * The domain of a schema, read only, in three tabs: Information, Config (its YAML, the editor down to the bottom of the window) and
 * Diagram (all its entities; their boxes can be moved, not saved: a saved diagram keeps them).
 */
const DomainYaml: React.FC<{ domain: () => Promise<DomainInfo>, schema: string, theme: 'light' | 'dark', loading: string, readOnly: string, locale?: Locale, api: QueryApiPort, onOpenEntity: (schema: string, entity: string) => void }> = ({ domain, schema, theme, loading, readOnly, locale, api, onOpenEntity }) => {
	const x = explorerMessagesOf(locale)
	const [text, setText] = useState<string>()
	const [entities, setEntities] = useState<string[]>()
	const [section, setSection] = useRecentTab(['information', 'config', 'diagram'], 'information')
	const [read, setRead] = useState<DomainInfo>()
	const t = informationMessagesOf(locale)
	const [positions, setPositions] = useState<Record<string, { x: number, y: number }>>()
	useEffect(() => {
		let live = true
		// only the domain: the gateway never gives the sources, connections nor the rest of the schema here
		domain().then(d => { if (live) { setRead(d); setText(toYaml(d)); setEntities((d.entities ?? []).map(e => e.name)) } }, e => { if (live) setText(`# ${e?.message ?? e}`) })
		return () => { live = false }
	}, [domain])
	return (
		<div className={`lw-workbench lw-${theme}`}>
			<div className="lw-header"><span className="lw-badge">{readOnly}</span><code>/{schema}</code></div>
			<div className="lw-toolbar" role="tablist" aria-label={`domain /${schema}`}>
				<InformationTab selected={section === 'information'} onSelect={() => setSection('information')} locale={locale} />
				{([['config', x.domainConfig, <Icons.config key="i" size={14} />], ['diagram', x.diagram, <Icons.diagram key="i" size={14} />]] as const).map(([key, label, icon]) => (
					<button key={key} role="tab" aria-selected={section === key} className={section === key ? 'lw-active' : ''} onClick={() => setSection(key)}>{icon} {label}</button>
				))}
			</div>
			{section === 'information' && (
				<Information name="domain" noDescription locale={locale} facts={[
					[t.schema, `/${schema}`],
					...(read
						? [[t.entities, read.entities?.length ?? 0], [t.abstracts, namesFact((read.abstracts ?? []).map(e => e.name)) ?? 0], [t.enums, namesFact((read.enums ?? []).map(e => e.name)) ?? 0],
							[t.relations, (read.entities ?? []).reduce((n, e) => n + (e.relations?.length ?? 0), 0)]] as Fact[]
						: [])
				]} />
			)}
			{section === 'config' && (text === undefined ? <div className="lw-muted">{loading}</div> : <CodeEditor searchable locale={locale} ariaLabel="domain" language="yaml" readOnly value={text} onChange={() => undefined} theme={theme} height="fill" />)}
			{section === 'diagram' && (entities === undefined ? <div className="lw-muted">{loading}</div> : (
				<div tabIndex={-1} className="lw-diagram-tab">
					<DomainDiagram api={api} schema={schema} theme={theme} locale={locale} entities={entities} height="fill"
						positions={positions} onPositionsChange={p => setPositions(p)} onOpenEntity={onOpenEntity} exportName={`domain ${schema || '/'}`} />
				</div>
			))}
		</div>
	)
}

/**
 * The explorer of the schemas on the left and the tabs on the right: queries (new or saved, with Save / Save as… and
 * Ctrl+S), the forms of the entities, saved diagrams (boxes placed by hand, saved with their places) and the domain
 * of a schema as YAML, read only. What is saved stays in the browser (IndexedDB) unless another store is given.
 */
const MIN_WIDTH = 180
const MAX_WIDTH = 720
const WIDTH_KEY = 'lambdaorm-ui.explorerWidth'
const clampWidth = (value: number) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value)))
const storedWidth = (): number | undefined => {
	try { const value = Number(window.localStorage.getItem(WIDTH_KEY)); return value > 0 ? clampWidth(value) : undefined } catch { return undefined }
}
const rememberWidth = (value: number) => { try { window.localStorage.setItem(WIDTH_KEY, String(value)) } catch { /* private window */ } }

/** What a connection gives the tabs: its gateway, what it allows, its schemas, its saved items, its domains */
interface Runtime {
	id: string
	api: QueryApiPort
	adminApi?: AdminApiPort
	can?: AdminCapabilities
	controller: WorkspaceController
	reports: PerformanceReports
	runner?: PerformanceRunner
	state: WorkspaceState
	listed: SchemaInfo[]
	schemas: SchemaInfo[]
	revision: string
	domainOf: (schema: string) => Promise<DomainInfo>
	loaderOf: (schema: string) => () => Promise<DomainInfo>
	pokeSoon: () => void
	/** a schema was created here: who creates it may write it, so what the credential may do is asked again */
	schemaCreated: () => void
	/** the lambdaORM.yaml of a schema was written by the wizard: the tree shows its mappings and sources as they are now */
	wrote: (schema: string) => void
	/** Read again what was read of a schema (or of all): changed elsewhere, by another IDE or user */
	refresh: (schema?: string) => void
	/** How many times it was refreshed: the forms and views read again when it changes */
	refreshes: number
}

/** What the explorer of a connection asks the workspace to open (the connection is given by the section) */
interface Openers {
	saved: (conn: string, item: SavedItem) => void
	domain: (conn: string, schema: string) => void
	entity: (conn: string, schema: string, entity: string) => void
	newQuery: (conn: string, schema: string, parentId?: string) => void
	newScript: (conn: string, schema: string, parentId?: string) => void
	newDiagram: (conn: string, schema: string, parentId?: string) => void
	newPanel: (conn: string, schema: string, parentId?: string) => void
	newPerformanceTest: (conn: string, schema: string, parentId?: string) => void
	schemaFile: (conn: string, schema: string) => void
	schema: (conn: string, schema: string) => void
	/** the list of all of them */
	schemas: (conn: string) => void
	element: (conn: string, schema: string, focus: FormFocus, edit?: boolean) => void
	file: (conn: string, schema: string, file: string) => void
	/** the file of a project of the application (λORM ≥ 6) */
	projectFile: (conn: string, schema: string, file: string) => void
	viewFile: (conn: string, schema: string, file: string) => void
	/** the form of an element of a project (λORM ≥ 6) */
	appElement: (conn: string, schema: string, element: AppElementRef) => void
	stageDiagram: (conn: string, schema: string, stage: string) => void
	mapping: (conn: string, schema: string, mapping: string) => void
	sourceWizard: (conn: string, schema: string, source?: string) => void
	removeSchema: (conn: string, schema: string) => void
}

/**
 * One data-gateway of the workspace: its API and administration, what its credential may do, its schemas (read again
 * every refreshMs), its saved items (in its workspaces, or this browser), the domains read; its heading and explorer.
 * What it is, it gives the workspace (onRuntime) for the tabs of this connection.
 * Drawn again only when what it is given changes: its tree may have hundreds of rows, and the workspace is drawn at each
 * key typed in a query.
 */
const ConnectionSection = React.memo<{
	spec: WorkspaceConnection
	heading: boolean
	refreshMs: number
	/** scripts can be run: they can be created */
	scripts: boolean
	theme: 'light' | 'dark'
	locale?: WorkspaceProps['locale']
	activeId?: string
	expanded?: string[]
	onExpandedChange: (id: string, keys: string[]) => void
	open: Openers
	onRuntime: (id: string, runtime: Runtime | undefined) => void
	onNotice: (notice: string) => void
}>(({ spec, heading, refreshMs: workspaceRefreshMs, scripts, theme, locale, activeId, expanded, onExpandedChange, open, onRuntime, onNotice }) => {
	const refreshMs = spec.refreshMs ?? workspaceRefreshMs
	const x = explorerMessagesOf(locale)
	const a = adminMessagesOf(locale)
	const id = spec.id
	const unfolded = useCallback((keys: string[]) => onExpandedChange(id, keys), [id, onExpandedChange])
	const api = useMemo(() => spec.api ?? new RestQueryApi(spec.baseUrl ?? '', spec.headers, spec.fetch), [spec.api, spec.baseUrl, spec.headers, spec.fetch])
	const adminApi = useMemo<AdminApiPort | undefined>(() => spec.admin === false ? undefined : spec.admin ?? (spec.api ? undefined : new RestAdminApi(spec.baseUrl ?? '', spec.headers, spec.fetch)),
		[spec.admin, spec.api, spec.baseUrl, spec.headers, spec.fetch])
	const [can, setCan] = useState<AdminCapabilities>()
	// a role of λORM or a stage chosen in a schema of this connection (its tab): the tree says them again
	const [scopeRevision, setScopeRevision] = useState(0)
	// what the gateway allows is known (or there is no administration): until then nothing saved is read
	const [known, setKnown] = useState(false)
	// asked again when its problem goes (its key entered after the page opened: the same fetch, now with a session)
	const solved = !spec.problem
	useEffect(() => {
		if (!solved && can) return
		setCan(undefined)
		setKnown(!adminApi)
		adminApi?.capabilities().then(setCan, () => setCan(undefined)).finally(() => setKnown(true))
	}, [adminApi, solved])
	// with workbenchWrite what is saved goes to the workspaces of the gateway, shared; without it, to this browser
	const shared = !spec.store && !!adminApi && !!can?.workbenchWrite
	const browserKey = spec.workspaceKey ?? spec.baseUrl ?? 'default'
	const browserStore = useMemo(() => spec.store ?? new IndexedDbWorkspaceStore(browserKey), [spec.store, browserKey])
	const sharedStore = useMemo(() => shared ? new GatewayWorkspaceStore(adminApi!) : undefined, [shared, adminApi])
	// the performance tests and their reports: with the rest, or in this browser with a gateway that doesn't keep them (before 9.41.0)
	const localReports = useMemo<PerformanceReports>(() => spec.store ? new MemoryPerformanceReports() : new IndexedDbPerformanceReports(browserKey), [spec.store, browserKey])
	const reports = useMemo<PerformanceReports>(() => sharedStore ? new SharedPerformanceReports(sharedStore, adminApi!, localReports) : localReports, [sharedStore, adminApi, localReports])
	const controller = useMemo(() => new WorkspaceController(spec.store ?? new WithLocalTests(sharedStore ?? browserStore, new IndexedDbWorkspaceStore(`${browserKey}|performance`), reports, localReports)), [spec.store, sharedStore, browserStore, browserKey, reports, localReports])
	// what this browser kept before the workspace was shared: offered to copy there
	const [inBrowser, setInBrowser] = useState<SavedItem[]>([])
	useEffect(() => {
		if (!shared) { setInBrowser([]); return }
		if (readFlag(`lambdaorm-ui.copied:${browserKey}`)) return
		browserStore.all().then(items => setInBrowser(items), () => setInBrowser([]))
	}, [shared, browserStore, browserKey])
	const copyToWorkspace = async () => {
		try {
			await controller.importText(JSON.stringify(toExport(inBrowser)), 'merge')
			onNotice(format(a.copiedToWorkspace, { n: inBrowser.length }))
			writeFlag(`lambdaorm-ui.copied:${browserKey}`)
			setInBrowser([])
		} catch (e) { onNotice(problemText(e, x)) }
	}
	const state = useSyncExternalStore(controller.subscribe, controller.getState)
	useEffect(() => { if (known) controller.load() }, [controller, known])
	// someone else saved in the workspace (or a file of workbench/ changed): read again
	useEffect(() => {
		if (!sharedStore) return
		const check = () => { sharedStore.changed().then(changed => { if (changed) controller.load() }, () => undefined) }
		const off = spec.changes?.(check)
		const timer = refreshMs > 0 ? setInterval(check, refreshMs) : undefined
		return () => { off?.(); if (timer) clearInterval(timer) }
	}, [controller, sharedStore, refreshMs, spec.changes])

	// the domain of each schema is read once, for the explorer, the forms, the diagrams and the YAML
	const domains = useRef(new Map<string, Promise<DomainInfo>>())
	const loaders = useRef(new Map<string, () => Promise<DomainInfo>>())
	// the schemas that didn't start because of an error (as the gateway listed them last): their domain is the one of their file
	const failed = useRef(new Set<string>())
	useEffect(() => { domains.current.clear(); loaders.current.clear() }, [api])
	const domainOf = useCallback((schema: string): Promise<DomainInfo> => {
		let domain = domains.current.get(schema)
		if (!domain) {
			domain = api.domain ? api.domain(schema).then(d => ({ entities: d.entities ?? [], enums: d.enums ?? [], ...(d.abstracts?.length ? { abstracts: d.abstracts } : {}) })) : Promise.reject(new Error('this gateway gives no domain'))
			// a schema that didn't start (its lambdaORM.yaml with an error) has no domain served: the one its file writes
			if (adminApi) {
				domain = domain.catch(async e => {
					if (!failed.current.has(schema)) throw e
					const doc: any = fromYaml((await adminApi.readSchema(schema).catch(() => { throw e })).text)
					const listOf = (x: unknown) => Array.isArray(x) ? x.filter(v => typeof v?.name === 'string') : []
					return { entities: listOf(doc?.domain?.entities), enums: listOf(doc?.domain?.enums), ...(listOf(doc?.domain?.abstracts).length ? { abstracts: listOf(doc?.domain?.abstracts) } : {}) }
				})
			}
			domain.catch(() => domains.current.delete(schema))
			domains.current.set(schema, domain)
		}
		return domain
	}, [api, adminApi])
	// a stable loader per schema (the components read it in their effects)
	const loaderOf = useCallback((schema: string) => {
		if (!loaders.current.has(schema)) loaders.current.set(schema, () => domainOf(schema))
		return loaders.current.get(schema)!
	}, [domainOf])

	// the explorer also shows the schemas that didn't start, with their reason; the rest of the workspace only the ready ones
	const [listed, setListed] = useState<SchemaInfo[]>([])
	const [poke, setPoke] = useState(0)
	useEffect(() => {
		let current: SchemaInfo[] | undefined
		const read = () => api.schemas().then(all => {
			if (current && revisionOf(all) === revisionOf(current)) return
			// a schema reloaded (another since): its domain is read again by whoever shows it
			for (const s of all) {
				const before = current?.find(c => c.path === s.path)
				if (before && before.since !== s.since) {
					domains.current.delete(s.path)
					loaders.current.delete(s.path)
				}
			}
			current = all
			failed.current = new Set(all.filter(s => s.status === 'error').map(s => s.path))
			setListed(all)
		}, () => { if (!current) setListed([]) })
		read()
		// the gateway says it changed (its events): read at once; the timer stays, slower, for when they don't come
		const off = spec.changes?.(read)
		const timer = refreshMs > 0 ? setInterval(read, refreshMs) : undefined
		return () => { off?.(); if (timer) clearInterval(timer) }
	}, [api, refreshMs, poke, spec.changes])
	// a change of another session (another IDE, the CLI through the gateway): said, with a Refresh
	const [remote, setRemote] = useState<{ text: string, schema?: string }>()
	useEffect(() => {
		const off = spec.changes?.(event => {
			const change = event?.change
			if (!change || (change.actor?.session && change.actor.session === spec.session?.())) return
			setRemote({
				text: format(a.remoteChange, { name: change.actor?.credential ?? change.actor?.client ?? '?', target: change.target ?? change.kind, schema: event?.path || '/' }),
				schema: event?.path
			})
		})
		return () => { off?.() }
	}, [spec.changes, spec.session, a])
	const pokeSoon = useCallback(() => { for (const ms of [300, 1500, 4000]) setTimeout(() => setPoke(p => p + 1), ms) }, [])
	const schemaCreated = useCallback(() => {
		pokeSoon()
		adminApi?.capabilities().then(found => { if (found) setCan(found) }, () => undefined)
	}, [adminApi, pokeSoon])
	const [written, setWritten] = useState<{ n: number, schema: string }>({ n: 0, schema: '' })
	const wrote = useCallback((schema: string) => { setWritten(w => ({ n: w.n + 1, schema })); pokeSoon() }, [pokeSoon])
	// Refresh: the schemas, the domains, what is saved and what the explorer read, again
	const [refreshing, setRefreshing] = useState<{ n: number, schema?: string }>({ n: 0 })
	const refresh = useCallback((schema?: string) => {
		for (const path of [...domains.current.keys()]) if (schema === undefined || path === schema) { domains.current.delete(path); loaders.current.delete(path) }
		setPoke(p => p + 1)
		if (known) controller.load()
		setRefreshing(r => ({ n: r.n + 1, schema }))
	}, [controller, known])
	// a role of λORM chosen in a schema (its tab): what the tree shows of it is read again (its entities are those of the
	// role), and its role and stage next to its name
	useEffect(() => {
		const changed = (e: Event) => {
			const detail = (e as CustomEvent).detail as { conn: string, schema: string }
			if (detail?.conn !== id) return
			setScopeRevision(n => n + 1)
			refresh(detail.schema)
		}
		window.addEventListener(SCOPE_CHOSEN, changed)
		return () => window.removeEventListener(SCOPE_CHOSEN, changed)
	}, [id, refresh])
	// its problem gone (its key entered): what was read while it failed (the domains) is read again
	const wasSolved = useRef(solved)
	useEffect(() => {
		if (solved && !wasSolved.current) refresh()
		wasSolved.current = solved
	}, [solved, refresh])
	const revision = useMemo(() => revisionOf(listed), [listed])
	const schemas = useMemo(() => listed.filter(s => s.status === 'ready'), [listed])

	const runtime = useMemo<Runtime>(() => ({ id, api, adminApi, can, controller, reports, runner: spec.performance, state, listed, schemas, revision, domainOf, loaderOf, pokeSoon, schemaCreated, wrote, refresh, refreshes: refreshing.n }),
		[id, api, adminApi, can, controller, reports, spec.performance, state, listed, schemas, revision, domainOf, loaderOf, pokeSoon, schemaCreated, wrote, refresh, refreshing.n])
	useEffect(() => { onRuntime(id, runtime) }, [id, runtime, onRuntime])
	useEffect(() => () => onRuntime(id, undefined), [id, onRuntime])

	const [folded, setFolded] = useState(false)
	const loadSchemaDoc = async (schema: string) => fromYaml((await adminApi!.readSchema(schema, true)).text)
	const loadFiles = (schema: string, dir?: string) => adminApi!.files(schema, dir)
	return (
		<section className="lw-connection" aria-label={spec.name}>
			{heading && (
				<div className="lw-connection-head">
					<button type="button" className="lw-icon-button" aria-expanded={!folded} aria-label={`${folded ? x.showExplorer : x.hideExplorer} ${spec.name}`} onClick={() => setFolded(!folded)}>
						<span className={`lw-chevron ${folded ? '' : 'lw-open'}`} aria-hidden="true"><Icons.chevron /></span>
					</button>
					<span className={spec.problem ? 'lw-connection-icon lw-problem' : 'lw-connection-icon'} title={spec.problem}>{spec.problem ? <Icons.warning /> : <Icons.connection />}</span>
					{(() => {
						const name = (
							<>
								<strong>{spec.name}</strong>
								{spec.description && <><span className="lw-connection-sep" aria-hidden="true">:</span><span className="lw-type lw-connection-url">{spec.description}</span></>}
								{spec.current && <span className="lw-badge">{a.current}</span>}
							</>
						)
						return spec.onOpen
							? <button type="button" className="lw-connection-name lw-connection-open" title={spec.description} aria-label={spec.name} onClick={spec.onOpen}>{name}</button>
							: <span className="lw-connection-name" title={spec.description}>{name}</span>
					})()}
					<span className="lw-connection-actions">
						<button type="button" className="lw-icon-button" aria-label={format(x.refreshOf, { name: spec.name })} title={format(x.refreshOf, { name: spec.name })} onClick={() => refresh()}><Icons.refresh /></button>
						{spec.actions}
					</span>
				</div>
			)}
			{!folded && (
				<>
					{spec.problem && <div className="lw-notice" role="alert">{spec.problem}</div>}
					{(sharedStore?.problems.length ?? 0) > 0 && state.loaded && (
						<div className="lw-notice" role="alert">
							{a.unreadableFiles}
							<ul className="lw-issues">{sharedStore!.problems.map(p => <li key={`${p.schema}/${p.file}`}>{p.schema || '/'}/{p.file}: {p.message}</li>)}</ul>
						</div>
					)}
					{remote && (
						<div className="lw-notice" role="status">
							{remote.text} <button type="button" onClick={() => { refresh(remote.schema); setRemote(undefined) }}>{a.refreshNow}</button>
						</div>
					)}
					{inBrowser.length > 0 && (
						<div className="lw-notice" role="note">
							{format(a.browserItems, { n: inBrowser.length })} <button type="button" onClick={copyToWorkspace}>{a.copyToWorkspace}</button>
						</div>
					)}
					{spec.administration && spec.administration.nodes.length > 0 && <AdministrationTree title={spec.administration.title} nodes={spec.administration.nodes} theme={theme} locale={locale} />}
					<Explorer schemas={listed} controller={controller} api={api} refresh={refreshing} written={written} onRefreshSchema={refresh} onOpenSchemas={() => open.schemas(id)} locale={locale} theme={theme} activeId={activeId}
						expanded={expanded} onExpandedChange={unfolded}
						loadDomain={domainOf} onOpen={item => open.saved(id, item)} onOpenDomain={schema => open.domain(id, schema)} onOpenEntity={(schema, entity) => open.entity(id, schema, entity)}
						onNewQuery={(schema, parentId) => open.newQuery(id, schema, parentId)}
						onNewScript={scripts ? (schema, parentId) => open.newScript(id, schema, parentId) : undefined}
						onNewDiagram={(schema, parentId) => open.newDiagram(id, schema, parentId)}
						onNewPanel={(schema, parentId) => open.newPanel(id, schema, parentId)}
						onNewPerformanceTest={spec.performance ? (schema, parentId) => open.newPerformanceTest(id, schema, parentId) : undefined}
						schemaNodes={spec.schemaAdministration}
						admin={adminApi && can ? {
							can,
							onOpenSchemaFile: schema => open.schemaFile(id, schema),
							onOpenSchema: schema => open.schema(id, schema),
							onOpenElement: (schema, focus, edit) => open.element(id, schema, focus, edit),
							onOpenFile: (schema, file) => open.file(id, schema, file),
							onOpenProjectFile: (schema, file) => open.projectFile(id, schema, file),
							onOpenViewFile: (schema, file) => open.viewFile(id, schema, file),
							onOpenAppElement: (schema, element) => open.appElement(id, schema, element),
							onOpenStageDiagram: (schema, stage) => open.stageDiagram(id, schema, stage),
							onOpenMapping: (schema, mapping) => open.mapping(id, schema, mapping),
							api: adminApi,
							loadSchemaDoc,
							loadFiles,
							...(adminApi.scope ? { loadScope: (schema: string) => adminApi.scope!(schema), scopeRevision } : {}),
							...(adminApi.wizardStructure ? { onSourceWizard: (schema: string) => open.sourceWizard(id, schema) } : {}),
							onRemoveSchema: schema => open.removeSchema(id, schema)
						} : undefined} />
				</>
			)}
		</section>
	)
})
ConnectionSection.displayName = 'ConnectionSection'

/** The key of what a connection unfolded, kept with the others in the session (one connection: as it is) */
const SEP = '␟'

export const Workspace: React.FC<WorkspaceProps> = props => {
	const { store, workspaceKey, maxTabs = 20, refreshMs = 5000, admin, session, pages, openPage, connections: given, connectionsHeading, newItems, ...workbench } = props
	const theme = workbench.theme ?? 'light'
	const m = messagesOf(workbench.locale)
	const x = explorerMessagesOf(workbench.locale)
	const t = informationMessagesOf(workbench.locale)
	const a = adminMessagesOf(workbench.locale)
	// the connections; without them, one made of these props (as the workspace always was)
	const connections = useMemo<WorkspaceConnection[]>(() => given ?? [{ id: 'current', name: 'current', baseUrl: workbench.baseUrl, headers: workbench.headers, api: workbench.api, admin, store, workspaceKey }],
		[given, workbench.baseUrl, workbench.headers, workbench.api, admin, store, workspaceKey])
	const heading = !!given
	const first = connections[0]?.id ?? 'current'
	const [runtimes, setRuntimes] = useState<Record<string, Runtime>>({})
	const onRuntime = useCallback((id: string, runtime: Runtime | undefined) => setRuntimes(all => {
		if (all[id] === runtime) return all
		const next = { ...all }
		if (runtime) next[id] = runtime; else delete next[id]
		return next
	}), [])
	const connOf = (tab: Pick<Tab, 'connection'>) => tab.connection ?? first
	const rt = (conn: string | undefined): Runtime | undefined => runtimes[conn ?? first]

	// a first query to write in; none while there is no connection (an IDE that starts empty)
	const [tabs, setTabs] = useState<Tab[]>(() => connections.length ? [{ id: 1, kind: 'query', title: `${m.tabNamed} 1` }] : [])
	const [active, setActive] = useState(1)
	const [next, setNext] = useState(2)
	// the next id also in a ref: two tabs opened in the same tick (before a render) never share an id
	const nextId = useRef(next)
	if (next > nextId.current) nextId.current = next
	// the width of the explorer, remembered in this browser (a convenience: without storage it starts at 280)
	const [width, setWidthState] = useState(() => storedWidth() ?? 280)
	const setWidth = (value: number) => { const w = clampWidth(value); setWidthState(w); rememberWidth(w) }
	const side = useRef<HTMLDivElement>(null)
	const [collapsed, setCollapsed] = useState(false)
	const [rootFolded, setRootFolded] = useState(false)
	const [saving, setSaving] = useState<{ tab: Tab, as: boolean }>()
	// a query or a script: its name first (its description, its folder), as the other items
	const [creatingQuery, setCreatingQuery] = useState<{ conn: string, schema: string, parentId?: string, mode: 'query' | 'script' }>()
	const scripts = (workbench.operations ?? ALL_OPERATIONS).includes('executeScript')
	const [creatingTest, setCreatingTest] = useState<{ conn: string, schema: string, parentId?: string }>()
	const [creatingDiagram, setCreatingDiagram] = useState<{ conn: string, schema: string, parentId?: string }>()
	const [choosingEntities, setChoosingEntities] = useState<Tab>()
	const [notice, setNotice] = useState<string>()
	// a role of λORM or a stage chosen in a schema (its tab, the options of a query): the others say it again
	const [scopeTick, setScopeTick] = useState(0)
	useEffect(() => {
		const chosen = () => setScopeTick(n => n + 1)
		window.addEventListener(SCOPE_CHOSEN, chosen)
		return () => window.removeEventListener(SCOPE_CHOSEN, chosen)
	}, [])
	/** what a schema of a connection works with, chosen in the options of a query: its session, as in the tab of the schema */
	const chooseScope = (r: Runtime, conn: string) => r.adminApi?.choose
		? (schema: string, choice: { view?: string, stage?: string }) => {
			r.adminApi!.choose!(schema, choice).then(
				() => window.dispatchEvent(new CustomEvent(SCOPE_CHOSEN, { detail: { conn, schema } })),
				e => setNotice(e?.message ?? String(e)))
		}
		: undefined
	const [removing, setRemoving] = useState<{ conn: string, schema: string }>()
	// the content of each query tab as it is typed: a ref (no render per key), and a tick to show unsaved changes
	const contents = useRef(new Map<number, SavedQueryContent & { schema?: string }>())
	const [tick, setTick] = useState(0)

	// where the workspace was: restored once, then kept as it changes
	const primary = connections[0]
	const browserKey = primary?.workspaceKey ?? primary?.baseUrl ?? 'default'
	const sessionStore = useMemo<SessionStorePort | undefined>(() => session === false
		? undefined
		: session ?? (connections.length !== 1 || primary?.api
			? (connections.length > 1 ? new BrowserSessionStore(`lambdaorm-ui.session:${connections.map(c => c.id).join(',')}`) : undefined)
			: new FallbackSessionStore(new GatewaySessionStore(primary?.baseUrl ?? '', primary?.headers, primary?.fetch), new BrowserSessionStore(`lambdaorm-ui.session:${browserKey}`))),
	[session, connections, primary, browserKey])
	const [restored, setRestored] = useState(!sessionStore)
	const tabsNow = useRef(tabs)
	tabsNow.current = tabs
	const [restoredExpanded, setRestoredExpanded] = useState<Record<string, string[]>>()
	const expandedNow = useRef<Record<string, string[]>>({})
	const [expandedTick, setExpandedTick] = useState(0)
	const known = (conn: string | undefined) => conn === undefined || connections.some(c => c.id === conn)
	useEffect(() => {
		if (!sessionStore) { setRestored(true); return }
		let alive = true
		sessionStore.load().then(value => {
			const kept = readSession(value)
			if (!alive || !kept) return
			// new ids: a tab with the id of one shown (Query 1) would keep that one's editor and lose what is restored
			const base = Math.max(0, ...tabsNow.current.map(tab => tab.id)) + 1
			for (const id of tabsNow.current.map(tab => tab.id)) contents.current.delete(id)
			const back = kept.tabs
				.filter(tab => (tab.kind !== 'page' || !!pages?.[tab.page ?? '']) && known((tab as any).connection))
				// a wizard kept in the shape before (one filter and one order, of the root) is read as the same query
				.map((tab, i) => ({ ...tab, ...((tab as any).wizard !== undefined ? { wizard: wizardOf((tab as any).wizard) } : {}), id: base + i }) as Tab)
			setTabs(back)
			setActive(back[kept.active]?.id ?? back[0]?.id ?? -1)
			setNext(base + back.length)
			// what each connection unfolded (one connection: its keys as they are)
			const byConnection: Record<string, string[]> = {}
			for (const key of kept.expanded) {
				const at = key.indexOf(SEP)
				const conn = at < 0 ? first : key.slice(0, at)
				;(byConnection[conn] ??= []).push(at < 0 ? key : key.slice(at + 1))
			}
			setRestoredExpanded(byConnection)
			setCollapsed(kept.collapsed)
		}).catch(() => undefined).finally(() => { if (alive) setRestored(true) })
		return () => { alive = false }
	}, [sessionStore])
	const snapshot = (): WorkspaceSession => ({
		version: 1,
		tabs: tabs.filter(isKept).map(({ id, ...tab }) => {
			const content = contents.current.get(id)
			return tab.kind === 'query' && content
				? { ...tab, schema: content.schema ?? tab.schema, initial: { mode: content.mode, query: content.query, script: content.script, data: content.data, options: content.options } }
				: tab
		}),
		active: Math.max(0, tabs.filter(isKept).findIndex(t => t.id === active)),
		expanded: Object.entries(expandedNow.current).flatMap(([conn, keys]) => heading ? keys.map(k => `${conn}${SEP}${k}`) : keys),
		collapsed
	})
	const latest = useRef(snapshot)
	latest.current = snapshot
	useEffect(() => {
		if (!sessionStore || !restored) return
		const timer = setTimeout(() => { sessionStore.save(latest.current()).catch(() => undefined) }, 800)
		return () => clearTimeout(timer)
	}, [sessionStore, restored, tabs, active, collapsed, tick, expandedTick])
	useEffect(() => {
		if (!sessionStore) return
		const leave = () => { if (restored) sessionStore.save(latest.current(), { keepalive: true }).catch(() => undefined) }
		window.addEventListener('pagehide', leave)
		return () => window.removeEventListener('pagehide', leave)
	}, [sessionStore, restored])

	// a connection removed (or a page the application no longer has): its tabs go too
	useEffect(() => {
		if (!restored) return
		const gone = tabs.filter(tab => (tab.connection !== undefined && !connections.some(c => c.id === tab.connection)) || (tab.kind === 'page' && !pages?.[tab.page ?? '']))
		if (!gone.length) return
		for (const tab of gone) contents.current.delete(tab.id)
		const rest = tabs.filter(tab => !gone.includes(tab))
		setTabs(rest)
		if (gone.some(tab => tab.id === active)) setActive(rest[rest.length - 1]?.id ?? -1)
	}, [connections, pages, restored])
	const pickerDomain = (conn: string, schema: string) => async () => {
		const domain = await rt(conn)!.domainOf(schema)
		const edges = edgesOf(domain)
		return {
			names: domain.entities.map(e => e.name).sort((a, b) => a.localeCompare(b)),
			neighbours: (name: string) => edges.flatMap(e => e.parent === name ? [e.child] : e.child === name ? [e.parent] : [])
		}
	}
	// of an element of a project of a schema that didn't start: what λORM found wrong in it
	const problemsOfTab = (r: Runtime, tab: Tab): string[] => {
		const listed = r.listed.find(s => s.path === tab.schema)
		if (listed?.status !== 'error' || !tab.appElement) return []
		return problemsOfElement(schemaProblemsOf(listed.reason), tab.appElement.project, tab.appElement.name).map(p => p.message)
	}
	const sinceOf = (conn: string, schema: string | undefined) => `${rt(conn)?.listed.find(s => s.path === schema)?.since ?? ''}#${rt(conn)?.refreshes ?? 0}`
	useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(undefined), 5000); return () => clearTimeout(t) }, [notice])

	const viewActions = useRef(new Map<number, Map<object, TabActions>>())
	const savedOf = (tab: Tab): SavedItem | undefined => tab.savedId ? rt(connOf(tab))?.state.items.find(i => i.id === tab.savedId) : undefined
	/** its tab Information was changed: its name or its description, not saved yet */
	const informationPending = (tab: Tab) => [...viewActions.current.get(informationId(tab.id))?.values() ?? []].some(actions => actions.pending)
	const dirty = (tab: Tab): boolean => informationPending(tab) || contentDirty(tab)
	const contentDirty = (tab: Tab): boolean => {
		const saved = savedOf(tab)
		if (tab.kind === 'diagram') return saved?.kind === 'diagram' && !!tab.draft && !sameDraft(tab.draft, draftOf(saved))
		// not saved yet: changed once it is turned, shown otherwise or a box moved
		if (tab.kind === 'stageDiagram') return saved?.kind !== 'diagram' ? !!tab.stageView : JSON.stringify(viewKey(tab.stageView)) !== JSON.stringify(viewKey(saved.stageView))
		if (tab.kind !== 'query') return [...viewActions.current.get(tab.id)?.values() ?? []].some(actions => actions.pending)
		const content = contents.current.get(tab.id)
		if (!content) return false
		if (saved?.kind !== 'query') return !!(content.query.trim() || content.script.trim())
		return !SAME(content, contentOf(saved)) || JSON.stringify(tab.wizard ?? null) !== JSON.stringify(saved.wizard ?? null)
	}

	const add = (tab: Omit<Tab, 'id'>) => {
		if (tabs.length >= maxTabs) { setNotice(m.tabLimit.replace('{n}', String(maxTabs))); return }
		const id = nextId.current
		nextId.current = id + 1
		setTabs(t => [...t, { ...tab, id }])
		setActive(id)
		setNext(id + 1)
	}
	const close = (id: number) => {
		const index = tabs.findIndex(t => t.id === id)
		const rest = tabs.filter(t => t.id !== id)
		contents.current.delete(id)
		histories.current.delete(id)
		for (const key of [id, informationId(id)]) { viewActions.current.delete(key); givers.current.delete(key) }
		setTabs(rest)
		if (active === id) setActive(rest[Math.max(0, index - 1)]?.id ?? -1)
	}
	// close all the tabs, or all but one (that one becomes the active)
	const closeAllBut = (keep?: number) => {
		const rest = tabs.filter(t => t.id === keep)
		for (const tab of tabs) if (tab.id !== keep) { contents.current.delete(tab.id); histories.current.delete(tab.id); for (const key of [tab.id, informationId(tab.id)]) { viewActions.current.delete(key); givers.current.delete(key) } }
		setTabs(rest)
		setActive(rest[0]?.id ?? -1)
	}
	// the menu of a tab (its right click): Close, Close others and Close all; where it opens and for which tab
	const [tabMenu, setTabMenu] = useState<{ id?: number, x: number, y: number }>()
	useEffect(() => {
		if (!tabMenu) return
		const hide = () => setTabMenu(undefined)
		const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
		window.addEventListener('click', hide)
		window.addEventListener('keydown', key)
		return () => { window.removeEventListener('click', hide); window.removeEventListener('keydown', key) }
	}, [tabMenu])
	// a page of the application asked to open: its tab, once
	const pageAsked = useRef<number>()
	useEffect(() => {
		if (!openPage || !pages?.[openPage.key] || pageAsked.current === openPage.at) return
		pageAsked.current = openPage.at
		if (!reuse(t => t.kind === 'page' && t.page === openPage.key)) add({ kind: 'page', title: pages[openPage.key].title, page: openPage.key })
	}, [openPage, pages])
	const reuse = (match: (t: Tab) => boolean): boolean => {
		const already = tabs.find(match)
		if (already) setActive(already.id)
		return !!already
	}
	const same = (conn: string, t: Tab) => connOf(t) === conn
	/** content: what it holds is asked (a new one, the diagram of a stage), not what it is */
	const showInformation = (tab: Tab, information: boolean) => setTabs(all => all.map(o => o.id === tab.id ? { ...o, information } : o))
	const showPart = (tab: Tab, part: PerformancePart) => setTabs(all => all.map(o => o.id === tab.id ? { ...o, information: false, part } : o))
	const openSaved = (conn: string, item: SavedItem, content = false) => {
		if (item.kind === 'performanceTest') {
			if (reuse(t => same(conn, t) && t.savedId === item.id)) return
			const shown = content ? 'tree' : recentTab(['information', ...PERFORMANCE_PARTS]) ?? 'information'
			add({ kind: 'performanceTest', title: item.name, schema: item.schema, savedId: item.id, information: shown === 'information', part: shown === 'information' ? 'tree' : shown, connection: conn })
			return
		}
		const information = !content && (recentTab(['information', contentTabOf(item.kind, item.kind === 'query' ? item.mode : undefined)]) ?? (item.kind === 'panel' ? 'panel' : 'information')) === 'information'
		if (item.kind === 'folder' || reuse(t => same(conn, t) && t.savedId === item.id)) return
		if (item.kind === 'panel') { add({ kind: 'panel', title: item.name, schema: item.schema, savedId: item.id, information, connection: conn }); return }
		if (item.kind === 'query') add({ kind: 'query', title: item.name, schema: item.schema, savedId: item.id, information, initial: contentOf(item), wizard: item.wizard, connection: conn })
		else if (item.stage) add({ kind: 'stageDiagram', title: item.name, schema: item.schema, stage: item.stage, stageView: item.stageView, savedId: item.id, information, connection: conn })
		else add({ kind: 'diagram', title: item.name, schema: item.schema, savedId: item.id, information, draft: draftOf(item), connection: conn })
	}
	const newQuery = (conn: string, schema: string, parentId?: string, initial?: Partial<SavedQueryContent>, title?: string) =>
		add({ kind: 'query', title: title ?? `${m.tabNamed} ${next}`, schema, parentId, initial, connection: conn })
	const queryEntity = (conn: string) => (schema: string, entity: string) => newQuery(conn, schema, undefined, { query: `${entity}.page(1, 10)` }, entity)
	// the query of what a diagram shows, in a tab of its own
	const queryOfDiagram = (conn: string) => (schema: string, query: string) => newQuery(conn, schema, undefined, { mode: 'query', query })
	const openEntity = (conn: string, schema: string, entity: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'entity' && t.schema === schema && t.entity === entity)) add({ kind: 'entity', title: entity, schema, entity, connection: conn })
	}
	const openSchemaFile = (conn: string, schema: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'schemaFile' && t.schema === schema)) add({ kind: 'schemaFile', title: `lambdaORM.yaml ${schema || '/'}`, schema, connection: conn })
	}
	// the schema: its tab, with the commands in a toolbar
	const openSchema = (conn: string, schema: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'schema' && t.schema === schema)) add({ kind: 'schema', title: format(a.commandsOf, { name: schema || '/' }), schema, connection: conn })
	}
	const focusKey = (f: FormFocus) => `${f.section}:${(f as any).view ? `${(f as any).view}.` : ''}${(f as any).name ?? ''}${(f as any).abstract ? ':abstract' : ''}`
	// a role of a view: view.role, as a query names it
	const focusTitle = (f: FormFocus) => (f as any).view
		? ((f as any).name ? `${(f as any).view}.${(f as any).name}` : format(a.newNamed, { name: `${(f as any).view} · ${a.roles}` }))
		: (f as any).name ?? (f.section === 'application' || f.section === 'variables' || f.section === 'about' ? a[f.section] : format(a.newNamed, { name: (f as any).abstract ? a.abstracts : a[f.section] }))
	// one element of the schema; a new one (no name) is always a tab of its own
	// edit: asked by Edit, it opens in edit (an open tab of it goes to edit too)
	// remove: asked by Remove in the view of the element (its form says what uses it and asks to confirm)
	const openElement = (conn: string, schema: string, focus: FormFocus, edit = false, remove = false) => {
		const named = (focus as any).name !== undefined || focus.section === 'application' || focus.section === 'variables' || focus.section === 'about'
		const editRequest = edit ? Date.now() : undefined
		const removeRequest = remove ? Date.now() : undefined
		const open = named ? tabs.find(t => same(conn, t) && t.kind === 'element' && t.schema === schema && !!t.focus && focusKey(t.focus) === focusKey(focus)) : undefined
		if (open && (editRequest || removeRequest)) setTabs(all => all.map(t => t.id === open.id ? { ...t, editRequest: editRequest ?? t.editRequest, removeRequest: removeRequest ?? t.removeRequest } : t))
		if (named && reuse(t => same(conn, t) && t.kind === 'element' && t.schema === schema && !!t.focus && focusKey(t.focus) === focusKey(focus))) return
		add({ kind: 'element', title: focusTitle(focus), schema, focus, connection: conn, editRequest, removeRequest })
	}
	// a form opened by Edit, cancelled or saved: it closes, and an entity goes back to its view
	const elementDone = (conn: string, tab: Tab) => {
		close(tab.id)
		const focus = tab.focus as { section: string, name?: string } | undefined
		if (focus?.section === 'entities' && focus.name) openEntity(conn, tab.schema ?? '', focus.name)
	}
	const elementChanged = (id: number, focus: FormFocus | undefined) => {
		// the tree shows it at once: it doesn't wait for the gateway to say that the schema changed
		const changed = tabs.find(t => t.id === id)
		if (changed) rt(connOf(changed))?.refresh(changed.schema ?? '')
		if (!focus) {
			// removed: the view of a removed entity goes too
			const form = tabs.find(t => t.id === id)
			const was = form?.focus as { section: string, name?: string } | undefined
			const gone = new Set([id, ...(form && was?.section === 'entities' && was.name
				? tabs.filter(t => t.kind === 'entity' && same(connOf(form), t) && t.schema === form.schema && t.entity === was.name).map(t => t.id)
				: [])])
			const index = tabs.findIndex(t => t.id === id)
			const rest = tabs.filter(t => !gone.has(t.id))
			for (const g of gone) contents.current.delete(g)
			setTabs(rest)
			if (gone.has(active)) setActive(rest[Math.max(0, Math.min(index, rest.length) - 1)]?.id ?? -1)
			return
		}
		setTabs(all => all.map(t => t.id === id ? { ...t, kind: 'element', mapping: undefined, focus, title: focusTitle(focus) } : t))
	}
	const openFile = (conn: string, schema: string, file: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'file' && t.schema === schema && t.file === file)) add({ kind: 'file', title: file.split('/').pop() ?? file, schema, file, connection: conn })
	}
	const openProjectFile = (conn: string, schema: string, file: string, kind: 'projectFile' | 'viewFile' = 'projectFile') => {
		if (!reuse(t => same(conn, t) && t.kind === kind && t.schema === schema && t.file === file)) add({ kind, title: file.split('/').pop() ?? file, schema, file, connection: conn })
	}
	const openAppElement = (conn: string, schema: string, element: AppElementRef) => {
		if (!reuse(t => same(conn, t) && t.kind === 'appElement' && t.schema === schema && t.appElement?.project === element.project && t.appElement?.name === element.name)) add({ kind: 'appElement', title: `${element.project}.${element.name}`, schema, appElement: element, connection: conn })
	}
	const openStageDiagram = (conn: string, schema: string, stage: string) => {
		const kept = rt(conn)?.state.items.find(i => i.kind === 'diagram' && i.schema === schema && i.stage === stage)
		if (kept) { openSaved(conn, kept, true); return }
		if (!reuse(t => same(conn, t) && t.kind === 'stageDiagram' && t.schema === schema && t.stage === stage)) add({ kind: 'stageDiagram', title: format(a.stageDiagramOf, { name: stage }), schema, stage, connection: conn })
	}
	const openSchemaWizard = (conn: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'schemaWizard')) add({ kind: 'schemaWizard', title: a.newSchema, connection: conn })
	}
	const openSourceWizard = (conn: string, schema: string, source?: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'sourceWizard' && t.schema === schema && t.source === source)) {
			add({ kind: 'sourceWizard', title: source === undefined ? `${sourceWizardMessagesOf(workbench.locale).newTitle} · ${schema || '/'}` : `${source} · ${sourceWizardMessagesOf(workbench.locale).title}`, schema, source, connection: conn })
		}
	}
	/** the mappings of the lambdaORM.yaml can be read: a mapping is seen in its form */
	const readsMappings = (conn: string) => !!rt(conn)?.adminApi && !!(rt(conn)?.can?.infrastructureRead || rt(conn)?.can?.configRead)
	const openMapping = (conn: string, schema: string, mapping: string) => {
		if (readsMappings(conn)) { openElement(conn, schema, { section: 'mappings', name: mapping }); return }
		if (!reuse(t => same(conn, t) && t.kind === 'mapping' && t.schema === schema && t.mapping === mapping)) add({ kind: 'mapping', title: mapping, schema, mapping, connection: conn })
	}

	const openDomain = (conn: string, schema: string) => {
		if (!reuse(t => same(conn, t) && t.kind === 'domain' && t.schema === schema)) add({ kind: 'domain', title: `${x.domainYaml} ${schema || '/'}`, schema, connection: conn })
	}
	const openers: Openers = {
		saved: openSaved,
		domain: openDomain,
		entity: openEntity,
		newQuery: (conn, schema, parentId) => setCreatingQuery({ conn, schema, parentId, mode: 'query' }),
		newScript: (conn, schema, parentId) => setCreatingQuery({ conn, schema, parentId, mode: 'script' }),
		newDiagram: (conn, schema, parentId) => setCreatingDiagram({ conn, schema, parentId }),
		newPerformanceTest: (conn, schema, parentId) => setCreatingTest({ conn, schema, parentId }),
		// a panel is made at once with a name of its own (renamed from the explorer) and opened
		newPanel: (conn, schema, parentId) => {
			const controller = rt(conn)?.controller
			if (!controller) return
			const taken = new Set((rt(conn)?.state.items ?? []).filter(i => i.kind === 'panel' && i.schema === schema && i.parentId === parentId).map(i => i.name))
			let name = x.newPanel
			for (let n = 2; taken.has(name); n++) name = `${x.newPanel} ${n}`
			controller.createPanel({ schema, parentId, name }, { cards: [] }).then(panel => openSaved(conn, panel, true)).catch(() => undefined)
		},
		schemaFile: openSchemaFile,
		schema: openSchema,
		schemas: conn => { if (!reuse(t => same(conn, t) && t.kind === 'schemas')) add({ kind: 'schemas', title: a.schemas, connection: conn }) },
		element: openElement,
		file: openFile,
		projectFile: (conn, schema, file) => openProjectFile(conn, schema, file),
		viewFile: (conn, schema, file) => openProjectFile(conn, schema, file, 'viewFile'),
		appElement: openAppElement,
		stageDiagram: openStageDiagram,
		mapping: openMapping,
		sourceWizard: openSourceWizard,
		removeSchema: (conn, schema) => setRemoving({ conn, schema })
	}
	// the same ones for the explorers in every render, each doing what the last one says
	const openersNow = useRef(openers)
	openersNow.current = openers
	const stableOpeners = useMemo(() => Object.fromEntries((Object.keys(openersNow.current) as (keyof Openers)[])
		.map(name => [name, (...args: unknown[]) => (openersNow.current[name] as (...args: unknown[]) => void)(...args)])) as unknown as Openers, [])
	const onExpanded = useCallback((id: string, keys: string[]) => {
		expandedNow.current = { ...expandedNow.current, [id]: keys }
		setExpandedTick(n => n + 1)
	}, [])
	// a box out of a diagram: its place and the lines that touched it go too
	const removeFromDiagram = (tab: Tab, entity: string | string[]) => {
		const draft = tab.draft
		const out = new Set(Array.isArray(entity) ? entity : [entity])
		if (!draft || draft.entities.filter(e => !out.has(e)).length < 1) return
		const positions = draft.positions ? Object.fromEntries(Object.entries(draft.positions).filter(([name]) => !out.has(name))) : undefined
		const bends = draft.bends ? Object.fromEntries(Object.entries(draft.bends).filter(([id]) => !id.split(/[>=:]/).some(part => out.has(part.split('.')[0])))) : undefined
		const entities = draft.entities.filter(e => !out.has(e))
		setDraft(tab.id, { entities, positions, bends: bends && Object.keys(bends).length ? bends : undefined, hiddenFields: hiddenFieldsIn(draft.hiddenFields, entities) })
	}
	// the history of each diagram: the drafts before (Undo) and the ones undone (Redo); the changes of one gesture (a line
	// moved: its boxes and its bend) are one step
	const drafts = useRef(new Map<number, { past: DiagramDraft[], future: DiagramDraft[], at: number }>())
	const setDraft = (id: number, patch: Partial<DiagramDraft>) => {
		const before = tabs.find(t => t.id === id)?.draft
		if (before) {
			const h = drafts.current.get(id) ?? { past: [], future: [], at: 0 }
			const now = Date.now()
			drafts.current.set(id, now - h.at < 250 ? { ...h, at: now } : { past: [...h.past, before].slice(-100), future: [], at: now })
		}
		setTabs(t => t.map(tab => tab.id === id && tab.draft ? { ...tab, draft: { ...tab.draft, ...patch } } : tab))
	}
	const stepDraft = (tab: Tab, back: boolean) => {
		const h = drafts.current.get(tab.id)
		const to = back ? h?.past[h.past.length - 1] : h?.future[0]
		if (!h || !to || !tab.draft) return
		drafts.current.set(tab.id, back ? { past: h.past.slice(0, -1), future: [tab.draft, ...h.future], at: 0 } : { past: [...h.past, tab.draft], future: h.future.slice(1), at: 0 })
		setTabs(t => t.map(x => x.id === tab.id ? { ...x, draft: to } : x))
	}
	// the undo and the redo of the editor of each query
	const histories = useRef(new Map<number, React.MutableRefObject<EditorHistory | undefined>>())
	const historyOf = (id: number) => {
		const known = histories.current.get(id)
		if (known) return known
		const history: React.MutableRefObject<EditorHistory | undefined> = { current: undefined }
		histories.current.set(id, history)
		return history
	}
	// what the views of each tab say can be done with them (a source: its form and its model); the bar is drawn again only
	// when what it shows changes
	const givers = useRef(new Map<number, GiveTabActions>())
	const giveActions = (id: number): GiveTabActions => {
		const known = givers.current.get(id)
		if (known) return known
		const give: GiveTabActions = (source, actions) => {
			const of = viewActions.current.get(id) ?? new Map<object, TabActions>()
			const before = shapeOfActions(of.get(source))
			if (actions) of.set(source, actions)
			else of.delete(source)
			viewActions.current.set(id, of)
			if (shapeOfActions(actions) !== before) setTick(t => t + 1)
		}
		givers.current.set(id, give)
		return give
	}
	const givenBy = (id: number): TabActions => Object.assign({}, ...viewActions.current.get(id)?.values() ?? [])
	/** what the wiki explains of what a tab shows */
	const helpOf = (tab: Tab | undefined): HelpTopic[] => {
		if (!tab) return helpTopicsOf()
		if (tab.kind === 'page') return pages?.[tab.page ?? '']?.help ?? helpTopicsOf()
		const script = tab.kind === 'query' && (contents.current.get(tab.id)?.mode ?? tab.initial?.mode) === 'script'
		return helpTopicsOf({ kind: script ? 'script' : tab.kind, section: tab.focus?.section, element: tab.appElement?.kind })
	}
	/** what the views of a tab can be exported as, each once; as it is when it is asked */
	const exportsOf = (tab: Tab): TabExport[] => {
		const now = () => [...viewActions.current.get(tab.id)?.values() ?? []].flatMap(given => given.exports ?? [])
		const title = (savedOf(tab)?.name ?? tab.title).trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '')
		return now().filter((e, i, all) => all.findIndex(o => o.of === e.of && o.label === e.label) === i)
			.map(e => ({ ...e, run: () => now().find(o => o.of === e.of && o.label === e.label)?.run(title || undefined) }))
	}
	/** what can be imported in it, and how it can be seen: each once, as they are when they are asked */
	const importsOf = (tab: Tab): TabImport[] => {
		const now = () => [...viewActions.current.get(tab.id)?.values() ?? []].flatMap(given => given.imports ?? [])
		return now().filter((i, n, all) => all.findIndex(o => o.of === i.of && o.label === i.label) === n)
			.map(i => ({ ...i, run: () => now().find(o => o.of === i.of && o.label === i.label)?.run() }))
	}
	const viewsOf = (tab: Tab): TabView[] => {
		const now = () => [...viewActions.current.get(tab.id)?.values() ?? []].flatMap(given => given.views ?? [])
		return now().filter((v, n, all) => all.findIndex(o => o.label === v.label) === n)
			.map(v => ({ ...v, options: v.options.map(o => ({ ...o, run: () => now().find(w => w.label === v.label)?.options.find(p => p.label === o.label)?.run() })) }))
	}
	/** what they say, each one done as it is when it is asked (what was typed since the bar was drawn too) */
	const viewActionsOf = (id: number): TabActions => {
		const given = givenBy(id)
		return Object.fromEntries([...FIXED_ACTIONS, ...TEXT_ACTIONS].filter(name => given[name]).map(name => [name, { ...given[name], run: () => givenBy(id)[name]?.run() }]))
	}
	/** of a saved query or diagram: its name (its description, its folder), or its removal, asked */
	const [renamingItem, setRenamingItem] = useState<Tab>()
	const [removingItem, setRemovingItem] = useState<Tab>()
	const undoDraft = (tab: Tab) => stepDraft(tab, true)
	const redoDraft = (tab: Tab) => stepDraft(tab, false)

	/** saves what a tab shows (or asks its name); why it couldn't, if so */
	const keep = async (tab: Tab, as = false): Promise<string | undefined> => {
		const saved = savedOf(tab)
		const controller = rt(connOf(tab))?.controller
		if (!controller) return
		// a diagram of a stage: how it is shown, in place; the first time (or as another one), its name and folder
		if (tab.kind === 'stageDiagram') {
			if (saved?.kind === 'diagram' && !as) {
				try { await controller.update(saved.id, { stageView: tab.stageView ?? {} }) } catch (e) { return problemText(e, x) }
				return
			}
			setSaving({ tab, as })
			return
		}
		if (tab.kind === 'diagram') {
			if (saved?.kind !== 'diagram' || !tab.draft) return
			// as another one: its name and its folder
			if (as) { setSaving({ tab, as }); return }
			try { await controller.update(saved.id, { entities: tab.draft.entities, positions: tab.draft.positions, bends: tab.draft.bends, compact: tab.draft.compact, detail: tab.draft.detail, relationNames: tab.draft.relationNames, descriptions: tab.draft.descriptions, fieldOrder: tab.draft.fieldOrder, hiddenFields: tab.draft.hiddenFields }) } catch (e) { return problemText(e, x) }
			return
		}
		const content = contents.current.get(tab.id)
		if (!content || content.schema === undefined) return
		if (saved?.kind === 'query' && !as && saved.schema === content.schema) {
			try {
				await controller.update(saved.id, { mode: content.mode, query: content.query, script: content.script, data: content.data, options: content.options, wizard: tab.wizard })
				setTick(t => t + 1)
			} catch (e) { return problemText(e, x) }
			return
		}
		setSaving({ tab, as })
	}
	const save = async (tab: Tab, as = false) => {
		const problem = await keep(tab, as)
		if (problem) setNotice(problem)
	}

	// the query wizard: on a query it wrote, it opens as it was left and rewrites that query; else a new tab
	const wz = wizardMessagesOf(workbench.locale)
	const openWizard = async (tab: Tab) => {
		const schema = contents.current.get(tab.id)?.schema ?? tab.schema
		const r = rt(connOf(tab))
		if (schema === undefined || !r) return
		try {
			const domain = await r.domainOf(schema)
			const query = contents.current.get(tab.id)
			// in a tab of its own, next to the query (one by query: open already, it is shown)
			const open = tabs.find(t => t.kind === 'wizard' && t.wizardOf?.source === tab.id)
			if (open) { setActive(open.id); return }
			add({
				kind: 'wizard', title: `${wz.title} · ${tab.title}`, schema, connection: connOf(tab),
				wizardOf: {
					source: tab.id, domain,
					// a script has nothing to read
					...wizardStartOf(query?.mode === 'script' ? '' : query?.query ?? '', domain, tab.wizard)
				}
			})
		} catch (e) { setNotice(problemText(e, x)) }
	}
	// the wizard closed: its tab goes, and the query it was opened from shows again
	const closeWizard = (w: Tab) => {
		const source = w.wizardOf?.source
		setTabs(all => all.filter(t => t.id !== w.id))
		setActive(current => current === w.id ? (tabs.some(t => t.id === source) ? source! : tabs.find(t => t.id !== w.id)?.id ?? -1) : current)
	}
	// the wizard accepted: the query is rewritten in the tab it was opened from (written by it or by hand, saved or new: the
	// same tab, its name kept); a new tab only when that one was closed
	const acceptWizard = (w: Tab, state: WizardState, query: string) => {
		const tab = tabs.find(t => t.id === w.wizardOf?.source && t.kind === 'query')
		const schema = w.schema ?? ''
		setTabs(all => all.filter(t => t.id !== w.id))
		if (tab) {
			const content = contents.current.get(tab.id)
			const initial = content ? { mode: content.mode, query: content.query, script: content.script, data: content.data, options: content.options } : tab.initial
			setTabs(t => t.map(other => other.id === tab.id ? { ...other, schema, wizard: state, rev: (other.rev ?? 0) + 1, initial: { ...initial, mode: 'query', query } } : other))
			setActive(tab.id)
			return
		}
		add({ kind: 'query', title: state.root, schema, initial: { mode: 'query', query }, wizard: state, connection: connOf(w) })
	}

	const onContent = useCallback((id: number, content: SavedQueryContent & { schema?: string }) => {
		contents.current.set(id, content)
		setTick(t => t + 1)
	}, [])

	const startResize = (e: React.PointerEvent) => {
		const start = e.clientX
		const from = width
		let last = from
		const move = (ev: PointerEvent) => { last = clampWidth(from + ev.clientX - start); setWidthState(last) }
		const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); rememberWidth(last) }
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
	}

	/** a double click on the border: as wide as the longest row of the explorer (long names of a large schema) */
	const fitWidth = () => {
		const rows = [...(side.current?.querySelectorAll<HTMLElement>('.lw-tree-row') ?? [])]
		// the label cuts its text (ellipsis): the row as wide as the whole text of its label
		const widest = rows.reduce((w, row) => {
			const label = row.querySelector<HTMLElement>('.lw-tree-label')
			return Math.max(w, row.scrollWidth + (label ? label.scrollWidth - label.clientWidth : 0))
		}, 0)
		if (widest > 0) setWidth(widest + 24)
	}
	const resizeKeys = (e: React.KeyboardEvent) => {
		const step = e.shiftKey ? 60 : 20
		if (e.key === 'ArrowLeft') { e.preventDefault(); setWidth(width - step) }
		if (e.key === 'ArrowRight') { e.preventDefault(); setWidth(width + step) }
		if (e.key === 'Enter') { e.preventDefault(); fitWidth() }
	}

	const iconOf = (tab: Tab) => tab.kind === 'wizard' || tab.kind === 'sourceWizard' || tab.kind === 'schemaWizard' ? <Icons.wizard /> : tab.kind === 'performanceTest' ? <Icons.performance /> : tab.kind === 'page' ? pages?.[tab.page ?? '']?.icon ?? null : tab.kind === 'element' ? (tab.focus?.section === 'mappings' ? <Icons.mappings /> : tab.focus?.section === 'sources' ? <Icons.sources /> : <Icons.edit />) : tab.kind === 'mapping' ? <Icons.mappings /> : tab.kind === 'stageDiagram' ? <Icons.stages /> : tab.kind === 'schemas' ? <Icons.schemas /> : tab.kind === 'schema' ? <Icons.terminal /> : tab.kind === 'file' ? <Icons.query /> : tab.kind === 'appElement' ? <Icons.code /> : tab.kind === 'domain' || tab.kind === 'schemaFile' || tab.kind === 'projectFile' ? <Icons.yaml /> : tab.kind === 'entity' ? <Icons.entity /> : tab.kind === 'diagram' ? <Icons.diagram /> : tab.kind === 'panel' ? <Icons.dashboard /> : tab.kind === 'query' && (contents.current.get(tab.id)?.mode ?? tab.initial?.mode) === 'script' ? <Icons.terminal /> : savedOf(tab) ? <Icons.query /> : null
	const activeTab = tabs.find(t => t.id === active)
	// what can be done with a tab, for the bar over the tabs: of what the workspace keeps (queries, diagrams), here; of the
	// others, what each view says of itself (onActions)
	const actionsOf = (tab: Tab): TabActions => {
		const all = contentActionsOf(tab)
		if (!tab.information || !savedOf(tab)) return all
		// its Information shown: what is done with its text or with its boxes isn't there
		const ofItem = Object.fromEntries((['save', 'saveAs', 'rename', 'remove'] as const).filter(name => all[name]).map(name => [name, all[name]]))
		return { ...ofItem, ...viewActionsOf(informationId(tab.id)) }
	}
	const contentActionsOf = (tab: Tab): TabActions => {
		const saved = savedOf(tab)
		const ofSaved: TabActions = saved ? { rename: { run: () => setRenamingItem(tab) }, remove: { run: () => setRemovingItem(tab) } } : {}
		switch (tab.kind) {
		case 'query': {
			const content = contents.current.get(tab.id)
			const history = historyOf(tab.id)
			const text = (content?.mode === 'script' ? content.script : content?.query) ?? ''
			const disabled = content?.schema === undefined
			return {
				...ofSaved,
				save: { run: () => save(tab), disabled: disabled || (!!saved && !contentDirty(tab)) },
				saveAs: { run: () => save(tab, true), disabled },
				undo: { run: () => history.current?.undo() },
				redo: { run: () => history.current?.redo() },
				copy: { run: () => { navigator.clipboard?.writeText(text).catch(() => undefined) }, disabled: !text.trim() },
				...(content?.mode === 'script' ? {} : { format: { run: () => history.current?.replace(formatQuery(text)), disabled: !text.trim() } }),
				// it writes a query
				...(content?.mode === 'script' ? {} : { wizard: { run: () => openWizard(tab), disabled } })
			}
		}
		case 'diagram': return {
			...ofSaved,
			save: { run: () => save(tab), disabled: !contentDirty(tab) },
			saveAs: { run: () => save(tab, true) },
			undo: { run: () => undoDraft(tab), disabled: !drafts.current.get(tab.id)?.past.length },
			redo: { run: () => redoDraft(tab), disabled: !drafts.current.get(tab.id)?.future.length }
		}
		case 'stageDiagram': return {
			...ofSaved,
			save: { run: () => save(tab), disabled: !!saved && !contentDirty(tab) },
			...(saved ? { saveAs: { run: () => save(tab, true) } } : {})
		}
		case 'performanceTest':
		case 'panel': return { ...viewActionsOf(tab.id), ...ofSaved }
		default: return viewActionsOf(tab.id)
		}
	}
	const saveKeys = (tab: Tab) => (e: React.KeyboardEvent) => {
		if (tab.kind === 'page' || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return
		e.preventDefault()
		// saved here, not again by the view
		e.stopPropagation()
		const action = actionsOf(tab).save
		if (action && !action.disabled) action.run()
	}
	const keysOf = useRef(saveKeys)
	keysOf.current = saveKeys
	// Save All: the tabs with changes, one at a time (each save of a schema is read again by the others); one that fails keeps
	// its changes; the ones without a name yet, asked at the end
	const unsaved = tabs.filter(dirty)
	const [barSearch, setBarSearch] = useState<HTMLElement | null>(null)
	const [barTools, setBarTools] = useState<HTMLElement | null>(null)
	const barPlace = useMemo(() => ({ search: barSearch, tools: barTools }), [barSearch, barTools])
	const [savingAll, setSavingAll] = useState(false)
	const toName = useRef<Tab[]>([])
	const named = useRef(false)
	const titleOf = (tab: Tab) => savedOf(tab)?.name ?? tab.title
	const saveAll = async () => {
		setSavingAll(true)
		const failed: string[] = []
		const unnamed: Tab[] = []
		let done = 0
		for (const tab of unsaved) {
			const saved = savedOf(tab)
			if (tab.kind === 'query' ? saved?.kind !== 'query' || saved.schema !== contents.current.get(tab.id)?.schema : tab.kind === 'stageDiagram' && saved?.kind !== 'diagram') {
				unnamed.push(tab)
				continue
			}
			let problem: string | undefined
			if (contentDirty(tab) && (tab.kind === 'query' || tab.kind === 'diagram' || tab.kind === 'stageDiagram')) problem = await keep(tab)
			for (const id of [informationId(tab.id), tab.id]) {
				for (const source of [...viewActions.current.get(id)?.keys() ?? []]) {
					// as it is now: the one before may have changed it
					const pending = viewActions.current.get(id)?.get(source)?.pending
					if (pending && !await pending().catch(() => false)) problem = ''
				}
			}
			if (problem === undefined) done++
			else failed.push(problem ? `${titleOf(tab)} (${problem})` : titleOf(tab))
		}
		setSavingAll(false)
		const said = [done ? format(x.savedAll, { n: done }) : '', failed.length ? format(x.notSavedAll, { n: failed.length, names: failed.join(', ') }) : ''].filter(Boolean)
		if (said.length) setNotice(said.join(' · '))
		toName.current = unnamed
		nameNext()
	}
	const nameNext = () => {
		const next = toName.current.shift()
		if (next) setActive(next.id)
		setSaving(next && { tab: next, as: false })
	}
	/** saved with its name: the next one of Save All; closed without saving, no more are asked */
	const namedOne = () => {
		if (!named.current) toName.current = []
		named.current = false
		nameNext()
	}
	const naming = async (create: () => Promise<string | undefined>) => {
		const problem = await create()
		named.current = problem === undefined
		return problem
	}
	const texts = { ...x, entities: x.entities }
	const nameOf = (conn: string) => connections.find(c => c.id === conn)?.name ?? conn
	// the + of the bar: what it creates goes in the schema of the active tab (or the first one ready)
	const [creating, setCreating] = useState<{ conn: string, schema: string, what: Creating }>()
	const [creatingFolder, setCreatingFolder] = useState<{ conn: string, schema: string }>()
	const pageOf = activeTab?.kind === 'page' ? pages?.[activeTab.page ?? '']?.of : undefined
	const createConn = activeTab?.kind === 'page' ? (pageOf && connections.some(c => c.id === pageOf.connection) ? pageOf.connection : first) : activeTab ? connOf(activeTab) : first
	const createAt = activeTab?.kind === 'page' ? pageOf?.schema : activeTab?.schema
	const createAdministration = connections.find(c => c.id === createConn)?.administration
	const createRt = rt(createConn)
	const createSchema = createRt?.listed.find(s => s.path === createAt)?.path ?? createRt?.schemas[0]?.path ?? createRt?.listed[0]?.path
	const createIn = (run: (conn: string, schema: string) => void) => () => { if (createSchema !== undefined) run(createConn, createSchema) }
	const creatingOnRt = creating ? rt(creating.conn) : undefined
	const creatingFolderRt = creatingFolder ? rt(creatingFolder.conn) : undefined
	const activeFocus = activeTab?.focus as { section?: string, name?: string, view?: string } | undefined
	const creatingQueryRt = creatingQuery ? rt(creatingQuery.conn) : undefined
	const savingRt = saving ? rt(connOf(saving.tab)) : undefined
	const creatingTestRt = creatingTest ? rt(creatingTest.conn) : undefined
	const creatingRt = creatingDiagram ? rt(creatingDiagram.conn) : undefined
	const removingRt = removing ? rt(removing.conn) : undefined

	// what each tab shows, drawn again when something of it changes: not at each key of a query (its content is a ref, and its
	// editor and its result are drawn by themselves), nor while the explorer is resized
	const modes = tabs.map(tab => contents.current.get(tab.id)?.mode ?? '').join()
	const panels = useMemo(() => tabs.map(tab => {
		const saved = savedOf(tab)
		const conn = connOf(tab)
		const r = rt(conn)
		const adminApi = r?.adminApi
		const can = r?.can
		return (
			<div key={tab.id} role="tabpanel" aria-label={saved?.name ?? tab.title} hidden={tab.id !== active}
				onKeyDownCapture={e => keysOf.current(tab)(e)}>
				{r && saved && (
					<>
						<div className="lw-toolbar lw-item-tabs" role="tablist" aria-label={saved.name}>
							<InformationTab selected={!!tab.information} onSelect={() => { rememberTab('information'); showInformation(tab, true) }} locale={workbench.locale} />
							{tab.kind === 'performanceTest' && PERFORMANCE_PARTS.map(part => (
								<button key={part} type="button" role="tab" aria-selected={!tab.information && tab.part === part} className={!tab.information && tab.part === part ? 'lw-active' : ''}
									onClick={() => { rememberTab(part); showPart(tab, part) }}>{PART_ICONS[part]}{performanceMessagesOf(workbench.locale)[part]}</button>
							))}
							{tab.kind !== 'performanceTest' && <button type="button" role="tab" aria-selected={!tab.information} className={tab.information ? '' : 'lw-active'} onClick={() => { rememberTab(contentTabOf(tab.kind, contents.current.get(tab.id)?.mode ?? tab.initial?.mode)); showInformation(tab, false) }}>
								{iconOf(tab)}{tab.kind === 'panel' ? t.panel : tab.kind !== 'query' ? t.diagram : (contents.current.get(tab.id)?.mode ?? tab.initial?.mode) === 'script' ? t.script : t.query}
							</button>}
						</div>
						<TabActionsContext.Provider value={giveActions(informationId(tab.id))}>
							<SavedInformation item={saved} shown={!!tab.information} locale={workbench.locale} culture={workbench.culture}
								folder={saved.parentId ? folderPaths(r.state.items, saved.schema).find(f => f.id === saved.parentId)?.path : undefined}
								onSave={async values => { try { await r.controller.update(saved.id, values) } catch (e) { return problemText(e, x) } }} />
						</TabActionsContext.Provider>
					</>
				)}
				<div className="lw-item-content" hidden={!!saved && !!tab.information}>
				<TabActionsContext.Provider value={giveActions(tab.id)}><BarPlaceContext.Provider value={tab.id === active && !(saved && tab.information) ? barPlace : HIDDEN_PLACE}>
				{tab.kind === 'page' && pages?.[tab.page ?? ''] && <div className="lw-page">{pages[tab.page!].render()}</div>}
				{tab.kind !== 'page' && !r && <div className={`lw-workbench lw-${theme}`}><p className="lw-muted">{x.loading}</p></div>}
				{r && adminApi && (tab.kind === 'element' || (tab.kind === 'mapping' && readsMappings(conn))) && (() => {
					// a tab kept from when a mapping had a view and a form apart
					const focus: FormFocus | undefined = tab.focus ?? (tab.mapping ? { section: 'mappings', name: tab.mapping } : undefined)
					if (!focus) return null
					const elementForm = (
						<SchemaForms admin={adminApi} api={r.api} theme={theme} schema={tab.schema ?? ''} writable={canSection(can, sectionOfElement(focus.section), 'write')} canAdmin={!!can?.infrastructureWrite} revision={sinceOf(conn, tab.schema)} locale={workbench.locale}
							onQueryText={queryOfDiagram(conn)} focus={focus} editRequest={tab.editRequest} removeRequest={tab.removeRequest} onChanged={changed => elementChanged(tab.id, changed)}
							onDone={focus.section === 'mappings' ? undefined : () => elementDone(conn, tab)} onOpenElement={other => openElement(conn, tab.schema ?? '', other)} />
					)
					// a source: its view, with its form in the tab Information and its diagram (docs/SOURCE.md §4)
					const sourceName = focus.section === 'sources' ? (focus as { name?: string }).name : undefined
					// a stage: what works on its data and its databases, over its form
					const stageName = focus.section === 'stages' ? (focus as { name?: string }).name : undefined
					const mappingName = focus.section === 'mappings' ? (focus as { name?: string }).name : undefined
					if (mappingName) return <MappingView api={r.api} schema={tab.schema ?? ''} name={mappingName} theme={theme} locale={workbench.locale} form={elementForm} />
					return sourceName
						? (
							<SourceView admin={adminApi} api={r.api} schema={tab.schema ?? ''} source={sourceName} theme={theme} locale={workbench.locale} revision={sinceOf(conn, tab.schema)}
								form={elementForm} editRequest={tab.editRequest ?? tab.removeRequest} canEditModel={!!can?.domainWrite && !!can.infrastructureWrite}
								onWizard={adminApi.wizardStructure && can?.configWrite && can.infrastructureWrite ? () => openSourceWizard(conn, tab.schema ?? '', sourceName) : undefined}
								view={tab.sourceView} onViewChange={sourceView => setTabs(all => all.map(t => t.id === tab.id ? { ...t, sourceView } : t))}
								onOpenEntity={entity => openEntity(conn, tab.schema ?? '', entity)} />
							)
						: stageName
							? (
								<CommandsPanel key={stageName} admin={adminApi} api={r.api} theme={theme} revision={sinceOf(conn, tab.schema)} schema={tab.schema ?? ''} stageName={stageName} canSave={!!can?.workbenchWrite} locale={workbench.locale}
									title={`Stage ${stageName}`} editRequest={tab.editRequest ?? tab.removeRequest}>
									{elementForm}
								</CommandsPanel>
								)
							: elementForm
				})()}
				{r && tab.kind === 'schemas' && (
					<SchemasView schemas={r.listed} controller={r.controller} admin={can?.configRead ? adminApi : undefined} locale={workbench.locale} theme={theme} revision={r.revision} onOpen={schema => openSchema(conn, schema)} />
				)}
				{r && tab.kind === 'schema' && adminApi && (
					<CommandsPanel admin={adminApi} schema={tab.schema ?? ''} canSave={!!can?.workbenchWrite} canBuild={!!can?.sourceCodeWrite} locale={workbench.locale} scopeRevision={scopeTick} described={!!can?.configRead}
						onChosen={() => window.dispatchEvent(new CustomEvent(SCOPE_CHOSEN, { detail: { conn, schema: tab.schema ?? '' } }))}
						title={format(a.commandsOf, { name: tab.schema || '/' })}>
						{can?.configRead && (
							<SchemaForms admin={adminApi} theme={theme} schema={tab.schema ?? ''} writable={!!can?.configWrite} canAdmin={!!can?.infrastructureWrite} revision={sinceOf(conn, tab.schema)} locale={workbench.locale}
								focus={{ section: 'about' }} onRemoveSchema={can?.schemaAdmin ? () => openers.removeSchema(conn, tab.schema ?? '') : undefined} />
						)}
						{can?.configRead && adminApi.history && (
							<details className="lw-history-section">
								<summary>{a.history}</summary>
								<HistoryView admin={adminApi} schema={tab.schema ?? ''} locale={workbench.locale} revision={sinceOf(conn, tab.schema)} />
							</details>
						)}
					</CommandsPanel>
				)}
				{r && tab.kind === 'schemaWizard' && adminApi && (
					<SchemaWizard admin={adminApi} schemas={r.listed} theme={theme} locale={workbench.locale}
						canSource={!!adminApi.wizardStructure}
						onCreated={() => r.schemaCreated()} onWritten={schema => r.wrote(schema)}
						onOpen={schema => { close(tab.id); openSchema(conn, schema) }}
						onByHand={schema => { close(tab.id); openElement(conn, schema, { section: 'sources' }) }}
						onClose={() => close(tab.id)} />
				)}
				{r && tab.kind === 'sourceWizard' && adminApi && (
					<SourceWizard admin={adminApi} schema={tab.schema ?? ''} source={tab.source} theme={theme} locale={workbench.locale}
						onClose={() => close(tab.id)} canProject={!!can?.applicationWrite}
						onByHand={() => { close(tab.id); openElement(conn, tab.schema ?? '', { section: 'sources' }) }}
						onDone={() => {
							setNotice(format(sourceWizardMessagesOf(workbench.locale).changed, { name: tab.schema || '/' }))
							close(tab.id)
							r.wrote(tab.schema ?? '')
						}} />
				)}
				{r && tab.kind === 'wizard' && tab.wizardOf && (
					<QueryWizard inline api={r.api} schema={tab.schema ?? ''} domain={tab.wizardOf.domain} initial={tab.wizardOf.initial} reading={tab.wizardOf.reading}
						current={tab.wizardOf.current} start={tab.wizardOf.start} theme={theme} locale={workbench.locale}
						onClose={() => closeWizard(tab)} onAccept={(state, query) => acceptWizard(tab, state, query)} />
				)}
				{r && tab.kind === 'stageDiagram' && adminApi && tab.stage && !(saved && tab.information) && (
					<StageDiagram admin={adminApi} schema={tab.schema ?? ''} stage={tab.stage} theme={theme} locale={workbench.locale} revision={sinceOf(conn, tab.schema)}
						view={tab.stageView} onViewChange={stageView => setTabs(all => all.map(t => t.id === tab.id ? { ...t, stageView } : t))} />
				)}
				{r && tab.kind === 'mapping' && tab.mapping && !readsMappings(conn) && (
					<MappingView api={r.api} schema={tab.schema ?? ''} name={tab.mapping} theme={theme} locale={workbench.locale} revision={sinceOf(conn, tab.schema)}
						onOpenEntity={entity => openEntity(conn, tab.schema ?? '', entity)} />
				)}
				{r && tab.kind === 'file' && adminApi && tab.file && (
					<FileView admin={adminApi} schema={tab.schema ?? ''} path={tab.file} theme={theme} locale={workbench.locale} revision={sinceOf(conn, tab.schema)} />
				)}
				{r && tab.kind === 'appElement' && adminApi && tab.appElement && (
					<AppElementView key={`${tab.appElement.project}.${tab.appElement.name}`} admin={adminApi} schema={tab.schema ?? ''} {...tab.appElement}
						writable={!!can?.applicationWrite} theme={theme} locale={workbench.locale} revision={sinceOf(conn, tab.schema)} domain={r.loaderOf(tab.schema ?? '')} typings={() => r.api.typings(tab.schema ?? '')}
						api={r.api} culture={workbench.culture} maxViewRows={workbench.maxViewRows} files={workbench.files} history={workbench.history}
						problems={problemsOfTab(r, tab)}
						onSaved={() => setTabs(all => all.map(t => t.id === tab.id && t.appElement ? { ...t, appElement: { ...t.appElement, isNew: false } } : t))}
						onRenamed={to => setTabs(all => all.map(t => t.id === tab.id && t.appElement ? { ...t, title: `${t.appElement.project}.${to}`, appElement: { ...t.appElement, name: to } } : t))}
						onRemoved={() => close(tab.id)} />
				)}
				{r && tab.kind === 'projectFile' && adminApi && tab.file && (
					<ProjectFileView admin={adminApi} schema={tab.schema ?? ''} file={tab.file} writable={!!can?.configWrite} theme={theme} locale={workbench.locale}
						revision={sinceOf(conn, tab.schema)} />
				)}
				{r && tab.kind === 'viewFile' && adminApi && tab.file && (
					<ProjectFileView of="view" admin={adminApi} schema={tab.schema ?? ''} file={tab.file} writable={!!can?.infrastructureWrite} theme={theme} locale={workbench.locale}
						revision={sinceOf(conn, tab.schema)} />
				)}
				{r && tab.kind === 'schemaFile' && adminApi && (
					<SchemaEditor admin={adminApi} schema={tab.schema ?? ''} writable={!!can?.configWrite} theme={theme} locale={workbench.locale}
						revision={sinceOf(conn, tab.schema)} pending={r.listed.find(s => s.path === tab.schema)?.pending} />
				)}
				{r && tab.kind === 'domain' && <DomainYaml key={sinceOf(conn, tab.schema)} domain={r.loaderOf(tab.schema ?? '')} schema={tab.schema ?? ''} theme={theme} loading={x.loading} readOnly={x.readOnly}
					locale={workbench.locale} api={r.api} onOpenEntity={(schema, entity) => openEntity(conn, schema, entity)} />}
				{r && tab.kind === 'entity' && (
					<EntityView key={sinceOf(conn, tab.schema)} api={r.api} schema={tab.schema ?? ''} entity={tab.entity ?? ''} domain={r.loaderOf(tab.schema ?? '')} theme={theme} locale={workbench.locale}
						onOpenEntity={(schema, entity) => openEntity(conn, schema, entity)} onQuery={queryEntity(conn)} onQueryText={queryOfDiagram(conn)} culture={workbench.culture}
						onEdit={adminApi && can?.domainWrite ? (schema, entity) => openElement(conn, schema, { section: 'entities', name: entity }, true) : undefined} editLabel={a.edit}
						onRemove={adminApi && can?.domainWrite ? (schema, entity) => openElement(conn, schema, { section: 'entities', name: entity }, false, true) : undefined} removeLabel={a.remove}
						admin={adminApi && can?.domainRead ? adminApi : undefined} revision={sinceOf(conn, tab.schema)}
						tracesUrl={connections.find(c => c.id === conn)?.tracesUrl?.(tab.schema ?? '', tab.entity ?? '')} />
				)}
				{r && tab.kind === 'performanceTest' && saved?.kind === 'performanceTest' && (
					<PerformanceView key={saved.id} id={saved.id} name={saved.name} definition={saved.definition} schema={tab.schema ?? ''} part={tab.part ?? 'tree'} onPart={part => showPart(tab, part)}
						api={r.api} items={r.state.items} projects={adminApi && can?.applicationRead ? () => projectContents(adminApi, tab.schema ?? '') : undefined} revision={sinceOf(conn, tab.schema)}
						runner={r.runner} reports={r.reports} theme={theme} locale={workbench.locale} culture={workbench.culture}
						onSave={async definition => { try { await r.controller.update(saved.id, { definition }) } catch (e) { return problemText(e, x) } }} />
				)}
				{r && tab.kind === 'panel' && saved?.kind === 'panel' && (
					<PanelView key={saved.id} api={r.api} schema={tab.schema ?? ''} theme={theme} locale={workbench.locale} culture={workbench.culture}
						loadDomain={r.loaderOf(tab.schema ?? '')} revision={sinceOf(conn, tab.schema)} content={contentOfPanel(saved)}
						onSave={async content => { await r.controller.update(saved.id, { cards: content.cards, variables: content.variables, refresh: content.refresh }) }} />
				)}
				{r && tab.kind === 'diagram' && tab.draft && !(saved && tab.information) && (
					<div tabIndex={-1} className="lw-diagram-tab">
						<DomainDiagram api={r.api} schema={tab.schema ?? ''} theme={theme} locale={workbench.locale} entities={tab.draft.entities} onQueryText={queryOfDiagram(conn)}
							positions={tab.draft.positions} onPositionsChange={positions => setDraft(tab.id, { positions })}
							bends={tab.draft.bends} onBendsChange={bends => setDraft(tab.id, { bends })}
							relationNames={tab.draft.relationNames} onRelationNamesChange={relationNames => setDraft(tab.id, { relationNames })}
							descriptions={tab.draft.descriptions ?? false} onDescriptionsChange={descriptions => setDraft(tab.id, { descriptions })}
							fieldOrder={tab.draft.fieldOrder ?? 'alphabetical'} onFieldOrderChange={fieldOrder => setDraft(tab.id, { fieldOrder })}
							hiddenFields={tab.draft.hiddenFields} onHiddenFieldsChange={hiddenFields => setDraft(tab.id, { hiddenFields })}
							detail={tab.draft.detail ?? (tab.draft.compact ? 'name' : 'all')} onDetailChange={detail => setDraft(tab.id, { detail, compact: detail === 'name' })}
							onAddEntities={entities => setDraft(tab.id, { entities: [...new Set([...(tab.draft?.entities ?? []), ...entities])] })}
							onOpenEntity={(schema, entity) => openEntity(conn, schema, entity)} exportName={saved?.name ?? tab.title}
							onRemoveEntity={entity => removeFromDiagram(tab, entity)} onRemoveEntities={entities => removeFromDiagram(tab, entities)}
							toolbar={<button className="lw-tool" onClick={() => setChoosingEntities(tab)} aria-label={x.editEntities} title={x.editEntities}><Icons.entity size={18} /></button>} />
					</div>
				)}
				{r && tab.kind === 'query' && (
					<QueryPanel key={tab.rev ?? 0} tab={tab} workbench={{ ...workbench, baseUrl: undefined, headers: undefined, api: r.api, schemasRevision: r.revision, loadDomain: r.domainOf, onScopeChoose: chooseScope(r, conn), scopeRevision: scopeTick }} onContent={onContent} history={historyOf(tab.id)} />
				)}
				</BarPlaceContext.Provider></TabActionsContext.Provider>
				</div>
			</div>
		)
	}), [props, connections, tabs, active, next, runtimes, barPlace, scopeTick, modes, restored])

	return (
		<div className={`lw-space lw-${theme}`}>
			{/* over all: the menu of the app, what is created, what is done with the active tab, its search and its export */}
			<div className="lw-header lw-general-bar" role="toolbar" aria-label={x.toolbar}>
				{connectionsHeading?.lead && <span className="lw-bar-lead">{connectionsHeading.lead}</span>}
				{/* the explorer, and what is created: whatever the tab */}
				<span className="lw-save lw-save-tools">
					<button type="button" className="lw-tool" aria-label={collapsed ? x.showExplorer : x.hideExplorer} title={collapsed ? x.showExplorer : x.hideExplorer}
						aria-pressed={!collapsed} onClick={() => setCollapsed(!collapsed)}><Icons.panel size={18} /></button>
					<CreateMenu hostItems={newItems} schema={createSchema} can={createRt?.can} api={createRt?.adminApi} locale={workbench.locale}
						onCreating={what => createIn((conn, schema) => setCreating({ conn, schema, what }))()}
						onElement={focus => createIn((conn, schema) => openElement(conn, schema, focus))()}
						onSource={createIn((conn, schema) => {
							const { can, adminApi } = createRt ?? {}
							// step by step when the gateway reads the database and its file can be written, as in the tree
							if (adminApi?.wizardStructure && can?.configWrite && can.infrastructureWrite) openSourceWizard(conn, schema)
							else openElement(conn, schema, { section: 'sources' })
						})}
						administration={createAdministration?.create && { title: createAdministration.title, items: createAdministration.create(createSchema) }}
						onNewSchema={() => openSchemaWizard(createConn)}
						onFolder={createIn((conn, schema) => setCreatingFolder({ conn, schema }))}
						onQuery={createIn(openers.newQuery)} onScript={scripts ? createIn(openers.newScript) : undefined}
						onDiagram={createIn(openers.newDiagram)} onPanel={createIn(openers.newPanel)}
						onPerformanceTest={createRt?.runner ? createIn(openers.newPerformanceTest) : undefined} />
					{connectionsHeading?.lead && connectionsHeading.actions}
				</span>
				<ActionBar fixed actions={activeTab ? actionsOf(activeTab) : {}} saveAll={{ count: unsaved.length, busy: savingAll, run: saveAll }} locale={workbench.locale} />
				{/* how it is seen, what is imported and exported: always there, before the tools that change with the tab */}
				<span className="lw-tool-group lw-bar-io">
					<ViewButton views={activeTab ? viewsOf(activeTab) : []} locale={workbench.locale} />
					<ImportButton items={activeTab ? importsOf(activeTab) : []} locale={workbench.locale} />
					<ExportButton items={activeTab ? exportsOf(activeTab) : []} locale={workbench.locale} />
				</span>
				<span className={`lw-bar-tools lw-workbench lw-${theme}`} ref={setBarTools} />
				{/* on the right, always in the same place: the search of what the tab shows, which puts its own box here (its text, its
				rows, its diagram); its help */}
				<span className="lw-bar-end">
					<span className="lw-bar-search">
						<Icons.search size={16} />
						<span className={`lw-bar-search-of lw-workbench lw-${theme}`} ref={setBarSearch} />
						<input type="search" className="lw-bar-search-none" disabled aria-label={x.searchNone} placeholder={x.searchNone} />
					</span>
					<HelpButton topics={helpOf(activeTab)} locale={workbench.locale} />
				</span>
			</div>
			{/* hidden, it stays mounted: the connections (their schemas, what may be done) are of the tabs too */}
			<div className="lw-space-side" style={{ width, ...(collapsed ? { display: 'none' } : {}) }} ref={side}>
				{connectionsHeading && !connectionsHeading.lead && (
					<div className="lw-connections-root">
						<button type="button" className="lw-icon-button" aria-expanded={!rootFolded} aria-label={`${rootFolded ? x.showExplorer : x.hideExplorer} ${connectionsHeading.title}`} onClick={() => setRootFolded(!rootFolded)}>
							<span className={`lw-chevron ${rootFolded ? '' : 'lw-open'}`} aria-hidden="true"><Icons.chevron /></span>
						</button>
						<Icons.connections />
						<strong className="lw-connections-title">{connectionsHeading.title}</strong>
						<span className="lw-type">{connections.length}</span>
						<span className="lw-spacer" />
						<span className="lw-connection-actions"><button type="button" className="lw-icon-button" aria-label={format(x.refreshOf, { name: connectionsHeading.title })} title={format(x.refreshOf, { name: connectionsHeading.title })} onClick={() => { for (const r of Object.values(runtimes)) r.refresh() }}><Icons.refresh /></button>{connectionsHeading.actions}</span>
					</div>
				)}
				{/* the sections stay mounted while folded: what each connection knows (its schemas) is kept */}
				<div className={connectionsHeading ? 'lw-connections-list' : undefined} hidden={!!connectionsHeading && !connectionsHeading.lead && rootFolded}>
					{connections.map(spec => (
						<ConnectionSection key={spec.id} spec={spec} heading={heading} refreshMs={refreshMs} theme={theme} locale={workbench.locale} scripts={scripts}
							activeId={activeTab && connOf(activeTab) === spec.id ? activeTab.savedId : undefined}
							expanded={restoredExpanded?.[spec.id]} onExpandedChange={onExpanded}
							open={stableOpeners} onRuntime={onRuntime} onNotice={setNotice} />
					))}
				</div>
			</div>
			<div className="lw-space-resizer" style={collapsed ? { display: 'none' } : undefined} role="separator" aria-orientation="vertical" aria-label={x.resizeExplorer} title={x.resizeExplorer}
				tabIndex={0} aria-valuenow={width} aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH}
				onPointerDown={startResize} onDoubleClick={fitWidth} onKeyDown={resizeKeys} />
			<div className="lw-space-main">
				<div className={`lw-tabs lw-${theme}`}>
					<div className="lw-tabbar" role="tablist" aria-label="tabs">
						{tabs.map(tab => {
							const saved = savedOf(tab)
							const title = tab.kind === 'page' ? pages?.[tab.page ?? '']?.title ?? tab.title : saved?.name ?? tab.title
							// with several connections, which one a tab is of
							const of = heading && connections.length > 1 && tab.kind !== 'page' ? nameOf(connOf(tab)) : undefined
							return (
								<div key={tab.id} className={`lw-tab ${tab.id === active ? 'lw-active' : ''}`}
									onContextMenu={e => { e.preventDefault(); setTabMenu({ id: tab.id, x: e.clientX, y: e.clientY }) }}>
									<button role="tab" aria-selected={tab.id === active} onClick={() => setActive(tab.id)} title={[of, saved?.description || title].filter(Boolean).join(' · ')}>
										{iconOf(tab)} {title}{of && <span className="lw-tab-connection"> · {of}</span>}{dirty(tab) && <span className="lw-dirty" title={x.unsaved}> •</span>}
									</button>
									<button className="lw-tab-close" aria-label={`close ${title}`} title={m.close} onClick={() => close(tab.id)}>×</button>
								</div>
							)
						})}
					</div>
					{tabMenu && (
						<div className="lw-tab-menu" role="menu" style={{ position: 'fixed', left: tabMenu.x, top: tabMenu.y }} onClick={e => e.stopPropagation()}>
							{tabMenu.id !== undefined && tabs.some(t => t.id === tabMenu.id) && (
								<>
									<button role="menuitem" onClick={() => { close(tabMenu.id!); setTabMenu(undefined) }}>{a.closeTab}</button>
									<button role="menuitem" disabled={tabs.length < 2} onClick={() => { closeAllBut(tabMenu.id); setTabMenu(undefined) }}>{a.closeOthers}</button>
								</>
							)}
							<button role="menuitem" onClick={() => { closeAllBut(); setTabMenu(undefined) }}>{a.closeAll}</button>
						</div>
					)}
					{notice && <div className="lw-notice" role="status">{notice}</div>}
					{tabs.length === 0 && <div className={`lw-workbench lw-${theme}`}><p className="lw-muted">{x.nothingOpen}</p></div>}
					{panels}
				</div>
			</div>

			{saving && savingRt && (
				<ItemDialog key={`${saving.tab.id}${saving.as}`} title={saving.tab.kind === 'stageDiagram' ? a.stageDiagram : saving.tab.kind === 'diagram' ? x.saveAs : x.saveQuery} submit={x.save} texts={x} theme={theme}
					initial={{ name: saving.as ? '' : (savedOf(saving.tab)?.name ?? (saving.tab.title.startsWith(m.tabNamed) ? '' : saving.tab.title)), parentId: saving.tab.parentId }}
					folders={folderPaths(savingRt.state.items, saving.tab.kind === 'stageDiagram' || saving.tab.kind === 'diagram' ? saving.tab.schema ?? '' : contents.current.get(saving.tab.id)?.schema ?? '')}
					onClose={namedOne}
					onSubmit={v => naming(async () => {
						if (saving.tab.kind === 'stageDiagram') {
							try {
								const diagram = await savingRt.controller.createDiagram({ schema: saving.tab.schema ?? '', ...v }, { entities: [], stage: saving.tab.stage, stageView: saving.tab.stageView ?? {} })
								setTabs(t => t.map(tab => tab.id === saving.tab.id ? { ...tab, savedId: diagram.id, title: diagram.name, parentId: diagram.parentId } : tab))
							} catch (e) { return problemText(e, x) }
							return
						}
						// a diagram as another one: what it shows now; the tab is of the new one (as a query), the first stays as it was saved
						const draft = saving.tab.draft
						if (saving.tab.kind === 'diagram' && draft) {
							try {
								const diagram = await savingRt.controller.createDiagram({ schema: saving.tab.schema ?? '', ...v },
									{ entities: draft.entities, positions: draft.positions, bends: draft.bends, compact: draft.compact, detail: draft.detail, relationNames: draft.relationNames, descriptions: draft.descriptions, fieldOrder: draft.fieldOrder, hiddenFields: draft.hiddenFields })
								setTabs(t => t.map(tab => tab.id === saving.tab.id ? { ...tab, savedId: diagram.id, title: diagram.name, parentId: diagram.parentId } : tab))
							} catch (e) { return problemText(e, x) }
							return
						}
						const content = contents.current.get(saving.tab.id)
						if (!content || content.schema === undefined) return
						try {
							const query = await savingRt.controller.createQuery({ schema: content.schema, ...v },
								{ mode: content.mode, query: content.query, script: content.script, data: content.data, options: content.options, ...(saving.tab.wizard ? { wizard: saving.tab.wizard } : {}) })
							setTabs(t => t.map(tab => tab.id === saving.tab.id ? { ...tab, savedId: query.id, schema: query.schema, parentId: query.parentId } : tab))
						} catch (e) { return problemText(e, x) }
					})} />
			)}
			{renamingItem && (() => {
				const item = savedOf(renamingItem)
				const r = rt(connOf(renamingItem))
				return item && r && (
					<ItemDialog title={x.edit} submit={x.save} texts={x} theme={theme} initial={{ name: item.name, description: item.description, parentId: item.parentId }}
						folders={folderPaths(r.state.items, item.schema)} onClose={() => setRenamingItem(undefined)}
						onSubmit={async v => {
							try {
								if (v.parentId !== item.parentId) await r.controller.move(item.id, v.parentId)
								await r.controller.update(item.id, { name: v.name, description: v.description ?? '' })
							} catch (e) { return problemText(e, x) }
						}} />
				)
			})()}
			{removingItem && (() => {
				const item = savedOf(removingItem)
				const r = rt(connOf(removingItem))
				return item && r && (
					<ConfirmDialog title={x.deleteTitle} message={format(x.confirmDelete, { name: item.name })} confirm={x.remove} cancel={x.cancel} theme={theme}
						onConfirm={() => { r.controller.remove(item.id).then(() => close(removingItem.id), e => setNotice(problemText(e, x))) }} onClose={() => setRemovingItem(undefined)} />
				)
			})()}
			{creating && creatingOnRt?.adminApi && (
				<CreateDialog creating={creating.what} schema={creating.schema} api={creatingOnRt.adminApi} locale={workbench.locale} theme={theme}
					at={{ project: activeTab?.appElement?.project, folders: activeTab?.appElement?.folders, view: activeFocus?.section === 'views' ? activeFocus.name : activeFocus?.view }}
					onAppElement={element => openAppElement(creating.conn, creating.schema, element)}
					onElement={focus => openElement(creating.conn, creating.schema, focus)}
					onCreated={text => { setNotice(text); creatingOnRt.pokeSoon(); creatingOnRt.refresh(creating.schema) }}
					onClose={() => setCreating(undefined)} />
			)}
			{creatingFolder && creatingFolderRt && (
				<ItemDialog title={`${x.newFolder} · /${creatingFolder.schema}`} submit={x.create} texts={x} theme={theme} folders={folderPaths(creatingFolderRt.state.items, creatingFolder.schema)}
					onClose={() => setCreatingFolder(undefined)}
					onSubmit={async v => { try { await creatingFolderRt.controller.createFolder({ schema: creatingFolder.schema, ...v }) } catch (e) { return problemText(e, x) } }} />
			)}
			{creatingQuery && creatingQueryRt && (
				<ItemDialog title={`${creatingQuery.mode === 'script' ? x.newScript : x.newQuery} · /${creatingQuery.schema}`} submit={x.create} texts={x} theme={theme}
					initial={{ parentId: creatingQuery.parentId }} folders={folderPaths(creatingQueryRt.state.items, creatingQuery.schema)}
					onClose={() => setCreatingQuery(undefined)}
					onSubmit={async v => {
						try {
							const query = await creatingQueryRt.controller.createQuery({ schema: creatingQuery.schema, ...v }, { mode: creatingQuery.mode, query: '', script: '', data: '{}', options: '{}' })
							openSaved(creatingQuery.conn, query, true)
						} catch (e) { return problemText(e, x) }
					}} />
			)}
			{creatingTest && creatingTestRt && (
				<ItemDialog title={`${performanceMessagesOf(workbench.locale).newTest} · /${creatingTest.schema}`} submit={x.create} texts={x} theme={theme}
					initial={{ parentId: creatingTest.parentId }} folders={folderPaths(creatingTestRt.state.items, creatingTest.schema)}
					onClose={() => setCreatingTest(undefined)}
					onSubmit={async v => {
						try {
							openSaved(creatingTest.conn, await creatingTestRt.controller.createPerformanceTest({ schema: creatingTest.schema, ...v }, EMPTY_TEST), true)
						} catch (e) { return problemText(e, x) }
					}} />
			)}
			{creatingDiagram && creatingRt && (
				<DiagramDialog title={x.newDiagram} submit={x.create} texts={texts} theme={theme} domain={pickerDomain(creatingDiagram.conn, creatingDiagram.schema)}
					initial={{ parentId: creatingDiagram.parentId }} folders={folderPaths(creatingRt.state.items, creatingDiagram.schema)}
					onClose={() => setCreatingDiagram(undefined)}
					onSubmit={async v => {
						try {
							const diagram = await creatingRt.controller.createDiagram({ schema: creatingDiagram.schema, name: v.name, description: v.description, parentId: v.parentId }, { entities: v.entities, compact: false, relationNames: false })
							openSaved(creatingDiagram.conn, diagram, true)
						} catch (e) { return problemText(e, x) }
					}} />
			)}
			{removing !== undefined && removingRt?.adminApi && (
				<RemoveSchemaDialog theme={theme} title={a.removeSchema} schema={removing.schema} message={format(a.removeConfirm, { name: removing.schema || '/' })} confirm={a.remove} cancel={a.cancel}
					onClose={() => setRemoving(undefined)}
					onConfirm={async () => {
						await removingRt.adminApi!.removeWorkspace(removing.schema)
						setTabs(t => t.filter(tab => connOf(tab) !== removing.conn || tab.schema !== removing.schema || tab.kind === 'query'))
						setNotice(format(a.removed, { name: removing.schema || '/' }))
						removingRt.pokeSoon()
					}} />
			)}
			{choosingEntities?.draft && (
				<DiagramDialog title={x.editEntities} submit={x.save} texts={texts} theme={theme} domain={pickerDomain(connOf(choosingEntities), choosingEntities.schema ?? '')}
					initial={{ entities: choosingEntities.draft.entities }}
					onClose={() => setChoosingEntities(undefined)}
					onSubmit={async v => {
						const kept = Object.fromEntries(Object.entries(choosingEntities.draft?.positions ?? {}).filter(([name]) => v.entities.includes(name)))
						setDraft(choosingEntities.id, { entities: v.entities, positions: Object.keys(kept).length ? kept : undefined, hiddenFields: hiddenFieldsIn(choosingEntities.draft?.hiddenFields, v.entities) })
					}} />
			)}
		</div>
	)
}

/** A query tab: its workbench reports its content with a callback that keeps its identity */
const QueryPanel: React.FC<{ tab: Tab, workbench: QueryWorkbenchProps, history: React.MutableRefObject<EditorHistory | undefined>, onContent: (id: number, content: SavedQueryContent & { schema?: string }) => void }> =
	({ tab, workbench, history, onContent }) => {
		const report = useCallback((content: SavedQueryContent & { schema?: string }) => onContent(tab.id, content), [tab.id, onContent])
		return <QueryWorkbench {...workbench} initialSchema={tab.schema} initial={tab.initial} decided={tab.schema !== undefined} onContentChange={report} hideTextTools editorHistory={history} showWho={false} />
	}
