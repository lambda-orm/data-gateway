import React, { useEffect, useMemo, useState } from 'react'
import { AdminApiPort } from '../application/ports'
import { adminMessagesOf } from '../domain/adminI18n'
import { useTabActions } from './TabActionsContext'
import { informationMessagesOf } from '../domain/informationI18n'
import { fromYaml } from '../domain/results'
import { Icons } from './dialogs'
import { Information, InformationTab, namesFact, namesIn, Fact } from './Information'
import { CodeEditor } from './CodeEditor'
import { useRecentTab } from './useRecentTab'

export interface ProjectFileViewProps {
	admin: AdminApiPort
	schema: string
	/** the file, as application.projects[].file (or infrastructure.views[].file) of the lambdaORM.yaml says it */
	file: string
	/** what the file is of: a project (by default), or a view with its roles */
	of?: 'project' | 'view'
	/** with config.write: Edit and Save */
	writable?: boolean
	theme?: 'light' | 'dark'
	locale?: string
	/** changes when the gateway serves another version: read again (what is being edited stays) */
	revision?: string
	onDirty?: (dirty: boolean) => void
}

/** the elements of a project by their kind, the ones in its folders too */
const elementsOf = (content: unknown): [string, string[]][] => {
	const kinds = new Map<string, string[]>()
	const read = (list: unknown) => {
		for (const element of Array.isArray(list) ? list : []) {
			if (element?.type === 'folder') read(element.content)
			else if (element?.name) kinds.set(String(element.type), [...kinds.get(String(element.type)) ?? [], String(element.name)])
		}
	}
	read(content)
	return [...kinds]
}

const statusOf = (error: any): number | undefined => typeof error?.status === 'number' ? error.status : undefined

/**
 * The file of a project of the application (λORM ≥ 6, docs/info/APPLICATION.md of core): its queries, listeners, tasks
 * and functions in YAML; or the one of a view with its roles. It is edited as the lambdaORM.yaml is (the version read; a
 * conflict shows both). The gateway reloads the schema when it changes.
 */
export const ProjectFileView: React.FC<ProjectFileViewProps> = ({ admin, schema, file, of = 'project', writable = false, theme = 'light', locale, revision, onDirty }) => {
	const m = adminMessagesOf(locale)
	const api: { read?: (schema: string, file: string) => Promise<{ text: string, version: string }>, write?: AdminApiPort['writeProjectFile'] } = of === 'view' ? { read: admin.viewFile, write: admin.writeViewFile } : { read: admin.projectFile, write: admin.writeProjectFile }
	const [base, setBase] = useState<{ text: string, version: string }>()
	const [draft, setDraft] = useState('')
	const [editing, setEditing] = useState(false)
	// what it is, first; its YAML is edited in Config
	const [tab, setTab, showTab] = useRecentTab(['information', 'config'], 'information')
	const startEditing = () => { showTab('config'); setEditing(true) }
	const t = informationMessagesOf(locale)
	const content = useMemo(() => { try { return fromYaml(draft) as any } catch { return undefined } }, [draft])
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const [theirs, setTheirs] = useState<{ text: string, version: string }>()
	const dirty = editing && base !== undefined && draft !== base.text

	useEffect(() => { onDirty?.(dirty) }, [dirty])
	useEffect(() => {
		if (!api.read) return
		let live = true
		api.read.call(admin, schema, file).then(read => {
			if (!live) return
			setBase({ text: read.text, version: read.version })
			if (!editing) setDraft(read.text)
			setError(undefined)
		}, e => { if (live) setError(e?.message ?? String(e)) })
		return () => { live = false }
	}, [admin, schema, file, of, revision])

	const save = async (version = base?.version): Promise<boolean> => {
		if (!api.write || version === undefined) return false
		setSaving(true)
		setError(undefined)
		try {
			const written = await api.write.call(admin, schema, file, draft, version)
			setBase({ text: draft, version: written.version })
			setTheirs(undefined)
			setEditing(false)
			setNotice(m.saved)
			return true
		} catch (e: any) {
			if (statusOf(e) === 412 && e.details?.text !== undefined) setTheirs({ text: e.details.text, version: e.details.version })
			else setError(e?.message ?? String(e))
			return false
		} finally {
			setSaving(false)
		}
	}

	const canWrite = writable && !!api.write
	const cancel = () => { setDraft(base?.text ?? ''); setEditing(false); setTheirs(undefined); setError(undefined) }
	const barred = useTabActions({
		...(canWrite && !editing ? { edit: { run: startEditing, disabled: base === undefined } } : {}),
		...(canWrite && editing ? { save: { run: () => { save() }, disabled: !dirty || saving }, cancel: { run: cancel, disabled: saving } } : {}),
		...(dirty ? { pending: () => save() } : {})
	})

	return (
		<section className="lw-schema-editor lw-project-file" aria-label={`${file} — ${schema || '/'}`}>
			<div className="lw-toolbar">
				<strong>{file}</strong>
				{dirty && <span className="lw-type">• {m.unsaved}</span>}
				<span className="lw-spacer" />
				{!canWrite && <span className="lw-type">{m.readOnlySchema}</span>}
				{!barred && canWrite && !editing && <button type="button" className="lw-primary" onClick={startEditing} disabled={base === undefined}>{m.edit}</button>}
				{!barred && canWrite && editing && (
					<>
						<button type="button" onClick={cancel} disabled={saving}>{m.cancel}</button>
						<button type="button" className="lw-primary" onClick={() => save()} disabled={!dirty || saving}>{saving ? m.saving : m.save}</button>
					</>
				)}
			</div>
			{!api.read && <div className="lw-notice" role="note">{m.projectFileUnsupported}</div>}
			{notice && <div className="lw-notice lw-toast" role="status">{notice}</div>}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{theirs && (
				<div className="lw-conflict" role="alert">
					<p>{m.conflict}</p>
					<div className="lw-conflict-sides">
						<div>
							<strong>{m.theirs}</strong>
							<CodeEditor value={theirs.text} onChange={() => undefined} language="yaml" locale={locale} readOnly height={260} theme={theme} ariaLabel={m.theirs} />
						</div>
						<div>
							<strong>{m.mine}</strong>
							<CodeEditor value={draft} onChange={setDraft} language="yaml" locale={locale} height={260} theme={theme} ariaLabel={m.mine} />
						</div>
					</div>
					<div className="lw-actions">
						<button type="button" onClick={() => save(theirs.version)}>{m.keepMine}</button>
						<button type="button" onClick={() => { setBase(theirs); setDraft(theirs.text); setTheirs(undefined); setEditing(false) }}>{m.takeTheirs}</button>
					</div>
				</div>
			)}
			<div className="lw-toolbar" role="tablist" aria-label={`${file} — ${schema || '/'}`}>
				<InformationTab selected={tab === 'information'} onSelect={() => setTab('information')} locale={locale} />
				<button type="button" role="tab" aria-selected={tab === 'config'} className={tab === 'config' ? 'lw-active' : ''} onClick={() => setTab('config')}><Icons.config size={14} />{m.viewConfig}</button>
			</div>
			{tab === 'information' && base !== undefined && (
				<Information name={String(content?.name ?? file)} description={content?.description} locale={locale} facts={[
					[t.kind, of === 'view' ? 'view' : t.project], [t.schema, `/${schema}`], [t.file, file],
					...(of === 'view'
						? [[t.entities, namesFact(namesIn(content?.entities)) ?? 0], [t.roles, namesFact(namesIn(content?.roles))]] as Fact[]
						: elementsOf(content?.content).map(([kind, names]): Fact => [kind, namesFact(names)]))
				]} />
			)}
			{tab === 'config' && base !== undefined && !theirs && (
				<CodeEditor searchable key={editing ? 'editing' : 'reading'} value={draft} onChange={setDraft} language="yaml" locale={locale} readOnly={!canWrite || !editing} height="fill" theme={theme} ariaLabel={file} />
			)}
		</section>
	)
}
