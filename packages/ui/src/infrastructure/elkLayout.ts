import type { ELK as ElkApi, ElkNode } from 'elkjs/lib/elk-api'
import type { LineLabel } from '../domain/centeredLayout'
import { relatedTogether } from '../domain/diagramView'

/** How the boxes are arranged: in layers (left to right, top to bottom), by forces, spread, as a tree, packed in a grid */
export type Arrangement = 'layered' | 'layeredDown' | 'force' | 'stress' | 'tree' | 'grid'
export const ARRANGEMENTS: readonly Arrangement[] = ['layered', 'layeredDown', 'force', 'stress', 'tree', 'grid']

export interface LayoutInput {
	/** partition: the column of a box in layers left to right (a swimlane): the boxes of a lower one go before */
	nodes: { id: string, width: number, height: number, partition?: number }[]
	edges: { id: string, source: string, target: string }[]
	/** layered (left to right) by default */
	arrange?: Arrangement
}

/** the options of ELK of each arrangement */
const OPTIONS: Record<Arrangement, Record<string, string>> = {
	layered: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT' },
	layeredDown: { 'elk.algorithm': 'layered', 'elk.direction': 'DOWN' },
	force: { 'elk.algorithm': 'force', 'elk.force.iterations': '400', 'elk.spacing.nodeNode': '80' },
	stress: { 'elk.algorithm': 'stress', 'elk.stress.desiredEdgeLength': '220', 'elk.spacing.nodeNode': '60' },
	tree: { 'elk.algorithm': 'mrtree', 'elk.direction': 'DOWN', 'elk.spacing.nodeNode': '50' },
	grid: { 'elk.algorithm': 'rectpacking', 'elk.spacing.nodeNode': '60', 'elk.aspectRatio': '1.6' }
}

export interface Point { x: number, y: number }

export interface LayoutResult {
	nodes: Map<string, Point>
	edges: Map<string, Point[]>
	/** where the name of each line goes (without it, at its middle) */
	labels?: Map<string, LineLabel>
	width: number
	height: number
}

export type LayoutPort = (input: LayoutInput) => Promise<LayoutResult>

let elk: Promise<ElkApi> | undefined

/** ELK, loaded on first use (the application that never draws a diagram never downloads it) */
const loadElk = (): Promise<ElkApi> => {
	if (!elk) {
		elk = import('elkjs/lib/elk.bundled.js').then(m => new (m.default as any)() as ElkApi).catch(error => {
			// not loaded: the next diagram tries again; a module that is not there any more is a page older than its server
			elk = undefined
			const message = String(error?.message ?? error)
			throw new Error(/dynamically imported module|Importing a module script failed/i.test(message)
				? `the page is older than the gateway (it was updated): reload it to draw diagrams — ${message}`
				: message)
		})
	}
	return elk
}

/**
 * The places of the boxes and the routes of the lines with ELK's layered algorithm: parents on the left, children on
 * the right, orthogonal lines, the parts of the model that don't touch each other packed apart.
 */
export const elkLayout: LayoutPort = async ({ nodes, edges, arrange = 'layered' }) => {
	const api = await loadElk()
	const graph: ElkNode = {
		id: 'root',
		layoutOptions: {
			'elk.algorithm': 'layered',
			'elk.direction': 'RIGHT',
			'elk.edgeRouting': 'ORTHOGONAL',
			'elk.spacing.nodeNode': '36',
			'elk.layered.spacing.nodeNodeBetweenLayers': '90',
			'elk.layered.spacing.edgeNodeBetweenLayers': '24',
			'elk.spacing.edgeEdge': '12',
			'elk.separateConnectedComponents': 'true',
			'elk.spacing.componentComponent': '60',
			'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
			...OPTIONS[arrange],
			...(nodes.some(n => n.partition !== undefined) ? { 'elk.partitioning.activate': 'true' } : {})
		},
		// a grid is filled in the order of its boxes
		children: (arrange === 'grid' ? relatedTogether(nodes, edges) : nodes).map(n => ({
			id: n.id,
			width: n.width,
			height: n.height,
			...(n.partition !== undefined ? { layoutOptions: { 'elk.partitioning.partition': String(n.partition) } } : {})
		})),
		edges: edges.map(e => ({ id: e.id, sources: [e.source], targets: [e.target] }))
	}
	const laid = await api.layout(graph)
	const result: LayoutResult = { nodes: new Map(), edges: new Map(), width: laid.width ?? 0, height: laid.height ?? 0 }
	for (const child of laid.children ?? []) result.nodes.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 })
	for (const edge of laid.edges ?? []) {
		const points: Point[] = []
		for (const section of edge.sections ?? []) points.push(section.startPoint, ...(section.bendPoints ?? []), section.endPoint)
		result.edges.set(edge.id, points)
	}
	return result
}
