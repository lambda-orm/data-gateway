import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { QueryApiPort } from '../application/ports'
import type { CardRequest } from '../domain/panelLinks'

/** How the query of a card went; while it runs again, what it had is kept */
export interface Outcome { loading?: boolean, result?: unknown, error?: string, at?: Date }

/** a card to run: what it asks, and every how many seconds (0: by hand) */
export interface PanelRun { id: string, request: CardRequest, every: number }

/**
 * Runs the queries of the cards: each one when it opens, when what it asks changes (only that one), by hand, and every so
 * many seconds of its own. The answer of an earlier run never replaces a later one; a card still running isn't asked
 * again by its timer, and nothing is while the page isn't seen: on coming back, the ones whose time passed.
 */
export const usePanelRun = (api: QueryApiPort, schema: string, runs: PanelRun[], paused: boolean, seen: () => boolean) => {
	const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({})
	const turns = useRef<Record<string, number>>({})
	const asked = useRef<Record<string, string>>({})
	const last = useRef<Record<string, number>>({})
	const busy = useRef(new Set<string>())
	const alive = useRef(true)
	const now = useRef({ runs, paused, seen })
	now.current = { runs, paused, seen }
	useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

	const run = useCallback(async (id: string) => {
		const card = now.current.runs.find(r => r.id === id)
		if (!card || !('query' in card.request) || !card.request.query.trim()) return
		const { query, data } = card.request
		const turn = turns.current[id] = (turns.current[id] ?? 0) + 1
		last.current[id] = Date.now()
		busy.current.add(id)
		setOutcomes(o => ({ ...o, [id]: { ...o[id], loading: true } }))
		const outcome = await api.execute(schema, query, Object.keys(data).length ? data : undefined)
			.then((result): Outcome => ({ result, at: new Date() }), (e): Outcome => ({ error: e?.message ?? String(e), at: new Date() }))
		if (!alive.current || turns.current[id] !== turn) return
		busy.current.delete(id)
		setOutcomes(o => ({ ...o, [id]: outcome }))
	}, [api, schema])

	// the ones that ask something else than before
	const key = JSON.stringify(runs.map(r => [r.id, r.request]))
	const source = useRef({ api, schema })
	useEffect(() => {
		if (paused) return
		if (source.current.api !== api || source.current.schema !== schema) { source.current = { api, schema }; asked.current = {} }
		for (const r of now.current.runs) {
			const request = JSON.stringify(r.request)
			if (asked.current[r.id] === request) continue
			asked.current[r.id] = request
			if ('query' in r.request && r.request.query.trim()) run(r.id)
			else {
				// it has nothing to ask now: what was coming is of another question
				turns.current[r.id] = (turns.current[r.id] ?? 0) + 1
				busy.current.delete(r.id)
				setOutcomes(o => { const rest = { ...o }; delete rest[r.id]; return rest })
			}
		}
	}, [key, paused, run])

	const timers = useMemo(() => runs.filter(r => r.every > 0).map(r => `${r.id}\n${r.every}`).join('\t'), [runs])
	useEffect(() => {
		if (!timers) return
		const all = timers.split('\t').map(t => { const [id, every] = t.split('\n'); return { id, every: Number(every) * 1000 } })
		const due = (id: string) => { if (!now.current.paused && !document.hidden && now.current.seen() && !busy.current.has(id)) run(id) }
		const stops = all.map(t => setInterval(() => due(t.id), t.every))
		const back = () => { for (const t of all) if (Date.now() - (last.current[t.id] ?? 0) >= t.every) due(t.id) }
		document.addEventListener('visibilitychange', back)
		return () => { stops.forEach(clearInterval); document.removeEventListener('visibilitychange', back) }
	}, [timers, run])

	const runAll = useCallback(() => { for (const r of now.current.runs) run(r.id) }, [run])
	return { outcomes, run, runAll }
}
