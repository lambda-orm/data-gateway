import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { format } from '../domain/i18n'
import { planMessagesOf } from '../domain/planI18n'
import { DetailRow, isQueryPlanValue, isWholeMetadata, PLAN_LINE, PLAN_ROW, planDocument, planLayout, PlanTableKind, planTables, QueryPlanValue } from '../domain/queryPlan'
import { isForbidden, toYaml } from '../domain/results'
import { Point } from '../infrastructure/elkLayout'
import { BarPlaceContext } from './BarPlace'
import { DIAGRAM_FILES, saveDiagram } from '../infrastructure/diagramFile'
import { saveText, useBarExports } from './Exports'
import { CodeEditor } from './CodeEditor'
import { ExpressionView } from './ExpressionView'
import { Icons } from './dialogs'

export interface QueryPlanViewProps {
	/** what Plan answered: the plan and the metadata (QueryPlanValue); a plan alone is taken as such */
	value: unknown
	theme?: 'light' | 'dark'
	locale?: string
	/** who calls: the name said when it has no metadata.read */
	who?: string
	/** the name of the file of download (without its extension) */
	fileName?: string
}

type SubTab = 'diagram' | 'yaml'
const TAB_KEY = 'lambdaorm-ui:plan-view'
const readTab = (): SubTab => { try { return localStorage.getItem(TAB_KEY) === 'yaml' ? 'yaml' : 'diagram' } catch { return 'diagram' } }
const writeTab = (tab: SubTab) => { try { localStorage.setItem(TAB_KEY, tab) } catch { /* only a convenience */ } }

/** The colours are in the drawing, as in the other diagrams: a header colour by kind of table */
const PALETTES = {
	light: { canvas: '#f6f7f9', box: '#ffffff', border: '#9aa4b2', text: '#1d1f23', muted: '#6b7280', line: '#7c8594', accent: '#2563eb', mark: '#b54708', section: '#f3f4f6', added: '#fdeeee', column: '#2f855a', lane: '#eceff3', laneAlt: '#f6f7f9', laneLine: '#d5dae1' },
	dark: { canvas: '#16181d', box: '#1e2128', border: '#4a515c', text: '#e6e8eb', muted: '#9aa1ab', line: '#7d8590', accent: '#6ea0ff', mark: '#f5b971', section: '#23262d', added: '#43272a', column: '#68d391', lane: '#1b1e24', laneAlt: '#16181d', laneLine: '#2d323a' }
}
const KIND_COLORS: Record<'light' | 'dark', Record<PlanTableKind, string>> = {
	light: { query: '#dbe7ff', mapping: '#fff4e0', dialect: '#eef6ee', source: '#d4ecf1', memory: '#f1f1f1' },
	dark: { query: '#24365c', mapping: '#43361f', dialect: '#24382a', source: '#1a3338', memory: '#2b2e33' }
}
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MARGIN = 24
/**
 * The view Plan of a query: what λORM does with it, as YAML and as a diagram (the query, its sentences with their
 * clauses, the filters λORM adds, the fields, the mappings and the sources, what runs in memory). A box chosen shows its
 * detail on the right. Without the whole metadata (no metadata.read, an older gateway) it shows what the plan says.
 */
export const QueryPlanView: React.FC<QueryPlanViewProps> = ({ value: given, theme = 'light', locale, who, fileName }) => {
	const m = planMessagesOf(locale)
	const value: QueryPlanValue = isQueryPlanValue(given) ? given : { plan: given as QueryPlanValue['plan'] }
	const [tab, setTab] = useState<SubTab>(readTab)
	const choose = (next: SubTab) => { setTab(next); writeTab(next) }
	const notice = value.metadataError
		? isForbidden(value.metadataError) ? format(m.onlyPlanForbidden, { name: who ?? '' }) : format(m.metadataFailed, { message: value.metadataError.message })
		: !isWholeMetadata(value.metadata) ? m.onlyPlanOlder : undefined
	useBarExports([{ of: 'plan', label: 'YAML', run: () => saveText(toYaml(planDocument(value)), fileName ?? 'plan', 'yaml') }])
	return (
		<div className={`lw-plan-view lw-${theme}`}>
			<div className="lw-plan-tabs" role="tablist">
				<button role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => choose('diagram')}>{m.diagram}</button>
				<button role="tab" aria-selected={tab === 'yaml'} className={tab === 'yaml' ? 'lw-active' : ''} onClick={() => choose('yaml')}>{m.yaml}</button>
			</div>
			{notice && <p className="lw-hint lw-warning-text" role="status">{notice}</p>}
			{tab === 'yaml'
				? <PlanYaml value={value} theme={theme} locale={locale} fileName={fileName} />
				: <PlanDiagramView value={value} theme={theme} locale={locale} fileName={fileName} />}
		</div>
	)
}

const PlanYaml: React.FC<{ value: QueryPlanValue, theme: 'light' | 'dark', locale?: string, fileName?: string }> = ({ value, theme, locale, fileName }) => {
	const m = planMessagesOf(locale)
	const text = useMemo(() => toYaml(planDocument(value)), [value])
	const [copied, setCopied] = useState(false)
	const copy = () => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => undefined) }
	const download = () => {
		const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }))
		const a = document.createElement('a')
		a.href = url
		a.download = `${fileName ?? 'plan'}.yaml`
		a.click()
		URL.revokeObjectURL(url)
	}
	// the bar has it whichever of its two views is shown
	const barred = useContext(BarPlaceContext) !== undefined
	return (
		<div className="lw-plan-yaml">
			<div className="lw-plan-toolbar">
				<button onClick={copy}>{copied ? m.copied : m.copy}</button>
				{!barred && <button onClick={download}>{m.download}</button>}
			</div>
			<CodeEditor ariaLabel="plan yaml" language="yaml" theme={theme} value={text} onChange={() => undefined} readOnly height="100%" formattable={false} />
		</div>
	)
}

/** what was chosen: a table, a row or a section of it */
type Chosen = { title: string, kind: string, detail: DetailRow[] }

const PlanDiagramView: React.FC<{ value: QueryPlanValue, theme: 'light' | 'dark', locale?: string, fileName?: string }> = ({ value, theme, locale, fileName }) => {
	const m = planMessagesOf(locale)
	const colors = PALETTES[theme]
	const kinds = KIND_COLORS[theme]
	const plan = useMemo(() => planTables(value), [value])
	const laid = useMemo(() => planLayout(plan), [plan])
	const [selected, setSelected] = useState<string | undefined>()
	const [view, setView] = useState({ x: 0, y: 0, k: 1 })
	const canvas = useRef<HTMLDivElement>(null)
	const drag = useRef<{ start: Point, view: typeof view, moved: boolean } | undefined>(undefined)
	const fitted = useRef(false)
	const top = -38

	const fit = () => {
		const box = canvas.current?.getBoundingClientRect()
		if (!box || box.width === 0 || laid.width === 0) return
		const w = laid.width + 2 * MARGIN; const h = laid.height - top + 2 * MARGIN
		const k = Math.min(1.25, Math.max(0.05, Math.min(box.width / w, box.height / h)))
		setView({ k, x: (box.width - laid.width * k) / 2, y: (box.height - (laid.height - top) * k) / 2 - top * k })
	}
	useEffect(() => { fitted.current = false }, [laid])
	useEffect(() => {
		if (fitted.current) return
		fitted.current = true
		fit()
	})
	const zoomBy = (factor: number, around?: Point) => {
		const box = canvas.current?.getBoundingClientRect()
		const c = around ?? { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 }
		setView(v => { const k = Math.min(3, Math.max(0.05, v.k * factor)); return { k, x: c.x - (c.x - v.x) * (k / v.k), y: c.y - (c.y - v.y) * (k / v.k) } })
	}
	useEffect(() => {
		const el = canvas.current
		if (!el) return
		const wheel = (e: WheelEvent) => {
			e.preventDefault()
			const r = el.getBoundingClientRect()
			zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, { x: e.clientX - r.left, y: e.clientY - r.top })
		}
		el.addEventListener('wheel', wheel, { passive: false })
		return () => el.removeEventListener('wheel', wheel)
	}, [])
	const local = (e: React.PointerEvent): Point => {
		const r = canvas.current!.getBoundingClientRect()
		return { x: e.clientX - r.left, y: e.clientY - r.top }
	}
	const down = (e: React.PointerEvent) => {
		if (e.button !== 0 && e.button !== 1) return
		try { canvas.current?.setPointerCapture?.(e.pointerId) } catch { /* no capture */ }
		drag.current = { start: local(e), view, moved: false }
	}
	const move = (e: React.PointerEvent) => {
		const g = drag.current
		if (!g) return
		const p = local(e)
		const dx = p.x - g.start.x; const dy = p.y - g.start.y
		if (Math.abs(dx) + Math.abs(dy) > 2) g.moved = true
		if (g.moved) setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy })
	}
	const up = () => {
		const g = drag.current
		drag.current = undefined
		if (g && !g.moved) setSelected(undefined)
	}
	const keys = (e: React.KeyboardEvent) => {
		if (e.key === 'Escape') setSelected(undefined)
		if (e.key === '+' || e.key === '=') zoomBy(1.25)
		if (e.key === '-') zoomBy(1 / 1.25)
	}

	// what each id is: a table, a row or a section, for the panel on the right
	const chosen: Chosen | undefined = useMemo(() => {
		if (!selected) return undefined
		for (const t of plan.tables) {
			if (t.id === selected) return { title: t.title, kind: t.kind === 'memory' ? 'in memory' : t.kind === 'query' ? 'entity' : t.kind === 'dialect' ? 'sentence' : t.kind, detail: t.detail }
			const row = t.rows.find(r => r.id === selected)
			if (row) return { title: row.name, kind: t.kind === 'mapping' ? 'column' : 'field', detail: row.detail }
			const section = t.sections.find(x => x.id === selected)
			if (section) return { title: section.name, kind: 'clause', detail: section.detail }
		}
		return undefined
	}, [selected, plan])
	// a row of a table and the one it is joined to are lit together
	const lit = (id: string) => id === selected || plan.links.some(l => l.kind === 'column' && ((l.from === id && l.to === selected) || (l.to === id && l.from === selected)))
	const choose = (id: string) => (e: React.MouseEvent) => { e.stopPropagation(); setSelected(id) }
	const onKey = (id: string) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(id) } }

	const curve = (x1: number, y1: number, x2: number, y2: number) => { const dx = Math.max(30, (x2 - x1) / 2); return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}` }
	const lines = plan.links.map((link, i) => {
		const from = laid.boxes.get(link.from) ?? undefined
		const to = laid.boxes.get(link.to)
		if (link.kind === 'column') {
			const a = laid.rowY.get(link.from); const b = laid.rowY.get(link.to)
			const owner = (id: string) => laid.boxes.get(id.slice(0, id.lastIndexOf(':')))
			const fa = owner(link.from); const fb = owner(link.to)
			if (a === undefined || b === undefined || !fa || !fb) return null
			const on = lit(link.from) || lit(link.to)
			return <path key={i} d={curve(fa.x + fa.width, a, fb.x, b)} fill="none" stroke={on ? colors.accent : colors.column} strokeOpacity={on ? 1 : 0.55} strokeWidth={on ? 1.6 : 1} />
		}
		if (!from || !to) return null
		if (link.kind === 'include') {
			// down the left side of the parent into the title of the include
			const x = from.x + 10; const y = to.y + to.head / 2
			return (
				<g key={i}>
					<path d={`M${x},${from.y + from.height} V${y} H${to.x}`} fill="none" stroke={colors.line} strokeWidth={1.2} markerEnd="url(#lw-plan-arrow)" />
					{link.label && <text x={x + 6} y={y - 5} fontSize={11} fontFamily={SANS} fill={colors.muted}>{link.label}</text>}
				</g>
			)
		}
		const y1 = from.y + from.head / 2; const y2 = to.y + to.head / 2
		return <path key={i} d={curve(from.x + from.width, y1, to.x, y2)} fill="none" stroke={colors.line} strokeDasharray={link.kind === 'memory' ? '4 3' : undefined} strokeWidth={1.2} markerEnd="url(#lw-plan-arrow)" />
	})

	const svg = useRef<SVGSVGElement>(null)
	useBarExports(DIAGRAM_FILES.map(kind => ({
		of: 'diagram',
		label: kind.toUpperCase(),
		run: () => { if (svg.current) saveDiagram(svg.current, { x: 0, y: top, width: laid.width, height: laid.height - top + 16 }, colors.canvas, fileName ?? 'plan', kind) }
	})))

	return (
		<div className="lw-plan-diagram">
			<div className="lw-plan-toolbar">
				<span className="lw-tool-group" role="group" aria-label={m.zoomIn}>
					<button className="lw-tool" aria-label={m.zoomOut} title={m.zoomOut} onClick={() => zoomBy(1 / 1.25)}><Icons.zoomOut size={18} /></button>
					<span className="lw-zoom" aria-live="polite">{Math.round(view.k * 100)}%</span>
					<button className="lw-tool" aria-label={m.zoomIn} title={m.zoomIn} onClick={() => zoomBy(1.25)}><Icons.zoomIn size={18} /></button>
				</span>
				<button onClick={fit}>{m.fit}</button>
				<span className="lw-hint">{m.hint}</span>
			</div>
			<div className="lw-plan-body">
				<div ref={canvas} className="lw-plan-canvas" style={{ background: colors.canvas }} tabIndex={0} onKeyDown={keys}
					onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
					<svg ref={svg} width="100%" height="100%" role="img" aria-label={m.diagram} style={{ display: 'block' }}>
						<defs>
							<marker id="lw-plan-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
								<path d="M0,0 L10,5 L0,10 z" fill={colors.line} />
							</marker>
						</defs>
						<g data-view="" transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
							{laid.lanes.map((lane, i) => (
								<g key={lane.kind} className="lw-plan-lane" aria-label={`lane ${lane.name}`}>
									<rect x={lane.x} y={top} width={lane.width} height={laid.height - top + 16} fill={i % 2 === 0 ? colors.lane : colors.laneAlt} />
									{i > 0 && <line x1={lane.x} y1={top} x2={lane.x} y2={laid.height + 16} stroke={colors.laneLine} strokeDasharray="4 4" />}
									<text className="lw-plan-column" x={lane.x + lane.width / 2} y={top + 21} textAnchor="middle" fontSize={13} fontWeight={600} fontFamily={SANS} fill={colors.muted}>{lane.name}</text>
								</g>
							))}
							{lines}
							{plan.tables.map(t => {
								const box = laid.boxes.get(t.id)
								if (!box) return null
								const label = t.kind === 'memory' ? 'in memory' : t.kind === 'query' ? 'entity' : t.kind === 'dialect' ? 'sentence' : t.kind
								const sectionsTop = box.y + box.head + t.rows.length * PLAN_ROW + (t.rows.length ? 6 : 0)
								return (
									<g key={t.id} className="lw-plan-table" aria-label={`${t.kind} ${t.title}`}>
										<rect x={box.x} y={box.y} width={box.width} height={box.height} rx={6} fill={colors.box} stroke={t.id === selected ? colors.accent : colors.border} strokeWidth={t.id === selected ? 2 : 1} />
										<g role="button" tabIndex={0} aria-label={`${t.kind} ${t.title}`} aria-pressed={t.id === selected} className="lw-plan-node"
											onPointerDown={e => e.stopPropagation()} onClick={choose(t.id)} onKeyDown={onKey(t.id)}>
											<path d={`M${box.x},${box.y + 6} a6,6 0 0 1 6,-6 h${box.width - 12} a6,6 0 0 1 6,6 v${box.head - 6} h-${box.width} z`} fill={kinds[t.kind]} />
											<text x={box.x + 8} y={box.y + 17} fontSize={11} fontFamily={SANS} fill={colors.muted}>{label}</text>
											<text x={box.x + 8 + label.length * 6.5 + 6} y={box.y + 17} fontSize={13} fontWeight={600} fontFamily={SANS} fill={colors.text}>{t.kind === 'memory' ? '' : t.title}</text>
											{t.subtitle && <text x={box.x + 8} y={box.y + 36} fontSize={11} fontFamily={MONO} fill={colors.muted}>{t.subtitle}</text>}
										</g>
										{t.rows.map((row, i) => {
											const y = box.y + box.head + i * PLAN_ROW + 3
											const on = lit(row.id)
											return (
												<g key={row.id} role="button" tabIndex={0} aria-label={`${t.kind === 'mapping' ? 'column' : 'field'} ${row.name}`} aria-pressed={row.id === selected} className="lw-plan-node"
													onPointerDown={e => e.stopPropagation()} onClick={choose(row.id)} onKeyDown={onKey(row.id)}>
													<rect x={box.x + 1} y={y} width={box.width - 2} height={PLAN_ROW} fill={on ? colors.section : 'transparent'} />
													<text x={box.x + 8} y={y + 14} fontSize={12} fontFamily={MONO} fill={on ? colors.accent : colors.text}>{row.name}</text>
													{row.text && <text x={box.x + 8 + (row.name.length + 2) * 7.2} y={y + 14} fontSize={11} fontFamily={MONO} fill={colors.muted}>{row.text}</text>}
													{row.marks && <text x={box.x + box.width - 6} y={y + 14} fontSize={10} fontFamily={SANS} fill={colors.mark} textAnchor="end">{row.marks.join(' · ')}</text>}
												</g>
											)
										})}
										{(t.lines ?? []).map((line, i) => (
											<text key={i} x={box.x + 8} y={box.y + box.head + 3 + i * PLAN_LINE + 11} fontSize={11} fontFamily={MONO} fill={colors.text} style={{ whiteSpace: 'pre' }}>{line}</text>
										))}
										{t.sections.length > 0 && t.rows.length > 0 && <line x1={box.x} x2={box.x + box.width} y1={sectionsTop} y2={sectionsTop} stroke={colors.border} />}
										{t.sections.map((section, i) => {
											const y = sectionsTop + 3 + i * PLAN_ROW
											const added = section.marks?.includes('added')
											return (
												<g key={section.id} role="button" tabIndex={0} aria-label={`clause ${section.name}`} aria-pressed={section.id === selected} className="lw-plan-node"
													onPointerDown={e => e.stopPropagation()} onClick={choose(section.id)} onKeyDown={onKey(section.id)}>
													<rect x={box.x + 1} y={y} width={box.width - 2} height={PLAN_ROW} fill={section.id === selected ? colors.section : added ? colors.added : 'transparent'} />
													<text x={box.x + 8} y={y + 14} fontSize={11} fontWeight={600} fontFamily={SANS} fill={colors.muted}>{section.name}</text>
													<text x={box.x + 8 + (section.name.length + 1) * 6.8} y={y + 14} fontSize={11} fontFamily={MONO} fill={colors.text}>{section.text}</text>
												</g>
											)
										})}
									</g>
								)
							})}
						</g>
					</svg>
				</div>
				<aside className="lw-plan-detail" aria-label={m.detail} aria-live="polite">
					{chosen
						? (
							<>
								<div className="lw-plan-detail-title"><span className="lw-muted">{chosen.kind}</span> <strong>{chosen.title}</strong></div>
								<dl className="lw-plan-form">
									{chosen.detail.map(row => (
										<React.Fragment key={row.label}>
											<dt>{row.label}</dt>
											<dd>
												{row.code === '3xpr'
													? <ExpressionView expression={row.value} variables={['context']} />
													: row.code ? <pre className="lw-plan-code">{row.value}</pre> : <span className="lw-plan-value">{row.value}</span>}
											</dd>
										</React.Fragment>
									))}
								</dl>
							</>
							)
						: <p className="lw-hint">{m.chooseNode}</p>}
				</aside>
			</div>
		</div>
	)
}
