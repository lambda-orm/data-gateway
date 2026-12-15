import React, { useEffect, useMemo, useRef, useState } from 'react'
import { format } from '../domain/i18n'
import { planMessagesOf } from '../domain/planI18n'
import { DiagramNodeKind, isQueryPlanValue, isWholeMetadata, planDiagram, PlanDiagramNode, planDocument, QueryPlanValue } from '../domain/queryPlan'
import { isForbidden, toYaml } from '../domain/results'
import { elkLayout, LayoutPort, LayoutResult, Point } from '../infrastructure/elkLayout'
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
	/** how the boxes are laid out (ELK by default; tests give their own) */
	layout?: LayoutPort
}

type SubTab = 'diagram' | 'yaml'
const TAB_KEY = 'lambdaorm-ui:plan-view'
const readTab = (): SubTab => { try { return localStorage.getItem(TAB_KEY) === 'yaml' ? 'yaml' : 'diagram' } catch { return 'diagram' } }
const writeTab = (tab: SubTab) => { try { localStorage.setItem(TAB_KEY, tab) } catch { /* only a convenience */ } }

/** The colours are in the drawing, as in the other diagrams: a header colour by kind of box */
const PALETTES = {
	light: { canvas: '#f6f7f9', box: '#ffffff', border: '#9aa4b2', text: '#1d1f23', muted: '#6b7280', line: '#7c8594', accent: '#2563eb', mark: '#b54708' },
	dark: { canvas: '#16181d', box: '#1e2128', border: '#4a515c', text: '#e6e8eb', muted: '#9aa1ab', line: '#7d8590', accent: '#6ea0ff', mark: '#f5b971' }
}
const KIND_COLORS: Record<'light' | 'dark', Record<DiagramNodeKind, string>> = {
	light: { query: '#dbe7ff', sentence: '#e8eefc', clause: '#eef6ee', filter: '#fdeeee', field: '#f3f0fb', mapping: '#fff4e0', source: '#e6f4f7', memory: '#f1f1f1' },
	dark: { query: '#24365c', sentence: '#263049', clause: '#24382a', filter: '#43272a', field: '#302a45', mapping: '#43361f', source: '#1f3a40', memory: '#2b2e33' }
}
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MARGIN = 24

/** the size of a box: its longest line in characters of about 7px */
const sizeOf = (n: PlanDiagramNode) => {
	const longest = Math.max(n.title.length + n.kind.length + 3, (n.subtitle ?? '').length, (n.marks ?? []).join(' · ').length)
	return { width: Math.min(340, Math.max(130, longest * 7 + 24)), height: 26 + (n.subtitle ? 18 : 0) + (n.marks ? 18 : 0) }
}

/**
 * The view Plan of a query: what λORM does with it, as YAML and as a diagram (the query, its sentences with their
 * clauses, the filters λORM adds, the fields, the mappings and the sources, what runs in memory). A box chosen shows its
 * detail on the right. Without the whole metadata (no metadata.read, an older gateway) it shows what the plan says.
 */
export const QueryPlanView: React.FC<QueryPlanViewProps> = ({ value: given, theme = 'light', locale, who, fileName, layout = elkLayout }) => {
	const m = planMessagesOf(locale)
	const value: QueryPlanValue = isQueryPlanValue(given) ? given : { plan: given as QueryPlanValue['plan'] }
	const [tab, setTab] = useState<SubTab>(readTab)
	const choose = (next: SubTab) => { setTab(next); writeTab(next) }
	const notice = value.metadataError
		? isForbidden(value.metadataError) ? format(m.onlyPlanForbidden, { name: who ?? '' }) : format(m.metadataFailed, { message: value.metadataError.message })
		: !isWholeMetadata(value.metadata) ? m.onlyPlanOlder : undefined
	return (
		<div className={`lw-plan-view lw-${theme}`}>
			<div className="lw-plan-tabs" role="tablist">
				<button role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => choose('diagram')}>{m.diagram}</button>
				<button role="tab" aria-selected={tab === 'yaml'} className={tab === 'yaml' ? 'lw-active' : ''} onClick={() => choose('yaml')}>{m.yaml}</button>
			</div>
			{notice && <p className="lw-hint lw-warning-text" role="status">{notice}</p>}
			{tab === 'yaml'
				? <PlanYaml value={value} theme={theme} locale={locale} fileName={fileName} />
				: <PlanDiagramView value={value} theme={theme} locale={locale} layout={layout} />}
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
	return (
		<div className="lw-plan-yaml">
			<div className="lw-plan-toolbar">
				<button onClick={copy}>{copied ? m.copied : m.copy}</button>
				<button onClick={download}>{m.download}</button>
			</div>
			<CodeEditor ariaLabel="plan yaml" language="yaml" theme={theme} value={text} onChange={() => undefined} readOnly height="100%" formattable={false} />
		</div>
	)
}

const PlanDiagramView: React.FC<{ value: QueryPlanValue, theme: 'light' | 'dark', locale?: string, layout: LayoutPort }> = ({ value, theme, locale, layout }) => {
	const m = planMessagesOf(locale)
	const colors = PALETTES[theme]
	const kinds = KIND_COLORS[theme]
	const [fields, setFields] = useState(true)
	const diagram = useMemo(() => planDiagram(value, { fields }), [value, fields])
	const sizes = useMemo(() => new Map(diagram.nodes.map(n => [n.id, sizeOf(n)])), [diagram])
	const [laid, setLaid] = useState<LayoutResult | undefined>()
	const [error, setError] = useState<string | undefined>()
	const [selected, setSelected] = useState<string | undefined>()
	const [view, setView] = useState({ x: 0, y: 0, k: 1 })
	const canvas = useRef<HTMLDivElement>(null)
	const drag = useRef<{ start: Point, view: typeof view, moved: boolean } | undefined>(undefined)
	const fitted = useRef(false)

	useEffect(() => {
		let live = true
		setLaid(undefined)
		setError(undefined)
		fitted.current = false
		layout({ nodes: diagram.nodes.map(n => ({ id: n.id, ...sizes.get(n.id)! })), edges: diagram.edges })
			.then(result => { if (live) setLaid(result) })
			.catch(e => { if (live) setError(String(e?.message ?? e)) })
		return () => { live = false }
	}, [diagram, sizes, layout])

	const fit = () => {
		const box = canvas.current?.getBoundingClientRect()
		if (!box || !laid || box.width === 0 || laid.width === 0) return
		const k = Math.min(1.25, Math.max(0.05, Math.min((box.width - 2 * MARGIN) / laid.width, (box.height - 2 * MARGIN) / Math.max(1, laid.height))))
		setView({ k, x: (box.width - laid.width * k) / 2, y: (box.height - laid.height * k) / 2 })
	}
	useEffect(() => {
		if (fitted.current || !laid) return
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
	}, [laid])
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
		// a click on the background (not a drag): nothing chosen
		if (g && !g.moved) setSelected(undefined)
	}
	const keys = (e: React.KeyboardEvent) => {
		if (e.key === 'Escape') setSelected(undefined)
		if (e.key === '+' || e.key === '=') zoomBy(1.25)
		if (e.key === '-') zoomBy(1 / 1.25)
	}

	const chosen = diagram.nodes.find(n => n.id === selected)
	const on = (id: string) => id === selected

	return (
		<div className="lw-plan-diagram">
			<div className="lw-plan-toolbar">
				<span className="lw-tool-group" role="group" aria-label={m.zoomIn}>
					<button className="lw-tool" aria-label={m.zoomOut} title={m.zoomOut} onClick={() => zoomBy(1 / 1.25)}><Icons.zoomOut size={18} /></button>
					<span className="lw-zoom" aria-live="polite">{Math.round(view.k * 100)}%</span>
					<button className="lw-tool" aria-label={m.zoomIn} title={m.zoomIn} onClick={() => zoomBy(1.25)}><Icons.zoomIn size={18} /></button>
				</span>
				<button onClick={fit}>{m.fit}</button>
				{diagram.complete && <label className="lw-check"><input type="checkbox" checked={fields} onChange={e => setFields(e.target.checked)} /> {m.fields}</label>}
				<span className="lw-hint">{m.hint}</span>
			</div>
			<div className="lw-plan-body">
				<div ref={canvas} className="lw-plan-canvas" style={{ background: colors.canvas }} tabIndex={0} onKeyDown={keys}
					onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
					{error && <p className="lw-hint lw-error-text">{error}</p>}
					{!laid && !error && <p className="lw-hint">{m.drawing}</p>}
					{laid && (
						<svg width="100%" height="100%" role="img" aria-label={m.diagram} style={{ display: 'block' }}>
							<defs>
								<marker id="lw-plan-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
									<path d="M0,0 L10,5 L0,10 z" fill={colors.line} />
								</marker>
							</defs>
							<g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
								{diagram.edges.map(edge => {
									const points = laid.edges.get(edge.id) ?? []
									if (points.length < 2) return null
									const middle = points[Math.floor(points.length / 2)]
									return (
										<g key={edge.id}>
											<polyline points={points.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={on(edge.source) || on(edge.target) ? colors.accent : colors.line} strokeWidth={1.2} markerEnd="url(#lw-plan-arrow)" />
											{edge.label && <text x={middle.x + 4} y={middle.y - 4} fontSize={11} fontFamily={SANS} fill={colors.muted}>{edge.label}</text>}
										</g>
									)
								})}
								{diagram.nodes.map(n => {
									const at = laid.nodes.get(n.id)
									const size = sizes.get(n.id)!
									if (!at) return null
									return (
										<g key={n.id} className="lw-plan-node" transform={`translate(${at.x},${at.y})`} role="button" tabIndex={0} aria-label={`${n.kind} ${n.title}`} aria-pressed={on(n.id)}
											onPointerDown={e => e.stopPropagation()} onClick={() => setSelected(n.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') setSelected(n.id) }}>
											<rect width={size.width} height={size.height} rx={6} fill={colors.box} stroke={on(n.id) ? colors.accent : colors.border} strokeWidth={on(n.id) ? 2 : 1} />
											<path d={`M0,6 a6,6 0 0 1 6,-6 h${size.width - 12} a6,6 0 0 1 6,6 v20 h-${size.width} z`} fill={kinds[n.kind]} />
											<text x={8} y={17} fontSize={11} fontFamily={SANS} fill={colors.muted}>{n.kind === 'memory' ? 'in memory' : n.kind}</text>
											<text x={8 + (n.kind === 'memory' ? 'in memory' : n.kind).length * 6.5 + 6} y={17} fontSize={13} fontWeight={600} fontFamily={SANS} fill={colors.text}>{n.kind === 'memory' ? '' : n.title}</text>
											{n.subtitle && <text x={8} y={40} fontSize={11} fontFamily={MONO} fill={colors.text}>{n.subtitle}</text>}
											{n.marks && <text x={8} y={n.subtitle ? 58 : 40} fontSize={11} fontFamily={SANS} fill={colors.mark}>{n.marks.join(' · ')}</text>}
										</g>
									)
								})}
							</g>
						</svg>
					)}
				</div>
				<aside className="lw-plan-detail" aria-label={m.detail} aria-live="polite">
					{chosen
						? (
							<>
								<div className="lw-plan-detail-title"><span className="lw-muted">{chosen.kind === 'memory' ? 'in memory' : chosen.kind}</span> <strong>{chosen.title}</strong></div>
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
