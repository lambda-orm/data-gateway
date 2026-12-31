/** A box of a map: something of a system, in the column of what it is */
export interface MapNodeBase {
	id: string
	/** from left to right, 0 the first */
	column: number
}
export interface MapEdge {
	source: string
	target: string
}
export interface MapPoint { x: number, y: number }

export const MAP_BOX = { width: 232, height: 56, gap: 18, group: 34, reach: 96 }

/**
 * Where the boxes of a map go: a column for each level, what is of a box to its right and centred with it. The boxes
 * that share what is on their right (the stages that use the same source) are one group: that is drawn once, next to all
 * of them, in the order of the ones that use it, so that few lines cross.
 */
export const mapLayout = (nodes: MapNodeBase[], edges: MapEdge[]): { at: Map<string, MapPoint>, width: number, height: number } => {
	const { width, height, gap, group, reach } = MAP_BOX
	const byId = new Map(nodes.map(n => [n.id, n]))
	const children = new Map<string, string[]>(nodes.map(n => [n.id, []]))
	const parented = new Set<string>()
	for (const e of edges) {
		const from = byId.get(e.source)
		const to = byId.get(e.target)
		if (!from || !to || from.column >= to.column || children.get(e.source)!.includes(e.target)) continue
		children.get(e.source)!.push(e.target)
		parented.add(e.target)
	}
	const at = new Map<string, MapPoint>()
	/** the boxes that share something on their right, together; in the order they come */
	const groupsOf = (ids: string[]): { ids: string[], kids: string[] }[] => {
		const groups: { ids: string[], kids: string[] }[] = []
		for (const id of ids) {
			const own = children.get(id)!.filter(k => !at.has(k))
			const same = groups.filter(g => g.kids.some(k => own.includes(k)))
			if (!same.length) { groups.push({ ids: [id], kids: own }); continue }
			const [first, ...rest] = same
			for (const g of [...rest, { ids: [id], kids: own }]) {
				first.ids.push(...g.ids)
				for (const k of g.kids) if (!first.kids.includes(k)) first.kids.push(k)
			}
			for (const g of rest) groups.splice(groups.indexOf(g), 1)
		}
		const order = new Map(ids.map((id, i) => [id, i]))
		for (const g of groups) {
			g.ids.sort((a, b) => order.get(a)! - order.get(b)!)
			const middle = (kid: string) => {
				const of = g.ids.flatMap((id, i) => children.get(id)!.includes(kid) ? [i] : [])
				return of.reduce((sum, i) => sum + i, 0) / of.length
			}
			g.kids = g.kids.map((kid, i) => ({ kid, i, middle: middle(kid) })).sort((a, b) => a.middle - b.middle || a.i - b.i).map(k => k.kid)
		}
		return groups
	}
	const shift = (ids: string[], by: number) => {
		const seen = new Set<string>()
		const move = (id: string) => {
			if (seen.has(id)) return
			seen.add(id)
			const p = at.get(id)
			if (p) p.y += by
			children.get(id)!.forEach(move)
		}
		ids.forEach(move)
	}
	/** puts them from a height down, with all that is on their right; the height it took */
	const place = (ids: string[], top: number): number => {
		let y = top
		groupsOf(ids).forEach((g, i) => {
			if (i) y += Math.max(gap, g.kids.length ? group : 0)
			for (const id of g.ids) at.set(id, { x: byId.get(id)!.column * (width + reach), y })
			const own = g.ids.length * height + (g.ids.length - 1) * gap
			const right = g.kids.length ? place(g.kids, y) : 0
			if (right < own) shift(g.kids, (own - right) / 2)
			g.ids.forEach((id, k) => { at.get(id)!.y = y + Math.max(0, right - own) / 2 + k * (height + gap) })
			y += Math.max(own, right)
		})
		return y - top
	}
	const total = place(nodes.filter(n => !parented.has(n.id)).map(n => n.id), 0)
	const columns = Math.max(0, ...nodes.map(n => n.column + 1))
	return { at, width: Math.max(0, columns * (width + reach) - reach), height: total }
}

/** What a box comes from and what comes from it, with itself: what is told apart when it is chosen */
export const lineageOf = (id: string, edges: MapEdge[]): Set<string> => {
	const found = new Set([id])
	const follow = (from: keyof MapEdge, to: keyof MapEdge) => {
		const pending = [id]
		while (pending.length) {
			const now = pending.pop()!
			for (const e of edges) if (e[from] === now && !found.has(e[to])) { found.add(e[to]); pending.push(e[to]) }
		}
	}
	follow('source', 'target')
	follow('target', 'source')
	return found
}
