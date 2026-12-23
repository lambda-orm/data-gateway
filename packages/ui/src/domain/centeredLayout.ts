import { anchorY, boxSize, DiagramEdge, EntityInfo, Placed } from './diagram'

interface Point { x: number, y: number }

/** Where the name of a line is written, and from which side it grows */
export interface LineLabel extends Point { anchor: 'start' | 'middle' | 'end' }

export interface CenteredLayout {
	nodes: Map<string, Point>
	edges: Map<string, Point[]>
	labels: Map<string, LineLabel>
	width: number
	height: number
}

/** the height a line needs for its name, next to its box */
const LANE = 15
/** between the vertical stretches of the lines of different fields */
const TRACK = 10
/** room for the cardinality at an end of a line */
const END = 26
const CHAR = 6.4
const BASE_GAP = 40
const LOOP = 20

/** The names of a relation as its line says them: the ones of the entity in the centre first, without their entity */
export const relationText = (edge: Pick<DiagramEdge, 'names'>): string => edge.names.map(n => n.slice(n.indexOf('.') + 1)).join(' / ')

/** The lines of the diagram of an entity: its own relations (its names first) and what it extends; not those between the others */
export const linesOf = (center: string, edges: DiagramEdge[]): DiagramEdge[] => {
	const bases = new Set([center])
	for (let grew = true; grew;) {
		grew = false
		for (const e of edges) if (e.kind === 'extends' && bases.has(e.child) && !bases.has(e.parent)) { bases.add(e.parent); grew = true }
	}
	const own = (name: string) => name.startsWith(`${center}.`) ? 0 : 1
	return edges.filter(e => e.kind === 'extends' ? bases.has(e.child) : e.parent === center || e.child === center)
		.map(e => e.kind === 'extends' ? e : { ...e, names: [...e.names].sort((a, b) => own(a) - own(b)) })
}

/**
 * The diagram of an entity: it in the middle; at its sides the ones it is related to directly (those it points to on the
 * left, those that point to it on the right, some moved to the other side when one is much longer), each line with its
 * name next to its box; what it extends, above; its relations with itself, below.
 */
export const centeredLayout = (center: string, entities: EntityInfo[], edges: DiagramEdge[], compact: boolean): CenteredLayout => {
	const byName = new Map(entities.map(e => [e.name, e]))
	const size = (name: string) => boxSize(byName.get(name)!, compact)
	const lines = linesOf(center, edges).filter(e => byName.has(e.parent) && byName.has(e.child))
	const boxes = new Map<string, Placed>([[center, { x: 0, y: 0, ...size(center) }]])
	const middle = boxes.get(center)!
	const result: CenteredLayout = { nodes: new Map(), edges: new Map(), labels: new Map(), width: 0, height: 0 }

	// what it extends, a row for each level, above
	let top = 0
	let level = [center]
	while (level.length) {
		const next = [...new Set(lines.filter(e => e.kind === 'extends' && level.includes(e.child)).map(e => e.parent))].filter(n => !boxes.has(n))
		if (!next.length) break
		const sizes = next.map(size)
		const bottom = top - BASE_GAP
		let x = middle.width / 2 - (sizes.reduce((sum, s) => sum + s.width, 0) + BASE_GAP * (next.length - 1)) / 2
		next.forEach((name, i) => { boxes.set(name, { x, y: bottom - sizes[i].height, ...sizes[i] }); x += sizes[i].width + BASE_GAP })
		top = bottom - Math.max(...sizes.map(s => s.height))
		level = next
	}
	const inner = { left: Math.min(...[...boxes.values()].map(b => b.x)), right: Math.max(...[...boxes.values()].map(b => b.x + b.width)) }

	// the related ones, with their lines, at the sides
	const relations = lines.filter(e => e.kind === 'relation' && e.parent !== e.child)
	const centerY = (e: DiagramEdge) => anchorY(middle, byName.get(center), e.parent === center ? e.parentField : e.childField, compact)
	const related = [...new Set(relations.map(e => e.parent === center ? e.child : e.parent))].filter(n => !boxes.has(n)).map(name => {
		const own = relations.filter(e => e.parent === name || e.child === name)
		const box = size(name)
		return { name, own, box, slot: Math.max(box.height, own.length * LANE), at: Math.min(...own.map(centerY)), points: own.some(e => e.parent === name) }
	}).sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
	const gap = compact ? 16 : 24
	const tall = (side: typeof related) => side.reduce((sum, r) => sum + r.slot + gap, 0)
	const left = related.filter(r => r.points)
	const right = related.filter(r => !r.points)
	for (;;) {
		const [from, to] = tall(left) > tall(right) ? [left, right] : [right, left]
		const last = from[from.length - 1]
		if (!last || tall(from) - tall(to) <= last.slot + gap) break
		to.push(from.pop()!)
	}
	for (const [side, sign] of [[left, -1], [right, 1]] as const) {
		const tracks = [...new Set(side.flatMap(r => r.own.map(centerY)))].sort((a, b) => a - b)
		const text = Math.max(0, ...side.flatMap(r => r.own.map(e => relationText(e).length * CHAR)))
		const edge = sign < 0 ? inner.left : inner.right
		const near = edge + sign * (END + tracks.length * TRACK + text + END + 24)
		let y = middle.height / 2 - (tall(side) - gap) / 2
		for (const r of side) {
			const box: Placed = { x: sign < 0 ? near - r.box.width : near, y: y + (r.slot - r.box.height) / 2, ...r.box }
			boxes.set(r.name, box)
			const ends = r.own.map(e => ({ e, y: anchorY(box, byName.get(r.name), e.parent === r.name ? e.parentField : e.childField, compact) }))
				.sort((a, b) => a.y - b.y || centerY(a.e) - centerY(b.e))
			// several lines that end in the same field: each one in its lane, so that every name is read
			const apart = ends.every((end, i) => !i || end.y - ends[i - 1].y >= LANE)
			ends.forEach((end, i) => {
				const lane = apart ? end.y : y + r.slot / 2 + (i - (ends.length - 1) / 2) * LANE
				const from = centerY(end.e)
				const track = edge + sign * (END + tracks.indexOf(from) * TRACK)
				const turn = near - sign * END
				const points: Point[] = [{ x: sign < 0 ? 0 : middle.width, y: from }, { x: track, y: from }, { x: track, y: lane },
					...(lane === end.y ? [] : [{ x: turn, y: lane }, { x: turn, y: end.y }]), { x: near, y: end.y }]
				result.edges.set(end.e.id, end.e.parent === center ? points : points.reverse())
				result.labels.set(end.e.id, { x: turn - sign * 4, y: lane - 4, anchor: sign < 0 ? 'start' : 'end' })
			})
			y += r.slot + gap
		}
	}

	for (const e of lines.filter(l => l.kind === 'extends')) {
		const p = boxes.get(e.parent)!
		const c = boxes.get(e.child)!
		const from = { x: p.x + p.width / 2, y: p.y + p.height }
		const to = { x: c.x + c.width / 2, y: c.y }
		const mid = to.y - BASE_GAP / 2
		result.edges.set(e.id, [from, { x: from.x, y: mid }, { x: to.x, y: mid }, to])
	}
	// with itself: under it, one below the other
	const loops = lines.filter(e => e.kind === 'relation' && e.parent === e.child)
	let bottom = middle.height
	let wide = 0
	loops.forEach((e, i) => {
		const half = 24 + i * TRACK
		bottom = middle.height + LOOP * (i + 1) + 6
		const x = middle.width / 2
		result.edges.set(e.id, [{ x: x - half, y: middle.height }, { x: x - half, y: bottom }, { x: x + half, y: bottom }, { x: x + half, y: middle.height }])
		result.labels.set(e.id, { x, y: bottom + 13, anchor: 'middle' })
		wide = Math.max(wide, half, relationText(e).length * CHAR / 2)
	})

	// from 0, with the entity in the middle of the width
	const all = [...boxes.values()]
	const half = Math.max(wide, ...all.map(b => Math.max(middle.width / 2 - b.x, b.x + b.width - middle.width / 2)))
	const dx = half - middle.width / 2
	const lanes = [...result.edges.values()].flat().map(p => p.y)
	const y0 = Math.min(...all.map(b => b.y), ...lanes.map(y => y - LANE))
	for (const [name, b] of boxes) result.nodes.set(name, { x: b.x + dx, y: b.y - y0 })
	for (const [id, points] of result.edges) result.edges.set(id, points.map(p => ({ x: p.x + dx, y: p.y - y0 })))
	for (const [id, l] of result.labels) result.labels.set(id, { ...l, x: l.x + dx, y: l.y - y0 })
	result.width = half * 2
	result.height = Math.max(bottom, ...all.map(b => b.y + b.height), ...lanes) + LANE - y0
	return result
}
