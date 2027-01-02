import type { WizardState } from './queryWizard'
import type { Place } from './panelGrid'

/**
 * A dashboard of the IDE (docs/FILES_AND_PANELS.md §2; its kind is `panel` in the workbench, `dashboard` in a project of
 * the application): cards placed in a page of 12 columns, each one a query and how its result is shown. A card can
 * choose the values (variables) of the others; the filters of the dashboard choose them too (panelLinks.ts). It runs
 * with the credential of the connection: its view and its permissions.
 */
export const PANEL_FORMS = ['number', 'gauge', 'table', 'bar', 'hbar', 'line', 'area', 'pie', 'donut', 'scatter', 'heatmap', 'treemap', 'funnel', 'radar', 'text'] as const
export type PanelForm = typeof PANEL_FORMS[number]

/** the forms drawn by the library of charts (the others are HTML) */
export const isChart = (form: PanelForm): boolean => !['number', 'table', 'text'].includes(form)

/** a row can be chosen in it */
export const isPickable = (form: PanelForm): boolean => !['number', 'gauge', 'radar', 'text'].includes(form)

/** How a card is shown; what its form doesn't use is left alone */
export interface CardOptions {
	/** bars and areas, one over the other */
	stacked?: boolean
	smooth?: boolean
	/** the value written on each mark */
	labels?: boolean
	/** false: without its legend */
	legend?: boolean
	/** by its first value */
	sort?: 'asc' | 'desc'
	/** the first rows, once sorted */
	limit?: number
	decimals?: number
	/** 12,900 as 12.9K */
	compact?: boolean
	prefix?: string
	suffix?: string
	min?: number
	max?: number
	/** a line at a value (bars, lines, areas), what a number or a gauge is compared with */
	target?: number
}

/** What a click on a row (a bar, a point, a slice) chooses: the value of a column, for a variable */
export interface CardEmit { variable: string, column: string }

/** by column, the name of each of its values (as text) */
export type CardNames = Record<string, Record<string, string>>

export interface PanelCard {
	id: string
	title: string
	/** the query, as the query editor has it */
	query: string
	/** JSON text of its parameters: the value of a variable while nothing chooses another */
	data?: string
	form: PanelForm
	/** the column of the labels (the x of a scatter); none, the first one */
	label?: string
	/** the columns of the values; none, every numeric one but the label */
	values?: string[]
	/** the column whose values are the series (the rows of a heatmap, the groups of a treemap) */
	series?: string
	/** scatter: the column of the size of each point */
	size?: string
	/** a card of text: what it says */
	text?: string
	/** where it is in the page of 12 columns; none (a panel of before), one after the other */
	at?: Place
	/** up to ui 0.23: how many columns of the grid of then it took */
	width?: 1 | 2
	/** seconds between two refreshes of this card; 0, only by hand; none, as the dashboard says */
	refresh?: number
	options?: CardOptions
	/** how the values of a column are told, when they are codes: { status: { 0: 'open', 1: 'closed' } } */
	names?: CardNames
	emits?: CardEmit[]
	/** the wizard that wrote its query */
	wizard?: WizardState
}

export const VARIABLE_TYPES = ['text', 'number', 'date', 'boolean', 'list'] as const

/** A filter of the dashboard: a variable of the queries of its cards, chosen over them */
export interface PanelVariable {
	name: string
	label?: string
	type: typeof VARIABLE_TYPES[number]
	/** its value when it opens */
	value?: unknown
	/** a list: what can be chosen */
	options?: unknown[]
	/** a list: the query whose first column is what can be chosen */
	query?: string
}

export interface PanelContent {
	cards: PanelCard[]
	variables?: PanelVariable[]
	/** seconds between two refreshes of the cards that don't say theirs; 0 or none, only by hand */
	refresh?: number
}

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const isString = (v: unknown): v is string => typeof v === 'string'
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isName = (v: unknown): v is string => isString(v) && /^[A-Za-z_]\w*$/.test(v)

const optionsOf = (raw: unknown): CardOptions | undefined => {
	if (!isObject(raw)) return undefined
	const out: Record<string, unknown> = {}
	for (const key of ['stacked', 'smooth', 'labels', 'legend', 'compact']) if (typeof raw[key] === 'boolean') out[key] = raw[key]
	for (const key of ['limit', 'decimals', 'min', 'max', 'target']) if (isNumber(raw[key])) out[key] = raw[key]
	for (const key of ['prefix', 'suffix']) if (isString(raw[key])) out[key] = raw[key]
	if (raw.sort === 'asc' || raw.sort === 'desc') out.sort = raw.sort
	return Object.keys(out).length ? out as CardOptions : undefined
}

const placeOf = (raw: unknown): Place | undefined => {
	if (!isObject(raw) || !['x', 'y', 'w', 'h'].every(k => isNumber(raw[k]))) return undefined
	const w = Math.min(12, Math.max(1, Math.round(raw.w)))
	return { x: Math.min(12 - w, Math.max(0, Math.round(raw.x))), y: Math.max(0, Math.round(raw.y)), w, h: Math.max(1, Math.round(raw.h)) }
}

/** The cards of a dashboard as they come (an export, a file written by hand), checked */
const namesOf = (raw: unknown): CardNames | undefined => {
	if (!isObject(raw)) return undefined
	const columns = Object.entries(raw).filter(([, v]) => isObject(v))
		.map(([column, v]) => [column, Object.fromEntries(Object.entries(v as object).filter(([, name]) => ['string', 'number', 'boolean'].includes(typeof name)).map(([value, name]) => [value, String(name)]))] as const)
		.filter(([, v]) => Object.keys(v).length)
	return columns.length ? Object.fromEntries(columns) : undefined
}

/** The names of a card as they are written, a line for each column: `status: 0=open, 1=closed` */
export const namesText = (names?: CardNames): string =>
	Object.entries(names ?? {}).map(([column, values]) => `${column}: ${Object.entries(values).map(([value, name]) => `${value}=${name}`).join(', ')}`).join('\n')

export const namesOfText = (text: string): CardNames | undefined => namesOf(Object.fromEntries(text.split('\n').flatMap(line => {
	const at = line.indexOf(':')
	if (at < 1) return []
	const values = line.slice(at + 1).split(',').map(v => [v.slice(0, v.indexOf('=')).trim(), v.slice(v.indexOf('=') + 1).trim()]).filter(([value, name], i, all) => value && name && all.findIndex(o => o[0] === value) === i)
	return [[line.slice(0, at).trim(), Object.fromEntries(values)]]
})))

export const cardsOf = (raw: unknown): PanelCard[] => (Array.isArray(raw) ? raw : []).filter(c => isObject(c) && isString(c.id) && (isString(c.query) || c.form === 'text')).map((c: any) => {
	const at = placeOf(c.at)
	const options = optionsOf(c.options)
	const names = namesOf(c.names)
	const emits = (Array.isArray(c.emits) ? c.emits : []).filter((e: any) => isObject(e) && isName(e.variable) && isString(e.column)).map((e: any) => ({ variable: e.variable, column: e.column }))
	return {
		id: c.id,
		title: isString(c.title) ? c.title : '',
		query: isString(c.query) ? c.query : '',
		...(isString(c.data) ? { data: c.data } : isObject(c.data) ? { data: JSON.stringify(c.data) } : {}),
		form: PANEL_FORMS.includes(c.form) ? c.form : 'table',
		...(isString(c.label) ? { label: c.label } : {}),
		...(Array.isArray(c.values) ? { values: c.values.filter(isString) } : {}),
		...(isString(c.series) ? { series: c.series } : {}),
		...(isString(c.size) ? { size: c.size } : {}),
		...(isString(c.text) ? { text: c.text } : {}),
		...(at ? { at } : {}),
		...(c.width === 2 ? { width: 2 as const } : {}),
		...(isNumber(c.refresh) && c.refresh >= 0 ? { refresh: c.refresh } : {}),
		...(options ? { options } : {}),
		...(names ? { names } : {}),
		...(emits.length ? { emits } : {}),
		...(isObject(c.wizard) ? { wizard: c.wizard as WizardState } : {})
	}
})

export const variablesOf = (raw: unknown): PanelVariable[] => (Array.isArray(raw) ? raw : []).filter(v => isObject(v) && isName(v.name)).map((v: any) => ({
	name: v.name,
	...(isString(v.label) ? { label: v.label } : {}),
	type: VARIABLE_TYPES.includes(v.type) ? v.type : 'text',
	...(v.value !== undefined && v.value !== null ? { value: v.value } : {}),
	...(Array.isArray(v.options) ? { options: v.options } : {}),
	...(isString(v.query) ? { query: v.query } : {})
}))

/** A dashboard as it comes: an item of the workbench, an element of a project */
export const panelContentOf = (raw: unknown): PanelContent => {
	const r = isObject(raw) ? raw : {}
	const variables = variablesOf(r.variables)
	return { cards: cardsOf(r.cards), ...(variables.length ? { variables } : {}), ...(isNumber(r.refresh) && r.refresh > 0 ? { refresh: r.refresh } : {}) }
}

/** The seconds between two refreshes of a card: its own, else those of its dashboard; 0, only by hand */
export const refreshOf = (card: PanelCard, panel: number | undefined): number => card.form === 'text' ? 0 : card.refresh ?? panel ?? 0

// ─── its data ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type PanelRow = Record<string, unknown>

export const rowsOf = (result: unknown): PanelRow[] => result === undefined || result === null
	? []
	: Array.isArray(result) ? result.map(r => isObject(r) ? r : { value: r }) : isObject(result) ? [result] : [{ value: result }]

/** every key of every row: a read leaves out the null values (λORM ≥ 5), the first row may not have them all */
export const columnsOf = (rows: PanelRow[]): string[] => [...new Set(rows.flatMap(r => Object.keys(r)))]

const isNumeric = (v: unknown) => isNumber(v) || (isString(v) && v.trim() !== '' && Number.isFinite(Number(v)))
export const toNumber = (v: unknown): number | null => isNumeric(v) ? Number(v) : null

/** The first value of the result, or that of a column: a count, a sum */
export const numberOf = (result: unknown, column?: string): unknown => {
	const [first] = rowsOf(result)
	if (!first) return undefined
	return column && column in first ? first[column] : Object.values(first)[0]
}

/** a value as a label: a date without its midnight */
export const labelOf = (v: unknown): string => {
	if (v === null || v === undefined) return ''
	if (typeof v === 'object') return JSON.stringify(v)
	const text = String(v)
	const date = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.exec(text)
	return date ? date[2] === '00:00' ? date[1] : `${date[1]} ${date[2]}` : text
}

/** A value of a chart, and the row of the result it is of (a click chooses it) */
export interface ChartPoint { value: number | null, row: number }
export interface ChartSeries { name: string, points: ChartPoint[] }
export interface PanelChart { labels: string[], series: ChartSeries[] }

/** the columns a card reads of a result */
export const cardColumns = (rows: PanelRow[], card: Pick<PanelCard, 'label' | 'values' | 'series' | 'size'>): { label: string, values: string[], series?: string, size?: string } => {
	const columns = columnsOf(rows)
	const has = (c?: string) => c && columns.includes(c) ? c : undefined
	const label = has(card.label) ?? columns.find(c => c !== card.series) ?? ''
	const series = has(card.series)
	const chosen = (card.values ?? []).filter(v => columns.includes(v))
	const values = chosen.length ? chosen : columns.filter(c => c !== label && c !== series && c !== card.size && rows.some(r => isNumeric(r[c])))
	return { label, values, series, size: has(card.size) }
}

/** The labels and the series of a chart from the rows of a result: a series by column of values, or by value of `series` */
/** A value of a column, as a card tells it */
export const nameOfValue = (card: Pick<PanelCard, 'names'>, column: string, v: unknown): string => {
	const names = card.names?.[column]
	return names && Object.prototype.hasOwnProperty.call(names, String(v)) ? names[String(v)] : labelOf(v)
}

export const chartOf = (result: unknown, card: Pick<PanelCard, 'label' | 'values' | 'series' | 'size' | 'options' | 'names'> = {}): PanelChart => {
	const rows = rowsOf(result)
	const { label, values, series: by } = cardColumns(rows, card)
	const labels: string[] = []
	const at = new Map<string, number>()
	const indexOf = (row: PanelRow, i: number): number => {
		const text = nameOfValue(card, label, row[label])
		// a series by column: a row is a label, even when two say the same
		const key = by ? text : `${i}`
		const known = at.get(key)
		if (known !== undefined) return known
		at.set(key, labels.length)
		return labels.push(text) - 1
	}
	const series = new Map<string, ChartPoint[]>()
	if (!by) for (const name of values) series.set(name, [])
	rows.forEach((row, i) => {
		const k = indexOf(row, i)
		if (by) {
			const name = nameOfValue(card, by, row[by])
			if (!series.has(name)) series.set(name, [])
			const points = series.get(name)!
			const value = toNumber(row[values[0]])
			// two rows of the same label and series: their sum
			points[k] = points[k] ? { ...points[k], value: points[k].value === null && value === null ? null : (points[k].value ?? 0) + (value ?? 0) } : { value, row: i }
		} else for (const name of values) series.get(name)![k] = { value: toNumber(row[name]), row: i }
	})
	const chart = { labels, series: [...series].map(([name, points]) => ({ name, points: labels.map((_, k) => points[k] ?? { value: null, row: -1 }) })) }
	return arranged(chart, card.options)
}

/** sorted by the total of each label, and only its first ones */
const arranged = (chart: PanelChart, options: CardOptions = {}): PanelChart => {
	const { sort, limit } = options
	if (!sort && !limit) return chart
	const order = chart.labels.map((_, i) => i)
	if (sort) {
		const total = order.map(i => chart.series.reduce((sum, s) => sum + (s.points[i].value ?? 0), 0))
		order.sort((a, b) => sort === 'asc' ? total[a] - total[b] : total[b] - total[a])
	}
	const kept = limit && limit > 0 ? order.slice(0, limit) : order
	return { labels: kept.map(i => chart.labels[i]), series: chart.series.map(s => ({ name: s.name, points: kept.map(i => s.points[i]) })) }
}

/** What the SVG lines of the reports of performance draw (charts.tsx) */
export interface ChartData { labels: string[], series: { name: string, values: number[] }[] }

/** Up to 6 significant digits, with the culture's separators: 1234.5 → 1,234.5 */
export const formatNumber = (value: number, culture?: string) =>
	new Intl.NumberFormat(culture, { maximumSignificantDigits: 6 }).format(value)

/** A number as its card says: its decimals, 12.9K, what goes before and after */
export const formatCard = (value: number, options: CardOptions = {}, culture?: string): string => {
	const { decimals, compact, prefix = '', suffix = '' } = options
	const places = decimals === undefined ? undefined : Math.min(20, Math.max(0, Math.round(decimals)))
	const text = places === undefined && !compact
		? formatNumber(value, culture)
		: new Intl.NumberFormat(culture, { ...(compact ? { notation: 'compact' as const } : {}), ...(places === undefined ? { maximumFractionDigits: 1 } : { minimumFractionDigits: places, maximumFractionDigits: places }) }).format(value)
	return `${prefix}${text}${suffix}`
}

/** A "nice" top for an axis: 0…max rounded up to 1, 2 or 5 × 10^n */
export const niceMax = (max: number): number => {
	if (!(max > 0)) return 1
	const power = 10 ** Math.floor(Math.log10(max))
	const step = [1, 2, 5, 10].find(s => s * power >= max)!
	return step * power
}
