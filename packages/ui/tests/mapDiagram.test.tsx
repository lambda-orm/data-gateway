import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MapDiagram, MapNode } from '../src/components/MapDiagram'
import { lineageOf, MAP_BOX, mapLayout } from '../src/domain/mapLayout'

const node = (id: string, column: number) => ({ id, column })
const lines = (...pairs: string[]) => pairs.map(p => { const [source, target] = p.split('>'); return { source, target } })
const nodes = [node('gw', 0), node('off', 0), node('northwind', 1), node('killbill', 1), node('default', 2), node('insights', 2), node('cqrs', 2), node('kb', 2), node('Insights', 3), node('Crm', 3), node('Catalog', 3), node('lite', 3)]
const edges = lines('gw>northwind', 'gw>killbill', 'northwind>default', 'northwind>insights', 'northwind>cqrs', 'killbill>kb', 'default>Crm', 'default>Catalog', 'insights>Insights', 'cqrs>Insights', 'cqrs>Crm', 'kb>lite')

describe('the layout of a map', () => {
	it('puts each box once, in its column, and none over another', () => {
		const { at, height } = mapLayout(nodes, edges)
		expect(at.size).toBe(nodes.length)
		for (const n of nodes) {
			expect(at.get(n.id)!.x).toBe(n.column * (MAP_BOX.width + MAP_BOX.reach))
			expect(at.get(n.id)!.y).toBeGreaterThanOrEqual(0)
			expect(at.get(n.id)!.y + MAP_BOX.height).toBeLessThanOrEqual(height)
		}
		for (const column of [0, 1, 2, 3]) {
			const ys = nodes.filter(n => n.column === column).map(n => at.get(n.id)!.y).sort((a, b) => a - b)
			for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(MAP_BOX.height + MAP_BOX.gap)
		}
	})
	it('puts the shared ones by the ones that use them', () => {
		const { at } = mapLayout(nodes, edges)
		expect(['Catalog', 'Crm', 'Insights'].sort((a, b) => at.get(a)!.y - at.get(b)!.y)).toEqual(['Catalog', 'Crm', 'Insights'])
	})
	it('centres one with what it has', () => {
		const { at } = mapLayout([node('a', 0), node('b', 1), node('c', 1)], lines('a>b', 'a>c'))
		expect(at.get('a')!.y).toBe((at.get('b')!.y + at.get('c')!.y) / 2)
	})
	it('has nothing without boxes', () => { expect(mapLayout([], [])).toMatchObject({ width: 0, height: 0 }) })
	it('follows what one comes from and what comes from it, not its siblings', () => {
		expect([...lineageOf('Crm', edges)].sort()).toEqual(['Crm', 'cqrs', 'default', 'gw', 'northwind'].sort())
	})
})

describe('MapDiagram', () => {
	afterEach(cleanup)
	const Icon = () => <g />
	const drawn: MapNode[] = nodes.map(n => ({ ...n, title: n.id, icon: Icon, status: n.id === 'off' ? 'off' : undefined, statusText: n.id === 'off' ? 'Not connected' : undefined }))
	const Diagram = (props: Partial<React.ComponentProps<typeof MapDiagram>>) => <MapDiagram nodes={drawn} edges={edges} columns={['Connections', 'Schemas', 'Stages', 'Sources']} onSelect={() => undefined} panelName="test" label="Overview" fileName="overview" searchLabel="Find" {...props} />

	it('chooses one with a click or the keyboard, and leaves it with another', () => {
		const onSelect = vi.fn()
		const { rerender } = render(<Diagram onSelect={onSelect} />)
		fireEvent.click(screen.getByRole('button', { name: 'Schemas: northwind' }))
		expect(onSelect).toHaveBeenLastCalledWith('northwind')
		fireEvent.keyDown(screen.getByRole('button', { name: 'Connections: off: Not connected' }), { key: 'Enter' })
		expect(onSelect).toHaveBeenLastCalledWith('off')
		rerender(<Diagram onSelect={onSelect} selected="northwind" panel={<p>its summary</p>} />)
		expect(screen.getByRole('button', { name: 'Schemas: northwind' }).getAttribute('aria-pressed')).toBe('true')
		expect(screen.getByText('its summary')).toBeTruthy()
		expect(screen.getByRole('separator')).toBeTruthy()
		fireEvent.keyDown(screen.getByText('its summary').closest('.lw-map-canvas')!, { key: 'Escape' })
		expect(onSelect).toHaveBeenLastCalledWith(undefined)
	})
	it('shows what is looked for with what it is of', () => {
		render(<Diagram />)
		fireEvent.change(screen.getByRole('searchbox', { name: 'Find' }), { target: { value: 'lite' } })
		expect(screen.getAllByRole('button').map(b => b.getAttribute('data-node')).filter(Boolean)).toEqual(['gw', 'killbill', 'kb', 'lite'])
	})
})
