import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { AdminApiPort, CommandPreview, CommandsSummary, Job, MappingInfo, QueryApiPort, SourceStructure, StageRouting } from '../application/ports'
import { adminMessagesOf } from '../domain/adminI18n'
import { format } from '../domain/i18n'
import { namePattern } from '../domain/namePattern'
import { fromYaml } from '../domain/results'
import { sourceWizardMessagesOf } from '../domain/sourceWizardI18n'
import { sourceMessagesOf } from '../domain/sourceI18n'
import { comparisonOf, entitiesByStatus, PullChoice, pullColumnsOf, pullRequestOf, PullStatus, pushByEntity, ruleWith, SourceComparison, sourceDiagramOf, stagesOfSource } from '../domain/sourceView'
import { DomainInfo } from '../domain/diagram'
import { isDisconnected } from '../domain/knownSchemas'
import { mappedEntities } from '../domain/mappingEditing'
import { mappingMessagesOf } from '../domain/mappingI18n'
import { modelEditMessagesOf } from '../domain/modelEditI18n'
import { editedDomain, editedEntities, editedMapping, hasEdits, sourcePlan, withHiddenRows, withoutMappedProperty, ModelEdits, modelPlan, NO_EDITS, withAddedProperty, withEntityBack, withoutEntity, withoutProperty, withPropertyBack } from '../domain/modelEditing'
import { FormPlaceContext } from './FormPlace'
import { useTabActions } from './TabActionsContext'
import { MappingTables } from './MappingTables'
import { AddProperty, ModelChanges, ModelPanel } from './ModelPanel'
import { ActionItem, ActionList } from './ActionList'
import { CommandPreviewBox } from './CommandsPanel'
import { DomainDiagram } from './DomainDiagram'
import { ExpressionView } from './ExpressionView'
import { Icons, Modal } from './dialogs'
import { Steps } from './Steps'
import { recentTab, rememberTab } from './useRecentTab'
import { useBackupActions } from './BackupActions'
import { BackupsPanel } from './BackupsPanel'
import { backupMessagesOf } from '../domain/backupI18n'
import { hasBackup } from '../domain/backups'
import { isApiDialect } from '../domain/sourceWizard'

/** How the view of a source was left (kept with its tab): its tab, the stage of its diagram, physical or logical */
export interface SourceViewState {
	tab?: 'information' | 'connection' | 'list' | 'diagram' | 'actions' | 'backups'
	stage?: string
	logical?: boolean
}

export interface SourceViewProps {
	admin: AdminApiPort
	api: QueryApiPort
	schema: string
	source: string
	theme?: 'light' | 'dark'
	locale?: string
	/** it changes when the schema is reloaded: what was read is read again, a comparison is stale */
	revision?: string | number
	/** its form (the one of SchemaForms): the tabs Information and Connection, its buttons (Help, Rename, Remove, Edit) next to the tabs */
	form: React.ReactNode
	/** asked to edit or to remove it (its form does it): the tab Information comes to the front */
	editRequest?: number
	/** domain.write and infrastructure.write: Edit in its diagram takes entities and properties out, and adds properties */
	canEditModel?: boolean
	/** opens the wizard that takes entities from its database */
	onWizard?: () => void
	view?: SourceViewState
	onViewChange?: (view: SourceViewState) => void
	/** a double click on an entity of its diagram */
	onOpenEntity?: (entity: string) => void
	/** how often a job running is asked for (ms) */
	pollMs?: number
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** What the diagram is doing: an action and its steps (docs/SOURCE.md §7) */
type Action =
	| { kind: 'push', preview: CommandPreview, all: string[], chosen: string[] }
	| { kind: 'drop', preview: CommandPreview }
	| { kind: 'pull', step: 'entities' | 'properties' | 'review', chosen: string[], choice: PullChoice, structure?: SourceStructure, preview?: CommandPreview, addRule: boolean }
	| { kind: 'introspect' | 'incorporate', data?: unknown, name: string, preview?: CommandPreview }

const STATUS_ORDER: PullStatus[] = ['new', 'differs', 'onlyInSchema', 'equal']

/**
 * The view of a source (docs/SOURCE.md §4, §5): its information (its form, and the stages that route entities to it)
 * and its diagram with its tables and columns. What works on its database is in its tab Actions: Compare (λORM's fetch on the
 * source), push, pull, drop, introspect and incorporate, on it alone (λORM's sources and entities), each with its
 * preview.
 */
export const SourceView: React.FC<SourceViewProps> = ({ admin, api, schema, source, theme = 'light', locale, revision, form, editRequest, canEditModel, onWizard, view, onViewChange, onOpenEntity, pollMs = 500 }) => {
	const m = sourceMessagesOf(locale)
	const a = adminMessagesOf(locale)
	const setView = (patch: SourceViewState) => onViewChange?.({ ...view, ...patch })
	const [dialect, setDialect] = useState<string>()
	// an API (Http, Grpc, Mcp): no tables; push, drop and truncate do nothing on it, read and fetch have nothing to read
	const isApi = isApiDialect(dialect)
	// the last tab chosen, as it opened; asked to edit or remove it, its form
	const [opened] = useState(() => editRequest !== undefined ? undefined : recentTab(['information', 'connection', 'list', 'diagram', 'actions', 'backups'] as const))
	const asked = view?.tab ?? opened ?? 'information'
	// the backups it can have: of a dialect λORM copies, in a gateway that has them
	const withBackups = !!api.backups && hasBackup(dialect)
	const tab = (isApi && asked === 'actions') || (dialect && !withBackups && asked === 'backups') ? 'information' : asked
	const [bar, setBar] = useState<HTMLElement | null>(null)
	const inModel = tab === 'list' || tab === 'diagram'
	const modelHere = inModel && !!canEditModel && !!admin.patchSchemaAll
	const inForm = tab === 'information' || tab === 'connection'
	const showForm = () => { if (!inForm) setView({ tab: 'information' }) }
	useEffect(() => { if (editRequest !== undefined) showForm() }, [editRequest])

	// saved from the diagram: what was read is read again (the revision may come later)
	const [saves, setSaves] = useState(0)
	const [summary, setSummary] = useState<CommandsSummary>()
	const [routings, setRoutings] = useState<StageRouting[]>()
	const [mapping, setMapping] = useState<MappingInfo>()
	const [error, setError] = useState<string>()
	// without a connection yet (a known product whose connection was left for later)
	const [disconnected, setDisconnected] = useState(false)
	useEffect(() => {
		let live = true
		admin.readSchema?.(schema, true).then(file => {
			if (live) setDisconnected(isDisconnected(((fromYaml(file.text) as any)?.infrastructure?.sources ?? []).find((s: any) => s?.name === source)))
		}, () => undefined)
		return () => { live = false }
	}, [admin, schema, source, revision, saves])
	useEffect(() => {
		let live = true
		;(async () => {
			const commands = await admin.commands(schema)
			const read = admin.stageRouting ? await Promise.all(commands.stages.map(s => admin.stageRouting!(schema, s).catch(() => undefined))) : []
			const found = read.filter((r): r is StageRouting => !!r)
			// its mapping: the one the stages say, else the one of the lambdaORM.yaml (a source in no stage)
			const routed = found.flatMap(r => r.sources).find(s => s.name === source)
			let mappingName = routed?.mapping
			let sourceDialect = routed?.dialect
			if (!mappingName || !sourceDialect) {
				const doc: any = fromYaml((await admin.readSchema(schema, true)).text)
				const element = (doc?.infrastructure?.sources ?? []).find((s: any) => s?.name === source)
				mappingName = mappingName ?? element?.mapping
				sourceDialect = sourceDialect ?? element?.dialect
			}
			const completed = mappingName && api.mapping ? await api.mapping(schema, mappingName) : { name: mappingName ?? '', entities: [] }
			if (!live) return
			setSummary(commands)
			setRoutings(found)
			setMapping(completed)
			setDialect(typeof sourceDialect === 'string' ? sourceDialect : undefined)
			setError(undefined)
		})().catch(e => { if (live) setError(`${e?.name ?? 'Error'}: ${e?.message ?? e}`) })
		return () => { live = false }
	}, [admin, api, schema, source, revision, saves])

	// where a backup of it can be restored: the sources of its dialect
	const targets = useMemo(() => [...new Set((routings ?? []).flatMap(r => r.sources).filter(s => s.dialect === dialect && s.name !== source).map(s => s.name))], [routings, dialect, source])
	const where = useMemo(() => stagesOfSource(source, routings ?? []), [source, routings])
	const stage = view?.stage && where.some(w => w.stage === view.stage) ? view.stage : where[0]?.stage
	const routing = routings?.find(r => r.stage === stage)
	const diagram = useMemo(() => mapping ? sourceDiagramOf(source, mapping, routing) : undefined, [source, mapping, routing])

	// the model edited in the list and in the diagram (one draft): over the lambdaORM.yaml as it was when Edit was pressed; saved, or cancelled
	const e = modelEditMessagesOf(locale)
	const [domain, setDomain] = useState<DomainInfo>()
	const [model, setModel] = useState<{ doc: any, edits: ModelEdits, mapping: any }>()
	// the lambdaORM.yaml, for the list: what its mapping writes
	const [read, setRead] = useState<any>()
	const mappingIn = (doc: any) => (doc?.infrastructure?.mappings ?? []).find((x: any) => x?.name === mapping?.name) ?? { name: mapping?.name }
	const [adding, setAdding] = useState<string>()
	const [chosenNames, setChosen] = useState<string[]>([])
	const [refused, setRefused] = useState<string>()
	const [structure, setStructure] = useState<SourceStructure>()
	const [reading, setReading] = useState(false)
	useEffect(() => {
		if (!inModel || !api.domain) return
		let live = true
		Promise.resolve(api.domain(schema)).then(d => { if (live) setDomain(d) }, x => { if (live) setError(`${x?.name ?? 'Error'}: ${x?.message ?? x}`) })
		return () => { live = false }
	}, [api, schema, revision, saves, inModel])
	useEffect(() => {
		if (tab !== 'list') return
		let live = true
		admin.readSchema(schema, true).then(file => { if (live) setRead(fromYaml(file.text)) }, x => { if (live) setError(`${x?.name ?? 'Error'}: ${x?.message ?? x}`) })
		return () => { live = false }
	}, [admin, schema, revision, saves, tab])
	const edits = model?.edits ?? NO_EDITS
	const drawnNames = useMemo(() => diagram?.entities.filter(n => !edits.entities.includes(n)), [diagram, edits])
	const doc = model?.doc ?? read
	const listed = useMemo(() => {
		if (tab !== 'list' || !doc || !mapping || !drawnNames) return undefined
		const element = editedMapping(model?.mapping ?? mappingIn(doc), edits)
		const others = (doc?.infrastructure?.mappings ?? []).filter((x: any) => x?.name !== mapping.name)
		const entities = [...(doc?.domain?.abstracts ?? []).map((x: any) => ({ ...x, abstract: true })), ...editedEntities(doc?.domain?.entities ?? [], edits)]
		const tables = mappedEntities(element, [element, ...others], entities).filter(x => drawnNames.includes(x.name))
			.map(x => edits.removed[x.name]?.length ? { ...x, properties: x.properties.filter(p => !edits.removed[x.name].includes(p.name)) } : x)
		return { element, tables }
	}, [tab, doc, model, mapping, drawnNames, edits])
	const mappingChanged = !!model && JSON.stringify(model.mapping) !== JSON.stringify(mappingIn(model.doc))
	const changedModel = hasEdits(edits) || mappingChanged
	const drawn = useMemo(() => domain && editedDomain(domain, edits), [domain, edits])
	const types = useMemo(() => diagram && Object.entries(edits.added).reduce((all, [entity, list]) => ({
		...all, [entity]: { ...all[entity], ...Object.fromEntries(list.map(p => [p.name, p.length ? `${p.type}(${p.length})` : p.type])) }
	}), diagram.types), [diagram, edits])
	const plan = useMemo(() => model && sourcePlan(model.doc, mapping?.name, model.mapping, model.edits), [model, mapping])
	const selection = useMemo(() => chosenNames.filter(n => drawnNames?.includes(n)), [chosenNames, drawnNames])
	const several = selection.length > 1 ? selection : undefined
	const chosen = selection.length === 1 ? selection[0] : undefined
	const entity = chosen ? drawn?.entities.find(x => x.name === chosen) : undefined
	const table = chosen ? diagram?.labels.entities[chosen] : undefined
	/** a change of the model, unless it can't be: then why */
	const change = (next: ModelEdits, mapped?: any) => {
		if (!model) return
		const why = modelPlan(model.doc, mapping?.name, next).blocked.map(b => format(e[b.why], { name: b.name, of: b.of }))
		setRefused(why.length ? [...new Set(why)].join('\n') : undefined)
		if (!why.length) setModel({ ...model, edits: next, mapping: mapped ?? model.mapping })
	}
	const removeProperty = (name: string, property: string) =>
		change(withoutProperty(edits, name, property), edits.added[name]?.some(p => p.name === property) ? withoutMappedProperty(model?.mapping, name, property) : undefined)
	const changes = {
		edits, effects: plan?.effects ?? [], onRemoveProperty: removeProperty, mapping: mappingChanged ? mapping?.name : undefined,
		onEntityBack: (name: string) => change(withEntityBack(edits, name)), onPropertyBack: (name: string, property: string) => change(withPropertyBack(edits, name, property)),
		onMappingBack: () => { if (model) setModel({ ...model, mapping: mappingIn(model.doc) }) }
	}
	const removeEntities = (names: string[]) => change(names.reduce(withoutEntity, edits))
	const editModel = () => attempt(async () => {
		const doc = fromYaml((await admin.readSchema(schema, true)).text)
		setRefused(undefined)
		setModel({ doc, edits: NO_EDITS, mapping: mappingIn(doc) })
		// what is edited is the model: its names, not those of the tables
		setView({ logical: true })
	})
	const leaveModel = () => { setModel(undefined); setAdding(undefined); setRefused(undefined) }
	const saveModel = () => attempt(async () => {
		if (!plan || !admin.patchSchemaAll) return
		await admin.patchSchemaAll(schema, plan.patches)
		// drawn as it was left until it is read again
		setDomain(drawn)
		leaveModel()
		setSaves(n => n + 1)
	})
	/** the columns of its table, to add one that has no property: read once, when it is asked */
	const readTable = () => {
		if (structure || reading || !admin.sourceStructure || isApi) return
		setReading(true)
		admin.sourceStructure(schema, source, stage).then(setStructure, () => undefined).finally(() => setReading(false))
	}
	const columnsLeft = (entity: { name: string, properties?: { name: string, column?: string }[] } | undefined, table: string | undefined) => {
		const found = structure?.entities.find(t => t.mapping === table)
		if (!found || !entity || !diagram) return undefined
		const used = new Set((entity.properties ?? []).map(p => p.column ?? edits.added[entity.name]?.find(a => a.name === p.name)?.column ?? diagram.labels.fields[entity.name]?.[p.name] ?? p.name))
		return (found.properties ?? []).filter(c => !used.has(c.mapping ?? c.name))
	}
	const columns = columnsLeft(entity, table)

	// the comparisons by stage, with the revision of the schema they were made on (another one: stale)
	const [comparisons, setComparisons] = useState<Record<string, { comparison: SourceComparison, revision?: string | number }>>({})
	const compared = stage ? comparisons[stage] : undefined
	const stale = !!compared && compared.revision !== revision
	const [comparing, setComparing] = useState(false)
	const [compareError, setCompareError] = useState<string>()
	const [action, setAction] = useState<Action>()
	const [busy, setBusy] = useState(false)
	const [job, setJob] = useState<Job>()

	const waitFor = useCallback(async (id: string): Promise<Job> => {
		for (;;) {
			const now = await admin.job(schema, id)
			if (now.status !== 'running') return now
			await sleep(pollMs)
		}
	}, [admin, schema, pollMs])

	const compare = useCallback(async () => {
		if (!stage || !diagram) return
		setComparing(true)
		setCompareError(undefined)
		try {
			const started = await admin.runCommand(schema, 'fetch', { stage, source }) as Job
			const done = await waitFor(started.id)
			if (done.status === 'failed') setCompareError(format(m.unreadable, { error: done.error?.message ?? '' }))
			else setComparisons(all => ({ ...all, [stage]: { comparison: comparisonOf(done.result, diagram.entities, done.finishedAt ?? new Date().toISOString()), revision } }))
		} catch (e: any) {
			setCompareError(format(m.unreadable, { error: e?.message ?? String(e) }))
		} finally {
			setComparing(false)
		}
	}, [admin, schema, source, stage, diagram, revision, waitFor, m])

	const attempt = async (task: () => Promise<void>): Promise<boolean> => {
		setBusy(true)
		setError(undefined)
		try { await task(); return true } catch (e: any) { setError(`${e?.name ?? 'Error'}: ${e?.message ?? e}`); return false } finally { setBusy(false) }
	}

	/** runs a preview; when it ends, what follows (the rule of pull), and a comparison again when there was one */
	const run = (preview: CommandPreview, options: { force: boolean, allowDestructive?: boolean }, after?: () => Promise<void>) => attempt(async () => {
		const started = await admin.runCommand(schema, preview.command, { previewId: preview.previewId, ...options }) as Job
		setAction(undefined)
		setJob(started)
		const done = await waitFor(started.id)
		setJob(done)
		if (done.status !== 'done') return
		if (after) await after()
		if (compared) await compare()
	})

	const askPush = (entities?: string[], all?: string[]) => attempt(async () => {
		const preview = await admin.previewCommand(schema, 'push', { stage, source, ...(entities ? { entities } : {}) })
		const names = all ?? pushByEntity(preview).map(g => g.entity)
		setAction({ kind: 'push', preview, all: names, chosen: entities ?? names })
	})
	const askDrop = () => attempt(async () => {
		setAction({ kind: 'drop', preview: await admin.previewCommand(schema, 'drop', { stage, source }) })
	})
	const openPull = async () => {
		const ready = compared?.comparison
		if (!ready) await compare()
		setAction({ kind: 'pull', step: 'entities', chosen: [], choice: { columns: {}, names: {}, tablePrefix: '' }, addRule: true })
		// the structure of the database, for the schema it read (shown on top of the steps) and the columns to choose
		if (admin.sourceStructure) {
			admin.sourceStructure(schema, source, stage)
				.then(structure => setAction(current => current?.kind === 'pull' && !current.structure ? { ...current, structure } : current))
				.catch(() => undefined)
		}
	}

	// the entities of the steps of pull, by status, and the ones chosen by default (new and differs)
	const pullRows = useMemo(() => compared && diagram ? entitiesByStatus(compared.comparison, diagram.entities) : [], [compared, diagram])
	useEffect(() => {
		if (action?.kind === 'pull' && action.step === 'entities' && action.chosen.length === 0 && pullRows.length) {
			setAction({ ...action, chosen: pullRows.filter(r => r.status === 'new' || r.status === 'differs').map(r => r.name) })
		}
	}, [action, pullRows])
	const [showEqual, setShowEqual] = useState(false)
	const [pullFilter, setPullFilter] = useState('')
	const keep = useMemo(() => namePattern(pullFilter), [pullFilter])
	const condition = routing?.sources.find(s => s.name === source)?.condition
	const newChosen = action?.kind === 'pull' ? pullRows.filter(r => r.status === 'new' && action.chosen.includes(r.name)).map(r => r.name) : []
	const rule = ruleWith(condition, newChosen)

	/** the rule of the stage takes the new entities (P6): the stage as it is in the lambdaORM.yaml, its condition changed */
	const addToRule = async () => {
		if (!rule.condition || !stage) return
		const doc: any = fromYaml((await admin.readSchema(schema, true)).text)
		const element = (doc?.infrastructure?.stages ?? []).find((s: any) => s?.name === stage)
		if (!element) return
		const changed = { ...element, sources: (element.sources ?? []).map((s: any) => s?.name === source ? { ...s, condition: rule.condition } : s) }
		await admin.patchSchema(schema, { op: 'set', at: ['infrastructure', 'stages', stage], value: changed, expected: element })
	}

	/** the preview of pull of what was chosen: its entities, and of them the columns and names of the properties step */
	const previewPull = async (pull: Extract<Action, { kind: 'pull' }>) => {
		const preview = await admin.previewCommand(schema, 'pull', { stage, source, ...pullRequestOf(pullRows, pull.chosen, pull.choice, pull.structure) })
		setAction({ ...pull, step: 'review', preview })
	}

	const backFromReview = (pull: Extract<Action, { kind: 'pull' }>): 'entities' | 'properties' =>
		pullRows.some(r => pull.chosen.includes(r.name) && pullColumnsOf(r, pull.structure).length > 0) ? 'properties' : 'entities'

	const counts = compared?.comparison.counts
	const marks = compared && !stale ? compared.comparison.marks : undefined
	const logical = isApi || !!model || !!view?.logical
	const can = (command: 'fetch' | 'push' | 'pull' | 'drop' | 'introspect' | 'incorporate') => !disconnected && !!summary?.can[command] && !!stage && !busy && !comparing && job?.status !== 'running'

	const summaryLine = compared && (
		<span className={`lw-source-summary${stale ? ' lw-stale' : ''}`} aria-label={m.compare}>
			{compared.comparison.inStep
				? <span className="lw-in-step">✓ {m.inStep}</span>
				: (
					<>
						<span className="lw-mark-missing" title={m.missing}>⊖ {counts!.missing}</span>{' · '}
						<span className="lw-mark-extra" title={m.extra}>⊕ {counts!.extra}</span>{' · '}
						<span className="lw-mark-differs" title={m.differs}>△ {counts!.differs}</span>
					</>
					)}
			<span className="lw-type"> · {format(m.comparedAt, { time: new Date(compared.comparison.at).toLocaleTimeString(locale) })}</span>
			{stale && <span className="lw-type"> · {m.stale}</span>}
		</span>
	)

	// asked only when it changes something: in several stages, each one may route other entities to it and has its own history
	const stageChoice = where.length > 1 && (
		<label className="lw-type">{m.stage}{' '}
			<select aria-label="stage" value={stage} onChange={e => { setAction(undefined); setView({ stage: e.target.value }) }}>
				{where.map(w => <option key={w.stage} value={w.stage}>{w.stage}</option>)}
			</select>
		</label>
	)
	const item = (key: 'fetch' | 'push' | 'pull' | 'drop' | 'introspect' | 'incorporate', icon: React.ReactNode, onRun: () => void): ActionItem =>
		({ key, name: key === 'fetch' ? m.compare : key, icon, onRun, asks: key !== 'fetch', text: a[`src_${key}`], allowed: !summary || !!summary.can[key], disabled: !can(key) })
	const ofBackups = useBackupActions({
		api, schema, owner: withBackups ? { source, targets } : undefined, locale, revision, disabled: disconnected,
		onBackups: () => { rememberTab('backups'); setView({ tab: 'backups' }) }
	})
	const ownActions: ActionItem[] = [
		...(onWizard ? [{ key: 'wizard', name: sourceWizardMessagesOf(locale).title, icon: <Icons.wizard size={18} />, text: a.src_wizard, allowed: true, disabled: disconnected, onRun: onWizard }] : []),
		item('fetch', <Icons.compare size={18} />, () => { setAction(undefined); setJob(undefined); compare() }),
		item('push', <Icons.push size={18} />, () => askPush()),
		item('pull', <Icons.pull size={18} />, openPull),
		item('drop', <Icons.drop size={18} />, askDrop),
		item('introspect', <Icons.introspect size={18} />, () => setAction({ kind: 'introspect', name: '' })),
		item('incorporate', <Icons.incorporate size={18} />, () => setAction({ kind: 'incorporate', name: '' }))
	]
	const actions = [...ownActions.map(it => ({ ...it, onRun: () => { ofBackups.clear(); it.onRun() } })), ...ofBackups.actions]
	// what an action asks or answers, under it
	const at = action?.kind ?? job?.command ?? 'fetch'
	const comparedNote = compareError ? <div className="lw-notice" role="alert">{compareError}</div> : comparing ? <p className="lw-type">{m.comparing}</p> : summaryLine
	const detail = action || job
		? (
			<>
				{job && !action && (
					<p className="lw-job-line" role="status">
						<strong>{job.command}</strong> {job.source ?? ''} · <span className={job.status === 'failed' ? 'lw-error-text' : 'lw-type'}>{a[job.status]}</span>
						{job.error && <> — {job.error.name}: {job.error.message}</>}
					</p>
				)}

				{action?.kind === 'push' && (
					<CommandPreviewBox key={action.preview.previewId} preview={action.preview} locale={locale} busy={busy} onCancel={() => setAction(undefined)}
						disabled={action.chosen.length === 0}
						onRun={options => run(action.preview, options)}
						notice={counts && counts.extra > 0 ? <p className="lw-type">{format(m.pushNotResolved, { n: counts.extra })}</p> : undefined}
						sentences={(
							<div className="lw-push-entities">
								{action.all.length === 0 && <p>{a.nothingToRun}</p>}
								{action.all.map(entity => {
									const group = pushByEntity(action.preview).find(g => g.entity === entity)
									const on = action.chosen.includes(entity)
									return (
										<div key={entity} className="lw-push-entity">
											<label>
												<input type="checkbox" checked={on} disabled={busy}
													onChange={() => {
														const chosen = on ? action.chosen.filter(e => e !== entity) : [...action.chosen, entity]
														// its preview again, only of the entities chosen: what runs is what it shows
														if (chosen.length) askPush(chosen.length === action.all.length ? undefined : chosen, action.all)
														else setAction({ ...action, chosen })
													}} /> <strong>{entity}</strong>
											</label>
											{on && group && (
												<pre className="lw-sentences">{group.sentences.map(s => `${s.destructive ? '⚠ ' : ''}${s.sentence};`).join('\n\n')}</pre>
											)}
										</div>
									)
								})}
							</div>
						)} />
				)}

				{action?.kind === 'drop' && (
					<CommandPreviewBox key={action.preview.previewId} preview={action.preview} locale={locale} busy={busy} confirmName={source}
						onCancel={() => setAction(undefined)} onRun={options => run(action.preview, options)} />
				)}

				{action?.kind === 'pull' && (
					<div className="lw-preview lw-pull-steps" role="region" aria-label="pull">
						<Steps current={action.step} steps={[{ id: 'entities', label: m.stepEntities }, { id: 'properties', label: m.stepProperties }, { id: 'review', label: m.stepReview }]} />
						{action.structure?.dbSchema && <p className="lw-type">{format(m.dbSchema, { schema: action.structure.dbSchema })}</p>}
						{action.step === 'entities' && (
							<>
								<div className="lw-toolbar">
									<input type="search" aria-label={m.filter} placeholder={m.filter} value={pullFilter} onChange={e => setPullFilter(e.target.value)} />
									<label className="lw-type"><input type="checkbox" checked={showEqual} onChange={e => setShowEqual(e.target.checked)} /> {m.showEqual}</label>
								</div>
								{comparing && <p className="lw-type">{m.comparing}</p>}
								<table className="lw-table lw-form-table" aria-label={m.stepEntities}>
									<thead><tr><th /><th /><th>{m.table}</th><th>{m.entities}</th><th>{m.differences}</th></tr></thead>
									<tbody>
										{[...pullRows].sort((x, y) => STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status))
											.filter(r => (showEqual || r.status !== 'equal') && (keep(r.name) || (!!r.table && keep(r.table))))
											.map(r => {
												const on = action.chosen.includes(r.name)
												return (
													<tr key={r.name} className={`lw-status-${r.status}`}>
														<td>{r.status !== 'equal' && (
															<input type="checkbox" aria-label={r.name} checked={on}
																onChange={() => setAction({ ...action, chosen: on ? action.chosen.filter(e => e !== r.name) : [...action.chosen, r.name] })} />
														)}</td>
														<td>{m[`status${r.status[0].toUpperCase()}${r.status.slice(1)}` as 'statusNew']}</td>
														<td><code>{r.table ?? diagram?.labels.entities[r.name] ?? ''}</code></td>
														<td>{r.name}</td>
														<td className="lw-type">{r.differences.filter(d => d !== 'missing in the model' && d !== 'missing in the database').join('; ')}</td>
													</tr>
												)
											})}
									</tbody>
								</table>
								{action.chosen.some(name => pullRows.find(r => r.name === name)?.status === 'onlyInSchema') && <p className="lw-type">{m.removeNote}</p>}
								<div className="lw-actions">
									<button type="button" onClick={() => setAction(undefined)}>{m.cancel}</button>
									<button type="button" className="lw-primary" disabled={busy || comparing || action.chosen.length === 0} title={action.chosen.length ? undefined : m.chooseOne}
										onClick={() => attempt(async () => {
											// the properties step, when an entity chosen has columns to choose (new ones, or differences)
											const chosenRows = pullRows.filter(r => action.chosen.includes(r.name))
											const structure = chosenRows.some(r => r.status === 'new') && admin.sourceStructure ? await admin.sourceStructure(schema, source, stage) : action.structure
											if (chosenRows.some(r => pullColumnsOf(r, structure).length > 0)) setAction({ ...action, step: 'properties', structure })
											else await previewPull({ ...action, structure })
										})}>{m.next}</button>
								</div>
							</>
						)}
						{action.step === 'properties' && (
							<PullProperties m={m} rows={pullRows.filter(r => action.chosen.includes(r.name))} choice={action.choice} structure={action.structure} busy={busy}
								onChange={choice => setAction({ ...action, choice })}
								onBack={() => setAction({ ...action, step: 'entities' })}
								onNext={() => attempt(() => previewPull(action))} />
						)}
						{action.step === 'review' && action.preview && (
							<>
								<CommandPreviewBox key={action.preview.previewId} preview={action.preview} locale={locale} busy={busy}
									onCancel={() => setAction({ ...action, step: backFromReview(action), preview: undefined })}
									onRun={options => run(action.preview!, options, action.addRule && rule.condition ? addToRule : undefined)}
									notice={newChosen.length > 0 && (
										rule.condition
											? <label className="lw-type"><input type="checkbox" checked={action.addRule} onChange={e => setAction({ ...action, addRule: e.target.checked })} /> {format(m.addToRule, { source, stage: stage ?? '' })}</label>
											: rule.other ? <p className="lw-type">{format(m.ruleOther, { source, stage: stage ?? '' })}</p> : null
									)} />
								<div className="lw-actions"><button type="button" onClick={() => setAction({ ...action, step: backFromReview(action), preview: undefined })}>{m.back}</button></div>
							</>
						)}
					</div>
				)}

				{(action?.kind === 'introspect' || action?.kind === 'incorporate') && !action.preview && (
					<Modal title={`${action.kind}…`} onClose={() => setAction(undefined)}>
						<div className="lw-form">
							<label>{m.dataFile}<input type="file" accept="application/json,.json" aria-label={m.dataFile} onChange={e => {
								const file = e.target.files?.[0]
								e.target.value = ''
								file?.text().then(text => setAction({ ...action, data: JSON.parse(text) })).catch(err => setError(String(err?.message ?? err)))
							}} /></label>
							<label>{m.entityOfData}<input aria-label={m.entityOfData} value={action.name} onChange={e => setAction({ ...action, name: e.target.value })} /></label>
							{action.kind === 'incorporate' && <small className="lw-type">{a.incorporateNote}</small>}
							<div className="lw-form-actions">
								<button type="button" onClick={() => setAction(undefined)}>{m.cancel}</button>
								<button type="button" className="lw-primary" disabled={busy || action.data === undefined || !action.name.trim()}
									onClick={() => attempt(async () => {
										const preview = await admin.previewCommand(schema, action.kind, { stage, source, data: action.data, name: action.name.trim() })
										setAction({ ...action, preview })
									})}>{m.preview}</button>
							</div>
						</div>
					</Modal>
				)}
				{(action?.kind === 'introspect' || action?.kind === 'incorporate') && action.preview && (
					<CommandPreviewBox key={action.preview.previewId} preview={action.preview} locale={locale} busy={busy}
						onCancel={() => setAction(undefined)} onRun={options => run(action.preview!, options)} />
				)}
			</>
			)
		: comparedNote

	const barred = useTabActions({
		...(model && inModel ? { save: { run: () => { saveModel() }, disabled: busy || !changedModel }, cancel: { run: leaveModel, disabled: busy } } : {}),
		...(model && changedModel ? { pending: saveModel } : {})
	})

	return (
		<div className={`lw-source-view lw-workbench lw-${theme}`}>
			<div className="lw-header">
				<div className="lw-title-row"><h2 className="lw-title">{source}</h2><code>/{schema}</code></div>
				<div className="lw-toolbar" role="tablist" aria-label={source}>
					{(['information', 'connection', 'list', 'diagram', ...(isApi ? [] : ['actions' as const]), ...(withBackups ? ['backups' as const] : [])] as const).map(key => (
						<button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'lw-active' : ''} onClick={() => { rememberTab(key); setView({ tab: key }) }}>{key === 'information' ? <Icons.info size={14} /> : key === 'connection' ? <Icons.sources size={14} /> : key === 'list' ? <Icons.list size={14} /> : key === 'diagram' ? <Icons.diagram size={14} /> : key === 'backups' ? <Icons.exportData size={14} /> : <Icons.run size={14} />}{key === 'actions' ? a.actions : key === 'backups' ? backupMessagesOf(locale).title : key === 'connection' ? 'Connection' : key === 'list' ? `${a.viewList}${drawnNames ? ` (${drawnNames.length})` : ''}` : m[key]}</button>
					))}
				</div>
				<span className="lw-form-bar" ref={setBar}>
					{!barred && model && inModel && (
						<>
							<button type="button" disabled={busy} onClick={leaveModel}>{a.cancel}</button>
							<button type="button" className="lw-primary" disabled={busy || !changedModel} onClick={saveModel}>{a.save}</button>
						</>
					)}
				</span>
			</div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{disconnected && <div className="lw-notice lw-source-off" role="status"><Icons.disconnected size={14} /> <strong>{sourceWizardMessagesOf(locale).disconnected}.</strong> {sourceWizardMessagesOf(locale).disconnectedText}</div>}

			{/* kept while another tab is seen: what is half written stays */}
			<div className="lw-view" hidden={!inForm}>
				<FormPlaceContext.Provider value={{ bar: model && inModel ? null : bar, show: showForm, part: tab === 'connection' ? 'connection' : modelHere ? 'diagram' : 'information', edit: modelHere ? editModel : undefined }}>{form}</FormPlaceContext.Provider>
			</div>

			{tab === 'information' && (
				<div className="lw-view">
					<h4>{m.whereTitle}</h4>
					{routings && where.length === 0 && <p className="lw-muted">{m.inNoStage}</p>}
					{where.length > 0 && (
						<table className="lw-table lw-form-table" aria-label={m.whereTitle}>
							<thead><tr><th>{m.stage}</th><th>{m.condition}</th><th>{m.entities}</th></tr></thead>
							<tbody>
								{where.map(w => (
									<tr key={w.stage}>
										<td>{w.stage}</td>
										<td><ExpressionView expression={w.condition ?? ''} empty={m.theRest} /></td>
										<td>{w.entities}</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			)}

			{tab === 'backups' && withBackups && (
				<BackupsPanel api={api} backups={api.backups!} schema={schema} source={source} theme={theme} locale={locale} revision={revision} disconnected={disconnected}
					targets={targets} admin={admin} />
			)}

			{tab === 'actions' && (
				<div className="lw-view">
					{stageChoice && <div className="lw-toolbar">{stageChoice}</div>}
					{routings && where.length === 0 && <p className="lw-muted">{m.inNoStage}</p>}
					<ActionList actions={actions} at={ofBackups.at ?? at} detail={ofBackups.detail ?? detail} locale={locale} />
				</div>
			)}

			{tab === 'list' && (
				<div className="lw-view lw-source-list">
					{stageChoice && <div className="lw-toolbar">{stageChoice}</div>}
					{routings && !diagram?.routed && <p className="lw-muted">{m.inNoStage}</p>}
					{refused && <div className="lw-notice" role="alert">{refused}</div>}
					{model && changedModel && <div className="lw-source-changes"><ModelChanges m={e} {...changes} /></div>}
					{listed && (
						<MappingTables m={a} t={mappingMessagesOf(locale)} element={listed.element} onChange={mapped => { if (model) setModel({ ...model, mapping: withHiddenRows(model.mapping, mapped, edits) }) }} tables={listed.tables} editable={!!model && !busy}
							onOpenEntity={onOpenEntity} onRemoveEntity={name => removeEntities([name])} removeLabel={e.removeEntity}
							onRemoveProperty={model && removeProperty} removePropertyLabel={name => format(e.removeProperty, { name })}
							footer={x => model && (adding === x.name
								? (
									<AddProperty m={e} entity={x} columns={columnsLeft(x, x.table)} reading={reading} onClose={() => setAdding(undefined)}
										onAdd={property => { change(withAddedProperty(edits, x.name, property)); setAdding(undefined) }} />
									)
								: <button type="button" className="lw-mapping-reset" onClick={() => { setAdding(x.name); readTable() }}><Icons.plus size={14} /> {e.addProperty}</button>)} />
					)}
				</div>
			)}

			{tab === 'diagram' && (
				<div className="lw-view lw-source-diagram">
					{!isApi && (
						<div className="lw-toolbar" role="toolbar" aria-label={m.diagram}>
							{stageChoice}
							<span className="lw-segmented" role="group">
								<button type="button" aria-pressed={!logical} disabled={!!model} className={!logical ? 'lw-active' : ''} onClick={() => setView({ logical: false })}>{m.physical}</button>
								<button type="button" aria-pressed={logical} className={logical ? 'lw-active' : ''} onClick={() => setView({ logical: true })}>{m.logical}</button>
							</span>
							{/* its marks are drawn here: it is also here */}
							<button type="button" disabled={!can('fetch')} onClick={compare}><Icons.compare size={16} /> {comparing ? m.comparing : stale ? m.compareAgain : m.compare}</button>
							{summaryLine}
						</div>
					)}
					{compareError && <div className="lw-notice" role="alert">{compareError}</div>}
					{isApi && <p className="lw-muted">{format(m.apiSource, { dialect: dialect! })}</p>}
					{routings && !diagram?.routed && <p className="lw-muted">{m.inNoStage}</p>}
					{diagram && drawn && drawnNames && (
						<DomainDiagram api={api} schema={schema} theme={theme} locale={locale as any} domain={drawn} height="fill" steady={hasEdits(edits)} entities={drawnNames}
							chosenEntities={selection} onChosenEntitiesChange={names => { setChosen(names); setRefused(undefined) }} hint={e.hint}
							onRemoveEntities={model && !busy ? removeEntities : undefined}
							removeLabel={e.removeEntity} onRemoveEntity={model && !busy ? name => change(withoutEntity(edits, name)) : undefined} exportName={`${source}-diagram`}
							labels={logical ? undefined : diagram.labels} fieldNotes={logical ? types : diagram.notes} marks={marks}
							onOpenEntity={onOpenEntity ? (_schema, name) => onOpenEntity(name) : undefined}
							panelName="source" panel={(entity || several || model) && (
								<ModelPanel key={chosen ?? ''} m={e} several={several} entity={entity} editable={!!model && !busy} {...changes} refused={refused} columns={columns} reading={reading}
										removable={drawnNames.length > Math.max(1, selection.length)} onRemoveSelected={() => removeEntities(selection)} onUnselect={name => setChosen(selection.filter(n => n !== name))} onAsk={readTable} onClose={() => setChosen([])}
										onRemoveEntity={name => change(withoutEntity(edits, name))}
										onAdd={(name, property) => change(withAddedProperty(edits, name, property))} />
							)} />
					)}

					{compared && !stale && compared.comparison.onlyInDatabase.length > 0 && (
						<>
							<h4>{m.onlyInDatabase} (⊕ {compared.comparison.onlyInDatabase.length})</h4>
							<table className="lw-table lw-form-table" aria-label={m.onlyInDatabase}>
								<thead><tr><th>{m.table}</th><th>{m.entities}</th></tr></thead>
								<tbody>{compared.comparison.onlyInDatabase.map(e => <tr key={e.name}><td><code>{e.table}</code></td><td>{e.name}</td></tr>)}</tbody>
							</table>
						</>
					)}
				</div>
			)}
		</div>
	)
}

type PullRow = ReturnType<typeof entitiesByStatus>[number]

/**
 * The properties step of pull (docs/SOURCE.md §6.2): of each entity chosen, the columns to take (new, that differ, or
 * gone from the database: its property taken out), the name of a new entity or property, and the prefix left out of
 * the name of a new entity
 */
const PullProperties: React.FC<{ m: ReturnType<typeof sourceMessagesOf>, rows: PullRow[], choice: PullChoice, structure?: SourceStructure, busy: boolean, onChange: (choice: PullChoice) => void, onBack: () => void, onNext: () => void }> = ({ m, rows, choice, structure, busy, onChange, onBack, onNext }) => {
	const named = (key: string, value: string) => onChange({ ...choice, names: { ...choice.names, [key]: value } })
	const anyNew = rows.some(r => r.status === 'new')
	return (
		<>
			{anyNew && (
				<label className="lw-type">{m.tablePrefix}{' '}
					<input aria-label={m.tablePrefix} placeholder="cmn_" value={choice.tablePrefix} onChange={e => onChange({ ...choice, tablePrefix: e.target.value })} />
				</label>
			)}
			{rows.map(row => {
				const columns = pullColumnsOf(row, structure)
				if (!columns.length && row.status !== 'new') return null
				const table = row.table ?? row.name
				const picked = choice.columns[row.name] ?? columns.map(c => c.column)
				return (
					<fieldset key={row.name} className="lw-pull-entity">
						<legend>
							<code>{table}</code> → {row.status === 'new'
								? <input aria-label={`${m.newName} ${table}`} placeholder={row.name} value={choice.names[table] ?? ''} onChange={e => named(table, e.target.value)} />
								: <strong>{row.name}</strong>}
						</legend>
						<table className="lw-table lw-form-table" aria-label={row.name}>
							<thead><tr><th /><th>{m.column}</th><th /><th>{m.newName}</th><th>{m.differences}</th></tr></thead>
							<tbody>
								{columns.map(c => {
									const on = picked.includes(c.column)
									const key = `${table}.${c.column}`
									return (
										<tr key={c.column} className={`lw-status-${c.status}`}>
											<td>
												<input type="checkbox" aria-label={`${row.name}.${c.column}`} checked={on} disabled={busy}
													onChange={() => onChange({ ...choice, columns: { ...choice.columns, [row.name]: on ? picked.filter(x => x !== c.column) : [...picked, c.column] } })} />
											</td>
											<td><code>{c.column}</code></td>
											<td>{c.status === 'new' ? m.columnNew : c.status === 'differs' ? m.columnDiffers : m.columnGone}</td>
											<td>{c.status === 'new'
												? <input aria-label={`${m.newName} ${key}`} placeholder={c.property ?? ''} value={choice.names[key] ?? ''} disabled={!on} onChange={e => named(key, e.target.value)} />
												: c.property ?? ''}</td>
											<td className="lw-type">{c.text ?? ''}</td>
										</tr>
									)
								})}
							</tbody>
						</table>
					</fieldset>
				)
			})}
			<div className="lw-actions">
				<button type="button" onClick={onBack}>{m.back}</button>
				<button type="button" className="lw-primary" disabled={busy} onClick={onNext}>{m.next}</button>
			</div>
		</>
	)
}
