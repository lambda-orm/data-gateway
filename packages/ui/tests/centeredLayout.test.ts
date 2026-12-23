import { describe, expect, test } from 'vitest'
import { centeredLayout, linesOf, relationText } from '../src/domain/centeredLayout'
import { boxSize, edgesOf, EntityInfo } from '../src/domain/diagram'

const entity = (name: string, properties: string[], relations: any[] = [], more: object = {}): EntityInfo => ({ name, primaryKey: ['id'], properties: ['id', ...properties].map(p => ({ name: p, type: 'string' })), relations, ...more }) as EntityInfo
const to = (name: string, from: string, other: string) => ({ name, type: 'oneToMany', from, entity: other, to: 'id' })

const ENTITIES = [
	entity('Audited', [], [], { abstract: true }),
	entity('Orders', ['customerId', 'createdBy', 'closedBy', 'parentId'], [
		to('customer', 'customerId', 'Customers'), to('creator', 'createdBy', 'Users'), to('closer', 'closedBy', 'Users'), to('parent', 'parentId', 'Orders'),
		{ name: 'details', type: 'manyToOne', from: 'id', entity: 'Details', to: 'orderId' }
	], { extends: 'Audited' }),
	entity('Customers', ['userId'], [to('user', 'userId', 'Users')]),
	entity('Users', []),
	entity('Details', ['orderId'], [to('order', 'orderId', 'Orders')]),
	...['A', 'B', 'C', 'D', 'E', 'F'].map(n => entity(`Notes${n}`, ['orderId'], [to('order', 'orderId', 'Orders')]))
]

describe('the diagram of an entity, in the centre', () => {
	const edges = linesOf('Orders', edgesOf({ entities: ENTITIES, enums: [] }))

	test('its lines: its relations, its own name first, and what it extends; not those between the others', () => {
		expect(edges.map(relationText).filter(Boolean).sort()).toEqual(['closer', 'creator', 'customer', 'details / order', ...Array(6).fill('order'), 'parent'].sort())
		expect(edges.filter(e => e.kind === 'extends').map(e => e.id)).toEqual(['extends:Audited>Orders'])
	})

	for (const compact of [false, true]) {
		test(`it in the middle, the others at both sides, none over another, every relation with its name apart (${compact ? 'names' : 'fields'})`, () => {
			const laid = centeredLayout('Orders', ENTITIES, edges, compact)
			const boxes = ENTITIES.map(e => ({ name: e.name, ...laid.nodes.get(e.name)!, ...boxSize(e, compact) }))
			const of = (name: string) => boxes.find(b => b.name === name)!
			const center = of('Orders')
			expect(center.x + center.width / 2).toBeCloseTo(laid.width / 2)
			for (const a of boxes) {
				expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= laid.width && a.y + a.height <= laid.height).toBe(true)
				for (const b of boxes) if (a !== b) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
			}
			expect(of('Customers').x).toBeLessThan(center.x)
			expect(of('Details').x).toBeGreaterThan(center.x + center.width)
			// eight point to it or are pointed to: not all of them at one side
			const sides = boxes.filter(b => !['Orders', 'Audited'].includes(b.name)).map(b => b.x < center.x)
			expect(Math.abs(sides.filter(Boolean).length - sides.filter(s => !s).length)).toBeLessThanOrEqual(2)
			expect(of('Audited').y + of('Audited').height).toBeLessThan(center.y)
			// two relations with the same entity end in the same field: their names, in lines of their own
			const labels = edges.filter(e => e.kind === 'relation').map(e => laid.labels.get(e.id)!)
			expect(labels.every(Boolean)).toBe(true)
			labels.forEach((a, i) => labels.slice(i + 1).forEach(b => expect(a.x !== b.x || Math.abs(a.y - b.y) >= 14).toBe(true)))
			// each line goes from the parent to the child
			for (const e of edges) {
				const points = laid.edges.get(e.id)!
				const p = of(e.parent)
				expect(points[0].x >= p.x - 0.01 && points[0].x <= p.x + p.width + 0.01 && points[0].y >= p.y && points[0].y <= p.y + p.height).toBe(true)
			}
		})
	}
})
