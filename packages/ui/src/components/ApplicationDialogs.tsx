import React, { useState } from 'react'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { AppElementKind } from '../domain/appProjects'
import { format } from '../domain/i18n'
import { Modal } from './dialogs'

const problemOf = (e: any): string => e?.message ?? String(e)

/** A new project of the application in its own file (λORM ≥ 6): its name, its file (projects/<name>.yaml by default) */
export const NewProjectDialog: React.FC<{
	locale?: string
	theme?: 'light' | 'dark'
	onCreate: (project: { name: string, file?: string, description?: string }) => Promise<void>
	onClose: () => void
}> = ({ locale, theme, onCreate, onClose }) => {
	const m = applicationMessagesOf(locale)
	const [name, setName] = useState('')
	const [file, setFile] = useState('')
	const [description, setDescription] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name.trim())
	const create = async () => {
		setBusy(true)
		setError(undefined)
		try {
			await onCreate({ name: name.trim(), ...(file.trim() ? { file: file.trim() } : {}), ...(description.trim() ? { description: description.trim() } : {}) })
			onClose()
		} catch (e) { setError(problemOf(e)) } finally { setBusy(false) }
	}
	return (
		<Modal title={m.newProject} onClose={onClose} theme={theme}>
			<div className="lw-form">
				<label>{m.name}<input aria-label={m.name} value={name} onChange={e => setName(e.target.value)} autoFocus /></label>
				<label>{m.file}<input aria-label={m.file} value={file} placeholder={name.trim() ? `projects/${name.trim()}.yaml` : m.fileHint} onChange={e => setFile(e.target.value)} /></label>
				<label>{m.description}<input aria-label={m.description} value={description} onChange={e => setDescription(e.target.value)} /></label>
				{error && <div className="lw-notice" role="alert">{error}</div>}
				<div className="lw-form-actions">
					<button type="button" onClick={onClose}>{m.cancel}</button>
					<button type="button" className="lw-primary" disabled={busy || !valid} onClick={create}>{m.create}</button>
				</div>
			</div>
		</Modal>
	)
}

/**
 * A new element of a project, or of a folder of it: its name and its description. A folder is created with them; the
 * others open their form in a tab, and are created by its Save (with what each kind needs)
 */
export const NewAppElementDialog: React.FC<{
	kind: AppElementKind
	/** where it goes, as the tree says it: Crm, or Crm / Customers */
	where: string
	/** the projects and folders it can go in, to choose one here; without them, where it is asked from */
	places?: string[]
	/** why there are none (reading them, or no project yet) */
	placesNote?: string
	onPlace?: (place: string) => void
	locale?: string
	theme?: 'light' | 'dark'
	onCreate: (element: { name: string, description?: string }) => Promise<void>
	onClose: () => void
}> = ({ kind, where, places, placesNote, onPlace, locale, theme, onCreate, onClose }) => {
	const m = applicationMessagesOf(locale)
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name.trim())
	const create = async () => {
		setBusy(true)
		setError(undefined)
		try { await onCreate({ name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}) }); onClose() } catch (e) { setError(problemOf(e)) } finally { setBusy(false) }
	}
	return (
		<Modal title={format(m.newIn, { kind, where })} onClose={onClose} theme={theme}>
			<div className="lw-form">
				{places && (
					<label>project
						<select aria-label="project" value={where} disabled={!places.length} onChange={e => onPlace?.(e.target.value)}>
							{places.length ? places.map(p => <option key={p} value={p}>{p}</option>) : <option value={where}>{placesNote}</option>}
						</select>
					</label>
				)}
				<label>{m.name}<input aria-label={m.name} value={name} onChange={e => setName(e.target.value)} autoFocus /></label>
				<label>{m.description}<input aria-label={m.description} value={description} onChange={e => setDescription(e.target.value)} /></label>
				{error && <div className="lw-notice" role="alert">{error}</div>}
				<div className="lw-form-actions">
					<button type="button" onClick={onClose}>{m.cancel}</button>
					<button type="button" className="lw-primary" disabled={busy || !valid || places?.length === 0} onClick={create}>{m.create}</button>
				</div>
			</div>
		</Modal>
	)
}
