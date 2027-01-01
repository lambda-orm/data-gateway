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
