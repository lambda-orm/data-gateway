import React, { useState } from 'react'
import { SourceRelated, SourceRemoval } from '../application/ports'
import { adminMessagesOf, format } from '../domain/adminI18n'
import { Modal } from './dialogs'

type Part = 'views' | 'projects' | 'entities' | 'mapping'

/**
 * A source to remove, and what is only its own: each part with its check and what it has, to choose what goes with it.
 * The entities take their views with them: λORM refuses a view that names an entity that is not there.
 */
export const RemoveSourceDialog: React.FC<{
	related: SourceRelated
	locale?: string
	theme?: 'light' | 'dark'
	onRemove: (chosen: SourceRemoval) => Promise<void>
	onClose: () => void
}> = ({ related, locale, theme, onRemove, onClose }) => {
	const m = adminMessagesOf(locale)
	const items: Record<Part, string[]> = {
		views: related.views.map(v => v.whole ? [v.name, v.roles.join(', ')].filter(Boolean).join(': ') : format(m.removeViewPart, { name: v.name, n: v.entities.length })),
		projects: related.projects.map(p => p.name),
		entities: related.entities,
		mapping: related.mapping ? [related.mapping] : []
	}
	const [chosen, setChosen] = useState<Record<Part, boolean>>({
		views: items.views.length > 0, projects: items.projects.length > 0, entities: items.entities.length > 0, mapping: items.mapping.length > 0
	})
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const tied = chosen.entities && items.views.length > 0
	const notes: Record<Part, (string | undefined)[]> = {
		views: [tied ? m.viewsWithEntities : undefined],
		projects: [
			chosen.projects && related.projects.some(p => p.file) ? m.filesDeleted : undefined,
			related.sharedProjects.length ? format(m.projectsStay, { names: related.sharedProjects.join(', ') }) : undefined
		],
		entities: [chosen.entities && related.relations.length ? format(m.relationsGo, { names: related.relations.join(', ') }) : undefined],
		mapping: [related.mappingUsedBy.length ? format(m.mappingStays, { names: related.mappingUsedBy.join(', ') }) : undefined]
	}
	const titles: Record<Part, string> = { views: m.removeViews, projects: m.removeProjects, entities: m.removeEntities, mapping: m.removeMapping }
	const parts = (['views', 'projects', 'entities', 'mapping'] as const).filter(part => items[part].length > 0 || notes[part].some(Boolean))
	const remove = async () => {
		setBusy(true)
		setError(undefined)
		try {
			await onRemove({ ...chosen, views: chosen.views || tied, version: related.version })
		} catch (e: any) {
			setError(e?.message ?? String(e))
			setBusy(false)
		}
	}
	return (
		<Modal title={format(m.removeSourceTitle, { name: related.source })} onClose={onClose} theme={theme}>
			<div className="lw-remove-source">
				<p>{format(m.removeSourceNote, { stages: related.stages.join(', ') || '—' })}</p>
				{parts.length === 0 && <p className="lw-muted">{m.nothingElse}</p>}
				{parts.map(part => (
					<section key={part}>
						{items[part].length > 0
							? (
								<>
									<label className="lw-check">
										<input type="checkbox" checked={part === 'views' ? chosen.views || tied : chosen[part]} disabled={busy || (part === 'views' && tied)}
											onChange={e => setChosen({ ...chosen, [part]: e.target.checked })} />
										{titles[part]} ({items[part].length})
									</label>
									{items[part].length > 6
										? <details><summary>{items[part].slice(0, 3).join(', ')}…</summary><ul>{items[part].map(i => <li key={i}>{i}</li>)}</ul></details>
										: <ul>{items[part].map(i => <li key={i}>{i}</li>)}</ul>}
								</>
								)
							: <strong>{titles[part]}</strong>}
						{notes[part].filter(Boolean).map(note => <p key={note} className="lw-muted">{note}</p>)}
					</section>
				))}
				{error && <div className="lw-notice" role="alert">{error}</div>}
			</div>
			<div className="lw-form-actions">
				<button type="button" disabled={busy} onClick={onClose}>{m.cancel}</button>
				<button type="button" className="lw-danger" disabled={busy} onClick={remove}>{m.remove}</button>
			</div>
		</Modal>
	)
}
