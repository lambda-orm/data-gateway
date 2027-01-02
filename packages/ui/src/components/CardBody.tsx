import React from 'react'
import { dashboardMessagesOf } from '../domain/dashboardI18n'
import { format } from '../domain/i18n'
import type { CardRequest } from '../domain/panelLinks'
import { columnsOf, formatCard, isPickable, labelOf, nameOfValue, numberOf, PanelCard, rowsOf, toNumber } from '../domain/panels'
import { EChart } from './EChart'
import type { Outcome } from './usePanelRun'

const MAX_ROWS = 500

/** What a card shows: its chart, its number, its table or its text; or why it has none */
export const CardBody: React.FC<{
	card: PanelCard
	request: CardRequest
	outcome?: Outcome
	/** its rows, whatever its form is */
	asTable?: boolean
	selected?: Set<number>
	onPick?: (row: number) => void
	/** how a variable is told: the label of its filter */
	nameOf?: (variable: string) => string
	/** what it says before its first run */
	before?: string
	theme?: string
	locale?: string
	culture?: string
}> = ({ card, request, outcome, asTable, selected, onPick, nameOf = v => v, before, theme, locale, culture }) => {
	const m = dashboardMessagesOf(locale)
	if (card.form === 'text') return <div className="lw-card-text">{card.text}</div>
	if ('invalid' in request) return <div className="lw-error-text" role="alert">{m.dataInvalid}</div>
	if ('missing' in request) return <p className="lw-muted lw-card-waiting">{format(m.waiting, { names: request.missing.map(nameOf).join(', ') })}</p>
	if (!card.query.trim()) return <span className="lw-muted">—</span>
	if (outcome?.error && !outcome.loading) return <div className="lw-error-text" role="alert">{outcome.error}</div>
	if (!outcome || outcome.at === undefined) return <span className="lw-muted">{!outcome && before ? before : m.loading}</span>
	const { result } = outcome
	const pick = isPickable(card.form) && card.emits?.length ? onPick : undefined
	// what it had stays, faded, while it is read again
	const wrap = (body: React.ReactNode) => <div className={`lw-card-content${outcome.loading ? ' lw-card-stale' : ''}`} aria-busy={!!outcome.loading}>{body}</div>
	const rows = rowsOf(result)
	if (card.form === 'number' && !asTable) {
		const value = numberOf(result, card.values?.[0])
		const number = toNumber(value)
		return wrap(
			<div className="lw-card-number">{number === null ? labelOf(value) || '—' : formatCard(number, card.options, culture)}
				{card.options?.target !== undefined && <small className="lw-muted"> / {formatCard(card.options.target, card.options, culture)}</small>}</div>
		)
	}
	if (card.form === 'table' || asTable) {
		const all = columnsOf(rows)
		const chosen = card.form === 'table' ? (card.values ?? []).filter(v => all.includes(v)) : []
		const columns = chosen.length ? chosen : all
		const shown = rows.slice(0, card.form === 'table' && card.options?.limit ? card.options.limit : MAX_ROWS)
		if (!rows.length) return wrap(<span className="lw-muted">{m.noData}</span>)
		return wrap(
			<div className="lw-card-table">
				<table className="lw-table" aria-label={card.title}>
					<thead><tr>{columns.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
					<tbody>{shown.map((r, i) => (
						<tr key={i} {...(pick ? { tabIndex: 0, 'aria-selected': !!selected?.has(i), className: selected?.has(i) ? 'lw-pickable lw-picked' : 'lw-pickable', onClick: () => pick(i), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i) } } } : {})}>
							{columns.map(c => {
								const number = typeof r[c] === 'number' && !card.names?.[c]
								return <td key={c} className={number ? 'lw-number-cell' : undefined}>{number ? (card.options && card.form === 'table' ? formatCard(r[c] as number, card.options, culture) : String(r[c])) : nameOfValue(card, c, r[c])}</td>
							})}
						</tr>
					))}</tbody>
				</table>
				{shown.length < rows.length && <small className="lw-muted">{format(m.firstRows, { n: shown.length, total: rows.length })}</small>}
			</div>
		)
	}
	return wrap(<EChart card={card} result={result} title={card.title} theme={theme} culture={culture} selected={selected} onPick={pick} noData={m.noData} other={m.other} hiddenText={n => format(m.hiddenSeries, { n })} />)
}
