import React from 'react'
import { format } from '../domain/i18n'
import { pageCount, pagesShown } from '../domain/pages'
import { SourceWizardMessages } from '../domain/sourceWizardI18n'
import { Icons } from './dialogs'

export interface PagerProps {
	w: SourceWizardMessages
	page: number
	size: number
	sizes: number[]
	total: number
	onPage: (page: number) => void
	onSize: (size: number) => void
}

/** The pages of a list: what is shown of it, how many by page, and its pages */
export const Pager: React.FC<PagerProps> = ({ w, page, size, sizes, total, onPage, onSize }) => {
	const count = pageCount(total, size)
	return (
		<nav className="lw-pager" aria-label={w.pages}>
			<span className="lw-type">{format(w.pageRange, { from: (page - 1) * size + 1, to: Math.min(page * size, total), total })}</span>
			<label className="lw-type">{w.perPage} <select aria-label={w.perPage} value={size} onChange={e => onSize(Number(e.target.value))}>{sizes.map(s => <option key={s} value={s}>{s}</option>)}</select></label>
			<span className="lw-pager-pages">
				<button type="button" className="lw-pager-previous" aria-label={w.previousPage} title={w.previousPage} disabled={page <= 1} onClick={() => onPage(page - 1)}><Icons.chevron /></button>
				{pagesShown(page, count).map((n, i) => n === undefined
					? <span key={`gap${i}`} aria-hidden="true">…</span>
					: <button key={n} type="button" aria-label={format(w.pageNumber, { n })} aria-current={n === page ? 'page' : undefined} className={n === page ? 'lw-active' : ''} onClick={() => onPage(n)}>{n}</button>)}
				<button type="button" aria-label={w.nextPage} title={w.nextPage} disabled={page >= count} onClick={() => onPage(page + 1)}><Icons.chevron /></button>
			</span>
		</nav>
	)
}
