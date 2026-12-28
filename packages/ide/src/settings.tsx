import React, { useCallback, useEffect, useRef, useState } from 'react'
import { CodeEditor, StorageFields } from '@lambdaorm/ui'
import { Download, GitPullRequestArrow, PlugZap, Plus, RefreshCw, Trash2, Upload, UploadCloud } from 'lucide-react'
import { PersistConnectionPage, PersistPage, StateConfigPage } from './administration'
import { ManagementClient } from './management'
import { PageTools, useItemActions } from './pageBar'
import { settingsTextsOf } from './settingsTexts'
import { usePrefs } from './shared'

/*
 * The settings of a gateway (docs/SETTINGS.md): its configuration as one thing (seen, edited, in a repository of git, in a
 * .zip), the storages where it keeps files, and where the values of its variables are.
 */

// ─── what the gateway says ──────────────────────────────────────────────────

interface Information {
	version: string
	file: string
	writable: boolean
	workspacePath?: string | null
	secrets?: string | null
	storages: number
	repository?: { url: string, branch: string, folder?: string | null } | null
	schemas: { path: string, status: string, file: string }[]
	restart: string[]
	plainSecrets: string[]
}

type Written = Record<string, unknown>
interface StoragePath { name: string, path: string }
interface ListedStorage { storage: Written & { name: string, type: string, description?: string, paths?: StoragePath[] }, usedBy?: { source: string, path: string }[] }
/** schema null: of the configuration of the gateway; restart: it changed, and what uses it is read when the gateway starts */
interface Variable { name: string, schema: string | null, from: 'file' | 'environment' | '.env' | null, changed: string | null, restart: boolean }
/** place: the folder where the deployment leaves the secrets, if it does; unused: the ones there that nothing names */
interface Variables { variables: Variable[], unused: string[], place: string | null }
interface FileChange { path: string, kind: 'add' | 'change' | 'remove', added?: number, removed?: number }
interface Preview { id: string, changes: FileChange[], untouchedSchemas: string[], missingVariables: { name: string, in: string }[], problems: string[] }
interface PushPreview { changes: FileChange[], credentials: string[], ahead: boolean, url: string, branch: string }
interface Applied { schemas: { path: string, status: string, error?: string | null }[], restart: string[], kept: string }
interface Tested { ok: boolean, error?: string | null, branch?: boolean }

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
const errorOf = (e: unknown): string => e instanceof Error ? e.message : String(e)

const call = async <T, >(client: ManagementClient, method: string, path: string, body?: unknown): Promise<T> => {
	const file = body instanceof Blob
	const response = await client.fetch(`${client.base}/admin${path}`, {
		method,
		...(body !== undefined ? { headers: { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }, body: file ? body : JSON.stringify(body) } : {})
	})
	if (!response.ok) throw new Error((await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`)
	return response.json()
}

/** Something of the gateway, read again when asked */
const useRead = <T, >(client: ManagementClient, path: string | undefined, refresh = 0) => {
	const [value, setValue] = useState<T>()
	const [error, setError] = useState<string>()
	const [n, setN] = useState(0)
	useEffect(() => {
		if (!path) return undefined
		let alive = true
		call<T>(client, 'GET', path).then(v => { if (alive) { setValue(v); setError(undefined) } }, e => { if (alive) setError(errorOf(e)) })
		return () => { alive = false }
	}, [client, path, refresh, n])
	return { value, error, reload: useCallback(() => setN(x => x + 1), []) }
}

/** What is being done, and how it went */
const useWork = () => {
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const run = async (task: () => Promise<string | undefined | void>): Promise<boolean> => {
		setBusy(true)
		setError(undefined)
		setNotice(undefined)
		try { setNotice(await task() || undefined); return true } catch (e) { setError(errorOf(e)); return false } finally { setBusy(false) }
	}
	return { busy, error, notice, run }
}

const Said: React.FC<{ errors: (string | undefined)[], notice?: string }> = ({ errors, notice }) => (
	<>
		{errors.filter(Boolean).map(e => <div key={e} className="dg-error" role="alert">{e}</div>)}
		{notice && <div className="dg-ok" role="status">{notice}</div>}
	</>
)

const useTexts = () => settingsTextsOf(usePrefs().locale)

/** the names of the variables that have a value for the configuration, to suggest them */
const useVariableNames = (client: ManagementClient): string[] | undefined => {
	const { value } = useRead<Variables>(client, '/settings/variables')
	return value && [...new Set([...value.variables.filter(v => v.schema === null && v.from).map(v => v.name), ...value.unused])]
}

const Field: React.FC<{ label: string, value: string, placeholder?: string, disabled?: boolean, onChange: (value: string) => void }> = ({ label, value, placeholder, disabled, onChange }) => (
	<label>
		{label}
		<input aria-label={label} value={value} placeholder={placeholder} disabled={disabled} spellCheck={false} autoComplete="off" onChange={e => onChange(e.target.value)} />
	</label>
)

// ─── Settings ───────────────────────────────────────────────────────────────

const TABS = ['information', 'config', 'repository', 'persist', 'actions'] as const
type Tab = typeof TABS[number]
const PERSIST_VIEWS = ['where', 'connection', 'mapping'] as const
type PersistView = typeof PERSIST_VIEWS[number]

/** Where the gateway keeps its administration: which database it is, moving it to another one, and the mapping of its tables */
const PersistTab: React.FC<{ client: ManagementClient, theme: 'light' | 'dark', view: PersistView, canEdit: boolean, onView: (view: PersistView) => void }> = ({ client, theme, view, canEdit, onView }) => {
	const s = useTexts()
	const { t } = usePrefs()
	const labels: Record<PersistView, string> = { where: s.information, connection: t.persistConnectionTitle, mapping: 'Mapping' }
	return (
		<>
			<div className="dg-form-actions" role="group" aria-label={t.persistTitle}>
				{PERSIST_VIEWS.map(x => <button key={x} type="button" aria-pressed={view === x} className={view === x ? 'dg-selected' : ''} onClick={() => onView(x)}>{labels[x]}</button>)}
			</div>
			{view === 'where' && <PersistPage client={client} />}
			{view === 'connection' && <PersistConnectionPage client={client} canEdit={canEdit} />}
			{view === 'mapping' && <StateConfigPage client={client} theme={theme} canEdit={canEdit} />}
		</>
	)
}

/** Settings: its information, its configuration as YAML, its repository, where its administration is kept, and the actions over all its files */
export const SettingsPage: React.FC<{ client: ManagementClient, theme: 'light' | 'dark', permissions: string[], onChanged: () => void }> = ({ client, theme, permissions, onChanged }) => {
	const s = useTexts()
	const { t } = usePrefs()
	const has = (permission: string) => permissions.includes(permission)
	const [settings, whole] = [has('settings'), has('roles')]
	const tabs = TABS.filter(x => x === 'persist' ? whole || has('persist') : settings)
	const [chosen, setTab] = useState<Tab>('information')
	const tab = tabs.includes(chosen) ? chosen : tabs[0]
	const [view, setView] = useState<PersistView>('where')
	const information = useRead<Information>(client, settings ? '/settings' : undefined)
	const changed = () => { information.reload(); onChanged() }
	const labels: Record<Tab, string> = { information: s.information, config: t.stateConfigTitle, repository: s.repository, persist: t.persistTitle, actions: s.actions }
	const refused = <p className="dg-muted">{s.needsRoles}</p>
	return (
		<div className={`dg-pane ${tab === 'config' || (tab === 'persist' && view === 'mapping') ? 'dg-pane-editor' : ''}`}>
			<h2>{s.settings}</h2>
			<div className="lw-toolbar" role="tablist" aria-label={s.settings}>
				{tabs.map(x => <button key={x} type="button" role="tab" aria-selected={tab === x} className={tab === x ? 'lw-active' : ''} onClick={() => setTab(x)}>{labels[x]}</button>)}
			</div>
			{information.error && <div className="dg-error" role="alert">{information.error}</div>}
			{information.value && !information.value.writable && <div className="dg-error" role="note">{s.readOnly}</div>}
			{!!information.value?.restart.length && <p role="note">{fill(s.restart, { names: information.value.restart.join(', ') })}</p>}
			{tab === 'information' && information.value && <InformationTab information={information.value} />}
			{tab === 'config' && (whole ? <ConfigTab client={client} theme={theme} editable={!!information.value?.writable} onChanged={changed} /> : refused)}
			{tab === 'repository' && <RepositoryTab client={client} onChanged={changed} />}
			{tab === 'persist' && <PersistTab client={client} theme={theme} view={view} canEdit={has('persist')} onView={setView} />}
			{tab === 'actions' && (whole ? <ActionsTab client={client} repository={!!information.value?.repository} onChanged={changed} /> : refused)}
		</div>
	)
}

const InformationTab: React.FC<{ information: Information }> = ({ information: i }) => {
	const s = useTexts()
	const rows: [string, React.ReactNode][] = [
		[s.version, i.version],
		[s.file, <code key="f">{i.file}</code>],
		[s.workspaces, i.workspacePath ? <code>{i.workspacePath}</code> : s.none],
		[s.repository, i.repository ? `${i.repository.url} · ${i.repository.branch}${i.repository.folder ? ` · ${i.repository.folder}` : ''}` : s.none],
		[s.secrets, i.secrets ? <code>{i.secrets}</code> : s.noSecrets],
		[s.storages, i.storages]
	]
	return (
		<>
			<div className="dg-table-scroll">
				<table className="dg-table" aria-label={s.information}>
					<tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody>
				</table>
			</div>
			{i.plainSecrets.length > 0 && <p role="note">{fill(s.plainSecrets, { names: i.plainSecrets.join(', ') })}</p>}
			<h3>{s.schemas}</h3>
			<div className="dg-table-scroll">
				<table className="dg-table" aria-label={s.schemas}>
					<tbody>{i.schemas.map(x => <tr key={x.path}><th scope="row">{x.path || '/'}</th><td>{x.status}</td><td><code>{x.file}</code></td></tr>)}</tbody>
				</table>
			</div>
		</>
	)
}

const ConfigTab: React.FC<{ client: ManagementClient, theme: 'light' | 'dark', editable: boolean, onChanged: () => void }> = ({ client, theme, editable, onChanged }) => {
	const s = useTexts()
	const { t } = usePrefs()
	const read = useRead<{ text: string, version: string }>(client, '/settings/config')
	const [text, setText] = useState<string>()
	const work = useWork()
	useEffect(() => { if (read.value) setText(read.value.text) }, [read.value])
	const save = () => work.run(async () => {
		await call(client, 'PUT', '/settings/config', { text, version: read.value!.version })
		read.reload()
		onChanged()
		return s.saved
	})
	const bar = useItemActions({
		name: t.stateConfigTitle, draft: text, saved: read.value?.text, busy: work.busy, valid: !!text,
		...(editable ? { onSave: save, onCancel: () => setText(read.value?.text) } : {})
	})
	return (
		<>
			{bar}
			<p className="dg-muted">{s.configNote}</p>
			<Said errors={[read.error, work.error]} notice={work.notice} />
			{text !== undefined && <CodeEditor value={text} onChange={editable ? setText : () => undefined} language="yaml" readOnly={!editable} height="fill" theme={theme} ariaLabel="data-gateway.config.yaml" />}
		</>
	)
}

const REPOSITORY = { url: '', branch: 'main', folder: '', username: '', password: '' }
/** what is written: without what is empty */
const writtenOf = (values: Record<string, string>): Written => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))

const RepositoryTab: React.FC<{ client: ManagementClient, onChanged: () => void }> = ({ client, onChanged }) => {
	const s = useTexts()
	const read = useRead<{ repository: Partial<typeof REPOSITORY> | null }>(client, '/settings/repository')
	const saved = { ...REPOSITORY, ...read.value?.repository }
	const [draft, setDraft] = useState<typeof REPOSITORY>()
	const work = useWork()
	useEffect(() => { if (read.value) setDraft({ ...REPOSITORY, ...read.value.repository }) }, [read.value])
	const there = !!read.value?.repository
	const write = (method: 'PUT' | 'DELETE') => work.run(async () => {
		await call(client, method, '/settings/repository', method === 'PUT' ? writtenOf(draft!) : undefined)
		read.reload()
		onChanged()
		return s.saved
	})
	const test = () => work.run(async () => {
		const found = await call<Tested>(client, 'POST', '/settings/repository/test', writtenOf(draft!))
		if (!found.ok) throw new Error(found.error ?? '')
		return found.branch ? s.testOk : s.noBranch
	})
	const bar = useItemActions({
		name: s.repository, draft, saved: read.value ? saved : draft, busy: work.busy, valid: !!draft?.url.trim(),
		onSave: () => write('PUT'), onCancel: () => setDraft(saved), ...(there ? { onRemove: () => { void write('DELETE') } } : {})
	})
	const field = (key: keyof typeof REPOSITORY, label: string, placeholder?: string) =>
		<Field label={label} value={draft![key]} placeholder={placeholder} disabled={work.busy} onChange={value => setDraft({ ...draft!, [key]: value })} />
	return (
		<>
			{bar}
			<PageTools tools={[{ label: s.test, icon: PlugZap, run: () => { void test() }, disabled: work.busy || !draft?.url.trim() }]} />
			<p className="dg-muted">{s.repositoryNote}</p>
			<Said errors={[read.error, work.error]} notice={work.notice} />
			{draft && (
				<form className="dg-form" aria-label={s.repository} onSubmit={e => e.preventDefault()}>
					{field('url', 'URL', 'https://github.com/acme/gateway.git')}
					{field('branch', s.branch, 'main')}
					{field('folder', s.folder, 'gateways/production')}
					{field('username', s.user, 'git')}
					{field('password', s.passwordVariable, '$GIT_TOKEN')}
				</form>
			)}
		</>
	)
}

/** The files that change, each with its lines */
const Changes: React.FC<{ changes: FileChange[] }> = ({ changes }) => {
	const s = useTexts()
	if (!changes.length) return <p className="dg-muted">{s.noChanges}</p>
	return (
		<div className="dg-table-scroll">
			<table className="dg-table" aria-label={s.changes}>
				<tbody>
					{changes.map(c => (
						<tr key={c.path}><td>{s[c.kind]}</td><td><code>{c.path}</code></td><td className="dg-muted">{c.added !== undefined && `+${c.added} −${c.removed ?? 0}`}</td></tr>
					))}
				</tbody>
			</table>
		</div>
	)
}

const ActionsTab: React.FC<{ client: ManagementClient, repository: boolean, onChanged: () => void }> = ({ client, repository, onChanged }) => {
	const s = useTexts()
	const { t } = usePrefs()
	const work = useWork()
	const input = useRef<HTMLInputElement>(null)
	const [preview, setPreview] = useState<Preview>()
	const [push, setPush] = useState<PushPreview>()
	const [message, setMessage] = useState('')
	const [replace, setReplace] = useState(false)
	const [applied, setApplied] = useState<Applied>()
	const start = (task: () => Promise<string | undefined | void>) => {
		setPreview(undefined)
		setPush(undefined)
		setApplied(undefined)
		setReplace(false)
		void work.run(task)
	}
	const download = async () => {
		const response = await client.fetch(`${client.base}/admin/settings/download`)
		if (!response.ok) throw new Error((await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`)
		const url = URL.createObjectURL(await response.blob())
		const link = document.createElement('a')
		link.href = url
		link.download = 'data-gateway-config.zip'
		link.click()
		setTimeout(() => URL.revokeObjectURL(url), 10_000)
	}
	const apply = () => work.run(async () => {
		const done = await call<Applied>(client, 'POST', `/settings/apply/${preview!.id}`)
		setPreview(undefined)
		setApplied(done)
		onChanged()
		return fill(s.applied, { file: done.kept })
	})
	const send = () => work.run(async () => {
		const { commit } = await call<{ commit: string | null }>(client, 'POST', '/settings/push', { ...(message.trim() ? { message: message.trim() } : {}), replace })
		setPush(undefined)
		setMessage('')
		return commit ? fill(s.pushed, { commit: commit.slice(0, 10) }) : s.noChanges
	})
	const action = (name: string, note: string, Icon: typeof Download, run: () => void, needs = false) => (
		<section className="dg-card dg-settings-action" key={name}>
			<h3>{name}</h3>
			<p>{note}</p>
			{needs && !repository && <p role="note">{s.needsRepository}</p>}
			<div className="dg-card-foot"><button type="button" disabled={work.busy || (needs && !repository)} onClick={run}><Icon size={14} aria-hidden="true" /> {name}</button></div>
		</section>
	)
	const missing = [...new Set(preview?.missingVariables.map(v => v.name))]
	return (
		<>
			<div className="dg-cards">
				{action('Pull', s.pullNote, GitPullRequestArrow, () => start(async () => { setPreview(await call<Preview>(client, 'POST', '/settings/pull')) }), true)}
				{action('Push', s.pushNote, UploadCloud, () => start(async () => { setPush(await call<PushPreview>(client, 'POST', '/settings/push/preview')) }), true)}
				{action('Download', s.downloadNote, Download, () => start(download))}
				{action('Upload', s.uploadNote, Upload, () => input.current?.click())}
			</div>
			<input ref={input} type="file" hidden accept=".zip,.yaml,.yml" aria-label="Upload" onChange={e => {
				const file = e.target.files?.[0]
				// the same file can be chosen again
				e.target.value = ''
				if (file) start(async () => { setPreview(await call<Preview>(client, 'POST', '/settings/upload', file)) })
			}} />
			<Said errors={[work.error]} notice={work.notice} />
			{applied?.schemas.filter(x => x.error).map(x => <div key={x.path} className="dg-error" role="alert">{x.path || '/'}: {x.error}</div>)}
			{preview && (
				<section className="dg-card dg-settings-preview" aria-label={s.changes}>
					<h3>{s.changes}</h3>
					<Changes changes={preview.changes} />
					{preview.problems.map(p => <div key={p} className="dg-error" role="alert">{p}</div>)}
					{missing.length > 0 && <p role="note">{fill(s.missingVariables, { names: missing.join(', ') })}</p>}
					{preview.untouchedSchemas.length > 0 && <p>{fill(s.untouched, { names: preview.untouchedSchemas.map(p => p || '/').join(', ') })}</p>}
					<div className="dg-form-actions">
						<button type="button" disabled={work.busy} onClick={() => setPreview(undefined)}>{t.cancel}</button>
						{preview.changes.length > 0 && <button type="button" className="dg-primary" disabled={work.busy || preview.problems.length > 0} onClick={() => { void apply() }}>{s.apply}</button>}
					</div>
				</section>
			)}
			{push && (
				<section className="dg-card dg-settings-preview" aria-label={s.changes}>
					<h3>{push.url} · {push.branch}</h3>
					<Changes changes={push.changes} />
					{push.credentials.length > 0 && <div className="dg-error" role="alert">{fill(s.plainSecrets, { names: push.credentials.join(', ') })}</div>}
					{push.ahead && (
						<div className="dg-error" role="alert">{s.ahead}
							<label className="dg-check"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> {s.replaceThem}</label>
						</div>
					)}
					{push.changes.length > 0 && <div className="dg-form"><Field label={s.message} value={message} disabled={work.busy} onChange={setMessage} /></div>}
					<div className="dg-form-actions">
						<button type="button" disabled={work.busy} onClick={() => setPush(undefined)}>{t.cancel}</button>
						{push.changes.length > 0 && <button type="button" className="dg-primary" disabled={work.busy || push.credentials.length > 0 || (push.ahead && !replace)} onClick={() => { void send() }}>Push</button>}
					</div>
				</section>
			)}
		</>
	)
}

// ─── Storages ───────────────────────────────────────────────────────────────

const readStorages = async (client: ManagementClient) => (await call<{ storages: ListedStorage[] }>(client, 'GET', '/storages')).storages

/** the names of the storages of a gateway, for its tree */
export const loadStorages = async (client: ManagementClient): Promise<string[]> => (await readStorages(client)).map(x => x.storage.name)

export const StoragesPage: React.FC<{ client: ManagementClient, refresh: number, onOpen: (name: string) => void, onAdd: () => void }> = ({ client, refresh, onOpen, onAdd }) => {
	const s = useTexts()
	const read = useRead<{ storages: ListedStorage[] }>(client, '/storages', refresh)
	return (
		<div className="dg-pane">
			<h2>{s.storages}</h2>
			<PageTools tools={[{ label: s.newStorage, icon: Plus, run: onAdd }]} />
			<p className="dg-muted">{s.storagesNote}</p>
			<Said errors={[read.error]} />
			{read.value && (read.value.storages.length === 0
				? <button type="button" onClick={onAdd}>{s.newStorage}</button>
				: (
					<div className="dg-table-scroll">
						<table className="dg-table" aria-label={s.storages}>
							<thead><tr><th>{s.name}</th><th>{s.type}</th><th>{s.paths}</th><th>{s.usedBy}</th></tr></thead>
							<tbody>
								{read.value.storages.map(({ storage, usedBy }) => (
									<tr key={storage.name}>
										<td><button type="button" className="lw-link" onClick={() => onOpen(storage.name)}>{storage.name}</button></td>
										<td>{storage.type}</td>
										<td>{(storage.paths ?? []).map(p => p.name).join(', ')}</td>
										<td>{(usedBy ?? []).map(u => u.source).join(', ')}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				))}
		</div>
	)
}

interface StorageDraft { name: string, description: string, how: Written, paths: StoragePath[] }

const draftOf = (storage?: ListedStorage['storage']): StorageDraft => {
	const { name = '', description = '', paths = [], ...how } = storage ?? {} as Partial<ListedStorage['storage']>
	return { name, description, how: storage ? how : { type: 'file' }, paths }
}
const storageOf = (d: StorageDraft): Written => ({ name: d.name.trim(), ...(d.description.trim() ? { description: d.description.trim() } : {}), ...d.how, paths: d.paths.map(p => ({ name: p.name.trim(), path: p.path.trim() })) })

/** A storage: how it is reached, and its paths. Without a name, a new one */
export const StoragePage: React.FC<{ client: ManagementClient, name?: string, refresh: number, onSaved: (name: string) => void, onRemoved: () => void }> = ({ client, name, refresh, onSaved, onRemoved }) => {
	const s = useTexts()
	const { locale } = usePrefs()
	const read = useRead<{ storages: ListedStorage[] }>(client, name === undefined ? undefined : '/storages', refresh)
	const variables = useVariableNames(client)
	const found = read.value?.storages.find(x => x.storage.name === name)
	const [draft, setDraft] = useState<StorageDraft | undefined>(() => name === undefined ? draftOf() : undefined)
	const work = useWork()
	useEffect(() => { if (found) setDraft(draftOf(found.storage)) }, [read.value])
	const save = () => work.run(async () => {
		const storage = storageOf(draft!)
		await call(client, 'PUT', `/storages/${encodeURIComponent(name ?? String(storage.name))}`, storage)
		read.reload()
		onSaved(String(storage.name))
		return s.saved
	})
	const test = () => work.run(async () => {
		const answer = await call<Tested>(client, 'POST', '/storages/test', storageOf(draft!))
		if (!answer.ok) throw new Error(answer.error ?? '')
		return s.testOk
	})
	const remove = () => { void work.run(async () => { await call(client, 'DELETE', `/storages/${encodeURIComponent(name!)}`); onRemoved() }) }
	const bar = useItemActions({
		name: `Storage: ${name ?? ''}`, draft, saved: draftOf(found?.storage), busy: work.busy,
		valid: !!draft?.name.trim() && draft.paths.every(p => p.name.trim() && p.path.trim()),
		onSave: save, onCancel: () => setDraft(draftOf(found?.storage)), ...(found ? { onRemove: remove } : {})
	})
	const set = (patch: Partial<StorageDraft>) => setDraft({ ...draft!, ...patch })
	const setPath = (at: number, patch: Partial<StoragePath>) => set({ paths: draft!.paths.map((p, i) => i === at ? { ...p, ...patch } : p) })
	return (
		<div className="dg-pane">
			<h2>{name === undefined ? s.newStorage : `Storage: ${name}`}</h2>
			{bar}
			<PageTools tools={[{ label: s.test, icon: PlugZap, run: () => { void test() }, disabled: work.busy || !draft?.name.trim() }]} />
			<Said errors={[read.error, work.error]} notice={work.notice} />
			{draft && (
				<form className="dg-form" aria-label="storage" onSubmit={e => e.preventDefault()}>
					<Field label={s.name} value={draft.name} placeholder="archive" disabled={work.busy} onChange={value => set({ name: value })} />
					<Field label={s.description} value={draft.description} disabled={work.busy} onChange={value => set({ description: value })} />
					<StorageFields value={draft.how} name={draft.name || 'storage'} editable={!work.busy} variables={variables} locale={locale} onChange={how => set({ how })} />
					<h3>{s.paths}</h3>
					<p className="dg-muted">{s.pathsNote}</p>
					{draft.paths.map((p, i) => (
						<div key={i} className="dg-form-actions dg-storage-path">
							<input aria-label={`${s.name} ${i + 1}`} placeholder="daily" value={p.name} disabled={work.busy} spellCheck={false} onChange={e => setPath(i, { name: e.target.value })} />
							<input aria-label={`path ${i + 1}`} placeholder="backups/daily" value={p.path} disabled={work.busy} spellCheck={false} onChange={e => setPath(i, { path: e.target.value })} />
							<button type="button" aria-label={fill(s.removePath, { name: p.name })} title={fill(s.removePath, { name: p.name })} disabled={work.busy} onClick={() => set({ paths: draft.paths.filter((_, x) => x !== i) })}><Trash2 size={14} aria-hidden="true" /></button>
						</div>
					))}
					<div className="dg-form-actions"><button type="button" disabled={work.busy} onClick={() => set({ paths: [...draft.paths, { name: '', path: '' }] })}><Plus size={14} aria-hidden="true" /> {s.addPath}</button></div>
				</form>
			)}
			{!!found?.usedBy?.length && <p className="dg-muted">{s.usedBy}: {found.usedBy.map(u => `${u.source} (${u.path})`).join(', ')}</p>}
		</div>
	)
}

// ─── Security › Variables ───────────────────────────────────────────────────

/** The variables of the configuration and of each schema: where each one has its value, and when it changed. Never the value */
export const VariablesPage: React.FC<{ client: ManagementClient }> = ({ client }) => {
	const s = useTexts()
	const { culture } = usePrefs()
	const { value, error, reload } = useRead<Variables>(client, '/settings/variables')
	const when = (iso: string) => new Date(iso).toLocaleString(culture, { dateStyle: 'short', timeStyle: 'medium' })
	const origins: Record<NonNullable<Variable['from']>, string> = { file: s.fromFile, environment: s.fromEnvironment, '.env': s.fromDotEnv }
	const owners = [...new Set(value?.variables.map(v => v.schema))]
	return (
		<div className="dg-pane">
			<h2>{s.variables}</h2>
			<PageTools tools={[{ label: s.refresh, icon: RefreshCw, run: reload }]} />
			<p className="dg-muted">{s.variablesNote}</p>
			<Said errors={[error]} />
			{value && <p className="dg-muted">{value.place ? fill(s.secretsFollowed, { place: value.place }) : s.noSecretsFolder}</p>}
			{owners.map(owner => {
				const title = owner === null ? s.configuration : `Schema: ${owner || '/'}`
				return (
					<React.Fragment key={owner ?? '*'}>
						<h3>{title}</h3>
						<div className="dg-table-scroll">
							<table className="dg-table" aria-label={title}>
								<thead><tr><th>{s.name}</th><th>{s.from}</th><th>{s.lastChange}</th></tr></thead>
								<tbody>
									{value!.variables.filter(v => v.schema === owner).map(v => (
										<tr key={v.name}>
											<td><code>{v.name}</code></td>
											<td className={v.from ? undefined : 'dg-error'}>{v.from ? origins[v.from] : s.notSet}</td>
											<td>{v.changed && when(v.changed)}{v.restart && <> · {s.waitsRestart}</>}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</React.Fragment>
				)
			})}
			{!!value?.unused.length && <p role="note">{fill(s.unusedSecrets, { names: value.unused.join(', ') })}</p>}
		</div>
	)
}
