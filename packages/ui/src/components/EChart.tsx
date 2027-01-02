import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { EChartsType } from 'echarts/core'
import { chartOption, ChartColors, Slots } from '../domain/chartOptions'
import type { PanelCard } from '../domain/panels'

const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** the colors of the page where the chart is (the theme of the IDE, or of the application that has the workbench) */
const colorsOf = (element: HTMLElement): ChartColors => {
	const style = getComputedStyle(element)
	const of = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
	return {
		series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'].map((c, i) => of(`--lw-chart-${i + 1}`, c)),
		low: of('--lw-chart-low', '#cce3fd'),
		high: of('--lw-chart-high', '#0f4a96'),
		text: of('--lw-fg', '#1d1f23'),
		muted: of('--lw-muted', '#6b7280'),
		grid: of('--lw-border', '#d6d9de'),
		surface: of('--lw-bg', '#ffffff'),
		font: style.fontFamily || undefined
	}
}

/** The chart of a card, as big as the room it has; onPick: the row of the mark (or of the label) clicked */
export const EChart: React.FC<{ card: PanelCard, result: unknown, title: string, theme?: string, culture?: string, selected?: Set<number>, onPick?: (row: number) => void, noData: string, other: string, hiddenText: (n: number) => string }> =
	({ card, result, title, theme, culture, selected, onPick, noData, other, hiddenText }) => {
		const box = useRef<HTMLDivElement>(null)
		const chart = useRef<EChartsType>()
		const slots = useRef<Slots>(new Map())
		const [ready, setReady] = useState(false)
		const [failed, setFailed] = useState<string>()
		const [colors, setColors] = useState<ChartColors>()
		// the theme is a class of the page: its colors are there once it is drawn
		useEffect(() => { if (box.current) setColors(colorsOf(box.current)) }, [theme])
		// drawn again when something of it changes, not at each render of the page (its tooltip would go)
		const shape = JSON.stringify([card.form, card.label, card.values, card.series, card.size, card.options, card.names, selected && [...selected]])
		const drawing = useMemo(() => colors && chartOption(card, result, colors, slots.current, selected, culture, other), [shape, result, colors, culture, other])
		const now = useRef({ onPick, drawing })
		now.current = { onPick, drawing }

		useEffect(() => {
			let alive = true
			let observer: ResizeObserver | undefined
			import('../infrastructure/charts').then(({ chartIn }) => {
				if (!alive || !box.current) return
				const made = chart.current = chartIn(box.current)
				const pick = (row: unknown) => { if (typeof row === 'number' && row >= 0) now.current.onPick?.(row) }
				made.on('click', (p: any) => pick(p.data?.row ?? now.current.drawing?.axisRows?.[p.dataIndex]))
				// over a label, out of its marks: the same as its mark
				made.getZr().on('click', e => {
					const rows = now.current.drawing?.axisRows
					if (e.target || !rows || !made.containPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])) return
					const at = made.convertFromPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])
					pick(rows[Math.round(at[(made.getOption() as any).yAxis?.[0]?.type === 'category' ? 1 : 0])])
				})
				if (typeof ResizeObserver !== 'undefined') {
					observer = new ResizeObserver(() => { if (box.current?.clientWidth && box.current.clientHeight) made.resize() })
					observer.observe(box.current)
				}
				setReady(true)
			}, e => { if (alive) setFailed(e?.message ?? String(e)) })
			return () => { alive = false; observer?.disconnect(); chart.current?.dispose(); chart.current = undefined }
		}, [])

		useEffect(() => {
			// whole each time: a form leaves nothing of the one before
			if (ready && drawing) chart.current?.setOption({ animation: !still(), animationDuration: 300, ...drawing.option }, { notMerge: true })
		}, [ready, drawing])

		return (
			<figure className={`lw-echart${onPick ? ' lw-pickable' : ''}`}>
				{failed && <div className="lw-error-text" role="alert">{failed}</div>}
				{drawing?.empty && <span className="lw-muted">{noData}</span>}
				<div ref={box} className="lw-echart-box" role="img" aria-label={title} hidden={!!drawing?.empty || !!failed} />
				{!!drawing?.hidden && <figcaption className="lw-muted">{hiddenText(drawing.hidden)}</figcaption>}
			</figure>
		)
	}
