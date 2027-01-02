import React, { useMemo, useState } from 'react'
import type { QueryApiPort } from '../application/ports'
import { dashboardMessagesOf } from '../domain/dashboardI18n'
import type { DomainInfo } from '../domain/diagram'
import type { PanelContent } from '../domain/panels'
import { DashboardCanvas } from './DashboardCanvas'
import { useTabActions } from './TabActionsContext'

export interface PanelViewProps {
	api: QueryApiPort
	schema: string
	content: PanelContent
	/** keeps the dashboard (the workbench, or the browser) */
	onSave: (content: PanelContent) => Promise<void>
	/** the domain of the schema, for the editor of its queries (api.domain by default) */
	loadDomain?: () => Promise<DomainInfo>
	revision?: string
	theme?: 'light' | 'dark'
	locale?: string
	culture?: string
}

/** A dashboard of the workbench: seen, and edited and saved as a whole (Edit, Save, Cancel); an empty one opens to be edited */
export const PanelView: React.FC<PanelViewProps> = ({ api, schema, content: given, onSave, loadDomain, revision, theme, locale, culture }) => {
	const m = dashboardMessagesOf(locale)
	const text = JSON.stringify(given)
	const content = useMemo(() => given, [text])
	const [draft, setDraft] = useState<PanelContent | undefined>(content.cards.length ? undefined : content)
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string>()
	const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(content)
	const save = async (): Promise<boolean> => {
		if (!draft) return true
		setSaving(true)
		try {
			await onSave(draft)
			setError(undefined)
			setDraft(undefined)
			return true
		} catch (e: any) { setError(e?.message ?? String(e)); return false } finally { setSaving(false) }
	}
	const edit = () => setDraft(content)
	const cancel = () => { setDraft(undefined); setError(undefined) }
	const barred = useTabActions(draft
		? { save: { run: () => { save() }, disabled: !dirty || saving }, cancel: { run: cancel, disabled: saving }, ...(dirty ? { pending: save } : {}) }
		: { edit: { run: edit } })
	return (
		<div className="lw-panel-view">
			{error && <div className="lw-notice lw-error-text" role="alert">{error}</div>}
			<DashboardCanvas api={api} schema={schema} content={draft ?? content} onChange={draft ? setDraft : undefined} loadDomain={loadDomain} revision={revision} theme={theme} locale={locale} culture={culture}
				actions={barred
					? undefined
					: draft
						? <><button type="button" onClick={cancel} disabled={saving}>{m.cancel}</button><button type="button" className="lw-primary" onClick={save} disabled={!dirty || saving}>{m.save}</button></>
						: <button type="button" onClick={edit}>{m.edit}</button>} />
		</div>
	)
}
