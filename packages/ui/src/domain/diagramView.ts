/*
 * What of a large diagram is worth drawing: the boxes in sight, and from far only their outline. A model of hundreds of
 * entities is tens of thousands of elements; drawn whole, each movement of the pointer takes a tenth of a second.
 */

interface Rect { x: number, y: number, width: number, height: number }

/** More boxes than these: only what is in sight is drawn */
export const MANY_BOXES = 30
/** A zoom smaller than this one: the text of the rows (12 px) can't be read */
export const FAR = 0.3

/** What the view shows of the drawing, and half a view more on each side (moving it doesn't show a gap); undefined, all */
export const areaInSight = (view: { x: number, y: number, k: number }, size: { width: number, height: number }): Rect | undefined => {
	if (!size.width || !size.height) return undefined
	return { x: (-view.x - size.width / 2) / view.k, y: (-view.y - size.height / 2) / view.k, width: size.width * 2 / view.k, height: size.height * 2 / view.k }
}

export const touches = (area: Rect, box: Rect): boolean =>
	box.x <= area.x + area.width && box.x + box.width >= area.x && box.y <= area.y + area.height && box.y + box.height >= area.y

/** The rectangle of a line */
export const boundsOf = (points: { x: number, y: number }[]): Rect => {
	let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
	for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
	return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** A drawing so long that, whole in the window, nothing of it is seen: hundreds of boxes in a few layers */
export const tooLong = (size: { width: number, height: number }): boolean => size.height > size.width * 3 || size.width > size.height * 6

/**
 * The boxes in an order that leaves each one next to what it is related to: from the one with most lines, each branch to
 * its end, the ends first. A grid filled in this order has lines a third shorter.
 */
export const relatedTogether = <T extends { id: string }>(nodes: T[], edges: { source: string, target: string }[]): T[] => {
	const around = new Map(nodes.map(n => [n.id, new Set<string>()]))
	for (const e of edges) { around.get(e.source)?.add(e.target); around.get(e.target)?.add(e.source) }
	const lines = (id: string) => around.get(id)?.size ?? 0
	const byId = new Map(nodes.map(n => [n.id, n]))
	const out = new Map<string, T>()
	for (const start of [...nodes].sort((a, b) => lines(b.id) - lines(a.id))) {
		const pending = [start.id]
		while (pending.length) {
			const id = pending.pop()!
			const node = byId.get(id)
			if (!node || out.has(id)) continue
			out.set(id, node)
			pending.push(...[...around.get(id)!].filter(x => !out.has(x)).sort((a, b) => lines(b) - lines(a)))
		}
	}
	return [...out.values()]
}
