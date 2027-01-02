import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { areaInSight, boundsOf, MANY_BOXES, relatedTogether, tooLong, touches } from '../src/domain/diagramView'
import { DomainInfo } from '../src/domain/diagram'
import { LayoutPort } from '../src/infrastructure/elkLayout'
import { DomainDiagram } from '../src/components/DomainDiagram'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('what of a diagram is in sight', () => {
	test('the area: the view in the units of the drawing and half a view more each side; without a size, none', () => {
		expect(areaInSight({ x: 0, y: 0, k: 1 }, { width: 0, height: 600 })).toBeUndefined()
		expect(areaInSight({ x: 0, y: 0, k: 1 }, { width: 800, height: 600 })).toEqual({ x: -400, y: -300, width: 1600, height: 1200 })
		expect(areaInSight({ x: -1000, y: 0, k: 0.5 }, { width: 800, height: 600 })).toEqual({ x: 1200, y: -600, width: 3200, height: 2400 })
	})
	test('a line that crosses the area without an end in it is in sight', () => {
		const area = { x: 0, y: 0, width: 100, height: 100 }
		expect(touches(area, boundsOf([{ x: -500, y: 50 }, { x: 500, y: 50 }]))).toBe(true)
		expect(touches(area, boundsOf([{ x: -500, y: 150 }, { x: 500, y: 150 }]))).toBe(false)
	})
})

describe('how a large model is arranged', () => {
	test('too long to be seen whole: a column of boxes, a strip; not one as the window', () => {
		expect([tooLong({ width: 8000, height: 55000 }), tooLong({ width: 9000, height: 1000 }), tooLong({ width: 8700, height: 4900 })]).toEqual([true, true, false])
	})
	test('each box next to the ones it is related to, all of them, once', () => {
		const ids = ['lonely', 'a1', 'b1', 'hub', 'b2', 'a2'].map(id => ({ id }))
		const edges = [['hub', 'a1'], ['a1', 'a2'], ['hub', 'b1'], ['b1', 'b2'], ['hub', 'hub']].map(([source, target]) => ({ source, target }))
		const order = relatedTogether(ids, edges).map(n => n.id)
		expect([...order].sort()).toEqual(['a1', 'a2', 'b1', 'b2', 'hub', 'lonely'])
		expect(Math.abs(order.indexOf('a1') - order.indexOf('a2'))).toBe(1)
		expect(Math.abs(order.indexOf('b1') - order.indexOf('b2'))).toBe(1)
	})
})

/** a column of entities, one under another */
const entities = (count: number): DomainInfo => ({
	entities: Array.from({ length: count }, (_, i) => ({
		name: `E${i}`, primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'next', type: 'integer' }],
		relations: i + 1 < count ? [{ name: 'following', type: 'oneToMany' as const, from: 'next', entity: `E${i + 1}`, to: 'id' }] : []
	}))
})
const column: LayoutPort = async ({ nodes }) => ({
	nodes: new Map(nodes.map((n, i) => [n.id, { x: 0, y: i * 1000 }])), edges: new Map(), width: 300, height: nodes.length * 1000
})
class ManyApi extends FakeApi {
	constructor (private readonly count: number) { super() }
	async domain () { return entities(this.count) }
}

describe('a large diagram', () => {
	const sized = () => {
		const size = { width: 800, height: 600 }
		vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(size.width)
		vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(size.height)
		vi.stubGlobal('ResizeObserver', class {
			constructor (private readonly changed: () => void) {}
			observe () { setTimeout(() => act(() => this.changed()), 0) }
			unobserve () { /* nothing */ }
			disconnect () { /* nothing */ }
		})
	}
	const names = Array.from({ length: MANY_BOXES + 10 }, (_, i) => `E${i}`)
	const drawn = (container: HTMLElement) => [...container.querySelectorAll('.lw-diagram-svg .lw-entity')].map(e => e.getAttribute('data-entity'))

	test('only the boxes in sight are drawn, and others when it moves; a few boxes, all of them', async () => {
		sized()
		const { container } = render(<DomainDiagram api={new ManyApi(names.length)} schema="big" layout={column} entities={names} />)
		await waitFor(() => expect(drawn(container).length).toBeGreaterThan(0), { timeout: 3000 })
		const svg = container.querySelector('.lw-diagram-svg')!
		// nearer, until the whole is not in sight
		for (let i = 0; i < 40; i++) fireEvent.wheel(svg, { deltaY: -200, clientX: 0, clientY: 0 })
		await waitFor(() => expect(drawn(container).length).toBeLessThan(names.length))
		cleanup()

		const few = names.slice(0, 5)
		const small = render(<DomainDiagram api={new ManyApi(names.length)} schema="big" layout={column} entities={few} />)
		await waitFor(() => expect(drawn(small.container)).toEqual(few))
	})

	test('from far a box keeps its name and its place, without the text of its rows', async () => {
		sized()
		const { container } = render(<DomainDiagram api={new ManyApi(names.length)} schema="big" layout={column} entities={names} />)
		await waitFor(() => expect(drawn(container).length).toBeGreaterThan(0), { timeout: 3000 })
		// it opens legible; the button shows the whole
		expect(container.querySelector('.lw-diagram-svg')!.textContent).toContain('next')
		fireEvent.click(screen.getByRole('button', { name: /fit/i }))
		await waitFor(() => expect(drawn(container)).toEqual(names), { timeout: 3000 })
		const box = container.querySelector('.lw-diagram-svg .lw-entity')!
		expect(box.textContent).toContain('E0')
		expect(box.textContent).not.toContain('next')
	})

	test('in layers it is too long: a grid, with its lines; layers when they are chosen', async () => {
		sized()
		const asked: (string | undefined)[] = []
		const layout: LayoutPort = async input => {
			asked.push(input.arrange)
			if (input.arrange !== 'grid') return column(input)
			return { nodes: new Map(input.nodes.map((n, i) => [n.id, { x: (i % 8) * 400, y: Math.floor(i / 8) * 300 }])), edges: new Map(), width: 3200, height: 1500 }
		}
		const { container } = render(<DomainDiagram api={new ManyApi(names.length)} schema="big" layout={layout} entities={names} />)
		await waitFor(() => expect(container.querySelectorAll('.lw-diagram-svg [data-edge]').length).toBeGreaterThan(0), { timeout: 3000 })
		expect(asked).toEqual(['layered', 'grid'])
		fireEvent.click(screen.getByRole('button', { name: /arrange/i }))
		expect(screen.getByText(/^✓/).textContent).toMatch(/grid/i)
		fireEvent.click(screen.getByText(/layers.*right/i))
		await waitFor(() => expect(asked).toEqual(['layered', 'grid', 'layered']), { timeout: 3000 })
	})
})
