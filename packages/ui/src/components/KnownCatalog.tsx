import React, { useMemo, useState } from 'react'
import { format } from '../domain/i18n'
import { categoryOf, KnownProduct, searchProducts } from '../domain/knownSchemas'
import { SourceWizardMessages } from '../domain/sourceWizardI18n'
import { Icons } from './dialogs'

const VIEW_KEY = 'lambdaorm.knownSchemas.view'
type View = 'list' | 'cards'
const savedView = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards' } catch { return 'cards' } }

/** The known products, in cards or in a list, with a search in their name, category and description; one is chosen */
export const KnownCatalog: React.FC<{ w: SourceWizardMessages, products: KnownProduct[], chosen?: string, onChoose: (product: KnownProduct) => void }> = ({ w, products, chosen, onChoose }) => {
	const [text, setText] = useState('')
	const [view, setView] = useState<View>(savedView)
	const shown = useMemo(() => searchProducts(products, text), [products, text])
	const show = (next: View) => {
		setView(next)
		try { localStorage.setItem(VIEW_KEY, next) } catch { /* only a convenience */ }
	}
	return (
		<section className="lw-known" aria-label={w.known}>
			<div className="lw-toolbar lw-source-wizard-top">
				<input type="search" className="lw-known-search" autoFocus aria-label={w.search} placeholder={w.search} value={text} onChange={e => setText(e.target.value)} />
				<span className="lw-segmented" role="group">
					<button type="button" aria-pressed={view === 'cards'} className={view === 'cards' ? 'lw-active' : ''} onClick={() => show('cards')}><Icons.arrange size={14} /> {w.asCards}</button>
					<button type="button" aria-pressed={view === 'list'} className={view === 'list' ? 'lw-active' : ''} onClick={() => show('list')}><Icons.list size={14} /> {w.asList}</button>
				</span>
				<span className="lw-type" role="status">{format(w.found, { n: shown.length, total: products.length })}</span>
			</div>
			{shown.length === 0 && <p className="lw-muted">{w.noneFound}</p>}
			{view === 'cards' && (
				<ul className="lw-known-cards">
					{shown.map(p => (
						<li key={p.name}>
							<button type="button" aria-label={p.title} aria-pressed={p.name === chosen} className={p.name === chosen ? 'lw-active' : ''} onClick={() => onChoose(p)}>
								<strong>{p.title}</strong>
								<span className="lw-known-category">{categoryOf(p.category)}</span>
								<span className="lw-known-text">{p.description}</span>
								<span className="lw-type">{p.dialects.join(' · ')}</span>
								<span className="lw-type">{p.versions[0]}{p.versions.length > 1 && ` · +${p.versions.length - 1}`}</span>
							</button>
						</li>
					))}
				</ul>
			)}
			{view === 'list' && shown.length > 0 && (
				<table className="lw-table lw-form-table" aria-label={w.known}>
					<thead><tr><th>{w.product}</th><th>{w.category}</th><th>{w.description}</th><th>{w.databases}</th><th>{w.versions}</th></tr></thead>
					<tbody>
						{shown.map(p => (
							<tr key={p.name} className="lw-known-row" aria-selected={p.name === chosen} onClick={() => onChoose(p)}>
								<td><button type="button" className="lw-link" onClick={e => { e.stopPropagation(); onChoose(p) }}>{p.title}</button></td>
								<td>{categoryOf(p.category)}</td>
								<td>{p.description}</td>
								<td className="lw-type">{p.dialects.join(', ')}</td>
								<td className="lw-type">{p.versions[0]}{p.versions.length > 1 && ` · +${p.versions.length - 1}`}</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</section>
	)
}
