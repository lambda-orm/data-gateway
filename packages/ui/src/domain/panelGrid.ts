import type { PanelCard } from './panels'

/** The page of a dashboard: 12 columns, and as many rows as its cards need */
export const COLUMNS = 12
/** the height of a row and the space between two, in px */
export const ROW_HEIGHT = 40
export const GRID_GAP = 8

/** Where a card is, in columns and rows from 0 */
export interface Place { x: number, y: number, w: number, h: number }
export type Places = Record<string, Place>

const NEW: Pick<Place, 'w' | 'h'> = { w: 6, h: 7 }

/** inside the page: from 1 to 12 columns, never out of its sides */
export const inPage = ({ x, y, w, h }: Place): Place => {
	const width = Math.min(COLUMNS, Math.max(1, Math.round(w)))
	return { x: Math.min(COLUMNS - width, Math.max(0, Math.round(x))), y: Math.max(0, Math.round(y)), w: width, h: Math.max(1, Math.round(h)) }
}

const overlap = (a: Place, b: Place) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const down = (places: Places) => Object.entries(places).sort(([, a], [, b]) => a.y - b.y || a.x - b.x)

/** the rows the page has */
export const heightOf = (places: Places): number => Math.max(0, ...Object.values(places).map(p => p.y + p.h))

/** the first room of a size, from the top */
export const roomFor = (places: Places, size: Pick<Place, 'w' | 'h'> = NEW): Place => {
	const taken = Object.values(places)
	const w = Math.min(COLUMNS, size.w)
	for (let y = 0; ; y++) {
		for (let x = 0; x <= COLUMNS - w; x++) {
			const place = { x, y, w, h: size.h }
			if (!taken.some(p => overlap(p, place))) return place
		}
	}
}

/**
 * Puts a card in a place: the ones in the way go down, as little as they can; the rest stay where they are (the empty
 * room of a page is of who made it: nothing goes up by itself)
 */
export const placed = (places: Places, id: string, to: Place): Places => {
	const out: Places = { [id]: inPage(to) }
	for (const [key, place] of down(places)) {
		if (key === id) continue
		const next = { ...place }
		for (let hit = true; hit;) {
			const other = Object.values(out).find(p => overlap(p, next))
			hit = !!other
			if (other) next.y = other.y + other.h
		}
		out[key] = next
	}
	return out
}

/** Where every card is: as it says; one that doesn't (a panel of before), in the first room; two that overlap, one goes down */
export const placesOf = (cards: PanelCard[]): Places => {
	let places: Places = {}
	for (const [id, place] of down(Object.fromEntries(cards.filter(c => c.at).map(c => [c.id, c.at!])))) {
		let next = inPage(place)
		for (let hit = true; hit;) {
			const other = Object.values(places).find(p => overlap(p, next))
			hit = !!other
			if (other) next = { ...next, y: other.y + other.h }
		}
		places = { ...places, [id]: next }
	}
	for (const c of cards) if (!c.at) places = { ...places, [c.id]: roomFor(places, { w: c.width === 2 ? 8 : 4, h: 7 }) }
	return places
}

/** the cards with their places */
export const withPlaces = (cards: PanelCard[], places: Places): PanelCard[] => cards.map(c => {
	if (!places[c.id]) return c
	const card = { ...c, at: places[c.id] }
	delete card.width
	return card
})
