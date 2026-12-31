import React, { useMemo, useRef } from 'react'
import { BOX, DiagramNode, GroupMode, labelOfStep, layoutOf, PerfStep, PerfSummary } from '../domain/performanceTest'
import { DIAGRAM_FILES, saveDiagram } from '../infrastructure/diagramFile'
import { useBarExports } from './Exports'
import { useRoom } from './useRoom'

const PALETTES = {
	light: { canvas: '#f6f7f9', box: '#ffffff', group: '#eef1f6', border: '#9aa4b2', text: '#1d1f23', muted: '#6b7280', line: '#7c8594', accent: '#2563eb', error: '#b42318', running: '#15803d', runningBox: '#dcfce7' },
	dark: { canvas: '#16181d', box: '#1e2128', group: '#1a1d23', border: '#4a515c', text: '#e6e8eb', muted: '#9aa1ab', line: '#7d8590', accent: '#6ea0ff', error: '#ff8a80', running: '#4ade80', runningBox: '#14361f' }
}
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MARGIN = 24
const cut = (text: string, width: number) => { const max = Math.floor(width / 7); return text.length > max ? `${text.slice(0, max - 1)}…` : text }

/** ×50 · 1000 times · 30s */
export const repeatText = (step: PerfStep): string => [
	step.concurrency !== undefined ? `×${Array.isArray(step.concurrency) ? step.concurrency.join('→') : step.concurrency}` : '',
	step.times !== undefined ? `n=${step.times}` : '',
	step.duration !== undefined ? String(step.duration) : '',
	step.warmup ? 'warm-up' : ''
].filter(Boolean).join(' · ')

/** The steps as they run: down, one after another; side by side, at once; a cycle, with the arrow that goes back. With what each call measured and, in a run, what is running in another colour */
export const PerformanceDiagram: React.FC<{
	steps: PerfStep[]
	/** what each step measured, by its id (the last level of a ramp) */
	measured: Record<string, PerfSummary>
	/** what runs now, by its id, with how many at once */
	running?: Record<string, number>
	/** how what runs is said */
	runningLabel?: string
	selected?: string
	onSelect: (id: string) => void
	theme?: 'light' | 'dark'
	label: string
}> = ({ steps, measured, running, runningLabel = 'Running', selected, onSelect, theme = 'light', label }) => {
	const svg = useRef<SVGSVGElement>(null)
	const canvas = useRef<HTMLDivElement>(null)
	const room = useRoom(canvas, 320)
	const c = PALETTES[theme]
	const { nodes, width, height } = useMemo(() => layoutOf(steps), [steps])
	const box = { x: -MARGIN, y: -MARGIN, width: width + MARGIN * 2, height: height + MARGIN * 2 }
	useBarExports(DIAGRAM_FILES.map(kind => ({ of: 'diagram' as const, label: kind.toUpperCase(), disabled: !steps.length, run: (name?: string) => { if (svg.current) saveDiagram(svg.current, box, c.canvas, name ?? 'performance', kind) } })))
	const arrows = (list: DiagramNode[], mode: GroupMode) => mode === 'parallel'
		? null
		: list.slice(1).map((to, i) => {
			const from = list[i]
			const x = from.x + BOX.width / 2
			return <path key={to.id} d={`M${x},${from.y + from.height} V${to.y - 2}`} stroke={c.line} fill="none" markerEnd="url(#lw-perf-arrow)" />
		})
	const draw = (node: DiagramNode): React.ReactNode => {
		const { id, kind, step, x, y, children } = node
		const got = measured[id]
		const chosen = id === selected
		const now = running?.[id] ?? 0
		const count = now && kind === 'call' ? `▶ ${now}` : ''
		const title = now ? `${labelOfStep(step)} · ${runningLabel}` : labelOfStep(step)
		const repeated = repeatText(step)
		const said = got && kind === 'call' ? [`p95 ${got.p95} ms`, `${got.count}`, ...(got.errors ? [`${got.errors} ✕`] : [])].join(' · ') : ''
		const last = children[children.length - 1]
		return (
			<g key={id}>
				<g role="button" tabIndex={0} aria-label={title} aria-pressed={chosen} style={{ cursor: 'pointer' }} onClick={() => onSelect(id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id) } }}>
					<title>{title}</title>
					{now > 0 && <rect className="lw-perf-running" x={x - 3} y={y - 3} width={node.width + 6} height={node.height + 6} rx={kind === 'sleep' ? 27 : 11} fill="none" stroke={c.running} strokeWidth={3} />}
					<rect x={x} y={y} width={node.width} height={node.height} rx={kind === 'sleep' ? 24 : 8} fill={kind === 'group' ? c.group : now ? c.runningBox : c.box} stroke={chosen ? c.accent : got?.errors ? c.error : c.border}
						strokeWidth={chosen ? 2 : 1} strokeDasharray={kind === 'sleep' ? '5 4' : undefined} />
					<text x={x + 12} y={y + 20} fontWeight={600} fill={c.text}>{cut(kind === 'group' && step.name ? `${step.name} · ${step.mode ?? 'sequence'}` : labelOfStep(step), node.width - 24 - (kind === 'group' ? repeated.length * 6.5 : count.length * 8))}</text>
					{count && <text x={x + node.width - 12} y={y + 20} textAnchor="end" fontWeight={600} fill={c.running} fontSize={11}>{count}</text>}
					{kind === 'group'
						? <text x={x + node.width - 12} y={y + 20} textAnchor="end" fill={c.muted} fontSize={11}>{repeated}</text>
						: <text x={x + 12} y={y + 38} fill={got?.errors ? c.error : c.muted} fontSize={11}>{cut([repeated, said].filter(Boolean).join(' · '), node.width + 20)}</text>}
				</g>
				{kind === 'group' && arrows(children, node.mode!)}
				{node.mode === 'cycle' && last && (
					<path d={`M${last.x + last.width},${last.y + 24} H${x + node.width - 14} V${children[0].y + 24} H${children[0].x + children[0].width + 2}`} stroke={c.accent} fill="none" strokeDasharray="4 3" markerEnd="url(#lw-perf-arrow)" />
				)}
				{children.map(draw)}
			</g>
		)
	}
	return (
		<div ref={canvas} className="lw-perf-diagram" style={{ background: c.canvas, height: room }}>
			<svg ref={svg} role="group" aria-label={label} width={box.width} height={box.height} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} fontFamily={SANS} fontSize={13}>
				<defs><marker id="lw-perf-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={8} markerHeight={8} orient="auto"><path d="M0,0 L8,4 L0,8 z" fill={c.line} /></marker></defs>
				{arrows(nodes, 'sequence')}
				{nodes.map(draw)}
			</svg>
		</div>
	)
}
