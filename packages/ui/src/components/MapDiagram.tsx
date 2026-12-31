import React, { useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { adminMessagesOf } from '../domain/adminI18n'
import { messagesOf } from '../domain/i18n'
import { lineageOf, MAP_BOX, MapEdge, mapLayout, MapNodeBase, MapPoint } from '../domain/mapLayout'
import { DIAGRAM_FILES, saveDiagram } from '../infrastructure/diagramFile'
import { BarFilter, BarPlaceContext, InBar, rowHas } from './BarPlace'
import { DiagramOutline } from './DiagramOutline'
import { DiagramPanel } from './DiagramPanel'
import { Icons } from './dialogs'
import { useBarExports } from './Exports'
import { useRoom } from './useRoom'

export type MapStatus = 'ok' | 'warning' | 'error' | 'off'
export interface MapNode extends MapNodeBase {
	title: string
	subtitle?: string
	icon: React.ComponentType<{ x?: number | string, y?: number | string, size?: number | string, color?: string }>
	/** how it is: a dot on it, with what it says to who points at it */
	status?: MapStatus
	statusText?: string
}

export interface MapDiagramProps {
	nodes: MapNode[]
	edges: MapEdge[]
	/** what each column has */
	columns: string[]
	selected?: string
	/** none: what was chosen is left */
	onSelect: (id: string | undefined) => void
	/** what is told of the chosen one: against the right side, as high as the diagram; its width is dragged */
	panel?: React.ReactNode
	/** its width is kept in this browser under this name */
	panelName: string
	/** what it is, for who doesn't see it; and the name of its file */
	label: string
	fileName: string
	searchLabel: string
	/** what goes with its tools in the bar */
	tools?: React.ReactNode
	theme?: 'light' | 'dark'
	locale?: string
}

const PALETTES = {
	light: { canvas: '#f6f7f9', box: '#ffffff', border: '#cfd5de', text: '#1d1f23', muted: '#6b7280', line: '#a3acb9', accent: '#2563eb', columns: ['#2563eb', '#7c3aed', '#b45309', '#047857'], ok: '#12a150', warning: '#d97706', error: '#d92d20', off: '#98a2b3' },
	dark: { canvas: '#16181d', box: '#1e2128', border: '#3a404b', text: '#e6e8eb', muted: '#9aa1ab', line: '#5b6370', accent: '#6ea0ff', columns: ['#6ea0ff', '#b794ff', '#f0b45a', '#5fd0a5'], ok: '#4cc38a', warning: '#f0b45a', error: '#ff8a80', off: '#6b7280' }
}
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MARGIN = 28
/** the smallest it opens at */
const READABLE = 0.75
/** the names of the columns, over them */
const HEAD = 34
const TEXT_WIDTH = MAP_BOX.width - 68
const cut = (text: string, perChar: number) => { const max = Math.floor(TEXT_WIDTH / perChar); return text.length > max ? `${text.slice(0, max - 1)}…` : text }

/**
 * A map of a system by levels, from left to right: each box is something of it and its lines go to what it has. One is
 * chosen with a click (or Enter): what it comes from and what comes from it stay, the rest fades, and what is told of it
 * goes in a panel on the right. It zooms with the wheel, moves by dragging it, and its tools are in the bar.
 */
export const MapDiagram: React.FC<MapDiagramProps> = ({ nodes, edges, columns, selected, onSelect, panel, panelName, label, fileName, searchLabel, tools, theme = 'light', locale }) => {
	const d = messagesOf(locale)
	const c = PALETTES[theme]
	const barred = useContext(BarPlaceContext) !== undefined
	const marker = useId()
	const svg = useRef<SVGSVGElement>(null)
	const canvas = useRef<HTMLDivElement>(null)
	const holder = useRef<HTMLDivElement>(null)
	const room = useRoom(canvas, 320)
	const [search, setSearch] = useState('')
	const [outline, setOutline] = useState(false)
	const [view, setView] = useState({ x: 0, y: 0, k: 1 })
	const drag = useRef<{ start: MapPoint, view: { x: number, y: number }, moved: boolean }>()

	// what is looked for, with what it comes from and what comes from it
	const shown = useMemo(() => {
		if (!search.trim()) return nodes
		const keep = new Set(nodes.filter(n => rowHas(search, n.title, n.subtitle)).flatMap(n => [...lineageOf(n.id, edges)]))
		return nodes.filter(n => keep.has(n.id))
	}, [nodes, edges, search])
	const layout = useMemo(() => mapLayout(shown, edges), [shown, edges])
	const lines = useMemo(() => edges.filter(e => layout.at.has(e.source) && layout.at.has(e.target)), [edges, layout])
	const near = useMemo(() => selected && layout.at.has(selected) ? lineageOf(selected, lines) : undefined, [selected, lines, layout])
	const box = { x: 0, y: -HEAD, width: Math.max(layout.width, MAP_BOX.width), height: layout.height + HEAD }

	/** the room the panel leaves */
	const free = () => {
		const all = canvas.current?.clientWidth ?? 0
		return all - (canvas.current?.querySelector('.lw-diagram-panel')?.clientWidth ?? 0)
	}
	const chosen = selected ? layout.at.get(selected) : undefined
	/** the chosen one in what is seen: not under its panel, nor out by any side */
	const revealed = (v: { k: number, x: number, y: number }) => {
		const height = canvas.current?.clientHeight ?? 0
		if (!chosen || !height) return v
		const within = (start: number, size: number, room: number) => Math.max(MARGIN - start, Math.min(0, room - MARGIN - start - size))
		return { ...v, x: v.x + within(chosen.x * v.k + v.x, MAP_BOX.width * v.k, free()), y: v.y + within(chosen.y * v.k + v.y, MAP_BOX.height * v.k, height) }
	}
	/** the whole of it; as it opens, never so small that it can't be read: a long one goes on below */
	const fit = (whole = false) => {
		const width = free()
		const height = canvas.current?.clientHeight ?? 0
		if (!width || !height || !shown.length) return
		const wide = (width - 2 * MARGIN) / box.width
		const all = Math.min(1.15, wide, (height - 2 * MARGIN) / box.height)
		const k = Math.max(0.1, whole ? all : Math.max(all, Math.min(READABLE, wide)))
		const x = (width - box.width * k) / 2 - box.x * k
		const over = box.height * k + 2 * MARGIN > height + 1
		setView(v => revealed({ k, x, y: !over ? (height - box.height * k) / 2 - box.y * k : chosen ? v.y + chosen.y * (v.k - k) : MARGIN - box.y * k }))
	}
	// as it opens and while it is being read; once moved by hand, as it was left
	const touched = useRef(false)
	// (its panel takes room from it)
	useEffect(() => { if (!touched.current) fit() }, [room, layout, !!panel])
	useEffect(() => { if (chosen) setView(revealed) }, [selected, !!panel])

	const zoomBy = (factor: number, around?: MapPoint) => {
		touched.current = true
		const at = around ?? { x: free() / 2, y: (canvas.current?.clientHeight ?? 0) / 2 }
		setView(v => { const k = Math.min(3, Math.max(0.1, v.k * factor)); return { k, x: at.x - (at.x - v.x) * (k / v.k), y: at.y - (at.y - v.y) * (k / v.k) } })
	}
	useEffect(() => {
		const el = svg.current
		if (!el) return
		const wheel = (e: WheelEvent) => {
			e.preventDefault()
			const r = el.getBoundingClientRect()
			zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, { x: e.clientX - r.left, y: e.clientY - r.top })
		}
		el.addEventListener('wheel', wheel, { passive: false })
		return () => el.removeEventListener('wheel', wheel)
	}, [])
	const down = (e: React.PointerEvent) => {
		if (e.button !== 0 && e.button !== 1) return
		drag.current = { start: { x: e.clientX, y: e.clientY }, view, moved: false }
	}
	const move = (e: React.PointerEvent) => {
		const g = drag.current
		if (!g) return
		const dx = e.clientX - g.start.x
		const dy = e.clientY - g.start.y
		if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4) return
		// captured once it is dragged: a click stays a click on its box
		if (!g.moved) { try { svg.current?.setPointerCapture?.(e.pointerId) } catch { /* no capture */ } }
		g.moved = true
		touched.current = true
		setView(v => ({ ...v, x: g.view.x + dx, y: g.view.y + dy }))
	}
	const dragged = useRef(false)
	const up = () => { dragged.current = !!drag.current?.moved; drag.current = undefined }
	const choose = (id: string | undefined) => { if (!dragged.current) onSelect(id); dragged.current = false }

	useBarExports(DIAGRAM_FILES.map(kind => ({ of: 'diagram' as const, label: kind.toUpperCase(), disabled: !shown.length, run: (name?: string) => { if (svg.current) saveDiagram(svg.current, box, c.canvas, name ?? fileName, kind) } })))

	const colorOf = (n: MapNode) => c.columns[n.column % c.columns.length]
	const drawing = (
		<>
			{columns.map((name, i) => shown.some(n => n.column === i) && (
				<text key={name} x={i * (MAP_BOX.width + MAP_BOX.reach) + 2} y={-16} fontSize={12} fontWeight={600} fill={c.muted}>{`${name} · ${shown.filter(n => n.column === i).length}`}</text>
			))}
			{lines.map(e => {
				const from = layout.at.get(e.source)!
				const to = layout.at.get(e.target)!
				const on = near?.has(e.source) && near.has(e.target)
				const a = { x: from.x + MAP_BOX.width, y: from.y + MAP_BOX.height / 2 }
				const b = { x: to.x - 3, y: to.y + MAP_BOX.height / 2 }
				const bend = (b.x - a.x) / 2
				return (
					<path key={`${e.source}→${e.target}`} d={`M${a.x},${a.y} C${a.x + bend},${a.y} ${b.x - bend},${b.y} ${b.x},${b.y}`} fill="none"
						stroke={on ? c.accent : c.line} strokeWidth={on ? 2 : 1.25} opacity={near && !on ? 0.3 : 1} markerEnd={`url(#${marker}-${on ? 'on' : 'off'})`} />
				)
			})}
			{shown.map(n => {
				const p = layout.at.get(n.id)!
				const chosen = n.id === selected
				const color = colorOf(n)
				return (
					<g key={n.id} transform={`translate(${p.x},${p.y})`} data-node={n.id} className="lw-map-node" role="button" tabIndex={0} aria-pressed={chosen} opacity={near && !near.has(n.id) ? 0.35 : 1}
						aria-label={[columns[n.column], n.title, n.statusText].filter(Boolean).join(': ')}
						onClick={() => choose(chosen ? undefined : n.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(chosen ? undefined : n.id) } }}>
						<title>{[n.title, n.subtitle, n.statusText].filter(Boolean).join('\n')}</title>
						<rect width={MAP_BOX.width} height={MAP_BOX.height} rx={10} fill={c.box} stroke={chosen ? c.accent : c.border} strokeWidth={chosen ? 2.5 : 1} />
						<rect x={10} y={11} width={34} height={34} rx={8} fill={color} fillOpacity={theme === 'dark' ? 0.2 : 0.12} />
						<n.icon x={18} y={19} size={18} color={color} />
						<text x={54} y={n.subtitle ? 25 : 33} fontSize={14} fontWeight={600} fill={c.text}>{cut(n.title, 7.6)}</text>
						{n.subtitle && <text x={54} y={42} fontSize={11.5} fill={c.muted}>{cut(n.subtitle, 6.1)}</text>}
						{n.status && <circle cx={MAP_BOX.width - 14} cy={14} r={4.5} fill={c[n.status]} />}
					</g>
				)
			})}
		</>
	)
	const buttons = (
		<span className="lw-tool-group" role="group" aria-label={label}>
			<button type="button" className="lw-tool" aria-label={d.zoomOut} title={d.zoomOut} onClick={() => zoomBy(1 / 1.25)}><Icons.zoomOut size={18} /></button>
			<span className="lw-zoom" aria-live="polite">{Math.round(view.k * 100)}%</span>
			<button type="button" className="lw-tool" aria-label={d.zoomIn} title={d.zoomIn} onClick={() => zoomBy(1.25)}><Icons.zoomIn size={18} /></button>
			<button type="button" className="lw-tool" aria-label={d.fit} title={d.fit} onClick={() => { touched.current = true; fit(true) }}><Icons.fit size={18} /></button>
			<button type="button" className="lw-tool" aria-label={d.outline} title={d.outline} aria-pressed={outline} onClick={() => setOutline(o => !o)}><Icons.outline size={18} /></button>
			{tools}
		</span>
	)
	const filter = <BarFilter value={search} onChange={text => { touched.current = false; setSearch(text) }} label={searchLabel} />
	return (
		<div ref={holder} className={`lw-map lw-workbench lw-${theme}`}>
			{barred ? <>{filter}<InBar place="tools">{buttons}</InBar></> : <div className="lw-header">{filter}{buttons}</div>}
			<div ref={canvas} className={`lw-map-canvas lw-diagram-view${panel ? ' lw-with-panel' : ''}`} style={{ background: c.canvas, height: room }}
				onKeyDown={e => { if (e.key === 'Escape' && selected) onSelect(undefined) }}>
				<svg ref={svg} width="100%" height="100%" role="group" aria-label={label} fontFamily={SANS} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
					onClick={e => { if (e.target === svg.current) choose(undefined) }}>
					<defs>
						{(['off', 'on'] as const).map(kind => (
							<marker key={kind} id={`${marker}-${kind}`} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill={kind === 'on' ? c.accent : c.line} /></marker>
						))}
					</defs>
					<g data-view="" transform={`translate(${view.x},${view.y}) scale(${view.k})`}>{drawing}</g>
				</svg>
				{outline && shown.length > 0 && (
					<DiagramOutline bounds={box} view={view} viewport={{ width: free(), height: canvas.current?.clientHeight ?? 0 }} colors={c} label={d.outline}
						onCenter={p => { touched.current = true; setView(v => ({ k: v.k, x: free() / 2 - p.x * v.k, y: (canvas.current?.clientHeight ?? 0) / 2 - p.y * v.k })) }}>{drawing}</DiagramOutline>
				)}
				{panel && <DiagramPanel name={panelName} resizeLabel={adminMessagesOf(locale).gridResize}>{panel}</DiagramPanel>}
			</div>
		</div>
	)
}
