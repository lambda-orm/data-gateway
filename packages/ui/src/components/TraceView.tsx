import React, { useEffect, useMemo, useState } from 'react'
import { formatMs, spanDetail, TraceNode, traceRows, TraceSpan, traceSummary, traceTree } from '../domain/trace'
import { traceMessagesOf } from '../domain/traceI18n'

export interface TraceViewProps {
	/** the spans of the trace, live while it runs */
	spans?: TraceSpan[]
	/** the execution is still running: the spans without an end grow */
	running?: boolean
	/** when it started (Date.now()): how long the spans without an end have run */
	startedAt?: number
	/** the gateway gave no trace */
	missing?: boolean
	locale?: string
}

/** the attributes a row already says, left out of its detail */
const SHOWN_APART = new Set(['sentence', 'parameters', 'expression'])

/**
 * The trace of an execution (docs/TRACE.md): the spans of what λORM did as a tree, each with its detail (entity,
 * source, rows), its time as a bar on the time of the whole and its duration; a span chosen shows its sentence, its
 * parameters and its attributes. Live: the spans that have not ended are marked and their bar grows.
 */
export const TraceView: React.FC<TraceViewProps> = ({ spans = [], running, startedAt, missing, locale }) => {
	const t = traceMessagesOf(locale)
	const [folded, setFolded] = useState<Set<number>>(new Set())
	const [chosen, setChosen] = useState<number>()
	const [copied, setCopied] = useState(false)
	// while it runs, the spans that have not ended grow with the time
	const [now, setNow] = useState(() => Date.now())
	useEffect(() => {
		if (!running) return
		const timer = setInterval(() => setNow(Date.now()), 200)
		return () => clearInterval(timer)
	}, [running])
	const roots = useMemo(() => traceTree(spans), [spans])
	const rows = useMemo(() => traceRows(roots, folded), [roots, folded])
	const liveMs = running && startedAt !== undefined ? Math.max(0, now - startedAt) : undefined
	const summary = useMemo(() => traceSummary(spans, liveMs), [spans, liveMs])
	const total = Math.max(summary.totalMs, 0.001)
	const selected = spans.find(s => s.id === chosen)

	if (spans.length === 0) {
		return <p className="lw-hint">{running ? t.tracing : missing ? t.none : t.empty}</p>
	}
	const toggle = (node: TraceNode) => setFolded(f => {
		const next = new Set(f)
		if (next.has(node.span.id)) next.delete(node.span.id)
		else next.add(node.span.id)
		return next
	})
	const withChildren = spans.filter(s => spans.some(c => c.parent === s.id)).map(s => s.id)
	const copy = () => navigator.clipboard?.writeText(JSON.stringify(spans, null, 2)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => undefined)

	return (
		<div className="lw-trace">
			<div className="lw-trace-summary" role="status">
				<span><b>{t.total}</b> {formatMs(summary.totalMs)}</span>
				<span><b>{t.sentences}</b> {summary.sentences}</span>
				<span><b>{t.connections}</b> {summary.connections}</span>
				{summary.errors > 0 && <span className="lw-error"><b>{t.errors}</b> {summary.errors}</span>}
				{running && <span className="lw-trace-live">{t.tracing}</span>}
				<span className="lw-spacer" />
				<button type="button" onClick={() => setFolded(new Set())} disabled={folded.size === 0}>{t.expandAll}</button>
				<button type="button" onClick={() => setFolded(new Set(withChildren))} disabled={withChildren.length === 0}>{t.collapseAll}</button>
				<button type="button" onClick={copy}>{copied ? t.copied : t.copy}</button>
			</div>
			<div className="lw-trace-body">
				<div className="lw-trace-rows" role="tree" aria-label="trace">
					{rows.map(node => {
						const { span } = node
						const open = span.durationMs === undefined
						const duration = span.durationMs ?? Math.max(0, (liveMs ?? span.startMs) - span.startMs)
						const left = (span.startMs / total) * 100
						const width = Math.max((duration / total) * 100, 0.4)
						const hasChildren = node.children.length > 0
						return (
							<div key={span.id} role="treeitem" aria-level={node.depth + 1} aria-selected={chosen === span.id}
								aria-expanded={hasChildren ? !folded.has(span.id) : undefined}
								className={`lw-trace-row${chosen === span.id ? ' lw-selected' : ''}${span.error !== undefined ? ' lw-trace-failed' : ''}`}
								onClick={() => setChosen(span.id)}>
								<span className="lw-trace-name" style={{ paddingLeft: node.depth * 14 }}>
									{hasChildren
										? <button type="button" className="lw-trace-toggle" tabIndex={-1} aria-hidden
											onClick={e => { e.stopPropagation(); toggle(node) }}>{folded.has(span.id) ? '▸' : '▾'}</button>
										: <span className="lw-trace-toggle" />}
									{span.name}
								</span>
								<span className="lw-trace-detail" title={spanDetail(span)}>{spanDetail(span)}</span>
								<span className="lw-trace-bar-track">
									<span className={`lw-trace-bar lw-trace-${span.name}${open ? ' lw-trace-open' : ''}`} style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }} />
								</span>
								<span className="lw-trace-ms">{open ? `${formatMs(duration)}…` : formatMs(duration)}</span>
							</div>
						)
					})}
				</div>
				{selected && (
					<div className="lw-trace-span" aria-label={selected.name}>
						<h4>{selected.name} <small>{t.start} {formatMs(selected.startMs)} · {t.duration} {selected.durationMs !== undefined ? formatMs(selected.durationMs) : '…'}</small></h4>
						{selected.error !== undefined && <pre className="lw-error-text">{selected.error}</pre>}
						{typeof selected.attributes.expression === 'string' && <pre className="lw-trace-code">{selected.attributes.expression}</pre>}
						{typeof selected.attributes.sentence === 'string' && <pre className="lw-trace-code">{selected.attributes.sentence}</pre>}
						{selected.attributes.parameters !== undefined && <pre className="lw-trace-code">{JSON.stringify(selected.attributes.parameters, null, 2)}</pre>}
						<dl>
							{Object.entries(selected.attributes).filter(([key]) => !SHOWN_APART.has(key)).map(([key, value]) => (
								<React.Fragment key={key}><dt>{key}</dt><dd>{typeof value === 'string' ? value : JSON.stringify(value)}</dd></React.Fragment>
							))}
						</dl>
					</div>
				)}
			</div>
		</div>
	)
}
