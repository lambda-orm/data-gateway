import React, { useMemo, useRef, useState } from 'react'
import { DialectInfo, DialectKind, DIALECTS, searchDialects } from '../domain/dialects'
import { format } from '../domain/i18n'
import { pageCount, pageOf } from '../domain/pages'
import { SourceWizardMessages } from '../domain/sourceWizardI18n'
import { DIALECT_LOGOS } from './dialectLogos'
import { Icons } from './dialogs'
import { Pager } from './Pager'

const SIZES = [20, 40, 60]
const KINDS: DialectKind[] = ['relational', 'analytical', 'embedded', 'document', 'keyValue', 'wideColumn', 'search', 'timeSeries', 'telemetry', 'api']

/** PostgreSQL → Pg, SqlServer → Ss, Redis → Re: its capitals, or how it starts */
const initialsOf = (dialect: string): string => {
	const capitals = dialect.replace(/(SQL|DB|Http)$/, '').match(/[A-Z]/g) ?? []
	return capitals.length > 1 ? capitals.slice(0, 2).join('') : dialect.slice(0, 2)
}

/** The logo of an engine, in an image, where nothing in it runs; without one, its initials in the color of its kind */
export const DialectIcon: React.FC<{ info: DialectInfo, size?: number }> = ({ info, size = 44 }) => {
	const box = { width: size, height: size }
	const logo = DIALECT_LOGOS[info.dialect]
	if (logo) return <span className="lw-product-icon" style={box}><img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(logo)}`} alt="" /></span>
	return (
		<span className="lw-product-icon lw-product-generic" aria-hidden="true" style={{ ...box, color: `var(--lw-series-${KINDS.indexOf(info.kind) % 6 + 1})`, fontWeight: 700, fontSize: Math.round(size * 0.38) }}>
			{initialsOf(info.dialect)}
		</span>
	)
}

/** What it is, its license and its type, its site */
export const DialectFacts: React.FC<{ w: SourceWizardMessages, info: DialectInfo }> = ({ w, info }) => (
	<>
		<span>{w[`kind_${info.kind}`]}</span>
		<span title={w.license}>{w.license}: {info.license} · {w[`license_${info.licenseType}`]}</span>
		<DialectLink w={w} info={info} />
	</>
)

const DialectLink: React.FC<{ w: SourceWizardMessages, info: DialectInfo }> = ({ w, info }) => (
	<span className="lw-known-links">
		<a href={info.website} target="_blank" rel="noopener noreferrer" title={info.website} aria-label={`${w.website}: ${info.title}`}><Icons.website size={15} /></a>
	</span>
)

/** The engines a source can be of, in cards by pages of 20, with a search in their name, kind and license; one is chosen */
export const DialectCatalog: React.FC<{ w: SourceWizardMessages, chosen?: string, onChoose: (info: DialectInfo) => void }> = ({ w, chosen, onChoose }) => {
	const [text, setText] = useState('')
	const [size, setSize] = useState(SIZES[0])
	// back from the next step, the page of the one chosen
	const [wanted, setWanted] = useState(() => pageOf(DIALECTS.findIndex(d => d.dialect === chosen), SIZES[0]))
	const top = useRef<HTMLElement>(null)
	const found = useMemo(() => searchDialects(DIALECTS, text, d => [w[`kind_${d.kind}`], w[`license_${d.licenseType}`], w[`reads_${d.reads}`]]), [text, w])
	const page = Math.min(wanted, pageCount(found.length, size))
	const toPage = (next: number) => {
		setWanted(next)
		// each page from its start (the wizard's body is what scrolls)
		if (top.current?.parentElement) top.current.parentElement.scrollTop = 0
	}
	return (
		<section ref={top} className="lw-known" aria-label={w.stepDialect}>
			<div className="lw-toolbar lw-source-wizard-top lw-known-bar">
				<input type="search" className="lw-known-search" autoFocus aria-label={w.searchDialect} placeholder={w.searchDialect} value={text} onChange={e => { setText(e.target.value); toPage(1) }} />
				{found.length > SIZES[0]
					// the first one shown stays in sight
					? <Pager w={w} page={page} size={size} sizes={SIZES} total={found.length} onPage={toPage} onSize={next => { toPage(pageOf((page - 1) * size, next)); setSize(next) }} />
					: <span className="lw-type" role="status">{format(w.foundDialects, { n: found.length, total: DIALECTS.length })}</span>}
			</div>
			{found.length === 0 && <p className="lw-muted">{w.noDialect}</p>}
			<ul className="lw-known-cards">
				{found.slice((page - 1) * size, page * size).map(d => (
					<li key={d.dialect} className={d.dialect === chosen ? 'lw-active' : ''}>
						<div className="lw-known-head">
							<DialectIcon info={d} />
							<div>
								{/* its button is the whole card (styles.css); its link is over it */}
								<button type="button" aria-label={d.title} aria-pressed={d.dialect === chosen} title={d.title} onClick={() => onChoose(d)}>{d.title}</button>
								<span className="lw-known-category">{w[`kind_${d.kind}`]}</span>
							</div>
						</div>
						<div className="lw-known-tags"><span>{w[`license_${d.licenseType}`]}</span><span>{w[`reads_${d.reads}`]}</span></div>
						<div className="lw-known-foot">
							<span className="lw-known-facts"><span title={`${w.license}: ${d.license}`}>{d.license}</span></span>
							<DialectLink w={w} info={d} />
						</div>
					</li>
				))}
			</ul>
		</section>
	)
}
