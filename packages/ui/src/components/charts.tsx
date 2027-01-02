import React from 'react'
import { ChartData, formatNumber, niceMax } from '../domain/panels'

/**
 * The lines of the reports of the performance tests: SVG of its own, no library (the charts of a dashboard, EChart.tsx). The colours are the series
 * of the theme (--lw-series-1…6), the text and the grid those of the page, so they read on light and dark.
 */
const W = 480
const H = 220
const PAD = { left: 48, right: 12, top: 10, bottom: 36 }
const colour = (i: number) => `var(--lw-series-${(i % 6) + 1})`

const Legend: React.FC<{ names: string[] }> = ({ names }) => names.length > 1
	? <div className="lw-chart-legend">{names.map((n, i) => <span key={n}><i style={{ background: colour(i) }} />{n}</span>)}</div>
	: null

const Axis: React.FC<{ top: number, culture?: string }> = ({ top, culture }) => {
	const ticks = [0, 0.25, 0.5, 0.75, 1]
	const y = (f: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - f)
	return (
		<g className="lw-chart-axis">
			{ticks.map(f => (
				<g key={f}>
					<line x1={PAD.left} x2={W - PAD.right} y1={y(f)} y2={y(f)} />
					<text x={PAD.left - 6} y={y(f)} textAnchor="end" dominantBaseline="middle">{formatNumber(top * f, culture)}</text>
				</g>
			))}
		</g>
	)
}

const labelText = (text: string) => text.length > 10 ? `${text.slice(0, 9)}…` : text

export const LineChart: React.FC<{ data: ChartData, culture?: string, title: string }> = ({ data, culture, title }) => {
	const top = niceMax(Math.max(0, ...data.series.flatMap(s => s.values)))
	const plotW = W - PAD.left - PAD.right
	const plotH = H - PAD.top - PAD.bottom
	const x = (i: number) => PAD.left + (data.labels.length > 1 ? (plotW * i) / (data.labels.length - 1) : plotW / 2)
	const y = (v: number) => PAD.top + plotH - (v / top) * plotH
	const every = Math.ceil(data.labels.length / 8)
	return (
		<figure className="lw-chart">
			<svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
				<Axis top={top} culture={culture} />
				{data.series.map((s, k) => (
					<g key={s.name}>
						<polyline fill="none" stroke={colour(k)} strokeWidth={2} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
						{s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill={colour(k)}><title>{`${data.labels[i]} · ${s.name}: ${formatNumber(v, culture)}`}</title></circle>)}
					</g>
				))}
				{data.labels.map((label, i) => i % every === 0 && <text key={i} className="lw-chart-label" x={x(i)} y={H - PAD.bottom + 14} textAnchor="middle">{labelText(label)}</text>)}
			</svg>
			<Legend names={data.series.map(s => s.name)} />
		</figure>
	)
}
