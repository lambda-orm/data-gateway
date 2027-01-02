import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, GripVertical, Maximize2, Minimize2, Pencil, RefreshCw, Table, Trash2 } from 'lucide-react'
import type { QueryApiPort } from '../application/ports'
import { dashboardMessagesOf } from '../domain/dashboardI18n'
import type { DomainInfo } from '../domain/diagram'
import { format } from '../domain/i18n'
import { COLUMNS, GRID_GAP, heightOf, Place, placed, Places, placesOf, roomFor, ROW_HEIGHT, withPlaces } from '../domain/panelGrid'
import { Choice, choose, chosenRows, initialValues, requestOf, unchoose, Values, valuesNow } from '../domain/panelLinks'
import { isChart, labelOf, nameOfValue, PanelCard, PanelContent, refreshOf, rowsOf } from '../domain/panels'
import { newId } from '../domain/savedItems'
import { CardBody } from './CardBody'
import { CardEditor, everyText, refreshesWith } from './CardEditor'
import { DashboardFilters, FiltersDialog } from './DashboardFilters'
import { usePanelRun } from './usePanelRun'

export interface DashboardCanvasProps {
	api: QueryApiPort
	schema: string
	content: PanelContent
	/** its cards are moved, sized, added and changed; without it, they are only seen */
	onChange?: (content: PanelContent) => void
	/** the domain of the schema, for the editor of its queries (api.domain by default) */
	loadDomain?: () => Promise<DomainInfo>
	/** another value: the schema changed */
	revision?: string
	/** of its owner, at the end of its bar (Edit, Save) */
	actions?: React.ReactNode
	theme?: 'light' | 'dark'
	locale?: string
	culture?: string
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/**
 * A dashboard (docs/FILES_AND_PANELS.md §2): its filters, and its cards in a page of 12 columns and as many rows as they
 * need. A click on a row of a card runs again the ones that use what it chooses, and only those. While it is edited a
 * card is moved by its header and sized by its corner (with the mouse or the arrows), and opened in its form.
 */
export const DashboardCanvas: React.FC<DashboardCanvasProps> = ({ api, schema, content, onChange, loadDomain, revision, actions, theme = 'light', locale, culture }) => {
	const m = dashboardMessagesOf(locale)
	const { cards, refresh } = content
	const variables = useMemo(() => content.variables ?? [], [content.variables])
	const [filters, setFilters] = useState<Values>(() => initialValues(variables))
	const [choices, setChoices] = useState<Choice[]>([])
	const [open, setOpen] = useState<string>()
	const [filtersOpen, setFiltersOpen] = useState(false)
	const [tables, setTables] = useState<Record<string, boolean>>({})
	const [big, setBig] = useState<string>()
	const root = useRef<HTMLDivElement>(null)
	const grid = useRef<HTMLDivElement>(null)
	const change = (patch: Partial<PanelContent>) => onChange?.({ ...content, ...patch })

	// a filter that is new, or whose first value is another: that one
	const initials = JSON.stringify(initialValues(variables))
	const before = useRef(initials)
	useEffect(() => {
		if (before.current === initials) return
		const was: Values = JSON.parse(before.current)
		const is: Values = JSON.parse(initials)
		before.current = initials
		setFilters(now => {
			const next = { ...now }
			for (const name of new Set([...Object.keys(was), ...Object.keys(is)])) if (JSON.stringify(was[name]) !== JSON.stringify(is[name])) { if (name in is) next[name] = is[name]; else delete next[name] }
			return next
		})
	}, [initials])

	const requestFor = (card: PanelCard) => requestOf(card, cards, variables, filters, choices)
	const runs = cards.filter(c => c.form !== 'text').map(c => ({ id: c.id, request: requestFor(c), every: refreshOf(c, refresh) }))
	const { outcomes, run, runAll } = usePanelRun(api, schema, runs, open !== undefined, () => !root.current?.closest('[hidden]'))

	const nameOf = (variable: string) => {
		const filter = variables.find(v => v.name === variable)
		if (filter) return filter.label || filter.name
		const from = cards.find(c => c.emits?.some(e => e.variable === variable))
		return from?.title ? `${variable} (${from.title})` : variable
	}
	const textOfChoice = (id: string, variable: string, value: unknown) => {
		const from = cards.find(c => c.id === id)
		return from ? nameOfValue(from, from.emits?.find(e => e.variable === variable)?.column ?? '', value) : labelOf(value)
	}
	const pick = (card: PanelCard) => (row: number) => setChoices(now => choose(cards, now, card.id, row, rowsOf(outcomes[card.id]?.result)))
	const filter = (name: string, value: unknown) => {
		setFilters(now => { const next = { ...now }; if (value === undefined) delete next[name]; else next[name] = value; return next })
		// the filter is the last one that spoke
		setChoices(now => now.filter(c => !(name in c.values)))
	}

	// ─── the page ────────────────────────────────────────────────────────────────────────────────────────────────
	const saved = useMemo(() => placesOf(cards), [cards])
	const [moving, setMoving] = useState<{ id: string, places: Places }>()
	const places = moving?.places ?? saved
	const place = (id: string, to: Place) => change({ cards: withPlaces(cards, placed(saved, id, to)) })
	const to = (at: Place, kind: 'move' | 'size', dx: number, dy: number): Place => kind === 'move'
		? { ...at, x: at.x + dx, y: at.y + dy }
		: { ...at, w: Math.min(COLUMNS - at.x, Math.max(1, at.w + dx)), h: Math.max(1, at.h + dy) }
	/** by dragging (from where it was, so the ones it passed over go back) or by the arrows */
	const handle = (id: string, kind: 'move' | 'size') => ({
		onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
			if (e.button !== 0 || !grid.current) return
			e.preventDefault()
			const target = e.currentTarget
			target.focus()
			target.setPointerCapture?.(e.pointerId)
			const cell = (grid.current.clientWidth + GRID_GAP) / COLUMNS || 1
			const start = { x: e.clientX, y: e.clientY }
			const at = saved[id]
			let last: Places | undefined
			const move = (ev: PointerEvent) => {
				last = placed(saved, id, to(at, kind, Math.round((ev.clientX - start.x) / cell), Math.round((ev.clientY - start.y) / (ROW_HEIGHT + GRID_GAP))))
				setMoving({ id, places: last })
			}
			const end = (ev: Event) => {
				target.removeEventListener('pointermove', move)
				target.removeEventListener('pointerup', end)
				target.removeEventListener('pointercancel', end)
				setMoving(undefined)
				if (last && ev.type === 'pointerup') change({ cards: withPlaces(cards, last) })
			}
			target.addEventListener('pointermove', move)
			target.addEventListener('pointerup', end)
			target.addEventListener('pointercancel', end)
		},
		onKeyDown: (e: React.KeyboardEvent) => {
			const arrow = ARROWS[e.key]
			if (!arrow) return
			e.preventDefault()
			place(id, to(saved[id], kind, arrow[0], arrow[1]))
		}
	})
	const add = () => {
		const card: PanelCard = { id: newId(), title: `${m.addCard.slice(2)} ${cards.length + 1}`, query: '', form: 'table', at: roomFor(saved) }
		change({ cards: [...withPlaces(cards, saved), card] })
		setOpen(card.id)
	}
	const duplicate = (card: PanelCard) => change({ cards: [...withPlaces(cards, saved), { ...card, id: newId(), width: undefined, at: roomFor(saved, saved[card.id]) }] })
	const remove = (id: string) => {
		setChoices(now => unchoose(cards, now, id))
		setOpen(undefined)
		change({ cards: withPlaces(cards, saved).filter(c => c.id !== id) })
	}

	useEffect(() => {
		if (!big) return
		const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setBig(undefined) }
		document.addEventListener('keydown', escape)
		return () => document.removeEventListener('keydown', escape)
	}, [big])
	useEffect(() => { if (!onChange) { setOpen(undefined); setFiltersOpen(false) } }, [!onChange])

	const editing = onChange && cards.find(c => c.id === open)
	if (editing) {
		return (
			<CardEditor key={editing.id} api={api} schema={schema} card={editing} cards={cards} place={saved[editing.id]} panelRefresh={refresh} requestFor={requestFor}
				variables={[...new Set([...variables.map(v => v.name), ...cards.filter(c => c.id !== editing.id).flatMap(c => (c.emits ?? []).map(e => e.variable))])]}
				onChange={patch => change({ cards: cards.map(c => c.id === editing.id ? { ...c, ...patch } : c) })}
				onPlace={to => place(editing.id, to)} onRemove={() => remove(editing.id)}
				onDone={() => setOpen(undefined)} loadDomain={loadDomain} revision={revision} theme={theme} locale={locale} culture={culture} />
		)
	}
	const time = new Intl.DateTimeFormat(culture, { timeStyle: 'medium' })
	const ordered = [...cards].sort((a, b) => places[a.id].y - places[b.id].y || places[a.id].x - places[b.id].x)
	return (
		<div ref={root} className="lw-dashboard">
			<div className="lw-header">
				<button type="button" onClick={runAll}><RefreshCw size={14} aria-hidden="true" /> {m.refresh}</button>
				{onChange
					? (
						<>
							<label className="lw-inline">{m.refreshEvery}
								<select aria-label={m.refreshEvery} value={refresh ?? 0} onChange={e => change({ refresh: Number(e.target.value) || undefined })}>
									{refreshesWith(refresh).map(s => <option key={s} value={s}>{everyText(s, m.byHand)}</option>)}
								</select>
							</label>
							<button type="button" onClick={() => setFiltersOpen(true)}>{m.filters}{variables.length ? ` (${variables.length})` : ''}</button>
							<button type="button" onClick={add}>{m.addCard}</button>
						</>
						)
					: !!refresh && <span className="lw-muted">{m.refreshEvery}: {everyText(refresh, m.byHand)}</span>}
				<span className="lw-spacer" />
				{actions}
			</div>
			<DashboardFilters api={api} schema={schema} variables={variables} values={valuesNow(filters, choices)} choices={choices} titleOf={id => cards.find(c => c.id === id)?.title ?? ''} textOf={textOfChoice}
				onFilter={filter} onClear={id => setChoices(now => unchoose(cards, now, id))} locale={locale} />
			{filtersOpen && onChange && <FiltersDialog variables={variables} onChange={next => change({ variables: next.length ? next : undefined })} onClose={() => setFiltersOpen(false)} theme={theme} locale={locale} />}
			{cards.length === 0 && <p className="lw-muted">{m.noCards}</p>}
			<div ref={grid} className={`lw-dashboard-grid${onChange ? ' lw-designing' : ''}`}
				style={{ gridAutoRows: ROW_HEIGHT, gap: GRID_GAP, minHeight: cards.length ? (heightOf(places) + (onChange ? 4 : 0)) * (ROW_HEIGHT + GRID_GAP) : undefined, ['--lw-cell-h' as string]: `${ROW_HEIGHT + GRID_GAP}px`, ['--lw-gap' as string]: `${GRID_GAP}px` }}>
				{ordered.map(card => {
					const at = places[card.id]
					const outcome = outcomes[card.id]
					const every = refreshOf(card, refresh)
					const maximized = big === card.id
					return (
						<section key={card.id} aria-label={card.title} className={`lw-card${maximized ? ' lw-card-max' : ''}${moving?.id === card.id ? ' lw-moving' : ''}`}
							style={{ gridColumn: `${at.x + 1} / span ${at.w}`, gridRow: `${at.y + 1} / span ${at.h}` }}>
							<header>
								{onChange && !maximized && <span className="lw-card-handle" role="button" tabIndex={0} aria-label={format(m.move, { name: card.title })} title={format(m.move, { name: card.title })} {...handle(card.id, 'move')}><GripVertical size={14} aria-hidden="true" /></span>}
								<strong title={card.title}>{card.title}</strong>
								<span className="lw-spacer" />
								<span className="lw-card-tools">
									{card.form !== 'text' && <button type="button" className="lw-icon-button" aria-label={`${m.refresh} ${card.title}`} onClick={() => run(card.id)}
										title={[m.refresh, outcome?.at && format(m.updatedAt, { time: time.format(outcome.at) }), every > 0 && `${m.refreshEvery}: ${everyText(every, m.byHand)}`].filter(Boolean).join(' · ')}><RefreshCw size={13} aria-hidden="true" /></button>}
									{(isChart(card.form) || card.form === 'number') && <button type="button" className="lw-icon-button" aria-pressed={!!tables[card.id]} aria-label={`${m.asTable} ${card.title}`} title={m.asTable} onClick={() => setTables(t => ({ ...t, [card.id]: !t[card.id] }))}><Table size={13} aria-hidden="true" /></button>}
									<button type="button" className="lw-icon-button" aria-label={`${maximized ? m.restore : m.maximize} ${card.title}`} title={maximized ? m.restore : m.maximize} onClick={() => setBig(maximized ? undefined : card.id)}>{maximized ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}</button>
									{onChange && !maximized && (
										<>
											<button type="button" className="lw-icon-button" aria-label={`${m.duplicate} ${card.title}`} title={m.duplicate} onClick={() => duplicate(card)}><Copy size={13} aria-hidden="true" /></button>
											<button type="button" className="lw-icon-button" aria-label={`${m.edit} ${card.title}`} title={m.edit} onClick={() => setOpen(card.id)}><Pencil size={13} aria-hidden="true" /></button>
											<button type="button" className="lw-icon-button" aria-label={`${m.remove} ${card.title}`} title={m.remove} onClick={() => remove(card.id)}><Trash2 size={13} aria-hidden="true" /></button>
										</>
									)}
								</span>
							</header>
							<div className="lw-card-body">
								<CardBody card={card} request={requestFor(card)} outcome={outcome} asTable={tables[card.id]} nameOf={nameOf} onPick={pick(card)}
									selected={chosenRows(card, choices, rowsOf(outcome?.result))} theme={theme} locale={locale} culture={culture} />
							</div>
							{onChange && !maximized && <span className="lw-card-corner" role="button" tabIndex={0} aria-label={format(m.resize, { name: card.title })} title={format(m.resize, { name: card.title })} {...handle(card.id, 'size')} />}
						</section>
					)
				})}
			</div>
		</div>
	)
}
