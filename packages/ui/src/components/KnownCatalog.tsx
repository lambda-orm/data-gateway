import React, { useMemo, useRef, useState } from 'react'
import { format } from '../domain/i18n'
import { categoryOf, KnownProduct, MOCK, PUBLIC, searchProducts } from '../domain/knownSchemas'
import { pageCount, pageOf } from '../domain/pages'
import { SourceWizardMessages } from '../domain/sourceWizardI18n'
import { Icons } from './dialogs'
import { Pager } from './Pager'
import { ProductIcon } from './ProductIcon'

const VIEW_KEY = 'lambdaorm.knownSchemas.view'
type View = 'list' | 'cards'
const savedView = (): View => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards' } catch { return 'cards' } }

const SIZE_KEY = 'lambdaorm.knownSchemas.pageSize'
/** they fill the rows of 2, 3, 4 and 6 cards */
const SIZES = [24, 48, 96]
const savedSize = (): number => { try { return SIZES.find(s => String(s) === localStorage.getItem(SIZE_KEY)) ?? SIZES[0] } catch { return SIZES[0] } }

const versionsOf = (p: KnownProduct) => p.versions.length > 1 ? `${p.versions[0]} · +${p.versions.length - 1}` : p.versions[0]

/** Its site and its source code, in another tab */
export const ProductLinks: React.FC<{ w: SourceWizardMessages, product: KnownProduct, text?: boolean }> = ({ w, product, text = false }) => {
	const links = [{ url: product.website, label: w.website, glyph: <Icons.website size={15} /> }, { url: product.repository, label: w.repository, glyph: <Icons.code size={15} /> }]
	return (
		<span className="lw-known-links">
			{links.map(({ url, label, glyph }) => url && (
				<a key={label} href={url} target="_blank" rel="noopener noreferrer" title={url} aria-label={`${label}: ${product.title}`} onClick={e => e.stopPropagation()}>{glyph}{text && ` ${label}`}</a>
			))}
		</span>
	)
}

/** It has sample data: it can be tried without its database */
const MockTag: React.FC<{ w: SourceWizardMessages }> = ({ w }) => <span className="lw-known-mock" title={w.mockText}>{MOCK}</span>

/** Anyone can use it: its connection is known */
const PublicTag: React.FC<{ w: SourceWizardMessages }> = ({ w }) => <span className="lw-known-mock lw-known-public" title={w.publicText}>{PUBLIC}</span>

/** The known products by pages, in cards or in a list, with a search in their name, category and description; one is chosen */
export const KnownCatalog: React.FC<{ w: SourceWizardMessages, products: KnownProduct[], chosen?: string, onChoose: (product: KnownProduct) => void }> = ({ w, products, chosen, onChoose }) => {
	const [text, setText] = useState('')
	const [view, setView] = useState<View>(savedView)
	const [size, setSize] = useState(savedSize)
	// back from the next step, the page of the one chosen
	const [wanted, setWanted] = useState(() => pageOf(products.findIndex(p => p.name === chosen), size))
	const top = useRef<HTMLElement>(null)
	const [mocks, setMocks] = useState(false)
	const withMock = useMemo(() => products.filter(p => p.mock).length, [products])
	const [publics, setPublics] = useState(false)
	const withPublic = useMemo(() => products.filter(p => p.public).length, [products])
	const found = useMemo(() => searchProducts(products.filter(p => (!mocks || p.mock) && (!publics || p.public)), text), [products, text, mocks, publics])
	const page = Math.min(wanted, pageCount(found.length, size))
	const shown = found.slice((page - 1) * size, page * size)
	const toPage = (next: number) => {
		setWanted(next)
		// each page from its start (the wizard's body is what scrolls)
		if (top.current?.parentElement) top.current.parentElement.scrollTop = 0
	}
	const bySize = (next: number) => {
		// the first one shown stays in sight
		toPage(pageOf((page - 1) * size, next))
		setSize(next)
		try { localStorage.setItem(SIZE_KEY, String(next)) } catch { /* only a convenience */ }
	}
	const show = (next: View) => {
		setView(next)
		try { localStorage.setItem(VIEW_KEY, next) } catch { /* only a convenience */ }
	}
	return (
		<section ref={top} className="lw-known" aria-label={w.known}>
			<div className="lw-toolbar lw-source-wizard-top lw-known-bar">
				<input type="search" className="lw-known-search" autoFocus aria-label={w.search} placeholder={w.search} value={text} onChange={e => { setText(e.target.value); toPage(1) }} />
				{/* when only some have it: else it would choose nothing */}
				{withMock > 0 && withMock < products.length && <label className="lw-check" title={w.mockText}><input type="checkbox" checked={mocks} onChange={e => { setMocks(e.target.checked); toPage(1) }} /> {w.mock} ({withMock})</label>}
				{withPublic > 0 && withPublic < products.length && <label className="lw-check" title={w.publicText}><input type="checkbox" checked={publics} onChange={e => { setPublics(e.target.checked); toPage(1) }} /> {w.publicSources} ({withPublic})</label>}
				{found.length > SIZES[0]
					? <Pager w={w} page={page} size={size} sizes={SIZES} total={found.length} onPage={toPage} onSize={bySize} />
					: <span className="lw-type" role="status">{format(w.found, { n: found.length, total: products.length })}</span>}
				<span className="lw-segmented" role="group">
					<button type="button" aria-pressed={view === 'cards'} className={view === 'cards' ? 'lw-active' : ''} onClick={() => show('cards')}><Icons.arrange size={14} /> {w.asCards}</button>
					<button type="button" aria-pressed={view === 'list'} className={view === 'list' ? 'lw-active' : ''} onClick={() => show('list')}><Icons.list size={14} /> {w.asList}</button>
				</span>
			</div>
			{shown.length === 0 && <p className="lw-muted">{w.noneFound}</p>}
			{view === 'cards' && (
				<ul className="lw-known-cards">
					{shown.map(p => (
						<li key={p.name} className={p.name === chosen ? 'lw-active' : ''}>
							<div className="lw-known-head">
								<ProductIcon product={p} />
								<div>
									{/* its button is the whole card (styles.css); its links are over it */}
									<button type="button" aria-label={p.title} aria-pressed={p.name === chosen} title={p.title} onClick={() => onChoose(p)}>{p.title}</button>
									<span className="lw-known-category">{categoryOf(p.category)}</span>
								</div>
							</div>
							<p className="lw-known-text" title={p.description}>{p.description}</p>
							<div className="lw-known-tags">{p.dialects.map(d => <span key={d}>{d}</span>)}{p.mock && <MockTag w={w} />}{p.public && <PublicTag w={w} />}</div>
							<div className="lw-known-foot">
								<span className="lw-known-facts"><span title={p.versions.join(', ')}>{versionsOf(p)}</span>{p.license && <span title={`${w.license}: ${p.license}`}>{p.license}</span>}</span>
								<ProductLinks w={w} product={p} />
							</div>
						</li>
					))}
				</ul>
			)}
			{view === 'list' && shown.length > 0 && (
				<table className="lw-table lw-form-table" aria-label={w.known}>
					<thead><tr><th>{w.product}</th><th>{w.category}</th><th>{w.description}</th><th>{w.databases}</th><th>{w.versions}</th><th>{w.license}</th><th /></tr></thead>
					<tbody>
						{shown.map(p => (
							<tr key={p.name} className="lw-known-row" aria-selected={p.name === chosen} onClick={() => onChoose(p)}>
								<td><span className="lw-known-name"><ProductIcon product={p} size={26} /><button type="button" className="lw-link" onClick={e => { e.stopPropagation(); onChoose(p) }}>{p.title}</button></span></td>
								<td>{categoryOf(p.category)}</td>
								<td>{p.description}</td>
								<td className="lw-type">{p.dialects.join(', ')} {p.mock && <MockTag w={w} />}{p.public && <PublicTag w={w} />}</td>
								<td className="lw-type">{versionsOf(p)}</td>
								<td className="lw-type">{p.license}</td>
								<td><ProductLinks w={w} product={p} /></td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</section>
	)
}
