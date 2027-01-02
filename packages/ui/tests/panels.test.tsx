// A dashboard (docs/FILES_AND_PANELS.md §2): its cards in a page of 12 columns, the charts of their results, each one
// with its refresh; a click on one runs again the ones that use what it chooses; its queries have the suggestions and
// the wizard; it is saved as a whole, in the workbench or in a project of the application.
import React from 'react'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AppElementView } from '../src/components/AppElementView'
import { DashboardCanvas } from '../src/components/DashboardCanvas'
import { PanelView } from '../src/components/PanelView'
import { chartOption, ChartColors } from '../src/domain/chartOptions'
import { heightOf, placed, placesOf, roomFor } from '../src/domain/panelGrid'
import { choose, chosenRows, dependentsOf, requestOf, unchoose, variablesIn } from '../src/domain/panelLinks'
import { cardsOf, chartOf, formatCard, labelOf, namesOfText, namesText, niceMax, numberOf, PANEL_FORMS, PanelCard, panelContentOf, refreshOf } from '../src/domain/panels'
import { parseExport } from '../src/domain/savedItems'
import { fromYaml } from '../src/domain/results'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(() => { cleanup(); vi.useRealTimers() })

const COLORS: ChartColors = { series: ['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8'], low: '#a', high: '#b', text: '#c', muted: '#d', grid: '#e', surface: '#f' }
const card = (id: string, more: Partial<PanelCard> = {}): PanelCard => ({ id, title: id, query: 'Orders', form: 'bar', ...more })

describe('the data of a card', () => {
	const values = (result: unknown, c = {}) => { const { labels, series } = chartOf(result, c); return { labels, series: series.map(s => ({ name: s.name, values: s.points.map(p => p.value) })) } }

	test('a number: the first value; a chart: the labels of a column and the numeric others', () => {
		expect(numberOf([{ total: 830 }])).toBe(830)
		expect(numberOf([{ a: 1, b: 2 }], 'b')).toBe(2)
		expect(numberOf(42)).toBe(42)
		const rows = [{ country: 'Germany', orders: 122, freight: '10.5' }, { country: 'France', orders: 77, freight: null }]
		// what there isn't is not a zero
		expect(values(rows)).toEqual({ labels: ['Germany', 'France'], series: [{ name: 'orders', values: [122, 77] }, { name: 'freight', values: [10.5, null] }] })
		expect(values(rows, { label: 'country', values: ['orders'] })).toEqual({ labels: ['Germany', 'France'], series: [{ name: 'orders', values: [122, 77] }] })
		expect(values([{ country: 'Spain' }, { country: 'Italy', orders: 3 }])).toEqual({ labels: ['Spain', 'Italy'], series: [{ name: 'orders', values: [null, 3] }] })
		expect([niceMax(122), niceMax(0.3), niceMax(0), niceMax(1000)]).toEqual([200, 0.5, 1, 1000])
	})

	test('a series for each value of a column; sorted, and only the first ones', () => {
		const rows = [{ year: 2025, kind: 'web', n: 1 }, { year: 2025, kind: 'shop', n: 5 }, { year: 2026, kind: 'web', n: 9 }]
		expect(values(rows, { label: 'year', series: 'kind' })).toEqual({ labels: ['2025', '2026'], series: [{ name: 'web', values: [1, 9] }, { name: 'shop', values: [5, null] }] })
		expect(values(rows, { label: 'year', series: 'kind', options: { sort: 'desc', limit: 1 } }).labels).toEqual(['2026'])
		// each value knows its row, sorted or not
		expect(chartOf(rows, { label: 'year', series: 'kind', options: { sort: 'desc' } }).series[0].points.map(p => p.row)).toEqual([2, 0])
	})

	test('the values that are codes, by their name', () => {
		const names = { status: { 0: 'open', 1: 'closed' } }
		expect(values([{ status: 0, n: 2 }, { status: 1, n: 3 }, { status: 9, n: 1 }], { label: 'status', values: ['n'], names }).labels).toEqual(['open', 'closed', '9'])
		expect(values([{ day: 'mon', status: 1, n: 3 }], { label: 'day', series: 'status', values: ['n'], names }).series[0].name).toBe('closed')
		expect(cardsOf([{ id: 'a', query: 'q', form: 'bar', names: { ...names, other: 3, empty: {} } }])[0].names).toEqual(names)
		expect(namesText({ ...names, blocked: { true: 'yes' } })).toBe('status: 0=open, 1=closed\nblocked: true=yes')
		expect(namesOfText('status: 0=open, 1=closed\n\nblocked:true = yes, =, x')).toEqual({ ...names, blocked: { true: 'yes' } })
		expect(namesOfText(' ')).toBeUndefined()
	})

	test('its numbers and dates, as the card says', () => {
		expect(formatCard(1234.5, { decimals: 2, prefix: '$ ' }, 'en-US')).toBe('$ 1,234.50')
		expect(formatCard(12900, { compact: true, suffix: ' u' }, 'en-US')).toBe('12.9K u')
		expect([labelOf('2026-01-02T00:00:00.000Z'), labelOf('2026-01-02T10:30:00Z'), labelOf(null)]).toEqual(['2026-01-02', '2026-01-02 10:30', ''])
	})

	test('what comes from a file is checked: an unknown form is a table; one without a query is dropped', () => {
		expect(cardsOf([{ id: 'a', title: 'Orders', query: 'q', form: 'number' }, { id: 'b', query: 'x', form: 'spiral', width: 2, at: { x: 11, y: -1, w: 40, h: 0 } }, { id: 'c' }, { id: 'd', form: 'text', text: 'hi' }, { id: 'e', query: 'q', form: 'bar', data: { country: 'ES' }, emits: [{ variable: 'country', column: 'c' }, { variable: 'a b', column: 'c' }] }]))
			.toEqual([
				{ id: 'a', title: 'Orders', query: 'q', form: 'number' },
				{ id: 'b', title: '', query: 'x', form: 'table', width: 2, at: { x: 0, y: 0, w: 12, h: 1 } },
				{ id: 'd', title: '', query: '', form: 'text', text: 'hi' },
				{ id: 'e', title: '', query: 'q', form: 'bar', data: '{"country":"ES"}', emits: [{ variable: 'country', column: 'c' }] }
			])
		const items = parseExport(JSON.stringify({ format: 'lambdaorm-workspace', version: 1, items: [{ id: 'p', kind: 'panel', schema: 's', name: 'Sales', cards: [{ id: 'a', query: 'q', form: 'bar', refresh: 5 }], variables: [{ name: 'country', type: 'list' }], refresh: 60 }] }))
		expect(items).toMatchObject([{ kind: 'panel', name: 'Sales', refresh: 60, variables: [{ name: 'country', type: 'list' }], cards: [{ id: 'a', form: 'bar', refresh: 5 }] }])
	})

	test('the refresh of a card: its own, else the one of the dashboard; 0 is never', () => {
		expect([refreshOf(card('a', { refresh: 5 }), 60), refreshOf(card('a'), 60), refreshOf(card('a', { refresh: 0 }), 60), refreshOf(card('a'), undefined), refreshOf(card('a', { form: 'text' }), 60)]).toEqual([5, 60, 0, 0, 0])
	})
})

describe('the page of 12 columns', () => {
	test('the panels of before: one after the other', () => {
		expect(placesOf([card('a'), card('b', { width: 2 }), card('c')])).toEqual({ a: { x: 0, y: 0, w: 4, h: 7 }, b: { x: 4, y: 0, w: 8, h: 7 }, c: { x: 0, y: 7, w: 4, h: 7 } })
	})

	test('a card put over others sends them down; the rest stay, and the empty room too', () => {
		const places = { a: { x: 0, y: 0, w: 6, h: 4 }, b: { x: 6, y: 0, w: 6, h: 4 }, c: { x: 0, y: 4, w: 6, h: 4 }, far: { x: 0, y: 200, w: 12, h: 4 } }
		const moved = placed(places, 'b', { x: 3, y: 1, w: 6, h: 4 })
		expect(moved).toEqual({ b: { x: 3, y: 1, w: 6, h: 4 }, a: { x: 0, y: 5, w: 6, h: 4 }, c: { x: 0, y: 9, w: 6, h: 4 }, far: { x: 0, y: 200, w: 12, h: 4 } })
		expect(heightOf(moved)).toBe(204)
		// never out of the page
		expect(placed(places, 'a', { x: 20, y: -3, w: 30, h: 0 }).a).toEqual({ x: 0, y: 0, w: 12, h: 1 })
		expect(roomFor(places, { w: 6, h: 4 })).toEqual({ x: 6, y: 4, w: 6, h: 4 })
	})
})

describe('the chained cards', () => {
	const country = card('country', { query: 'Customers.map(p => ({ country: p.country }))', emits: [{ variable: 'country', column: 'country' }] })
	const customers = card('customers', { query: 'Customers.filter(p => p.country == country)', emits: [{ variable: 'customer', column: 'id' }] })
	const orders = card('orders', { query: 'Orders.filter(p => p.customerId == customer)' })
	const alone = card('alone')
	const cards = [country, customers, orders, alone]
	const rows = [{ country: 'Spain', id: 1 }, { country: 'France', id: 2 }]

	test('the variables of a query: its free names and its data', () => {
		expect(variablesIn(card('a', { query: 'Orders.filter(p => p.country == country && p.name == "city").map(p => ({ total: count(1) }))', data: '{ "from": 1 }' }), ['Orders'])).toEqual(['country', 'from'])
	})

	test('who a card changes, after one another; a circle ends', () => {
		expect(dependentsOf(cards, 'country')).toEqual(['customers', 'orders'])
		expect(dependentsOf(cards, 'customers')).toEqual(['orders'])
		const back = [{ ...country, query: 'Customers.filter(p => p.id == customer)' }, customers]
		expect(dependentsOf(back, 'country')).toEqual(['customers'])
	})

	test('a row chosen gives its value to the others; another one takes out what they had chosen; the same one, itself', () => {
		let choices = choose(cards, [], 'country', 0, rows)
		expect(requestOf(customers, cards, [], {}, choices)).toEqual({ query: customers.query, data: { country: 'Spain' } })
		expect(requestOf(orders, cards, [], {}, choices)).toEqual({ missing: ['customer'] })
		choices = choose(cards, choices, 'customers', 1, rows)
		expect(requestOf(orders, cards, [], {}, choices)).toEqual({ query: orders.query, data: { customer: 2 } })
		choices = choose(cards, choices, 'country', 1, rows)
		expect(choices).toEqual([{ card: 'country', values: { country: 'France' } }])
		// by its value: its row may be another when it is read again
		expect(chosenRows(country, choices, [...rows].reverse())).toEqual(new Set([0]))
		expect(choose(cards, choices, 'country', 1, rows)).toEqual([])
		expect(unchoose(cards, choices, 'country')).toEqual([])
	})

	test('the values: the data of the card, over it the filters, over them what is chosen; a card doesn\'t filter itself', () => {
		const filters = [{ name: 'country', type: 'text' as const }]
		const own = { ...country, query: customers.query, data: '{ "country": "Italy", "x": 1 }' }
		const all = [own, customers]
		const choices = choose(all, [], 'country', 0, rows)
		expect(requestOf(own, all, filters, {}, choices)).toEqual({ query: own.query, data: { country: 'Italy', x: 1 } })
		expect(requestOf(own, all, filters, { country: 'Peru' }, choices)).toEqual({ query: own.query, data: { country: 'Peru', x: 1 } })
		expect(requestOf(customers, all, filters, { country: 'Peru' }, choices)).toMatchObject({ data: { country: 'Spain' } })
		expect(requestOf({ ...own, data: '[1]' }, all, filters, {}, [])).toEqual({ invalid: true })
	})
})

describe('the charts', () => {
	const rows = [{ country: 'Germany', kind: 'web', n: 11, m: 4 }, { country: 'France', kind: 'shop', n: 7, m: 2 }]

	test('every form has its drawing; without rows, none', () => {
		for (const form of PANEL_FORMS.filter(f => !['number', 'table', 'text'].includes(f))) {
			const c = card('a', { form, label: form === 'scatter' ? 'n' : 'country', values: form === 'scatter' ? ['m'] : ['n'] })
			expect(chartOption(c, rows, COLORS).empty, form).toBe(false)
			expect(chartOption(c, [], COLORS).empty, form).toBe(true)
		}
	})

	test('a name keeps its color when the others change; what is chosen stays lit', () => {
		const slots = new Map<string, number>()
		const c = card('a', { label: 'country', series: 'kind', values: ['n'] })
		const colorsOf = (result: unknown, selected?: Set<number>) => (chartOption(c, result, COLORS, slots, selected).option.series as any[])
		expect(colorsOf(rows).map(s => s.itemStyle.color)).toEqual(['#1', '#2'])
		expect(colorsOf([rows[1]]).map(s => s.itemStyle.color)).toEqual(['#2'])
		expect(colorsOf(rows, new Set([1]))[0].data.map((d: any) => d.itemStyle.opacity)).toEqual([0.3, 1])
	})

	test('more than eight: the smallest slices together, the series said', () => {
		const many = Array.from({ length: 12 }, (_, i) => ({ name: `n${i}`, kind: `k${i}`, n: i + 1 }))
		const pie = chartOption(card('a', { form: 'pie', values: ['n'], label: 'name' }), many, COLORS).option.series as any
		expect(pie[0].data).toHaveLength(8)
		expect(pie[0].data[7]).toMatchObject({ name: 'Other', value: 15, row: -1 })
		expect(chartOption(card('a', { label: 'name', series: 'kind', values: ['n'] }), many, COLORS).hidden).toBe(4)
	})
})

describe('the dashboard', () => {
	beforeAll(() => { HTMLCanvasElement.prototype.getContext = (() => null) as any })
	const TOTAL = 'Orders.map(p => ({ total: count(1) }))'
	const BY_COUNTRY = 'Customers.map(p => ({ country: p.country, n: count(1) }))'
	const OF_COUNTRY = 'Customers.filter(p => p.country == country)'
	const results: Record<string, unknown> = {
		[TOTAL]: [{ total: 830 }],
		[BY_COUNTRY]: [{ country: 'Germany', n: 11 }, { country: 'France', n: 11 }, { country: 'Brazil', n: 9 }]
	}
	class PanelApi extends FakeApi {
		public ran: [string, unknown][] = []
		public count (query: string) { return this.ran.filter(([q]) => q === query).length }
		async execute (_schema: string, query: string, data?: any) {
			this.ran.push([query, data])
			if (query === OF_COUNTRY) return [{ id: 7, name: `One of ${data.country}` }] as any
			if (!(query in results)) throw new Error('Nope is not an entity')
			return results[query] as any
		}

		async domain () { return { entities: [{ name: 'Orders', properties: [{ name: 'id', type: 'integer' }], relations: [] }] } as any }
	}
	const region = (name: string) => screen.getByRole('region', { name })

	test('its cards: a number, a chart drawn; a card that fails says why; all again by hand', async () => {
		const api = new PanelApi()
		render(<PanelView api={api} schema="shop" locale="en" culture="en-US" onSave={async () => undefined} content={{
			cards: [card('Total', { query: TOTAL, form: 'number' }), card('By country', { query: BY_COUNTRY }), card('Broken', { query: 'Nope', form: 'table' })]
		}} />)
		await waitFor(() => expect(region('Total').textContent).toContain('830'))
		const chart = await screen.findByRole('img', { name: 'By country' })
		await waitFor(() => expect(chart.textContent).toContain('Germany'))
		expect(within(region('Broken')).getByRole('alert').textContent).toBe('Nope is not an entity')
		// the same in numbers
		fireEvent.click(screen.getByRole('button', { name: 'See as a table By country' }))
		expect(within(region('By country')).getByRole('table').textContent).toContain('Brazil')
		fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
		await waitFor(() => expect(api.count(TOTAL)).toBe(2))
		// seen, not edited: nothing to move
		expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
	})

	test('a click on a row runs the ones that use it, and only those; a filter too', async () => {
		const api = new PanelApi()
		render(<DashboardCanvas api={api} schema="shop" locale="en" content={{
			cards: [card('Countries', { query: BY_COUNTRY, form: 'table', emits: [{ variable: 'country', column: 'country' }] }), card('Customers', { query: OF_COUNTRY, form: 'table' }), card('Total', { query: TOTAL, form: 'number' })]
		}} />)
		const row = await within(region('Countries')).findByText('France')
		expect(region('Customers').textContent).toContain('Choose country (Countries) to see it.')
		fireEvent.click(row)
		await waitFor(() => expect(region('Customers').textContent).toContain('One of France'))
		expect([api.count(BY_COUNTRY), api.count(TOTAL), api.count(OF_COUNTRY)]).toEqual([1, 1, 1])
		expect(api.ran.at(-1)).toEqual([OF_COUNTRY, { country: 'France' }])
		fireEvent.keyDown(within(region('Countries')).getByText('Brazil').closest('tr')!, { key: 'Enter' })
		await waitFor(() => expect(region('Customers').textContent).toContain('One of Brazil'))
		fireEvent.click(screen.getByRole('button', { name: 'Clear country: Brazil' }))
		expect(region('Customers').textContent).toContain('Choose country')
	})

	test('a chart is drawn again when the names of its values change', async () => {
		const api = new PanelApi()
		results.Codes = [{ status: 0, n: 4 }, { status: 1, n: 2 }]
		const content = (names?: any) => ({ cards: [card('Codes', { query: 'Codes', label: 'status', values: ['n'], names })] })
		const { rerender } = render(<DashboardCanvas api={api} schema="shop" locale="en" content={content()} />)
		const chart = await screen.findByRole('img', { name: 'Codes' })
		rerender(<DashboardCanvas api={api} schema="shop" locale="en" content={content({ status: { 0: 'waiting' } })} />)
		await waitFor(() => expect(chart.textContent).toContain('waiting'))
	})

	test('a code is seen and chosen by its name, and given as it is', async () => {
		const api = new PanelApi()
		results.Status = [{ status: 0, n: 4 }]
		results['Orders.filter(p => p.status == status)'] = [{ id: 1 }]
		render(<DashboardCanvas api={api} schema="shop" locale="en" content={{
			cards: [card('Status', { query: 'Status', form: 'table', names: { status: { 0: 'open' } }, emits: [{ variable: 'status', column: 'status' }] }), card('List', { query: 'Orders.filter(p => p.status == status)', form: 'table' })]
		}} />)
		fireEvent.click(await within(region('Status')).findByText('open'))
		expect(await screen.findByRole('button', { name: 'Clear status: open' })).toBeTruthy()
		await waitFor(() => expect(api.ran.at(-1)).toEqual(['Orders.filter(p => p.status == status)', { status: 0 }]))
	})

	test('a filter starts with its value, and runs the cards that use it', async () => {
		const api = new PanelApi()
		render(<DashboardCanvas api={api} schema="shop" locale="en" content={{
			cards: [card('Customers', { query: OF_COUNTRY, form: 'table' }), card('Total', { query: TOTAL, form: 'number' })],
			variables: [{ name: 'country', label: 'Country', type: 'list', value: 'Spain', options: ['Spain'], query: BY_COUNTRY }]
		}} />)
		await waitFor(() => expect(region('Customers').textContent).toContain('One of Spain'))
		const select = screen.getByLabelText('Country')
		await waitFor(() => expect(within(select).getByText('Brazil')).toBeTruthy())
		fireEvent.change(select, { target: { value: within(select).getByText<HTMLOptionElement>('Brazil').value } })
		await waitFor(() => expect(region('Customers').textContent).toContain('One of Brazil'))
		expect(api.count(TOTAL)).toBe(1)
	})

	test('each card refreshes at its own pace', async () => {
		vi.useFakeTimers()
		const api = new PanelApi()
		render(<DashboardCanvas api={api} schema="shop" locale="en" content={{
			refresh: 60, cards: [card('a', { query: TOTAL, form: 'number', refresh: 10 }), card('b', { query: BY_COUNTRY, form: 'table' }), card('c', { query: 'Nope', form: 'table', refresh: 0 })]
		}} />)
		await act(async () => { await vi.advanceTimersByTimeAsync(61000) })
		expect([api.count(TOTAL), api.count(BY_COUNTRY), api.count('Nope')]).toEqual([7, 2, 1])
	})

	test('a late answer of an earlier choice doesn\'t replace the last one', async () => {
		const waiting: Record<string, (rows: unknown) => void> = {}
		const api = new PanelApi()
		const execute = api.execute.bind(api)
		api.execute = (schema: string, query: string, data?: any) => query === OF_COUNTRY ? new Promise<any>(resolve => { waiting[data.country] = resolve }) : execute(schema, query, data)
		render(<DashboardCanvas api={api} schema="shop" locale="en" content={{ cards: [card('Countries', { query: BY_COUNTRY, form: 'table', emits: [{ variable: 'country', column: 'country' }] }), card('Customers', { query: OF_COUNTRY, form: 'table' })] }} />)
		fireEvent.click(await within(region('Countries')).findByText('France'))
		await waitFor(() => expect(waiting.France).toBeTruthy())
		fireEvent.click(within(region('Countries')).getByText('Brazil'))
		await waitFor(() => expect(waiting.Brazil).toBeTruthy())
		await act(async () => { waiting.Brazil([{ name: 'last' }]) })
		await act(async () => { waiting.France([{ name: 'late' }]) })
		expect(region('Customers').textContent).toContain('last')
		expect(region('Customers').textContent).not.toContain('late')
	})

	test('a card added, written, run, shown and placed; the dashboard saved as a whole', async () => {
		const api = new PanelApi()
		const saved = vi.fn(async () => undefined)
		render(<PanelView api={api} schema="shop" locale="en" culture="en-US" onSave={saved} content={{ cards: [] }} />)
		expect(screen.getByText('No cards yet: add one with a query and how to show it.')).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: '+ Card' }))
		fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Orders' } })
		fireEvent.change(screen.getByLabelText('Query'), { target: { value: TOTAL } })
		fireEvent.click(screen.getByRole('radio', { name: 'number' }))
		// nothing runs at each letter
		expect(api.ran).toEqual([])
		fireEvent.click(screen.getByRole('button', { name: 'Run' }))
		await waitFor(() => expect(region('Preview').textContent).toContain('830'))
		// its wizard, as a query has it
		await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Wizard' }).disabled).toBe(false))
		fireEvent.click(screen.getByRole('tab', { name: 'Refresh and place' }))
		fireEvent.change(screen.getByLabelText('Auto-refresh'), { target: { value: '30' } })
		fireEvent.change(screen.getByLabelText('Width (columns)'), { target: { value: '3' } })
		fireEvent.click(screen.getByRole('button', { name: 'Done' }))
		await waitFor(() => expect(region('Orders').textContent).toContain('830'))
		fireEvent.keyDown(screen.getByRole('button', { name: /^Move Orders/ }), { key: 'ArrowRight' })
		fireEvent.keyDown(screen.getByRole('button', { name: /^Size of Orders/ }), { key: 'ArrowDown' })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(saved).toHaveBeenCalled())
		expect(saved.mock.calls[0]).toEqual([{ cards: [expect.objectContaining({ title: 'Orders', query: TOTAL, form: 'number', refresh: 30, at: { x: 1, y: 0, w: 3, h: 8 } })] }])
	})

	test('in a project of the application: read, edited and saved as its element', async () => {
		const api = new PanelApi()
		const yaml = `application:\n  projects:\n    - name: crm\n      content:\n        - name: sales\n          type: dashboard\n          cards:\n            - { id: a, title: Total, form: number, query: "${TOTAL}" }\n`
		const update = vi.fn(async () => ({ project: 'crm', file: 'x', version: '2' }))
		const admin: any = { readSchema: async () => ({ text: yaml, version: '1' }), updateProjectElement: update }
		const { container } = render(<AppElementView admin={admin} api={api} schema="shop" project="crm" folders={[]} name="sales" kind="dashboard" writable locale="en" domain={() => api.domain()} />)
		await waitFor(() => expect(container.querySelector('.lw-card')?.textContent).toContain('830'))
		expect(screen.queryByRole('button', { name: '+ Card' })).toBeNull()
		fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0])
		fireEvent.change(screen.getByLabelText('Auto-refresh'), { target: { value: '60' } })
		fireEvent.click(screen.getByRole('button', { name: 'Save' }))
		await waitFor(() => expect(update).toHaveBeenCalled())
		const element = (fromYaml(yaml) as any).application.projects[0].content[0]
		expect((update.mock.calls[0] as any[])[1]).toMatchObject({ project: 'crm', element: { name: 'sales', type: 'dashboard', refresh: 60, cards: panelContentOf(element).cards }, expected: element })
	})
})
