/**
 * The trace of an execution (options.trace, gateway ≥ 9.15 on λORM in Rust; docs/TRACE.md): what λORM did for it as a
 * tree of spans (the expression, its compilation, the connections, each sentence sent to a source with its includes,
 * the transactions) with their times and rows. It comes whole ({ result, trace } of execute) or as events while it runs
 * (the lines {"@trace": …} of a read in streaming).
 */
export interface TraceSpan {
	id: number
	/** the span it ran inside; none, a root */
	parent?: number
	/** execute, compile, connection, sentence, includes, transaction, cursor, fetch… */
	name: string
	/** since the trace started */
	startMs: number
	/** none while it runs */
	durationMs?: number
	/** entity, source, dialect, sentence, parameters, rows… */
	attributes: Record<string, unknown>
	error?: string
}

/** What comes while it runs: a span that starts, one that ends */
export type TraceEvent =
	| ({ event: 'start' } & TraceSpan)
	| { event: 'end', id: number, durationMs: number, attributes?: Record<string, unknown>, error?: string }

const isObject = (value: unknown): value is Record<string, any> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The spans of a trace as the gateway gives them (an array of spans), or undefined if it isn't one */
export const traceOf = (value: unknown): TraceSpan[] | undefined =>
	Array.isArray(value) && value.every(s => isObject(s) && typeof s.id === 'number' && typeof s.name === 'string')
		? value.map(s => ({ ...s, attributes: isObject(s.attributes) ? s.attributes : {} })) as TraceSpan[]
		: undefined

/** The spans after an event (a new list: the old one is not changed) */
export const applyTraceEvent = (spans: TraceSpan[], event: TraceEvent): TraceSpan[] => {
	if (event.event === 'start') {
		const span: TraceSpan = { id: event.id, name: event.name, startMs: event.startMs, attributes: event.attributes ?? {} }
		if (event.parent !== undefined) span.parent = event.parent
		if (event.durationMs !== undefined) span.durationMs = event.durationMs
		if (event.error !== undefined) span.error = event.error
		return [...spans, span]
	}
	return spans.map(span => span.id !== event.id
		? span
		: { ...span, durationMs: event.durationMs, attributes: { ...span.attributes, ...(event.attributes ?? {}) }, ...(event.error !== undefined ? { error: event.error } : {}) })
}

/** A span with the spans that ran inside it, in the order they started */
export interface TraceNode {
	span: TraceSpan
	children: TraceNode[]
	depth: number
}

/** The spans as a tree: those without a parent (or whose parent isn't there) are its roots */
export const traceTree = (spans: TraceSpan[]): TraceNode[] => {
	const byId = new Map<number, TraceNode>()
	const ordered = [...spans].sort((a, b) => a.startMs - b.startMs || a.id - b.id)
	for (const span of ordered) byId.set(span.id, { span, children: [], depth: 0 })
	const roots: TraceNode[] = []
	for (const span of ordered) {
		const node = byId.get(span.id)!
		const parent = span.parent !== undefined ? byId.get(span.parent) : undefined
		if (parent) parent.children.push(node)
		else roots.push(node)
	}
	const setDepth = (nodes: TraceNode[], depth: number) => { for (const n of nodes) { n.depth = depth; setDepth(n.children, depth + 1) } }
	setDepth(roots, 0)
	return roots
}

/** The tree as rows, depth first; the children of a folded span left out */
export const traceRows = (roots: TraceNode[], folded: ReadonlySet<number> = new Set()): TraceNode[] => {
	const out: TraceNode[] = []
	const walk = (nodes: TraceNode[]) => {
		for (const node of nodes) {
			out.push(node)
			if (!folded.has(node.span.id)) walk(node.children)
		}
	}
	walk(roots)
	return out
}

/** What a trace adds up to: how long it took (to the end of its last span), its sentences, the rows they read or wrote */
export interface TraceSummary {
	totalMs: number
	sentences: number
	connections: number
	errors: number
	running: number
}

export const traceSummary = (spans: TraceSpan[], nowMs?: number): TraceSummary => {
	let totalMs = 0
	let sentences = 0
	let connections = 0
	let errors = 0
	let running = 0
	for (const span of spans) {
		const end = span.startMs + (span.durationMs ?? Math.max(0, (nowMs ?? span.startMs) - span.startMs))
		if (end > totalMs) totalMs = end
		if (span.name === 'sentence' || span.name === 'fetch') sentences++
		if (span.name === 'connection') connections++
		if (span.error !== undefined) errors++
		if (span.durationMs === undefined) running++
	}
	return { totalMs, sentences, connections, errors, running }
}

/** A short text of what a span did: its entity, its source, its includes, its rows */
export const spanDetail = (span: TraceSpan): string => {
	const a = span.attributes
	const parts: string[] = []
	if (typeof a.entity === 'string' && a.entity) parts.push(typeof a.action === 'string' ? `${a.entity}.${a.action}` : a.entity)
	if (typeof a.source === 'string' && span.name !== 'sentence') parts.push(a.source)
	else if (typeof a.source === 'string' && typeof a.dialect === 'string') parts.push(`${a.source} (${a.dialect})`)
	if (Array.isArray(a.includes)) parts.push(a.includes.join(', '))
	if (typeof a.parents === 'number') parts.push(`${a.parents} parents`)
	if (typeof a.mode === 'string') parts.push(a.mode)
	if (a.cacheHit === true) parts.push('cache')
	if (typeof a.result === 'string') parts.push(a.result)
	if (a.parallel === true) parts.push('parallel')
	if (typeof a.rows === 'number') parts.push(`${a.rows} rows`)
	return parts.join(' · ')
}

/** Milliseconds as they read best: 0.42 ms, 12.3 ms, 1.25 s */
export const formatMs = (ms: number): string =>
	ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : ms >= 100 ? `${ms.toFixed(0)} ms` : ms >= 10 ? `${ms.toFixed(1)} ms` : `${ms.toFixed(2)} ms`
