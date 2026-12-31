import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Cable, Database, RefreshCw, X } from 'lucide-react'
import type { MapNode } from '@lambdaorm/ui'
import type { DashboardsTexts } from './dashboardsTexts'
import type { ManagementClient } from './management'
import { usePrefs, Who } from './shared'

/** A connection as the dashboards see it */
export interface DashboardConnection {
	id: string
	name: string
	url: string
	client?: ManagementClient
	who?: Who
	problem?: string
	settings: boolean
	onOpen: () => void
	onSettings: () => void
	/** the page of a user, when who is in can see them */
	onOpenUser?: (name: string) => void
}
export interface DashboardProps { connections: DashboardConnection[], theme: 'light' | 'dark' }

/** 1 stage, 3 stages: λORM names, in English in every language */
export const count = (n: number, name: string) => `${n} ${name}${n === 1 ? '' : 's'}`

export const read = async (client: ManagementClient, path: string, body?: unknown): Promise<any> => {
	const response = await client.fetch(`${client.base}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
	const answer = await response.json().catch(() => undefined)
	if (!response.ok) throw new Error(answer?.message ?? `HTTP ${response.status}`)
	return answer
}
export const list = (value: unknown): any[] => Array.isArray(value) ? value : []
export const message = (e: any): string => e?.message ?? String(e)
/** the route of a schema in a path: it may have several segments (killbill/v1) */
export const route = (schema: string) => schema ? `/${schema.split('/').map(encodeURIComponent).join('/')}` : ''
/** the same in the administration, one segment */
export const admin = (schema: string) => `/admin/workspaces/${schema ? encodeURIComponent(schema) : '~'}`

/** What each connection has, read when it comes in and again when its gateway says that something changed */
export const useInfos = <T extends { problem?: string }, >(connections: DashboardConnection[], readOf: (client: ManagementClient) => Promise<T>, failed: (problem: string) => T) => {
	const [infos, setInfos] = useState<Record<string, T | undefined>>({})
	const [reading, setReading] = useState(0)
	const alive = useRef(true)
	const last = useRef<Record<string, number>>({})
	const load = useCallback(async (id: string, client: ManagementClient) => {
		const turn = last.current[id] = (last.current[id] ?? 0) + 1
		setReading(n => n + 1)
		const info = await readOf(client).catch((e): T => failed(message(e)))
		if (!alive.current) return
		setReading(n => n - 1)
		// the answer of an earlier reading, after that of a later one
		if (last.current[id] === turn) setInfos(all => ({ ...all, [id]: info }))
	}, [])
	useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
	const now = useRef(connections)
	now.current = connections
	const signedIn = connections.filter(c => c.client && c.who).map(c => `${c.id}|${c.url}|${c.who!.name}`).join(',')
	useEffect(() => {
		const stops = now.current.map(c => {
			const client = c.client
			if (!client || !c.who) return undefined
			load(c.id, client).catch(() => undefined)
			// what comes together, once
			let timer: ReturnType<typeof setTimeout> | undefined
			const stop = client.changes(() => { clearTimeout(timer); timer = setTimeout(() => { load(c.id, client).catch(() => undefined) }, 1000) })
			return () => { clearTimeout(timer); stop() }
		})
		// one that is no longer in: nothing of it is told
		const inside = new Set(now.current.filter(c => c.client && c.who).map(c => c.id))
		setInfos(all => Object.fromEntries(Object.entries(all).filter(([id]) => inside.has(id))))
		return () => { for (const stop of stops) stop?.() }
	}, [signedIn, load])
	const refresh = () => { for (const c of now.current) if (c.client && c.who) load(c.id, c.client).catch(() => undefined) }
	return { infos, reading: reading > 0, refresh }
}

/** something read for the panel, when what is chosen changes */
export const useRead = <T, >(key: string, load: () => Promise<T>): { value?: T, error?: string, done: boolean } => {
	const [state, setState] = useState<{ key: string, value?: T, error?: string }>()
	useEffect(() => {
		let alive = true
		load().then(value => { if (alive) setState({ key, value }) }, e => { if (alive) setState({ key, error: message(e) }) })
		return () => { alive = false }
	}, [key])
	return state?.key === key ? { ...state, done: true } : { done: false }
}

export const Facts: React.FC<{ rows: [string, React.ReactNode][] }> = ({ rows }) => (
	<dl className="dg-facts">{rows.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([term, value]) => <React.Fragment key={term}><dt>{term}</dt><dd>{value}</dd></React.Fragment>)}</dl>
)
export const Chips: React.FC<{ names: string[] }> = ({ names }) => <span className="dg-chips">{names.map(n => <span key={n} className="dg-chip">{n}</span>)}</span>


/** the node of a connection, the same in every dashboard */
export const connectionNode = (c: DashboardConnection, x: DashboardsTexts, failed?: string): Pick<MapNode, 'title' | 'subtitle' | 'status' | 'statusText' | 'icon'> => {
	const problem = c.problem ?? failed
	return { icon: Cable, title: c.name, subtitle: c.url.replace(/^https?:\/\//, ''), status: problem ? 'error' : c.who ? 'ok' : 'off', statusText: problem ?? (c.who ? x.connected : x.notConnected) }
}
/** and that of a schema */
export const schemaNode = (s: { path: string, status: string, error?: string, problem?: string }, x: DashboardsTexts, counts: string): Pick<MapNode, 'title' | 'subtitle' | 'status' | 'statusText' | 'icon'> => {
	const ready = s.status === 'ready'
	return { icon: Database, title: s.path || '/', subtitle: ready ? counts : s.status, status: s.error || s.problem ? 'error' : ready ? 'ok' : 'warning', statusText: s.error ?? s.problem ?? (ready ? x.ready : s.status) }
}

/** The panel of the chosen node: what it is, its name and what is told of it */
export const Panel: React.FC<{ kind: string, of: string, title: string, icon: MapNode['icon'], onClose: () => void, children: React.ReactNode }> = ({ kind, of, title, icon: Icon, onClose, children }) => {
	const { t } = usePrefs()
	return (
		<aside className="dg-overview-panel" aria-label={title}>
			<header>
				<span className={`dg-overview-kind dg-overview-${kind}`}><Icon size={18} aria-hidden="true" /></span>
				<span><small>{of}</small><strong>{title}</strong></span>
				<button type="button" className="lw-icon" aria-label={t.close} title={t.close} onClick={onClose}><X size={18} aria-hidden="true" /></button>
			</header>
			{children}
		</aside>
	)
}
export const RefreshButton: React.FC<{ x: DashboardsTexts, reading: boolean, onClick: () => void }> = ({ x, reading, onClick }) =>
	<button type="button" className="lw-tool" aria-label={x.refresh} title={x.refresh} aria-busy={reading} disabled={reading} onClick={onClick}><RefreshCw size={18} aria-hidden="true" /></button>
