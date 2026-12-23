import React from 'react'
import { KnownProjectPlan } from '../application/ports'
import { format } from '../domain/i18n'
import { queriesOf } from '../domain/knownSchemas'
import { SourceWizardMessages } from '../domain/sourceWizardI18n'

/**
 * The queries of the project of a known schema, by folder: the ones to take. One whose plan can't be made on the entities
 * and properties chosen is off, with why.
 */
export const KnownProject: React.FC<{ w: SourceWizardMessages, project: KnownProjectPlan, chosen: string[], onChange: (chosen: string[]) => void }> = ({ w, project, chosen, onChange }) => {
	const queries = queriesOf(project)
	const able = queries.filter(q => q.ok).map(q => q.key)
	const flip = (keys: string[], on: boolean) => onChange(on ? [...new Set([...chosen, ...keys])] : chosen.filter(k => !keys.includes(k)))
	const folders = [...new Set(queries.map(q => q.folder))]
	return (
		<>
			<div className="lw-source-wizard-top">
				<p className="lw-type">{w.projectText}</p>
				<div className="lw-toolbar">
					<strong>{project.name}</strong>
					<button type="button" disabled={!able.length} onClick={() => onChange(able)}>{w.all}</button>
					<button type="button" disabled={!chosen.length} onClick={() => onChange([])}>{w.none}</button>
					<span className="lw-type" role="status">{format(w.queriesChosen, { n: chosen.length, able: able.length, total: queries.length })}</span>
				</div>
			</div>
			{folders.map(folder => {
				const its = queries.filter(q => q.folder === folder)
				const free = its.filter(q => q.ok).map(q => q.key)
				const all = free.length > 0 && free.every(k => chosen.includes(k))
				return (
					<fieldset key={folder} className="lw-form-group lw-known-queries">
						<legend><label><input type="checkbox" aria-label={folder} disabled={!free.length} checked={all} onChange={() => flip(free, !all)} /> {folder || project.name} <span className="lw-type">{free.length}/{its.length}</span></label></legend>
						<ul>
							{its.map(q => (
								<li key={q.key} className={q.ok ? '' : 'lw-off'}>
									<label>
										<input type="checkbox" aria-label={q.key} disabled={!q.ok} checked={q.ok && chosen.includes(q.key)} onChange={() => flip([q.key], !chosen.includes(q.key))} />
										<span><code>{q.signature}</code>{q.description && <span className="lw-type"> — {q.description}</span>}{!q.ok && <span className="lw-known-why">{w.unavailable} {q.error}</span>}</span>
									</label>
								</li>
							))}
						</ul>
					</fieldset>
				)
			})}
		</>
	)
}
