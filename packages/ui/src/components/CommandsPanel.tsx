import React, { useCallback, useEffect, useState } from 'react'
import { AdminApiPort, CommandName, CommandPreview, CommandsSummary, Job, Migration, QueryApiPort, SchemaScope } from '../application/ports'
import { adminMessagesOf, format } from '../domain/adminI18n'
import { sourceMessagesOf } from '../domain/sourceI18n'
import { PreviewSentence, sentenceText } from '../domain/sourceView'
import { informationMessagesOf } from '../domain/informationI18n'
import { viewRoleOf } from '../domain/queryOptions'
import { toYaml } from '../domain/results'
import { Icons, Modal } from './dialogs'
import { BuildDialog } from './BuildDialog'
import { useBackupActions } from './BackupActions'
import { StageBackupsPanel } from './StageBackupsPanel'
import { backupMessagesOf } from '../domain/backupI18n'
import { FormPlaceContext } from './FormPlace'
import { ActionItem, ActionList } from './ActionList'
import { useBarItems } from './BarMenu'
import { useRecentTab } from './useRecentTab'

export interface CommandsPanelProps {
	admin: AdminApiPort
	schema: string
	/**
	 * the stage they run on: the panel of a stage, with what works on its data and its databases (fetch, export, import,
	 * push, pull, drop, migrations, seed) and its jobs. None: the panel of the schema, with what is of all of it (test,
	 * build, version). What works on one database (introspect, incorporate) is in the view of its source
	 */
	stageName?: string
	/** the credential may save in the workspace (an export to data/) */
	canSave?: boolean
	locale?: string
	/** how often the jobs running are asked for (ms) */
	pollMs?: number
	/** the credential may generate the code of the domain (build) */
	canBuild?: boolean
	/** the heading (the tab of a schema: its name); Commands by default */
	title?: string
	/** changes when it is asked to be edited: the tab Information comes to the front */
	editRequest?: number
	/** the tab Information (what the schema or the stage is: its form) */
	children?: React.ReactNode
	/** its form says what the schema is, with the view, the role and the stage it works with; false: they are shown without it */
	described?: boolean
	/** its role of λORM or its stage chosen (its session): who shows them follows (the tree) */
	onChosen?: () => void
	/** changes when its role or its stage is chosen elsewhere (the options of a query): its choices follow */
	scopeRevision?: number
	/** of a stage: its backups (a gateway that has them) */
	api?: Pick<QueryApiPort, 'whoami' | 'backups' | 'stageBackups'>
	theme?: 'light' | 'dark'
	/** it changes when the schema is reloaded */
	revision?: string | number
}

const PREVIEWED: CommandName[] = ['push', 'drop', 'import', 'pull', 'introspect', 'incorporate', 'migrate', 'seed']

/** the result of the tests of a function on a dialect (λORM's orm.executeTests): what the command test answers */
interface FunctionTestReport { function: string, dialect: string, passed: boolean, error?: string }

/** a query of the projects planned on the stage */
interface QueryCheck { query: string, project: string, passed: boolean, error?: string }

/** what test answers: the functions, and the queries when the gateway checks them (an older one, only the functions) */
type TestResult = FunctionTestReport[] | { functions: FunctionTestReport[], queries: QueryCheck[] }

const TestReport: React.FC<{ m: ReturnType<typeof adminMessagesOf>, result: TestResult }> = ({ m, result }) => {
	const functions = Array.isArray(result) ? result : result.functions
	const queries = Array.isArray(result) ? undefined : result.queries
	const outcome = (report: { passed: boolean, error?: string }) =>
		<td className={report.passed ? undefined : 'lw-error-text'}>{report.passed ? m.testPassed : `${m.testFailed}: ${report.error ?? ''}`}</td>
	return (
		<>
			{functions.length === 0
				? <p>{m.testsNone}</p>
				: (
					<table className="lw-table" aria-label="tests">
						<thead><tr><th>{m.testFunction}</th><th>{m.testDialect}</th><th>{m.testResult}</th></tr></thead>
						<tbody>
							{functions.map(report => (
								<tr key={`${report.function}-${report.dialect}`}>
									<td><code>{report.function}</code></td>
									<td>{report.dialect}</td>
									{outcome(report)}
								</tr>
							))}
						</tbody>
					</table>
				)}
			{queries && (queries.length === 0
				? <p>{m.queriesNone}</p>
				: (
					<>
						<p role="status">{format(m.queriesValid, { n: queries.filter(q => q.passed).length, total: queries.length })}</p>
						<table className="lw-table" aria-label="queries">
							<thead><tr><th>{m.testQuery}</th><th>{m.testProject}</th><th>{m.testResult}</th></tr></thead>
							<tbody>
								{/* what fails, first */}
								{[...queries.filter(q => !q.passed), ...queries.filter(q => q.passed)].map(q => (
									<tr key={`${q.project}-${q.query}`}>
										<td><code>{q.query}</code></td>
										<td>{q.project}</td>
										{outcome(q)}
									</tr>
								))}
							</tbody>
						</table>
					</>
				))}
		</>
	)
}

/** The sentences of a preview as lines: push gives them by source, migrate by source and migration, drop as a list */
const sentencesOf = (preview: CommandPreview): { source?: string, version?: string, sentences: string[] }[] => {
	const list = (preview.sentences ?? []) as (PreviewSentence | { source: string, version?: string, sentences: PreviewSentence[] })[]
	const grouped = (s: typeof list[number]): s is { source: string, version?: string, sentences: PreviewSentence[] } => !!s && typeof s === 'object' && 'source' in s
	if (list.every(grouped)) return list.map(group => ({ ...group, sentences: group.sentences.map(sentenceText) }))
	return [{ sentences: list.map(s => sentenceText(s as PreviewSentence)) }]
}

const download = (name: string, value: unknown) => {
	const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
	const link = document.createElement('a')
	link.href = url
	link.download = name
	document.body.appendChild(link)
	link.click()
	link.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * The commands of a schema or, with `stageName`, of one of its stages (docs/DATA_GATEWAY_ADMIN_PLAN.md §3.4, §4): fetch and export run at once as a
 * job; push, drop and import first show what they will do (the sentences by source, the rows of each entity) and run
 * exactly that. The last jobs, with their result.
 */
export const CommandsPanel: React.FC<CommandsPanelProps> = ({ admin, schema, canSave = false, locale, pollMs = 1000, canBuild = false, title, children, onChosen, scopeRevision, stageName, editRequest, described, api, theme, revision }) => {
	// the form of a command that needs a file (import) or a choice (build)
	const [form, setForm] = useState<'import' | 'build'>()
	const [built, setBuilt] = useState<{ path: string, written?: string }[]>()
	const m = adminMessagesOf(locale)
	const [tab, setTab, showTab] = useRecentTab<'information' | 'rules' | 'config' | 'actions' | 'backups'>(!children ? ['actions'] : stageName ? ['information', 'rules', 'config', 'actions', ...(api?.stageBackups ? ['backups' as const] : [])] : ['information', 'actions'], children ? 'information' : 'actions')
	const [bar, setBar] = useState<HTMLElement | null>(null)
	useEffect(() => { if (editRequest !== undefined) showTab('information') }, [editRequest])
	const [summary, setSummary] = useState<CommandsSummary>()
	const [chosenStage, setStage] = useState('')
	const stage = stageName ?? chosenStage
	const [jobs, setJobs] = useState<Job[]>([])
	const [open, setOpen] = useState<Job>()
	const [preview, setPreview] = useState<CommandPreview>()
	const [data, setData] = useState<unknown>()
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)
	// what it works with in the schema (docs/DATA_GATEWAY_AUTHORIZATION.md §4): its role of λORM and its stage, chosen
	// among its own; a gateway without them, the stages of the schema
	const [scope, setScope] = useState<SchemaScope>()
	const loadScope = useCallback(async () => {
		if (!admin.scope || stageName) return
		try {
			const now = await admin.scope(schema)
			setScope(now)
			if (now.stage) setStage(now.stage)
		} catch { setScope(undefined) }
	}, [admin, schema, stageName])
	useEffect(() => { loadScope() }, [loadScope, scopeRevision])
	const choose = (choice: { view?: string, stage?: string }) => attempt(async () => {
		if (!admin.choose) return
		await admin.choose(schema, choice)
		setPreview(undefined)
		await loadScope()
		onChosen?.()
	})
	const views = [...(scope?.views ?? [])].sort((a, b) => a.localeCompare(b))

	const refresh = useCallback(async () => {
		try {
			const all = await admin.jobs(schema)
			const list = stageName ? all.filter(j => j.stage === stageName) : all
			setJobs(list)
			if (open && open.status === 'running') {
				const now = list.find(j => j.id === open.id)
				if (now && now.status !== 'running') setOpen(await admin.job(schema, now.id))
			}
		} catch { /* the next time */ }
	}, [admin, schema, stageName, open])

	useEffect(() => {
		admin.commands(schema).then(s => { setSummary(s); setStage(current => current || (s.stages[0] ?? '')) }, e => setError(e?.message ?? String(e)))
		refresh()
	}, [admin, schema])

	// while a job runs, its end is asked for
	const anyRunning = jobs.some(j => j.status === 'running')
	useEffect(() => {
		if (!anyRunning || pollMs <= 0) return
		const timer = setInterval(refresh, pollMs)
		return () => clearInterval(timer)
	}, [anyRunning, pollMs, refresh])

	const attempt = async (action: () => Promise<void>) => {
		setBusy(true)
		setError(undefined)
		try { await action() } catch (e: any) { setError(e?.message ?? String(e)) } finally { setBusy(false) }
	}

	const start = (command: CommandName, body: Record<string, unknown> = {}) => attempt(async () => {
		setBuilt(undefined)
		const answer = await admin.runCommand(schema, command, { stage: stage || undefined, ...body }) as Job
		setPreview(undefined)
		if ((answer as any).id) {
			setOpen(answer)
			await refresh()
		} else {
			setOpen({ id: 'version', schema, command, status: 'done', credential: '', startedAt: new Date().toISOString(), result: answer })
		}
	})

	const ask = (command: CommandName, extra: { version?: string } = {}) => attempt(async () => {
		const body = command === 'import' ? { data } : extra
		setBuilt(undefined)
		setPreview(await admin.previewCommand(schema, command, { stage: stage || undefined, ...body }))
	})

	const chooseFile = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0]
		e.target.value = ''
		if (!file) return
		file.text().then(text => { setData(JSON.parse(text)); setError(undefined) }).catch(err => setError(String(err?.message ?? err)))
	}

	const waits = busy || anyRunning
	const item = (key: string, name: string, icon: React.ReactNode, onRun: () => void, asks = false, command = key as CommandName): ActionItem =>
		({ key, name, icon, onRun, asks, text: (m as any)[`cmd_${key}`], allowed: !summary || !!summary.can[command], disabled: !summary || waits })
	const ofBackups = useBackupActions({ api, schema, owner: stageName ? { stage: stageName } : undefined, locale, revision, onBackups: () => showTab('backups') })
	const ownActions: ActionItem[] = stageName
		? [
			item('fetch', 'fetch', <Icons.compare size={18} />, () => start('fetch')),
			item('push', 'push', <Icons.push size={18} />, () => ask('push'), true),
			item('pull', 'pull', <Icons.pull size={18} />, () => ask('pull'), true),
			item('drop', 'drop', <Icons.drop size={18} />, () => ask('drop'), true),
			item('export', 'export', <Icons.exportData size={18} />, () => start('export')),
			...(canSave ? [item('exportSave', 'export → data/', <Icons.saveData size={18} />, () => start('export', { save: true }), false, 'export')] : []),
			item('import', 'import', <Icons.importData size={18} />, () => setForm('import'), true),
			item('seed', 'seed', <Icons.seed size={18} />, () => ask('seed'), true),
			item('migrations', 'migrations', <Icons.migrations size={18} />, () => start('migrations'))
			]
		: [
			item('test', 'test', <Icons.test size={18} />, () => start('test', { queries: true })),
			...(canBuild ? [{ ...item('build', 'build', <Icons.code size={18} />, () => setForm('build'), true), allowed: true, disabled: busy }] : []),
			{ ...item('version', 'version', <Icons.info size={18} />, () => start('version')), disabled: !summary || busy }
			]
	const actions = [...ownActions.map(it => ({ ...it, onRun: () => { ofBackups.clear(); it.onRun() } })), ...ofBackups.actions]
	// the rows of a stage, in the Import and the Export of the bar too: what they ask or answer is in its Actions
	const offered = (key: string) => { const it = actions.find(x => x.key === key); return stageName && it?.allowed ? [{ of: 'rows' as const, label: 'JSON', disabled: it.disabled, run: () => { showTab('actions'); it.onRun() } }] : [] }
	useBarItems({ exports: offered('export'), imports: offered('import') })
	// what an action asks or answers goes under it: migrate comes from the list of migrations, an export saved is its own
	const shown = preview?.command ?? (built ? 'build' : open?.command)
	const at = shown === 'migrate' ? 'migrations' : shown === 'export' && open?.file ? 'exportSave' : shown

	const detail = (preview || built || open) && (
		<>
			{built && !preview && (
				<div className="lw-job" role="region" aria-label={m.build}>
					<p className="lw-type">{format(m.written, { n: built.filter(f => f.written === 'created' || f.written === 'updated').length })}</p>
					<ul>{built.map(f => <li key={f.path}><code>{f.path}</code> <span className="lw-type">{f.written}</span></li>)}</ul>
				</div>
			)}
			{preview && (
				<CommandPreviewBox key={preview.previewId} preview={preview} locale={locale} busy={busy} onCancel={() => setPreview(undefined)}
					onRun={({ force, allowDestructive }) => start(preview.command, { previewId: preview.previewId, force, stage: preview.stage, ...(allowDestructive !== undefined ? { allowDestructive } : {}) })} />
			)}
			{open && !preview && !built && (
				<div className="lw-job" role="region" aria-label={`${open.command} ${open.id}`}>
					<p>
						<strong>{open.command}{open.stage ? ` ${open.stage}` : ''}</strong>{' '}
						<span className={open.status === 'failed' ? 'lw-error-text' : 'lw-type'}>{m[open.status]}</span>
						{open.file && <span className="lw-type"> — {format(m.savedIn, { name: open.file })}</span>}
						{open.status === 'done' && open.command === 'export' && open.result !== undefined && (
							<> <button type="button" onClick={() => download(`${schema.replace(/\//g, '_') || 'root'}-${open.stage ?? 'default'}.json`, open.result)}>{m.download}</button></>
						)}
					</p>
					{open.error && <div className="lw-notice" role="alert">{open.error.name}: {open.error.message}</div>}
					{open.status === 'done' && open.command === 'fetch' && Array.isArray(open.result) && open.result.every((x: any) => !x?.entities?.length) && <p>{m.inStep}</p>}
					{open.status === 'done' && open.command === 'migrations' && Array.isArray(open.result) && (
						open.result.length === 0
							? <p>{m.noMigrations}</p>
							: (
								<table className="lw-table" aria-label="migrations">
									<thead><tr><th>{m.migrationVersion}</th><th>{m.migrationSource}</th><th>{m.migrationStatus}</th><th>{m.historyWhen}</th><th>{m.historyWho}</th><th /></tr></thead>
									<tbody>
										{(open.result as Migration[]).map((mig, i, all) => (
											<tr key={`${mig.version}-${mig.source}`}>
												<td><code>{mig.version}</code></td>
												<td>{mig.source}</td>
												<td>{mig.status}</td>
												<td>{new Date(mig.time).toLocaleString()}</td>
												<td>{mig.actor?.credential ?? ''}</td>
												<td>
													{/* back to an applied version that has a later one applied (the first row of each version) */}
													{mig.status === 'applied' && all.findIndex(x => x.version === mig.version) === i && all.some(x => x.status === 'applied' && x.version > mig.version) &&
														<button type="button" disabled={!summary?.can.migrate || waits} title={m.cmd_migrate} onClick={() => ask('migrate', { version: mig.version })}>{m.migrateTo}</button>}
												</td>
											</tr>
										))}
									</tbody>
								</table>
								)
					)}
					{open.status === 'done' && open.command === 'test' && !!open.result && <TestReport m={m} result={open.result as TestResult} />}
					{open.status === 'done' && open.result !== undefined && open.command !== 'migrations' && open.command !== 'test' && <pre className="lw-sentences">{toYaml(open.result).slice(0, 20000)}</pre>}
				</div>
			)}
		</>
	)

	// what it works with, in its information: the view, a role of it among the person's own (the option view is both:
	// view.role) and a stage of that role
	const t = informationMessagesOf(locale)
	const all = (views.length ? views : scope?.view ? [scope.view] : []).map(name => ({ name, ...viewRoleOf(name) }))
	const current = viewRoleOf(scope?.view ?? '')
	const roles = all.filter(v => v.view === current.view && v.role)
	const works = !stageName && (
		<>
			{scope?.view && admin.choose && (
				<>
					<label className="lw-form-field"><span>{m.viewChoice}</span>
						{/* another view: with the same role when it is there too, else its first one */}
						<select aria-label="view" value={current.view} disabled={busy} onChange={e => {
							const of = all.filter(v => v.view === e.target.value)
							choose({ view: (of.find(v => v.role === current.role) ?? of[0]).name })
						}}>
							{[...new Set(all.map(v => v.view))].map(v => <option key={v} value={v}>{v}</option>)}
						</select>
					</label>
					<label className="lw-form-field"><span>{t.role}</span>
						<select aria-label="role" value={current.role} disabled={busy || roles.length === 0} onChange={e => choose({ view: roles.find(v => v.role === e.target.value)!.name })}>
							{roles.map(v => <option key={v.role} value={v.role}>{v.role}</option>)}
						</select>
					</label>
				</>
			)}
			<label className="lw-form-field"><span>{m.stage}</span>
				<select aria-label="stage" value={stage} disabled={busy} onChange={e => {
					setStage(e.target.value)
					setPreview(undefined)
					// what it works with: the stage of its role it chose, kept in its session
					if (scope?.view && admin.choose) choose({ view: scope.view, stage: e.target.value })
				}}>
					{(scope?.stages?.length ? scope.stages : summary?.stages ?? []).map(s => <option key={s} value={s}>{s}</option>)}
				</select>
			</label>
		</>
	)
	const inForm = described ?? !!children
	// the tabs of its form; the others are not part of it
	const formTab = tab === 'actions' || tab === 'backups' ? undefined : tab

	return (
		<section className="lw-commands" aria-label={`${m.commands} — ${schema || '/'}`}>
			<div className="lw-header">
				<div className="lw-title-row"><h2 className="lw-title">{title ?? m.commands}</h2></div>
				{children && (
					<div className="lw-toolbar" role="tablist" aria-label={title ?? m.commands}>
						{(stageName ? ['information', 'rules', 'config', 'actions', ...(api?.stageBackups ? ['backups'] as const : [])] as const : ['information', 'actions'] as const).map(key => (
							<button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'lw-active' : ''} onClick={() => setTab(key)}>
								{key === 'information' ? <Icons.info size={14} /> : key === 'rules' ? <Icons.mappings size={14} /> : key === 'config' ? <Icons.config size={14} /> : key === 'backups' ? <Icons.exportData size={14} /> : <Icons.run size={14} />}{key === 'information' ? sourceMessagesOf(locale).information : key === 'rules' ? m.rules : key === 'config' ? m.viewConfig : key === 'backups' ? backupMessagesOf(locale).title : m.actions}
							</button>
						))}
					</div>
				)}
				<span className="lw-form-bar" ref={setBar} />
			</div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{!inForm && (tab === 'information' || !children) && works}
			{/* kept while the actions are seen: a form half written stays */}
			{children && <div hidden={!formTab}><FormPlaceContext.Provider value={{ bar, show: () => showTab(formTab ?? 'information'), part: stageName ? formTab ?? 'information' : undefined, works }}>{children}</FormPlaceContext.Provider></div>}
			{form === 'build' && <BuildDialog admin={admin} schema={schema} locale={locale} onClose={() => setForm(undefined)} onBuilt={setBuilt} />}
			{form === 'import' && (
				<Modal title="import…" onClose={() => setForm(undefined)}>
					<div className="lw-form">
						<label>{m.chooseExport}<input type="file" accept="application/json,.json" aria-label={m.chooseExport} onChange={chooseFile} /></label>
						<div className="lw-form-actions">
							<button type="button" onClick={() => setForm(undefined)}>{m.cancel}</button>
							<button type="button" className="lw-primary" disabled={busy || data === undefined} onClick={() => { setForm(undefined); ask('import') }}>{m.preview}</button>
						</div>
					</div>
				</Modal>
			)}
			{tab === 'backups' && stageName && api?.stageBackups && (
				<StageBackupsPanel admin={admin} api={api} backups={api.stageBackups} schema={schema} stage={stageName} theme={theme} locale={locale} revision={revision} />
			)}
			{tab === 'actions' && (
				<>
					<ActionList actions={actions} at={ofBackups.at ?? at} detail={ofBackups.detail ?? detail} locale={locale} />
					<h4>{m.jobs}</h4>
					{jobs.length === 0
						? <p className="lw-type">{m.noJobs}</p>
						: (
							<table className="lw-table lw-jobs">
								<tbody>
									{jobs.map(job => (
										<tr key={job.id} onClick={() => admin.job(schema, job.id).then(found => { ofBackups.clear(); setBuilt(undefined); setPreview(undefined); setOpen(found) }, () => undefined)} className={open?.id === job.id ? 'lw-active' : undefined}>
											<td>{job.command}</td>
											<td>{job.stage ?? ''}</td>
											<td className={job.status === 'failed' ? 'lw-error-text' : undefined}>{m[job.status]}</td>
											<td>{job.credential}</td>
											<td>{new Date(job.startedAt).toLocaleString()}</td>
										</tr>
									))}
								</tbody>
							</table>
							)}
				</>
			)}
		</section>
	)
}

export { PREVIEWED }

export interface CommandPreviewBoxProps {
	preview: CommandPreview
	locale?: string
	busy?: boolean
	onCancel: () => void
	/** run what it shows: force (push, drop: on, even if a sentence fails); allowDestructive, when it has destructive sentences */
	onRun: (options: { force: boolean, allowDestructive?: boolean }) => void
	/** what drop asks to type to confirm it (the stage; the diagram of a source: the source) */
	confirmName?: string
	/** instead of its sentences (the diagram of a source: push by entity, with a check on each) */
	sentences?: React.ReactNode
	/** it can't run yet (nothing chosen) */
	disabled?: boolean
	/** said before its actions (what push doesn't resolve) */
	notice?: React.ReactNode
}

/** The lines of the lambdaORM.yaml that change, with those around them */
export const SchemaDiff: React.FC<{ diff: NonNullable<CommandPreview['diff']>, locale?: string }> = ({ diff, locale }) => (
	<>
		<p className="lw-type">{format(adminMessagesOf(locale).linesChanged, { added: diff.added, removed: diff.removed })}</p>
		{diff.hunks.map((hunk, i) => (
			<pre key={i} className="lw-sentences lw-diff" aria-label={`@@ ${hunk.oldStart} ${hunk.newStart} @@`}>
				{hunk.lines.map((line, n) => <span key={n} className={line.op === '+' ? 'lw-diff-add' : line.op === '-' ? 'lw-diff-remove' : undefined}>{`${line.op}${line.text}`}</span>)}
			</pre>
		))}
	</>
)

/**
 * What a command will do, and its confirmation (docs/DATA_GATEWAY_ADMIN_PLAN.md §4): the diff of the lambdaORM.yaml
 * (pull, introspect, incorporate), the rows of each entity (import), the sentences by source; what can lose data runs only
 * when it is allowed, and drop asks to type what it drops.
 */
export const CommandPreviewBox: React.FC<CommandPreviewBoxProps> = ({ preview, locale, busy = false, onCancel, onRun, confirmName, sentences, disabled = false, notice }) => {
	const m = adminMessagesOf(locale)
	const [force, setForce] = useState(false)
	// push, migrate: the changes that can lose data run only when the user allows them
	const [allowDestructive, setAllowDestructive] = useState(false)
	const [typed, setTyped] = useState('')
	const destructive = preview.destructive ?? []
	const toType = confirmName ?? preview.stage
	const confirmable = !disabled && (preview.command !== 'drop' || typed === toType) && (destructive.length === 0 || allowDestructive) &&
		(preview.command !== 'seed' || (preview.files ?? []).length > 0)
	return (
		<div className="lw-preview" role="region" aria-label={format(m.willRun, { name: preview.command, stage: preview.stage })}>
			<p><strong>{format(preview.diff ? m.schemaChanges : m.willRun, { name: preview.command, stage: preview.stage })}</strong>{preview.source && <span className="lw-type"> · source {preview.source}</span>}</p>
			{preview.diff && <SchemaDiff diff={preview.diff} locale={locale} />}
			{preview.command === 'incorporate' && <p className="lw-type">{m.incorporateNote}</p>}
			{preview.command === 'seed' && ((preview.files ?? []).length
				? <><p>{m.seedFiles}</p><ul>{preview.files!.map(f => <li key={f}><code>{f}</code></li>)}</ul></>
				: <p>{m.noSeed}</p>)}
			{sentences ?? ((preview.diff && !preview.rows) || preview.command === 'seed' ? null : preview.rows
				? (
					<table className="lw-table"><caption>{m.rowsToWrite}</caption><tbody>
						{Object.entries(preview.rows).map(([entity, n]) => <tr key={entity}><td>{entity}</td><td>{n}</td></tr>)}
					</tbody></table>
					)
				: sentencesOf(preview).every(g => g.sentences.length === 0)
					? <p>{m.nothingToRun}</p>
					: sentencesOf(preview).map((group, i) => (
						<div key={i}>
							{group.source && <div className="lw-type">{group.source}{group.version ? ` · ${group.version}` : ''}</div>}
							<pre className="lw-sentences">{group.sentences.join(';\n\n')}{group.sentences.length ? ';' : ''}</pre>
						</div>
					)))}
			{destructive.length > 0 && (
				<div className="lw-notice" role="alert">
					<p>{m.destructive}</p>
					<ul>{destructive.map((d, i) => <li key={i}><span className="lw-type">{d.source}</span> {d.reason}</li>)}</ul>
					<label><input type="checkbox" checked={allowDestructive} onChange={e => setAllowDestructive(e.target.checked)} /> {m.allowDestructive}</label>
				</div>
			)}
			{notice}
			{['push', 'drop'].includes(preview.command) && <label className="lw-type"><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} /> {m.force}</label>}
			{preview.command === 'drop' && <label>{format(m.typeStage, { name: toType })} <input aria-label="confirm stage" value={typed} onChange={e => setTyped(e.target.value)} /></label>}
			<div className="lw-actions">
				<button type="button" onClick={onCancel}>{m.cancel}</button>
				<button type="button" className="lw-danger" disabled={!confirmable || busy}
					onClick={() => onRun({ force, ...(destructive.length ? { allowDestructive } : {}) })}>{format(m.runNamed, { name: preview.command })}</button>
			</div>
		</div>
	)
}
