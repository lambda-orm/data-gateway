import type { PanelCard, PanelRow, PanelVariable } from './panels'
import { queryTokens } from './queryTokens'

/**
 * How the cards of a dashboard depend on each other: a click on a row of one chooses the value of some variables (its
 * `emits`), and the cards whose query uses them run again with it. What those had chosen is of the rows they had: it goes.
 */

/** What is chosen in a card: the value of each variable (by value, so it is still chosen when its rows are read again) */
export interface Choice { card: string, values: Record<string, unknown> }
export type Values = Record<string, unknown>

/** the data a card says; undefined: it isn't a JSON object */
export const dataOf = (card: Pick<PanelCard, 'data'>): Values | undefined => {
	if (!card.data?.trim()) return {}
	try {
		const data = JSON.parse(card.data)
		return data && typeof data === 'object' && !Array.isArray(data) ? data : undefined
	} catch { return undefined }
}

/** The variables of the query of a card: its free names, and those of its data */
export const variablesIn = (card: Pick<PanelCard, 'query' | 'data'>, entities: string[] = []): string[] => {
	const lines = card.query.split('\n')
	const free = queryTokens(card.query, entities).filter(t => t.kind === 'parameter').map(t => lines[t.line - 1].slice(t.startColumn - 1, t.endColumn - 1))
	return [...new Set([...free, ...Object.keys(dataOf(card) ?? {})])]
}

const emitted = (card: PanelCard) => (card.emits ?? []).map(e => e.variable)

/** the cards that run again when one chooses, and the ones after them; never itself */
export const dependentsOf = (cards: PanelCard[], id: string): string[] => {
	const found: string[] = []
	const next = [id]
	while (next.length) {
		const current = next.shift()
		const from = cards.find(c => c.id === current)
		if (!from) continue
		const names = emitted(from)
		for (const c of cards) {
			if (c.id === id || c.id === from.id || found.includes(c.id) || !variablesIn(c).some(v => names.includes(v))) continue
			found.push(c.id)
			next.push(c.id)
		}
	}
	return found
}

const valuesOf = (card: PanelCard, row: PanelRow): Values =>
	// a column left out of its row is null (λORM ≥ 5)
	Object.fromEntries((card.emits ?? []).map(e => [e.variable, row[e.column] ?? null]))
const same = (a: Values, b: Values) => JSON.stringify(a) === JSON.stringify(b)

/** the rows of a card that are what is chosen in it; undefined: nothing is */
export const chosenRows = (card: PanelCard, choices: Choice[], rows: PanelRow[]): Set<number> | undefined => {
	const choice = choices.find(c => c.card === card.id)
	return choice && new Set(rows.flatMap((row, i) => same(valuesOf(card, row), choice.values) ? [i] : []))
}

/** A row chosen in a card (the one it had: nothing chosen), without what its dependents had chosen */
export const choose = (cards: PanelCard[], choices: Choice[], id: string, row: number, rows: PanelRow[]): Choice[] => {
	const card = cards.find(c => c.id === id)
	if (!card?.emits?.length || !rows[row]) return choices
	const names = emitted(card)
	const gone = new Set([id, ...dependentsOf(cards, id)])
	// a variable has one value: the last one chosen, whatever card it was in
	const rest = choices.filter(c => !gone.has(c.card) && !Object.keys(c.values).some(v => names.includes(v)))
	const values = valuesOf(card, rows[row])
	return choices.some(c => c.card === id && same(c.values, values)) ? rest : [...rest, { card: id, values }]
}

/** without what is chosen in a card, and in its dependents */
export const unchoose = (cards: PanelCard[], choices: Choice[], id: string): Choice[] => {
	const gone = new Set([id, ...dependentsOf(cards, id)])
	return choices.filter(c => !gone.has(c.card))
}

/** The values when it opens */
export const initialValues = (variables: PanelVariable[] = []): Values =>
	Object.fromEntries(variables.filter(v => v.value !== undefined && v.value !== '').map(v => [v.name, v.value]))

/** Every value there is now: the filters, and over them what is chosen in the cards (but in `except`) */
export const valuesNow = (filters: Values, choices: Choice[], except?: string): Values =>
	Object.assign({}, filters, ...choices.filter(c => c.card !== except).map(c => c.values))

export type CardRequest = { query: string, data: Values } | { missing: string[] } | { invalid: true }

/**
 * What a card runs: its query with its data and, over it, the values of its variables. Missing: a variable a filter or
 * another card gives, that has no value yet. What a card chooses doesn't change itself.
 */
export const requestOf = (card: PanelCard, cards: PanelCard[], variables: PanelVariable[], filters: Values, choices: Choice[], entities: string[] = []): CardRequest => {
	const own = dataOf(card)
	if (!own) return { invalid: true }
	const known = new Set([...variables.map(v => v.name), ...cards.filter(c => c.id !== card.id).flatMap(emitted)])
	const now = valuesNow(filters, choices, card.id)
	const used = variablesIn(card, entities).filter(v => known.has(v))
	const missing = used.filter(v => !(v in now) && !(v in own))
	if (missing.length) return { missing }
	return { query: card.query, data: { ...own, ...Object.fromEntries(used.filter(v => v in now).map(v => [v, now[v]])) } }
}
