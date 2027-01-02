import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlignLeft, ChartArea, ChartBar, ChartColumn, ChartLine, ChartPie, ChartScatter, Donut, Funnel, Gauge, Grid3x3, Hash, LayoutGrid, Play, Radar, Table, WandSparkles, type LucideIcon } from 'lucide-react'
import type { QueryApiPort } from '../application/ports'
import { dashboardMessagesOf } from '../domain/dashboardI18n'
import type { DomainInfo } from '../domain/diagram'
import { format } from '../domain/i18n'
import { COLUMNS, Place } from '../domain/panelGrid'
import { CardRequest, dependentsOf, variablesIn } from '../domain/panelLinks'
import { CardNames, CardOptions, columnsOf, isChart, isPickable, namesOfText, namesText, PANEL_FORMS, PanelCard, PanelForm, rowsOf } from '../domain/panels'
import { formatQuery } from '../domain/queryFormat'
import { queryTokens } from '../domain/queryTokens'
import { WizardStart, wizardStartOf } from '../domain/queryWizard'
import { CardBody } from './CardBody'
import { CodeEditor } from './CodeEditor'
import { QueryWizard } from './QueryWizard'
import { useFillHeight } from './useFillHeight'
import { usePanelRun } from './usePanelRun'
import { useQueryHelp } from './useQueryHelp'

const FORM_ICONS: Record<PanelForm, LucideIcon> = {
	number: Hash, gauge: Gauge, table: Table, bar: ChartColumn, hbar: ChartBar, line: ChartLine, area: ChartArea, pie: ChartPie, donut: Donut, scatter: ChartScatter,
	heatmap: Grid3x3, treemap: LayoutGrid, funnel: Funnel, radar: Radar, text: AlignLeft
}

/** how often a card can be read again, in seconds; 0, by hand */
export const REFRESHES = [0, 5, 10, 30, 60, 300, 900, 3600]
export const everyText = (seconds: number, byHand: string) => seconds === 0 ? byHand : seconds < 60 ? `${seconds} s` : seconds < 3600 ? `${seconds / 60} min` : `${seconds / 3600} h`
/** the ones there are, and the one written by hand in a file */
export const refreshesWith = (own?: number) => own === undefined || REFRESHES.includes(own) ? REFRESHES : [...REFRESHES, own].sort((a, b) => a - b)

const AXES: PanelForm[] = ['bar', 'hbar', 'line', 'area']

export interface CardEditorProps {
	api: QueryApiPort
	schema: string
	card: PanelCard
	/** all those of the dashboard, this one too: who it changes */
	cards: PanelCard[]
	/** the variables the filters and the other cards give */
	variables: string[]
	place: Place
	/** the auto-refresh of the dashboard */
	panelRefresh?: number
	/** what it asks with the values there are now */
	requestFor: (card: PanelCard) => CardRequest
	onChange: (patch: Partial<PanelCard>) => void
	onPlace: (place: Place) => void
	onRemove: () => void
	onDone: () => void
	loadDomain?: () => Promise<DomainInfo>
	revision?: string
	theme?: 'light' | 'dark'
	locale?: string
	culture?: string
}

/** The names of the values that are codes: written as text, and taken when it is left */
const NamesField: React.FC<{ label: string, hint: string, names?: CardNames, onChange: (names?: CardNames) => void }> = ({ label, hint, names, onChange }) => {
	const [text, setText] = useState(() => namesText(names))
	const leave = () => { const next = namesOfText(text); setText(namesText(next)); if (JSON.stringify(next) !== JSON.stringify(names)) onChange(next) }
	return <label>{label}<textarea aria-label={label} rows={2} spellCheck={false} placeholder="status: 0=open, 1=closed" title={hint} value={text} onChange={e => setText(e.target.value)} onBlur={leave} /></label>
}

/**
 * A card of a dashboard as a form: its query in the editor of the queries (suggestions, hovers, errors) or by its wizard,
 * run to see it; and how it is shown, what a click on it chooses, its refresh and its place. What is changed is in the
 * dashboard at once; it is kept by the Save of the dashboard.
 */
export const CardEditor: React.FC<CardEditorProps> = ({ api, schema, card, cards, variables, place, panelRefresh, requestFor, onChange, onPlace, onRemove, onDone, loadDomain, revision, theme = 'light', locale, culture }) => {
	const m = dashboardMessagesOf(locale)
	const { domain, suggest } = useQueryHelp(api, schema, loadDomain, variables, revision)
	const [part, setPart] = useState<'chart' | 'interaction' | 'place'>('chart')
	const [wizard, setWizard] = useState<WizardStart>()
	const box = useRef<HTMLDivElement>(null)
	const height = useFillHeight(box, 480)
	const entities = useMemo(() => (domain?.entities ?? []).map(e => e.name), [domain])
	const decorations = useMemo(() => queryTokens(card.query, entities), [card.query, entities])

	// it runs when it is asked to, not at each letter: what was run last
	const [ran, setRan] = useState<CardRequest>(() => requestFor(card))
	const request = requestFor(card)
	const { outcomes, run } = usePanelRun(api, schema, [{ id: card.id, request: ran, every: 0 }], false, () => true)
	const runNow = (query = card.query) => {
		const next = requestFor({ ...card, query })
		if (JSON.stringify(next) === JSON.stringify(ran)) run(card.id)
		else setRan(next)
	}
	const outcome = outcomes[card.id]
	const [columns, setColumns] = useState<string[]>([])
	useEffect(() => { if (outcome?.at && !outcome.error) setColumns(columnsOf(rowsOf(outcome.result))) }, [outcome])

	const option = (patch: CardOptions) => {
		const options = Object.fromEntries(Object.entries({ ...card.options, ...patch }).filter(([, v]) => v !== undefined && v !== '')) as CardOptions
		onChange({ options: Object.keys(options).length ? options : undefined })
	}
	const withCurrent = (names: (string | undefined)[]) => [...new Set([...columns, ...names.filter((n): n is string => !!n)])]
	const column = (label: string, key: 'label' | 'series' | 'size', none: string) => (
		<label>{label}<select aria-label={label} value={card[key] ?? ''} onChange={e => onChange({ [key]: e.target.value || undefined })}>
			<option value="">{none}</option>{withCurrent([card[key]]).map(c => <option key={c} value={c}>{c}</option>)}
		</select></label>
	)
	const check = (label: string, on: boolean, set: (on: boolean) => void) => <label className="lw-check"><input type="checkbox" aria-label={label} checked={on} onChange={e => set(e.target.checked)} /> {label}</label>
	const number = (label: string, key: 'limit' | 'decimals' | 'min' | 'max' | 'target', min?: number) => (
		<label>{label}<input type="number" aria-label={label} min={min} step={key === 'limit' || key === 'decimals' ? 1 : 'any'} value={card.options?.[key] ?? ''} onChange={e => option({ [key]: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
	)
	const text = (label: string, key: 'prefix' | 'suffix') => <label>{label}<input aria-label={label} value={card.options?.[key] ?? ''} onChange={e => option({ [key]: e.target.value })} /></label>
	const placeField = (label: string, key: keyof Place, from: number, to?: number) => (
		<label>{label}<input type="number" aria-label={label} min={from} max={to} value={place[key] + (key === 'x' || key === 'y' ? 1 : 0)}
			onChange={e => { if (e.target.value !== '') onPlace({ ...place, [key]: Number(e.target.value) - (key === 'x' || key === 'y' ? 1 : 0) }) }} /></label>
	)
	const { form } = card
	const formText = (f: PanelForm) => m[`form${f[0].toUpperCase()}${f.slice(1)}` as keyof typeof m]
	const emits = card.emits ?? []
	const setEmits = (next: typeof emits) => onChange({ emits: next.length ? next : undefined })
	const changed = dependentsOf(cards, card.id).map(id => cards.find(c => c.id === id)?.title ?? id)
	const used = variablesIn(card, entities)

	if (wizard && domain) {
		return (
			<div ref={box} className="lw-card-editor-wizard" style={{ height: height ?? '75vh' }}>
				<QueryWizard inline api={api} schema={schema} domain={domain} {...wizard} theme={theme} locale={locale} onClose={() => setWizard(undefined)}
					onAccept={(state, query) => { setWizard(undefined); onChange({ query, wizard: state }); runNow(query) }} />
			</div>
		)
	}
	return (
		<div ref={box} className="lw-card-editor" style={{ height: height ?? '75vh' }}>
			<div className="lw-card-editor-main">
				<div className="lw-header">
					<label className="lw-inline">{m.title}<input aria-label={m.title} value={card.title} onChange={e => onChange({ title: e.target.value })} /></label>
					<span className="lw-spacer" />
					<button type="button" className="lw-danger" onClick={onRemove}>{m.remove}</button>
					<button type="button" className="lw-primary" onClick={onDone}>{m.done}</button>
				</div>
				{form === 'text'
					? <textarea className="lw-card-editor-text" aria-label={m.text} value={card.text ?? ''} onChange={e => onChange({ text: e.target.value })} />
					: (
						<>
							<div className="lw-header">
								<span className="lw-type">{m.query}</span>
								<span className="lw-spacer" />
								<button type="button" disabled={!domain} onClick={() => { if (domain) setWizard(wizardStartOf(card.query, domain, card.wizard)) }}><WandSparkles size={14} aria-hidden="true" /> {m.wizard}</button>
								<button type="button" disabled={!card.query.trim()} onClick={() => onChange({ query: formatQuery(card.query) })}>{m.format}</button>
								<button type="button" className="lw-primary" disabled={!card.query.trim()} title="Ctrl+Enter" onClick={() => runNow()}><Play size={14} aria-hidden="true" /> {m.run}</button>
							</div>
							<div className="lw-card-editor-query">
								<CodeEditor locale={locale} ariaLabel={m.query} language="typescript" theme={theme} value={card.query} lambda completion={suggest} triggerCharacters={['.']} decorations={decorations}
									onChange={query => onChange({ query })} onRun={() => runNow()} height="100%" />
							</div>
							<span className="lw-type" title={m.dataHint}>{m.data}</span>
							<CodeEditor locale={locale} ariaLabel={m.data} language="json" compact theme={theme} value={card.data ?? ''} onChange={data => onChange({ data: data || undefined })} onRun={() => runNow()} height={56} />
							{used.length > 0 && <small className="lw-muted">{format(m.uses, { names: used.join(', ') })}</small>}
							<section className="lw-card-editor-preview" aria-label={m.preview}>
								<CardBody card={card} request={'query' in request ? ran : request} outcome={outcome} before={m.runToSee} theme={theme} locale={locale} culture={culture} />
							</section>
						</>
						)}
			</div>
			<div className="lw-card-editor-side lw-form">
				<div className="lw-toolbar lw-function-tabs" role="tablist" aria-label={card.title}>
					{([['chart', m.chart], ['interaction', m.interaction], ['place', m.placeAndRefresh]] as const).map(([key, label]) =>
						<button key={key} type="button" role="tab" aria-selected={part === key} className={part === key ? 'lw-active' : ''} onClick={() => setPart(key)}>{label}</button>)}
				</div>
				{part === 'chart' && (
					<>
						<div className="lw-form-picker" role="radiogroup" aria-label={m.shownAs}>
							{PANEL_FORMS.map(f => {
								const Icon = FORM_ICONS[f]
								return <button key={f} type="button" role="radio" aria-checked={form === f} className={form === f ? 'lw-active' : ''} onClick={() => onChange({ form: f })}><Icon size={20} aria-hidden="true" /><span>{formText(f)}</span></button>
							})}
						</div>
						{isChart(form) && form !== 'gauge' && column(m.labels, 'label', m.automatic)}
						{form !== 'text' && columns.length + (card.values?.length ?? 0) > 0 && (
							<fieldset className="lw-form-group"><legend>{m.values}{!card.values?.length && ` · ${m.automatic}`}</legend>
								{withCurrent(card.values ?? []).filter(c => c !== card.label || card.values?.includes(c)).map(c => check(c, !!card.values?.includes(c), on => {
									// one number: its column; the others, the ones ticked
									const one = form === 'number' || form === 'gauge'
									const next = on ? one ? [c] : [...(card.values ?? []), c] : (card.values ?? []).filter(v => v !== c)
									onChange({ values: next.length ? next : undefined })
								})).map((field, i) => <React.Fragment key={i}>{field}</React.Fragment>)}
							</fieldset>
						)}
						{[...AXES, 'scatter', 'heatmap', 'treemap', 'radar'].includes(form) && column(m.series, 'series', m.none)}
						{form === 'scatter' && column(m.size, 'size', m.none)}
						{AXES.includes(form) && check(m.stacked, !!card.options?.stacked, on => option({ stacked: on || undefined }))}
						{(form === 'line' || form === 'area') && check(m.smooth, !!card.options?.smooth, on => option({ smooth: on || undefined }))}
						{[...AXES, 'heatmap'].includes(form) && check(m.showValues, !!card.options?.labels, on => option({ labels: on || undefined }))}
						{['pie', 'donut', 'funnel'].includes(form) && check(m.showValues, card.options?.labels !== false, on => option({ labels: on ? undefined : false }))}
						{[...AXES, 'pie', 'donut', 'funnel', 'scatter', 'radar'].includes(form) && check(m.legend, card.options?.legend !== false, on => option({ legend: on ? undefined : false }))}
						{[...AXES, 'pie', 'donut', 'funnel'].includes(form) && (
							<label>{m.sort}<select aria-label={m.sort} value={card.options?.sort ?? ''} onChange={e => option({ sort: (e.target.value || undefined) as CardOptions['sort'] })}>
								<option value="">{m.asItComes}</option><option value="desc">{m.descending}</option><option value="asc">{m.ascending}</option>
							</select></label>
						)}
						{form !== 'text' && (
							<div className="lw-card-editor-pairs">
								{!['number', 'gauge', 'scatter'].includes(form) && number(m.limit, 'limit', 1)}
								{number(m.decimals, 'decimals', 0)}
								{text(m.prefix, 'prefix')}{text(m.suffix, 'suffix')}
								{[...AXES, 'gauge', 'scatter', 'heatmap'].includes(form) && <>{number(m.min, 'min')}{number(m.max, 'max')}</>}
								{[...AXES, 'gauge', 'number'].includes(form) && number(m.target, 'target')}
							</div>
						)}
						{form !== 'text' && form !== 'number' && form !== 'gauge' && <NamesField key={card.id} label={m.names} hint={m.namesHint} names={card.names} onChange={names => onChange({ names })} />}
						{form !== 'text' && check(m.compact, !!card.options?.compact, on => option({ compact: on || undefined }))}
					</>
				)}
				{part === 'interaction' && (!isPickable(form)
					? <p className="lw-muted">{m.notPickable}</p>
					: (
						<>
							<strong>{m.onClick}</strong>
							{emits.map((e, i) => (
								<div key={i} className="lw-filter-row">
									<label>{m.variable}<input aria-label={m.variable} list={`lw-variables-${card.id}`} spellCheck={false} value={e.variable} onChange={ev => setEmits(emits.map((x, j) => j === i ? { ...x, variable: ev.target.value.replace(/\W/g, '').replace(/^\d+/, '') } : x))} /></label>
									<label>{m.column}<select aria-label={m.column} value={e.column} onChange={ev => setEmits(emits.map((x, j) => j === i ? { ...x, column: ev.target.value } : x))}>
										{!e.column && <option value="">—</option>}{withCurrent([e.column]).map(c => <option key={c} value={c}>{c}</option>)}
									</select></label>
									<button type="button" className="lw-icon" aria-label={`${m.remove} ${e.variable}`} title={m.remove} onClick={() => setEmits(emits.filter((_, j) => j !== i))}>×</button>
								</div>
							))}
							<datalist id={`lw-variables-${card.id}`}>{[...new Set([...variables, ...cards.filter(c => c.id !== card.id).flatMap(c => variablesIn(c, entities))])].map(v => <option key={v} value={v} />)}</datalist>
							<button type="button" onClick={() => { const c = card.label ?? columns[0] ?? ''; setEmits([...emits, { variable: emits.some(e => e.variable === c) ? '' : c.replace(/\W/g, ''), column: c }]) }}>{m.addChoice}</button>
							{changed.length > 0 && <p role="status">{format(m.changes, { names: changed.join(', ') })}</p>}
							<small className="lw-muted">{m.onClickHint}</small>
						</>
						))}
				{part === 'place' && (
					<>
						{form !== 'text' && (
							<label>{m.refreshEvery}<select aria-label={m.refreshEvery} value={card.refresh ?? ''} onChange={e => onChange({ refresh: e.target.value === '' ? undefined : Number(e.target.value) })}>
								<option value="">{format(m.asDashboard, { every: everyText(panelRefresh ?? 0, m.byHand) })}</option>
								{refreshesWith(card.refresh).map(s => <option key={s} value={s}>{everyText(s, m.byHand)}</option>)}
							</select></label>
						)}
						<div className="lw-card-editor-pairs">
							{placeField(m.placeX, 'x', 1, COLUMNS)}{placeField(m.placeY, 'y', 1)}{placeField(m.placeW, 'w', 1, COLUMNS)}{placeField(m.placeH, 'h', 1)}
						</div>
					</>
				)}
			</div>
		</div>
	)
}
