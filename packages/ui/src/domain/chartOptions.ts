import type { EChartsCoreOption } from 'echarts/core'
import { cardColumns, ChartPoint, chartOf, formatCard, nameOfValue, niceMax, numberOf, PanelCard, rowsOf, toNumber } from './panels'

/** The colors of a chart: those of the page (they change with the theme) */
export interface ChartColors {
	/** the categorical ones, in their order: told apart without seeing red and green alike */
	series: string[]
	/** the two ends of a magnitude (a heatmap): one hue */
	low: string
	high: string
	text: string
	muted: string
	grid: string
	surface: string
	/** the font of the page, by its name: with `inherit` a text is drawn but not measured, and the long ones are cut */
	font?: string
}

/** What a chart is, for who draws it */
export interface ChartDrawing {
	option: EChartsCoreOption
	/** the row of each label of its axis: a click anywhere over it chooses it */
	axisRows?: number[]
	/** the series there is no color for: not drawn, and said */
	hidden: number
	empty: boolean
}

/** The color of each name: the one it had, when what is filtered changes the others */
export type Slots = Map<string, number>

export const MAX_SERIES = 8
const OTHER_ROW = -1

/** The colors names take: the ones they had; a new one, the first free */
const slotsFor = (names: string[], slots: Slots): number[] => {
	const known = new Set(names)
	return names.map(name => {
		const had = slots.get(name)
		if (had !== undefined) return had
		const inUse = new Set([...slots].filter(([n]) => known.has(n)).map(([, s]) => s))
		let slot = 0
		while (inUse.has(slot)) slot++
		slots.set(name, slot)
		return slot
	})
}

/** a tooltip of its own, as elements: what it says comes from the data, never as HTML */
const tip = (title: string, lines: [string, string][]) => {
	const box = document.createElement('div')
	const head = document.createElement('div')
	head.textContent = title
	box.append(head)
	for (const [name, value] of lines) {
		const line = document.createElement('div')
		const strong = document.createElement('strong')
		strong.textContent = value
		line.append(strong, name ? ` ${name}` : '')
		box.append(line)
	}
	return box
}

/**
 * A card drawn: the option of ECharts of its form, from the rows of its result. `selected`: the rows chosen in it (the
 * others fade). A single axis of values always: two measures of another scale are two cards.
 */
export const chartOption = (card: PanelCard, result: unknown, colors: ChartColors, slots: Slots = new Map(), selected?: Set<number>, culture?: string, other = 'Other'): ChartDrawing => {
	const o = card.options ?? {}
	const rows = rowsOf(result)
	const show = (v: unknown) => { const n = toNumber(v); return n === null ? '—' : formatCard(n, o, culture) }
	const axisNumber = (v: number) => formatCard(v, { ...o, compact: o.compact ?? Math.abs(v) >= 10000 }, culture)
	const opacity = (row: number) => !selected || selected.has(row) ? 1 : 0.3
	const ink = { color: colors.muted, fontSize: 11 }
	const base: Record<string, unknown> = {
		textStyle: { fontFamily: colors.font ?? 'sans-serif', color: colors.text },
		tooltip: { confine: true, backgroundColor: colors.surface, borderColor: colors.grid, textStyle: { color: colors.text, fontSize: 12 }, valueFormatter: show }
	}
	const legend = (names: string[]) => names.length > 1 && o.legend !== false
		? { legend: { type: 'scroll', bottom: 0, itemWidth: 12, itemHeight: 8, textStyle: ink, pageTextStyle: ink, pageIconColor: colors.muted, data: names } }
		: {}
	const withLegend = (names: string[]) => names.length > 1 && o.legend !== false
	const empty: ChartDrawing = { option: base, hidden: 0, empty: true }
	if (!rows.length) return empty
	const columns = cardColumns(rows, card)

	if (card.form === 'gauge') {
		const value = toNumber(numberOf(result, card.values?.[0]))
		if (value === null) return empty
		const max = o.max ?? niceMax(Math.max(value, o.target ?? 0))
		const min = o.min ?? 0
		return {
			hidden: 0,
			empty: false,
			option: {
				...base,
				series: [{
					type: 'gauge', min, max, startAngle: 210, endAngle: -30, radius: '95%', center: ['50%', '58%'],
					progress: { show: true, width: 14, roundCap: true, itemStyle: { color: colors.series[0] } },
					axisLine: { roundCap: true, lineStyle: { width: 14, color: [[1, colors.grid]] } },
					pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false },
					axisLabel: { show: false },
					title: { offsetCenter: [0, '36%'], color: colors.muted, fontSize: 12 },
					detail: { offsetCenter: [0, 0], color: colors.text, fontSize: 26, fontWeight: 600, formatter: show },
					data: [{ value, name: `/ ${show(o.target ?? max)}` }]
				}]
			}
		}
	}

	if (card.form === 'scatter') {
		const y = columns.values.find(v => v !== columns.label)
		if (!y) return empty
		const groups = new Map<string, { value: (number | null)[], row: number }[]>()
		rows.forEach((r, row) => {
			const point = [toNumber(r[columns.label]), toNumber(r[y]), columns.size ? toNumber(r[columns.size]) : null]
			if (point[0] === null || point[1] === null) return
			const name = columns.series ? nameOfValue(card, columns.series, r[columns.series]) : y
			if (!groups.has(name)) groups.set(name, [])
			groups.get(name)!.push({ value: point, row })
		})
		if (!groups.size) return empty
		const names = [...groups.keys()].slice(0, MAX_SERIES)
		const top = Math.max(1, ...[...groups.values()].flat().map(p => Math.abs(p.value[2] ?? 0)))
		const slot = slotsFor(names, slots)
		const axis = (name: string, bounds = {}) => ({ type: 'value', scale: true, name, nameLocation: 'middle', nameGap: 26, nameTextStyle: ink, axisLabel: { ...ink, formatter: axisNumber }, axisLine: { show: false }, splitLine: { lineStyle: { color: colors.grid } }, ...bounds })
		return {
			hidden: groups.size - names.length,
			empty: false,
			option: {
				...base,
				...legend(names),
				grid: { left: 24, right: 16, top: 12, bottom: withLegend(names) ? 54 : 30, containLabel: true },
				tooltip: {
					...base.tooltip as object,
					formatter: (p: any) => tip(columns.series ? p.seriesName : '', [[columns.label, show(p.value[0])], [y, show(p.value[1])], ...(columns.size ? [[columns.size, show(p.value[2])] as [string, string]] : [])])
				},
				xAxis: axis(columns.label),
				yAxis: { ...axis(y, { min: o.min, max: o.max }), nameGap: 44 },
				series: names.map((name, i) => ({
					type: 'scatter', name,
					symbolSize: columns.size ? (v: (number | null)[]) => 8 + 32 * Math.sqrt(Math.abs(v[2] ?? 0) / top) : 9,
					itemStyle: { color: colors.series[slot[i] % MAX_SERIES], borderColor: colors.surface, borderWidth: 1 },
					data: groups.get(name)!.map(p => ({ ...p, itemStyle: { opacity: 0.85 * opacity(p.row) } }))
				}))
			}
		}
	}

	const chart = chartOf(result, card)
	const { labels } = chart
	if (!labels.length || !chart.series.length) return empty

	if (card.form === 'heatmap') {
		const cells = chart.series.flatMap((s, y) => s.points.flatMap((p, x) => p.value === null ? [] : [{ value: [x, y, p.value], row: p.row, itemStyle: { opacity: opacity(p.row) } }]))
		if (!cells.length) return empty
		const all = cells.map(c => c.value[2])
		const category = (data: string[]) => ({ type: 'category', data, axisLabel: ink, axisLine: { show: false }, axisTick: { show: false } })
		return {
			hidden: 0,
			empty: false,
			option: {
				...base,
				grid: { left: 8, right: 12, top: 8, bottom: 44, containLabel: true },
				tooltip: { ...base.tooltip as object, formatter: (p: any) => tip(`${labels[p.value[0]]} · ${chart.series[p.value[1]].name}`, [['', show(p.value[2])]]) },
				xAxis: category(labels),
				yAxis: category(chart.series.map(s => s.name)),
				visualMap: {
					min: o.min ?? Math.min(...all), max: o.max ?? Math.max(...all), calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 90, itemWidth: 10,
					text: [axisNumber(o.max ?? Math.max(...all)), axisNumber(o.min ?? Math.min(...all))], textStyle: ink, inRange: { color: [colors.low, colors.high] }
				},
				series: [{ type: 'heatmap', data: cells, itemStyle: { borderColor: colors.surface, borderWidth: 1 }, label: { show: !!o.labels, formatter: (p: any) => show(p.value[2]) } }]
			}
		}
	}

	if (card.form === 'treemap') {
		const grouped = !!columns.series
		const leaf = (name: string, p: ChartPoint) => ({ name, value: p.value ?? 0, row: p.row, itemStyle: { opacity: opacity(p.row) } })
		const some = (p: ChartPoint) => (p.value ?? 0) > 0
		const groups = chart.series.map(s => s.name).slice(0, MAX_SERIES)
		const slot = slotsFor(grouped ? groups : [chart.series[0].name], slots)
		const data = grouped
			? chart.series.slice(0, MAX_SERIES).map((s, i) => ({ name: s.name, itemStyle: { color: colors.series[slot[i] % MAX_SERIES] }, children: s.points.flatMap((p, k) => some(p) ? [leaf(labels[k], p)] : []) })).filter(g => g.children.length)
			: chart.series[0].points.flatMap((p, k) => some(p) ? [leaf(labels[k], p)] : [])
		if (!data.length) return empty
		return {
			hidden: grouped ? chart.series.length - groups.length : 0,
			empty: false,
			option: {
				...base,
				color: [colors.series[slot[0] % MAX_SERIES]],
				tooltip: { ...base.tooltip as object, formatter: (p: any) => tip(p.name, [['', show(p.value)]]) },
				series: [{
					type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false }, left: 0, right: 0, top: 0, bottom: 0,
					itemStyle: { borderColor: colors.surface, borderWidth: 1, gapWidth: 1 },
					label: { show: true, formatter: (p: any) => `${p.name}\n${show(p.value)}`, fontSize: 11 },
					upperLabel: { show: grouped, height: 20, fontSize: 11 },
					levels: [{ itemStyle: { borderWidth: 0, gapWidth: 2 } }, {}],
					data
				}]
			}
		}
	}

	if (card.form === 'pie' || card.form === 'donut' || card.form === 'funnel') {
		const all = chart.series[0].points.map((p, k) => ({ name: labels[k], value: p.value ?? 0, row: p.row })).filter(s => s.value > 0)
		if (!all.length) return empty
		const biggest = [...all].sort((a, b) => b.value - a.value)
		// more parts than colors: the smallest ones together
		const kept = new Set(all.length > MAX_SERIES ? biggest.slice(0, MAX_SERIES - 1) : all)
		const rest = all.filter(s => !kept.has(s)).reduce((sum, s) => sum + s.value, 0)
		const parts = all.filter(s => kept.has(s))
		const slot = slotsFor(parts.map(p => p.name), slots)
		const data = [
			...parts.map((p, i) => ({ ...p, itemStyle: { color: colors.series[slot[i] % MAX_SERIES], opacity: opacity(p.row) } })),
			...(rest > 0 ? [{ name: other, value: rest, row: OTHER_ROW, itemStyle: { color: colors.muted, opacity: opacity(OTHER_ROW) } }] : [])
		]
		const total = data.reduce((sum, d) => sum + d.value, 0)
		const share = (v: number) => `${Math.round(v / total * 100)}%`
		const names = data.map(d => d.name)
		const room = withLegend(names) && o.labels === false ? 30 : 6
		const common = {
			...base,
			// named on its parts already
			...(card.form === 'funnel' && o.labels !== false ? {} : legend(names)),
			tooltip: { ...base.tooltip as object, trigger: 'item', formatter: (p: any) => tip(p.name, card.form === 'funnel' ? [['', show(p.value)]] : [['', show(p.value)], ['', share(p.value)]]) }
		}
		const label = { show: o.labels !== false, color: colors.text, fontSize: 11, formatter: (p: any) => card.form === 'funnel' ? `${p.name}  ${show(p.value)}` : `${p.name}\n${share(p.value)}` }
		return {
			hidden: 0,
			empty: false,
			option: card.form === 'funnel'
				? { ...common, series: [{ type: 'funnel', left: '8%', right: '30%', width: '62%', top: 8, bottom: room, gap: 2, sort: o.sort === 'asc' ? 'ascending' : 'descending', itemStyle: { borderWidth: 0 }, label: { ...label, position: 'right' }, labelLine: { lineStyle: { color: colors.grid } }, data }] }
				: {
						...common,
						series: [{
							type: 'pie', radius: card.form === 'donut' ? ['40%', '62%'] : '62%', center: ['50%', withLegend(names) ? '46%' : '50%'],
							itemStyle: { borderColor: colors.surface, borderWidth: 2 }, label: { ...label, overflow: 'break', edgeDistance: 4, bleedMargin: 2 }, labelLine: { length: 8, length2: 6, lineStyle: { color: colors.muted } }, data
						}]
					}
		}
	}

	const drawn = chart.series.slice(0, MAX_SERIES)
	const names = drawn.map(s => s.name)
	const slot = slotsFor(names, slots)
	const color = (i: number) => colors.series[slot[i] % MAX_SERIES]
	const hidden = chart.series.length - drawn.length

	if (card.form === 'radar') {
		const top = labels.map((_, k) => o.max ?? niceMax(Math.max(0, ...drawn.map(s => s.points[k].value ?? 0))))
		return {
			hidden,
			empty: false,
			option: {
				...base,
				...legend(names),
				radar: {
					indicator: labels.map((name, k) => ({ name, max: top[k] })), radius: '64%', center: ['50%', withLegend(names) ? '46%' : '50%'], axisName: ink,
					splitLine: { lineStyle: { color: colors.grid } }, axisLine: { lineStyle: { color: colors.grid } }, splitArea: { show: false }
				},
				series: [{ type: 'radar', data: drawn.map((s, i) => ({ name: s.name, value: s.points.map(p => p.value ?? 0), itemStyle: { color: color(i) }, lineStyle: { width: 2 }, areaStyle: { opacity: 0.1 } })) }]
			}
		}
	}

	// bars, lines and areas: an axis of labels and one of values
	const flat = card.form === 'hbar'
	const bars = card.form === 'bar' || flat
	const long = labels.length > 60
	const categories = { type: 'category', data: labels, boundaryGap: bars, axisLabel: { ...ink, hideOverlap: true, ...(flat ? { width: 140, overflow: 'truncate' } : {}) }, axisLine: { lineStyle: { color: colors.grid } }, axisTick: { show: false }, ...(flat ? { inverse: true } : {}) }
	const numbers = { type: 'value', min: o.min, max: o.max, axisLabel: { ...ink, formatter: axisNumber }, splitLine: { lineStyle: { color: colors.grid } } }
	const zoomRoom = long && !flat ? 26 : 0
	const radius = flat ? [0, 4, 4, 0] : [4, 4, 0, 0]
	// every series of a chosen label stays lit
	const lit = (k: number) => !selected || drawn.some(s => selected.has(s.points[k].row))
	return {
		hidden,
		empty: false,
		axisRows: drawn[0].points.map((p, k) => drawn.map(s => s.points[k].row).find(r => r >= 0) ?? p.row),
		option: {
			...base,
			...legend(names),
			grid: { left: 8, right: flat && long ? 34 : o.target !== undefined && !flat ? 56 : 16, top: 16, bottom: (withLegend(names) ? 28 : 4) + zoomRoom, containLabel: true },
			tooltip: { ...base.tooltip as object, trigger: 'axis', axisPointer: { type: bars ? 'shadow' : 'line', lineStyle: { color: colors.muted } } },
			xAxis: flat ? numbers : categories,
			yAxis: flat ? categories : numbers,
			// the wheel stays for the page
			...(long ? { dataZoom: [{ type: 'slider', ...(flat ? { yAxisIndex: 0, width: 14, right: 4 } : { xAxisIndex: 0, height: 16, bottom: withLegend(names) ? 26 : 2 }), textStyle: ink, borderColor: colors.grid }] } : {}),
			series: drawn.map((s, i) => ({
				name: s.name,
				type: bars ? 'bar' : 'line',
				...(o.stacked ? { stack: 'all' } : {}),
				itemStyle: { color: color(i), ...(bars ? o.stacked ? { borderColor: colors.surface, borderWidth: 1 } : { borderRadius: radius } : {}) },
				...(bars
					? { barMaxWidth: 24, barGap: '10%' }
					: { smooth: !!o.smooth, connectNulls: false, showSymbol: labels.length <= 40, symbol: 'circle', symbolSize: 8, lineStyle: { width: 2, color: color(i) }, triggerLineEvent: true, ...(card.form === 'area' ? { areaStyle: { opacity: o.stacked ? 0.35 : 0.1 } } : {}) }),
				label: { show: !!o.labels, position: o.stacked && bars ? 'inside' : flat ? 'right' : 'top', color: colors.text, fontSize: 11, formatter: (p: any) => p.value === null || p.value === undefined ? '' : show(p.value) },
				labelLayout: { hideOverlap: true },
				data: s.points.map((p, k) => ({ value: p.value, row: p.row, itemStyle: { opacity: lit(k) ? 1 : 0.3 } })),
				...(i === 0 && o.target !== undefined
					? { markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', width: 1.5, color: colors.muted }, label: { color: colors.muted, fontSize: 11, position: 'end', formatter: () => show(o.target) }, data: [flat ? { xAxis: o.target } : { yAxis: o.target }] } }
					: {})
			}))
		}
	}
}
