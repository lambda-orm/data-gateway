import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AdminApiPort, FileSinkPort, FunctionTestReport, HistoryPort, QueryApiPort } from '../application/ports'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { AppElementKind, isFunctionKind, isTestedKind } from '../domain/appProjects'
import { DomainInfo } from '../domain/diagram'
import { callNameOf, FUNCTION_DIALECTS, parameterPathsOf, parseSignature, propertyProblemOf, signatureCompletions, signatureProblemsOf, templateCompletions } from '../domain/functionSignature'
import { functionsOf, lambdaCompletions, QueryCall } from '../domain/lambdaCompletion'
import { queryTokens } from '../domain/queryTokens'
import { QUERYABLE_DECLARATIONS } from '../infrastructure/monaco/queryableDeclarations.generated'
import { setSchemaTypings } from '../infrastructure/monaco/monacoSetup'
import { ExpressionInput, languageOf } from './ExpressionInput'
import { AppFunctionInfo, appCallsOf, appFunctionsOf, scriptCompletions } from '../domain/scriptCompletion'
import { queryCallsOf } from '../domain/queryCalls'
import { ExpressionLanguage } from '../application/ports'
import { fieldOfProblem } from '../domain/schemaProblems'
import { format } from '../domain/i18n'
import { formatQuery } from '../domain/queryFormat'
import { WizardStart, WizardState, wizardStartOf } from '../domain/queryWizard'
import { fromYaml, toYaml } from '../domain/results'
import { informationMessagesOf } from '../domain/informationI18n'
import { dashboardMessagesOf } from '../domain/dashboardI18n'
import { panelContentOf } from '../domain/panels'
import { CodeEditor, EditorHistory } from './CodeEditor'
import { DashboardCanvas } from './DashboardCanvas'
import { Information, InformationTab } from './Information'
import { QueryElementTest } from './QueryElementTest'
import { QueryWizard } from './QueryWizard'
import { useFillHeight } from './useFillHeight'
import { TabActions } from '../domain/tabActions'
import { ActionBar } from './ActionBar'
import { saveText, useBarExports } from './Exports'
import { useTabActions } from './TabActionsContext'
import { ConfirmDialog, Modal } from './dialogs'
import { useRecentTab } from './useRecentTab'

type Json = Record<string, any>

const LAMBDA_FUNCTIONS = functionsOf(QUERYABLE_DECLARATIONS)

export interface AppElementViewProps {
	admin: AdminApiPort
	schema: string
	project: string
	/** the folders it is in, from the project down */
	folders: string[]
	name: string
	kind: AppElementKind
	/** a new one: not in the project yet, created by its Save */
	isNew?: boolean
	/** of a new one, as its dialog asked it */
	description?: string
	/** with application.write: Edit and Save */
	writable?: boolean
	theme?: 'light' | 'dark'
	locale?: string
	/** read again when the schema changed */
	revision?: string
	/** the domain: the types of a signature (its entities, its enums) and the properties of a parameter that is an entity */
	domain?: () => Promise<DomainInfo>
	/** the domain as TypeScript declarations (GET /{schema}/typings): the hovers and the errors of the body of a query */
	typings?: () => Promise<string>
	/** the API of the gateway: a query has its tab Test (run, plan…) and its wizard */
	api?: QueryApiPort
	/** of the results of its tab Test, as in a query of the workbench */
	culture?: string
	maxViewRows?: number
	files?: FileSinkPort | false
	history?: HistoryPort | false
	/** of a schema that didn't start: what λORM found wrong in this element, shown where it is */
	problems?: string[]
	/** saved: a new one is in the project from now on */
	onSaved?: () => void
	/** renamed: the tab is the one of its new name */
	onRenamed?: (name: string) => void
	/** removed from its project: the tab closes */
	onRemoved?: () => void
	onDirty?: (dirty: boolean) => void
}

/** down to the bottom of the window: what it holds has its own scrolls */
const FillHeight: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const box = useRef<HTMLDivElement>(null)
	const height = useFillHeight(box)
	return <div ref={box} style={{ height: height ?? '75vh' }}>{children}</div>
}

/** what a new element of each kind starts with, besides its name and description */
const startOf = (kind: AppElementKind): Json => {
	switch (kind) {
	case 'query': return { body: '' }
	case 'script': return { signature: '', body: '', tests: [{ name: 'first', data: {}, expected: '' }] }
	case 'dashboard': return { cards: [] }
	case 'listener': return { on: ['insert'] }
	case 'task': return { on: 'start', expression: '' }
	case 'dialectFunction': return { signature: '', dialects: { base: '' }, tests: [{ name: 'first', execute: '', expected: '' }] }
	case 'expressionFunction':
	case 'transformationFunction': return { signature: '', body: '', tests: [{ name: 'first', execute: '', expected: '' }] }
	default: return {}
	}
}

/** the element of a project at its folders and name: in its content (the file of the project, or the lambdaORM.yaml) */
const elementIn = (content: unknown, folders: string[], name: string): Json | undefined => {
	let list: any[] = Array.isArray(content) ? content : []
	for (const folder of folders) {
		const found = list.find(e => e?.type === 'folder' && e?.name === folder)
		list = Array.isArray(found?.content) ? found.content : []
	}
	return list.find(e => e?.name === name)
}

/** the names of the tests that some engine ran, in their order */
const testNamesOf = (reports: FunctionTestReport[]): string[] => [...new Set(reports.flatMap(r => r.tests.map(x => x.name)))]

/** a value as it is typed: JSON when it is one (a number, true, a list…), else the text */
const valueOf = (text: string): unknown => { try { return JSON.parse(text) } catch { return text } }
const textOf = (value: unknown): string => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)

/**
 * An element of a project of the application (λORM ≥ 6) as a form, in a tab of its own: a query (its signature and its
 * body), a script (its signature, its body, its tests with their data), a listener (when, its condition, before, after,
 * error), a task (start or end, its script), a dashboard (its cards, its filters) or a function (its signature, its body or the template of each dialect, its
 * tests). A new one is created by its Save; an existing one is
 * read only until Edit, and saved with the version read.
 */
export const AppElementView: React.FC<AppElementViewProps> = ({ admin, schema, project, folders, name, kind, isNew = false, description, writable = false, theme = 'light', locale, revision, domain: loadDomain, typings: loadTypings, api, culture, maxViewRows, files, history, problems = [], onSaved, onRenamed, onRemoved, onDirty }) => {
	const m = applicationMessagesOf(locale)
	const [created, setCreated] = useState(!isNew)
	const [original, setOriginal] = useState<Json>()
	const [draft, setDraft] = useState<Json>()
	const [editing, setEditing] = useState(isNew)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const dirty = editing && JSON.stringify(draft) !== JSON.stringify(original)
	// a function in two tabs: its definition (signature, body or dialects) and its tests
	// (what it is, first; a new one, whose name and description were asked, starts in its definition)
	const [part, setPart, showPart] = useRecentTab<'information' | 'definition' | 'tests'>(['information', 'definition', ...(isTestedKind(kind) ? ['tests' as const] : [])], 'information', isNew || kind === 'dashboard' ? 'definition' : undefined)
	// a query: its definition, or its tab Test (there since it is opened first); its wizard takes the place of both
	const [queryPart, setQueryPart, showQueryPart] = useRecentTab<'information' | 'definition' | 'test'>(['information', 'definition', ...(api ? ['test' as const] : [])], 'information', isNew ? 'definition' : undefined)
	const [tested, setTested] = useState(queryPart === 'test')
	const bodyHistory = useRef<EditorHistory>()
	const [wizard, setWizard] = useState<WizardState>()
	const [wizardOpen, setWizardOpen] = useState<WizardStart>()
	useEffect(() => { onDirty?.(dirty) }, [dirty])
	// the last run of its tests (the gateway runs them as saved)
	const [reports, setReports] = useState<FunctionTestReport[]>()
	const [testing, setTesting] = useState(false)
	const [testError, setTestError] = useState<string>()
	const runTests = async () => {
		if (!admin.functionTests) return
		setTesting(true)
		setTestError(undefined)
		try {
			// by the name it is called (λORM ≥ 7): [namespace.]name, as its signature says it
			setReports(await admin.functionTests(schema, { functions: [callNameOf(original?.signature, name)] }))
		} catch (e: any) {
			setReports(undefined)
			setTestError(e?.message ?? String(e))
		} finally {
			setTesting(false)
		}
	}
	// the domain, for the signature of a function or of a query: read once
	const [domain, setDomain] = useState<DomainInfo>()
	useEffect(() => { if (isTestedKind(kind) || kind === 'query') loadDomain?.().then(setDomain, () => undefined) }, [loadDomain, kind])
	// the body of a query is TypeScript: the model of the schema (Customers, its properties, its relations) as declarations
	useEffect(() => {
		if (kind !== 'query' || !loadTypings) return
		let live = true
		loadTypings().then(t => { if (live) setSchemaTypings(t).catch(() => undefined) }, () => undefined)
		return () => { live = false }
	}, [kind, schema, revision])

	useEffect(() => {
		if (!created) {
			const start = { name, type: kind, ...(description ? { description } : {}), ...startOf(kind) }
			setDraft(d => d ?? start)
			return
		}
		if (editing) return
		let live = true
		;(async () => {
			const doc: any = fromYaml((await admin.readSchema(schema)).text)
			const ref = (Array.isArray(doc?.application?.projects) ? doc.application.projects : []).find((p: any) => p?.name === project)
			const content = ref?.file && admin.projectFile
				? (fromYaml((await admin.projectFile(schema, String(ref.file).replace(/^\.\//, ''))).text) as any)?.content
				: ref?.content
			const found = elementIn(content, folders, name)
			if (!live) return
			if (!found) { setError(format(m.notFound, { name, project })); return }
			setOriginal(found)
			setDraft(found)
			setError(undefined)
		})().catch(e => { if (live) setError(e?.message ?? String(e)) })
		return () => { live = false }
	}, [admin, schema, project, folders.join('/'), name, created, revision])

	// Rename (its new name in a dialog) and Delete (asked first): both put back by the gateway when the schema doesn't start
	const [asking, setAsking] = useState<'rename' | 'delete'>()
	const [newName, setNewName] = useState(name)
	const where = { project, ...(folders.length ? { folders } : {}), name }
	const rename = async (e: React.FormEvent) => {
		e.preventDefault()
		const to = newName.trim()
		if (!to || to === name) { setAsking(undefined); return }
		setBusy(true)
		setError(undefined)
		try {
			const renamed = await admin.renameProjectElement!(schema, { ...where, to, expected: original })
			setReports(renamed?.tests)
			setAsking(undefined)
			setNotice(format(m.renamedTo, { name: to }))
			onRenamed?.(to)
		} catch (err: any) {
			setAsking(undefined)
			setError(err?.message ?? String(err))
			if (Array.isArray(err?.details?.tests)) { setReports(err.details.tests); showPart('tests') }
		} finally {
			setBusy(false)
		}
	}
	const remove = async () => {
		setBusy(true)
		setError(undefined)
		try {
			await admin.removeProjectElement!(schema, { ...where, expected: original })
			onRemoved?.()
		} catch (err: any) {
			setError(err?.message ?? String(err))
		} finally {
			setBusy(false)
		}
	}

	// the help of a body (3xpr): the functions of 3xpr (the gateway's, with what they do) and the ones of the application
	const [language, setLanguage] = useState<ExpressionLanguage>()
	useEffect(() => { languageOf(admin).then(setLanguage, () => undefined) }, [admin])
	// the contents of the projects: the functions a body calls, the queries and scripts a script or a query calls
	const [contents, setContents] = useState<unknown[]>([])
	useEffect(() => {
		let live = true
		;(async () => {
			const doc: any = fromYaml((await admin.readSchema(schema)).text)
			const projects: any[] = Array.isArray(doc?.application?.projects) ? doc.application.projects : []
			const contents = await Promise.all(projects.map(async p => p?.file && admin.projectFile
				? (fromYaml((await admin.projectFile(schema, String(p.file).replace(/^\.\//, '')).catch(() => ({ text: '' }))).text) as any)?.content
				: p?.content))
			if (live) setContents(contents)
		})().catch(() => undefined)
		return () => { live = false }
	}, [admin, schema, revision])
	const appFunctions = useMemo<AppFunctionInfo[]>(() => contents.flatMap(appFunctionsOf), [contents])
	// a script calls the queries and the other scripts by their name; a query starts from another query, never itself
	const appCalls = useMemo<AppFunctionInfo[]>(() => kind === 'script' ? contents.flatMap(appCallsOf).filter(c => c.name !== callNameOf(original?.signature, name)) : [], [contents, kind, original?.signature, name])
	const queryCalls = useMemo<QueryCall[]>(() => kind === 'query' ? queryCallsOf(contents, domain).filter(q => q.name !== callNameOf(original?.signature, name)) : [], [contents, domain, kind, original?.signature, name])
	// a query: λORM's suggestions (the entities of the domain, their properties and relations, the clauses, the functions)
	// and the parameters of its signature
	const queryCompletion = (text: string, line: number, column: number) => {
		const lines = text.split('\n')
		const before = [...lines.slice(0, line - 1), (lines[line - 1] ?? '').slice(0, column - 1)].join('\n')
		const suggested = lambdaCompletions(before, domain, LAMBDA_FUNCTIONS, queryCalls)
		if (/\.\s*[\w$]*$/.test(before)) return suggested
		const params = (parseSignature(textOf(draft?.signature))?.params ?? [])
			.map(p => ({ label: p.name, kind: 'parameter' as const, insertText: p.name, detail: p.type, sortText: `0${p.name}` }))
		return [...params, ...suggested]
	}
	const queryDecorations = useMemo(() => kind === 'query' ? queryTokens(textOf(draft?.body), (domain?.entities ?? []).map(e => e.name)) : undefined, [kind, draft?.body, domain])
	const bodyCompletion = (text: string, line: number, column: number) =>
		scriptCompletions(language, [...appFunctions, ...appCalls], parseSignature(textOf(draft?.signature))?.params ?? [], (domain?.entities ?? []).map(e => e.name), text.split('\n')[line - 1] ?? '', column, domain)

	const set = (patch: Json) => setDraft(d => ({ ...d, ...patch }))
	const save = async (): Promise<boolean> => {
		if (!draft) return false
		setBusy(true)
		setError(undefined)
		try {
			// an expression left empty isn't one: written as '', it would fail in every write
			const element = kind === 'listener' ? Object.fromEntries(Object.entries(draft).filter(([key, value]) => !(value === '' && ['condition', 'before', 'after', 'error'].includes(key)))) : draft
			const request = { project, ...(folders.length ? { folders } : {}), element }
			// a function is saved only if its tests pass: their results, or what failed (in its tab Tests)
			const saved = created ? await admin.updateProjectElement!(schema, { ...request, expected: original }) : await admin.addProjectElement!(schema, request)
			setReports(saved?.tests)
			setTestError(undefined)
			setOriginal(element)
			setDraft(element)
			setCreated(true)
			setEditing(false)
			setNotice(m.saved)
			onSaved?.()
			return true
		} catch (e: any) {
			setError(e?.message ?? String(e))
			if (Array.isArray(e?.details?.tests)) {
				setReports(e.details.tests)
				showPart('tests')
			}
			return false
		} finally {
			setBusy(false)
		}
	}

	const readOnly = !editing
	// a dashboard: read as it is in the file, the same object while it says the same
	const dashboardText = kind === 'dashboard' ? JSON.stringify([draft?.cards, draft?.variables, draft?.refresh]) : ''
	const dashboard = useMemo(() => panelContentOf(draft), [dashboardText])
	// what the bar does to the text of a query is seen in its definition
	const onBody = (change: (history: EditorHistory | undefined) => void) => { showQueryPart('definition'); change(bodyHistory.current) }
	const setBody = (text: string) => onBody(history => history ? history.replace(text) : set({ body: text }))
	const cancel = () => { setDraft(original); setEditing(false); setError(undefined); setWizardOpen(undefined) }
	const startEditing = () => { setNotice(undefined); setEditing(true) }
	const canWrite = writable && (created ? !!admin.updateProjectElement : !!admin.addProjectElement)
	const input = (key: string, label: string, placeholder?: string) => (
		<label>{label}<input aria-label={label} readOnly={readOnly} value={textOf(draft?.[key])} placeholder={placeholder} onChange={e => set({ [key]: e.target.value || undefined })} /></label>
	)
	// a body of 3xpr: suggestions, the tooltip of a name and the parameters of a call (the help of the editor)
	const code = (key: string, label: string, language: 'typescript' | '3xpr', height: number | 'fill' = 160, titled = true) => (
		<div className="lw-form-code">{titled && <span className="lw-type">{label}</span>}
			<CodeEditor searchable={(key === 'body' || key === 'expression') && (kind !== 'query' || (queryPart === 'definition' && !wizardOpen))} locale={locale} key={`${key}:${editing}`} value={textOf(draft?.[key])} onChange={v => set({ [key]: v })} language={language} readOnly={readOnly} height={height} theme={theme} ariaLabel={label}
				{...(kind === 'query' && language === 'typescript' ? { lambda: true, completion: queryCompletion, triggerCharacters: ['.'], decorations: queryDecorations, history: bodyHistory } : {})}
				{...(language === '3xpr' ? { completion: bodyCompletion, triggerCharacters: ['.', '('], expressionVariables: parseSignature(textOf(draft?.signature))?.params.map(p => p.name) ?? [] } : {})} />
		</div>
	)
	// true unless it says false
	const check = (key: string, label: string) => (
		<label className="lw-check"><input type="checkbox" aria-label={label} disabled={readOnly} checked={draft?.[key] !== false} onChange={e => set({ [key]: e.target.checked ? undefined : false })} /> {label}</label>
	)
	// a signature (of a function or of a query): name(param:type, …):type in Monaco, the types completed from λORM's, the
	// entities, the abstract entities and the enums of the domain
	const parsedSignature = parseSignature(textOf(draft?.signature))
	const signatureProblems = parsedSignature
		? signatureProblemsOf(parsedSignature, kind === 'query', domain).map(p =>
			p.kind === 'queryResultNotEntity' ? format(m.queryResultNotEntity, { type: p.type })
				: p.kind === 'namespaceTaken' ? format(m.namespaceTaken, { namespace: p.namespace, name: `${p.namespace}.${parsedSignature.name}` })
					: format(m.unknownTypes, { types: p.types.join(', ') }))
		: []
	const signatureEditor = (label: string) => (
		<>
			<CodeEditor key={`signature:${editing}`} value={textOf(draft?.signature)} onChange={v => set({ signature: kind === 'query' ? v || undefined : v })} language="plaintext" compact height={36} theme={theme}
				readOnly={readOnly} ariaLabel={label} triggerCharacters={[':', '(', ',']}
				completion={(text, line, column) => signatureCompletions(text.split('\n')[line - 1] ?? '', column, domain, name, kind === 'query')} />
			{textOf(draft?.signature).trim() && !parseSignature(textOf(draft?.signature)) && <small className="lw-error" role="status">{kind === 'query' ? m.querySignatureInvalid : m.signatureInvalid}</small>}
			{signatureProblems.map(p => <small key={p} className="lw-error" role="status">{p}</small>)}
		</>
	)
	const tests: Json[] = Array.isArray(draft?.tests) ? draft!.tests : []
	const setTest = (i: number, patch: Json) => set({ tests: tests.map((t, j) => j === i ? { ...t, ...patch } : t) })
	const dialects: Record<string, string> = draft?.dialects && typeof draft.dialects === 'object' ? draft.dialects : {}
	// the problems of a part of the form: under it, and the part marked
	const problemsAt = (field: string, dialect?: string) => problems.filter(p => {
		const at = fieldOfProblem(p)
		return at?.field === field && (field !== 'dialect' || (at as { dialect: string }).dialect === dialect)
	})
	const marks = (found: string[]) => found.map(p => <small key={p} className="lw-error" role="alert">{p}</small>)
	const invalid = (found: string[]) => found.length ? ' lw-invalid' : ''

	// (with its wizard open, what it writes isn't in the query yet)
	const canSave = (!created || dirty) && !wizardOpen
	const t = informationMessagesOf(locale)
	const information = (
		<Information name={name} description={textOf(draft?.description)} onDescription={readOnly ? undefined : value => set({ description: value || undefined })} locale={locale} facts={[
			[t.kind, kind], [t.project, project], [t.folder, folders.join(' / ')], [t.signature, draft?.signature ? <code>{textOf(draft.signature)}</code> : undefined],
			[t.on, kind === 'listener' || kind === 'task' ? (Array.isArray(draft?.on) ? draft!.on.join(', ') : textOf(draft?.on ?? (kind === 'task' ? 'start' : undefined))) : undefined],
			[t.cards, kind === 'dashboard' ? dashboard.cards.map(c => c.title || c.id).join(', ') || 0 : undefined],
			[t.dialects, draft?.dialects && typeof draft.dialects === 'object' ? Object.keys(draft.dialects).join(', ') : undefined], [t.tests, isTestedKind(kind) ? (Array.isArray(draft?.tests) ? draft!.tests.length : 0) : undefined]
		]} />
	)
	const waits = busy || !draft
	// what is done with its text, only while it is edited (and not in its wizard)
	const onText = editing && !wizardOpen
	const body = textOf(draft?.body)
	const actions: TabActions = {
		...(dirty ? { pending: async () => canSave && !waits ? save() : false } : {}),
		...(canWrite && !editing ? { edit: { run: startEditing, disabled: waits } } : {}),
		...(canWrite && editing ? { save: { run: save, disabled: waits || !canSave, label: created ? m.save : m.create } } : {}),
		...(canWrite && editing && created ? { cancel: { run: cancel, disabled: waits } } : {}),
		...(writable && created && !editing && admin.renameProjectElement ? { rename: { run: () => { setNewName(name); setAsking('rename') }, disabled: waits } } : {}),
		...(writable && created && !editing && admin.removeProjectElement ? { remove: { run: () => setAsking('delete'), disabled: waits } } : {}),
		...(kind === 'query'
			? {
				undo: { run: () => onBody(h => h?.undo()), disabled: !onText },
				redo: { run: () => onBody(h => h?.redo()), disabled: !onText },
				copy: { run: () => { navigator.clipboard?.writeText(body).catch(() => undefined) }, disabled: !body.trim() },
				format: { run: () => setBody(formatQuery(body)), disabled: !onText || !body.trim() },
				wizard: { run: () => { if (domain) setWizardOpen(wizardStartOf(body, domain, wizard)) }, disabled: !onText || !api || !domain }
			}
			: {})
	}
	const barred = useTabActions(actions)
	useBarExports(draft ? [{ of: 'definition', label: 'YAML', run: () => saveText(toYaml(draft), `${project}.${name}`, 'yaml') }] : [])

	return (
		<section className="lw-app-element lw-workbench" aria-label={`${project}.${name}`}
			onKeyDownCapture={kind === 'query' && !barred
				? e => {
					if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return
					e.preventDefault()
					if (canWrite && editing && canSave && !busy) save()
				}
				: undefined}>
			<div className="lw-header">
				{!barred && kind === 'query' && <><ActionBar actions={actions} locale={locale} /><span className="lw-spacer" /></>}
				<h2 className="lw-title">{project}.{name}</h2>
				<span className="lw-badge">{kind}</span>
				{folders.length > 0 && <span className="lw-type">{format(m.inFolder, { where: [project, ...folders].join(' / ') })}</span>}
				{!barred && kind !== 'query' && (
					<>
						<span className="lw-spacer" />
						{actions.edit && <button type="button" className="lw-primary" onClick={actions.edit.run} disabled={actions.edit.disabled}>{m.edit}</button>}
						{actions.rename && <button type="button" onClick={actions.rename.run} disabled={actions.rename.disabled}>{m.renameElement}</button>}
						{actions.remove && <button type="button" className="lw-danger" onClick={actions.remove.run} disabled={actions.remove.disabled}>{m.deleteElement}</button>}
						{actions.cancel && <button type="button" onClick={actions.cancel.run} disabled={actions.cancel.disabled}>{m.cancel}</button>}
						{actions.save && <button type="button" className="lw-primary" onClick={actions.save.run} disabled={actions.save.disabled}>{actions.save.label}</button>}
					</>
				)}
			</div>
			{asking === 'rename' && (
				<Modal title={format(m.renameTitle, { name })} onClose={() => setAsking(undefined)} theme={theme}>
					<form onSubmit={rename}>
						<label>{m.newName}<input aria-label={m.newName} autoFocus value={newName} pattern="[A-Za-z_][A-Za-z0-9_]*" onChange={e => setNewName(e.target.value)} /></label>
						<div className="lw-form-actions">
							<button type="button" onClick={() => setAsking(undefined)}>{m.cancel}</button>
							<button type="submit" className="lw-primary" disabled={busy || !newName.trim() || newName.trim() === name}>{m.renameElement}</button>
						</div>
					</form>
				</Modal>
			)}
			{asking === 'delete' && (
				<ConfirmDialog title={format(m.deleteTitle, { name })} message={format(m.deleteMessage, { name, project })} confirm={m.deleteElement} cancel={m.cancel} theme={theme}
					onConfirm={() => { remove() }} onClose={() => setAsking(undefined)} />
			)}
			{notice && <div className="lw-notice lw-toast" role="status">{notice}</div>}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{problems.length > 0 && (
				<div className="lw-notice lw-problems" role="alert" aria-label={m.problems}>
					<strong>{m.problems}</strong>
					<ul>{problems.map(p => <li key={p}>{p}</li>)}</ul>
				</div>
			)}
			{draft && kind === 'query' && (
				<>
					{wizardOpen && api && domain && (
						<FillHeight>
							<QueryWizard inline api={api} schema={schema} domain={domain} {...wizardOpen} theme={theme} locale={locale}
								onClose={() => setWizardOpen(undefined)}
								onAccept={(state, query) => { setWizard(state); setWizardOpen(undefined); setBody(query) }} />
						</FillHeight>
					)}
					<div className="lw-query-element" hidden={!!wizardOpen}>
						<div className="lw-toolbar lw-function-tabs" role="tablist" aria-label={`${project}.${name}`}>
							<InformationTab selected={queryPart === 'information'} onSelect={() => setQueryPart('information')} locale={locale} />
							{([['definition', m.definition], ...(api ? [['test', m.testQuery]] : [])] as ['definition' | 'test', string][]).map(([key, label]) => (
								<button key={key} type="button" role="tab" aria-selected={queryPart === key} className={queryPart === key ? 'lw-active' : ''}
									onClick={() => { setQueryPart(key); if (key === 'test') setTested(true) }}>{label}</button>
							))}
						</div>
						{queryPart === 'information' && information}
						<div className="lw-form lw-query-element" hidden={queryPart !== 'definition'}>
							<div className="lw-form-code lw-query-signature"><span className="lw-type">{m.signatureOptional}</span>{signatureEditor(m.signatureOptional)}</div>
							{code('body', m.body, 'typescript', 'fill')}
						</div>
						{api && tested && (
							<QueryElementTest api={api} schema={schema} path={[project, ...folders, name].join('/')} hidden={queryPart !== 'test' || !!wizardOpen}
								query={textOf(draft.body)} signature={textOf(draft.signature)} savedName={created && !dirty ? callNameOf(textOf(original?.signature), name) : undefined}
								revision={revision} theme={theme} locale={locale} culture={culture} maxViewRows={maxViewRows} files={files} history={history}
								onQueryChange={editing ? body => set({ body }) : undefined} />
						)}
					</div>
				</>
			)}
			{draft && kind !== 'query' && (
				<div className="lw-form">
					<div className="lw-toolbar lw-function-tabs" role="tablist" aria-label={`${project}.${name}`}>
						<InformationTab selected={part === 'information'} onSelect={() => setPart('information')} locale={locale} />
						{([['definition', kind === 'dashboard' ? dashboardMessagesOf(locale).dashboard : m.definition], ...(isTestedKind(kind) ? [['tests', `${m.tests} (${tests.length})`]] : [])] as ['definition' | 'tests', string][]).map(([key, label]) => (
							<button key={key} type="button" role="tab" aria-selected={part === key} className={`${part === key ? 'lw-active' : ''}${(key === 'tests' ? problemsAt('tests') : problems.filter(p => fieldOfProblem(p)?.field !== 'tests')).length ? ' lw-invalid' : ''}`}
								onClick={() => setPart(key)}>{label}</button>
						))}
					</div>
					{part === 'information' && information}
					{kind === 'dashboard' && part === 'definition' && (api
						? (
							<DashboardCanvas api={api} schema={schema} content={dashboard} loadDomain={loadDomain} revision={revision} theme={theme} locale={locale} culture={culture}
								onChange={editing ? content => set({ cards: content.cards, variables: content.variables, refresh: content.refresh }) : undefined} />
							)
						: <CodeEditor value={toYaml(draft)} onChange={() => undefined} language="yaml" readOnly height="fill" theme={theme} ariaLabel={m.definition} locale={locale} />)}
					{part === 'definition' && kind === 'listener' && (
						<>
							<label>{m.onListener}<input aria-label={m.on} readOnly={readOnly} value={Array.isArray(draft.on) ? draft.on.join(', ') : textOf(draft.on)}
								onChange={e => set({ on: e.target.value.split(',').map(x => x.trim()).filter(Boolean) })} /></label>
							{input('condition', m.condition, 'entity == "Customers"')}
							{code('before', m.before, '3xpr', 100)}
							{code('after', m.after, '3xpr', 100)}
							{code('error', m.error, '3xpr', 100)}
							{check('transactional', m.transactional)}
						</>
					)}
					{part === 'definition' && kind === 'task' && (
						<>
							<label>{m.on}<select aria-label={m.on} disabled={readOnly} value={draft.on ?? 'start'} onChange={e => set({ on: e.target.value })}><option value="start">start</option><option value="end">end</option></select></label>
							{input('condition', m.condition)}
							{code('expression', m.expression, '3xpr', 'fill')}
						</>
					)}
					{isTestedKind(kind) && (() => {
						const signature = parseSignature(textOf(draft.signature))
						const paths = parameterPathsOf(signature, domain)
						return (
							<>
								{part === 'definition' && <>
								<fieldset className={`lw-form-group lw-function-signature${invalid(problemsAt('signature'))}`}><legend>{m.signature}</legend>
									<div className="lw-function-signature-row">
										<div className="lw-function-signature-editor">{signatureEditor(m.signature)}</div>
										{isFunctionKind(kind) && check('deterministic', m.deterministic)}
									</div>
									{marks(problemsAt('signature'))}
								</fieldset>
								{kind === 'dialectFunction'
									? (
										<>
											<fieldset className={`lw-form-group lw-function-base${invalid(problemsAt('dialect', 'base'))}`}><legend>{m.base}</legend>
												<small className="lw-type">{m.baseHint}</small>
												<ExpressionInput key={`base:${editing}`} admin={admin} value={dialects.base ?? ''} onChange={v => set({ dialects: { ...dialects, base: v } })} readOnly={readOnly}
													variables={paths} entities={(domain?.entities ?? []).map(e => e.name)} height={60} ariaLabel={m.base}
													explain={unknown => { const found = propertyProblemOf(unknown, signature, domain); return found && format(m.notAProperty, { ...found, names: found.names.join(', ') }) }} theme={theme} locale={locale} />
												{marks(problemsAt('dialect', 'base'))}
											</fieldset>
											<fieldset className={`lw-form-group lw-function-dialects${invalid(problemsAt('dialects'))}`}><legend>{m.dialects}</legend>
												<small className="lw-type">{m.templateHint}</small>
												{marks(problemsAt('dialects'))}
												{Object.keys(dialects).filter(d => d !== 'base').map(d => (
													<div key={d} className={`lw-function-dialect${invalid(problemsAt('dialect', d))}`}>
														<div className="lw-toolbar"><strong>{d}</strong><span className="lw-spacer" />
															{editing && <button type="button" className="lw-icon" aria-label={`${m.removeDialect} ${d}`} title={m.removeDialect}
																onClick={() => set({ dialects: Object.fromEntries(Object.entries(dialects).filter(([k]) => k !== d)) })}>×</button>}
														</div>
														<CodeEditor key={`${d}:${editing}`} value={dialects[d] ?? ''} onChange={v => set({ dialects: { ...dialects, [d]: v } })} language={d === 'MongoDB' ? 'json' : 'sql'}
															compact height={60} theme={theme} readOnly={readOnly} ariaLabel={`${m.template} ${d}`} triggerCharacters={['{', '.']}
															completion={(text, line, column) => templateCompletions(text.split('\n')[line - 1] ?? '', column, paths)} />
														{marks(problemsAt('dialect', d))}
													</div>
												))}
												{editing && FUNCTION_DIALECTS.some(d => !(d in dialects)) && (
													<select aria-label={m.addDialect} value="" onChange={e => { if (e.target.value) set({ dialects: { ...dialects, [e.target.value]: '' } }) }}>
														<option value="">{m.addDialect}</option>
														{FUNCTION_DIALECTS.filter(d => !(d in dialects)).map(d => <option key={d} value={d}>{d}</option>)}
													</select>
												)}
											</fieldset>
										</>
										)
									: <fieldset className={`lw-form-group${invalid(problemsAt('body'))}`}><legend>{m.body}</legend>{code('body', m.body, '3xpr', 'fill', false)}{marks(problemsAt('body'))}</fieldset>}
								</>}
								{part === 'tests' && <fieldset className={`lw-form-group lw-function-tests${invalid(problemsAt('tests'))}`}><legend>{m.tests}</legend>
									{marks(problemsAt('tests'))}
									<table className="lw-table" aria-label={m.tests}>
										{/* Executes (or Data) the widest, then Expected; Name narrow; Tolerance as wide as its title */}
										<thead><tr><th className="lw-test-name">{m.name}</th><th>{kind === 'script' ? m.testData : m.testExecute}</th><th className="lw-test-expected">{m.testExpected}</th>
											<th className="lw-test-tolerance" style={{ width: `calc(${m.tolerance.length}ch + 24px)` }}>{m.tolerance}</th>{editing && <th />}</tr></thead>
										<tbody>
											{tests.map((t, i) => (
												<tr key={i}>
													<td><input aria-label={`${m.testName} ${i + 1}`} readOnly={readOnly} value={t.name ?? ''} onChange={e => setTest(i, { name: e.target.value })} /></td>
													{kind === 'script'
														// the data of a script: its parameters, as JSON
														? <td><input aria-label={`${m.testData} ${i + 1}`} readOnly={readOnly} value={textOf(t.data)} placeholder={signature ? JSON.stringify(Object.fromEntries(signature.params.map(p => [p.name, null]))) : undefined} onChange={e => setTest(i, { data: e.target.value === '' ? undefined : valueOf(e.target.value) })} /></td>
														: <td><input aria-label={`${m.testExecute} ${i + 1}`} readOnly={readOnly} value={t.execute ?? ''} placeholder={signature ? `${callNameOf(textOf(draft.signature), name)}(${signature.params.map(p => p.name).join(', ')})` : undefined} onChange={e => setTest(i, { execute: e.target.value })} /></td>}
													<td><input aria-label={`${m.testExpected} ${i + 1}`} readOnly={readOnly} value={textOf(t.expected)} onChange={e => setTest(i, { expected: valueOf(e.target.value) })} /></td>
													<td><input aria-label={`${m.tolerance} ${i + 1}`} readOnly={readOnly} type="number" value={t.tolerance ?? ''} onChange={e => setTest(i, { tolerance: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
													{editing && <td><button type="button" className="lw-icon" aria-label={`${m.removeTest} ${i + 1}`} onClick={() => set({ tests: tests.filter((_, j) => j !== i) })}>×</button></td>}
												</tr>
											))}
										</tbody>
									</table>
									<div className="lw-actions lw-function-tests-actions">
										{editing && <button type="button" onClick={() => set({ tests: [...tests, kind === 'script' ? { name: `test${tests.length + 1}`, data: {}, expected: '' } : { name: `test${tests.length + 1}`, execute: '', expected: '' }] })}>{m.addTest}</button>}
										{admin.functionTests && writable && (
											<button type="button" className="lw-primary" onClick={runTests} disabled={testing || !created || dirty || !tests.length}
												title={!created || dirty ? m.saveToTest : undefined}>{testing ? m.runningTests : m.runTests}</button>
										)}
										{(!created || dirty) && admin.functionTests && writable && <small className="lw-type">{m.saveToTest}</small>}
									</div>
									{testError && <small className="lw-error" role="alert">{testError}</small>}
									{reports && (
										<div className="lw-function-test-results" role="status" aria-label={m.result}>
											{/* by test: its name, then a line for each engine (dialect) with its result or its error */}
											{testNamesOf(reports).map(test => (
												<div key={test} className="lw-function-test-case">
													<strong>{m.testName}: {test}</strong>
													<ul className="lw-function-test-engines">
														{reports.map(r => {
															const outcome = r.tests.find(x => x.name === test)
															const passed = outcome ? outcome.passed : r.passed
															return (
																<li key={r.dialect} className={passed ? 'lw-passed' : 'lw-failed'} aria-label={`${test} ${r.dialect}`}>
																	<span className="lw-function-test-mark">{passed ? '✓' : '✗'}</span> <span className="lw-function-test-engine">{r.dialect}:</span>{' '}
																	{outcome?.error ?? (!outcome && r.error)
																		? <span className="lw-error">{outcome?.error ?? r.error}</span>
																		: <code>{JSON.stringify(outcome?.result)}</code>}
																</li>
															)
														})}
													</ul>
												</div>
											))}
											{/* an engine that failed before its tests (the function did not build there) */}
											{!testNamesOf(reports).length && reports.filter(r => r.error).map(r => (
												<div key={r.dialect} className="lw-failed"><span className="lw-function-test-mark">✗</span> <span className="lw-function-test-engine">{r.dialect}:</span> <span className="lw-error">{r.error}</span></div>
											))}
											{!reports.length && <small className="lw-type">—</small>}
										</div>
									)}
								</fieldset>}
							</>
						)
					})()}
				</div>
			)}
		</section>
	)
}
