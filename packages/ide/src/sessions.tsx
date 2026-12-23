import React, { useCallback, useEffect, useState } from 'react'
import { ConfirmDialog } from '@lambdaorm/ui'
import { LogOut, RefreshCw, X } from 'lucide-react'
import { Toggle } from './ai'
import { ManagementClient } from './management'
import { PageFilter, PageTools } from './pageBar'
import { usePrefs, Who } from './shared'

/** A session as the gateway lists it (docs/DATA_GATEWAY_SESSIONS_PLAN.md §3): never its token */
interface ListedSession {
	id: string
	credential: string
	current: boolean
	connected: boolean
	createdAt: string
	lastSeenAt: string
	expiresAt: string
	ip?: string
	client?: { app?: string, version?: string, kind?: string, userAgent?: string, connection?: boolean, transport?: string, key?: string }
	roles?: string[]
	via?: string
	activity?: { schema?: string, tab?: string }
}

/** How a connection came in, by its transport */
const TRANSPORTS: Record<string, string> = { http: 'REST', webSocket: 'WebSocket', mcpHttp: 'MCP (HTTP)', mcpWebSocket: 'MCP (WebSocket)', rpc: 'RPC' }

/** The browser or app of a session, short: "data-gateway-ide 1.0.0 · web · Firefox"; a connection: "claude-code 2.1 · MCP (HTTP) · key claude" */
const clientOf = (s: ListedSession): string => {
	if (s.client?.connection) {
		const agent = s.client.app ? `${s.client.app}${s.client.version ? ` ${s.client.version}` : ''}` : (s.client.userAgent ?? '').split(' ')[0]
		return [agent, TRANSPORTS[s.client.transport ?? ''] ?? s.client.transport, s.client.key && `key ${s.client.key}`].filter(Boolean).join(' · ') || '—'
	}
	const ua = s.client?.userAgent ?? ''
	const browser = /Electron\//.test(ua) ? 'Electron' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ua ? ua.split(' ')[0] : ''
	return [s.client?.app && `${s.client.app}${s.client.version ? ` ${s.client.version}` : ''}`, s.client?.kind, browser].filter(Boolean).join(' · ') || '—'
}

/** key, then en, es, pt, fr, it, de, nl, ca, gl, eu */
const ROWS = {
	byUser: ['By user', 'Por usuario', 'Por usuário', 'Par utilisateur', 'Per utente', 'Nach Benutzer', 'Per gebruiker', 'Per usuari', 'Por usuario', 'Erabiltzailearen arabera'],
	clients: ['Client connections', 'Conexiones de clientes', 'Conexões de clientes', 'Connexions de clients', 'Connessioni dei client', 'Client-Verbindungen', 'Clientverbindingen', 'Connexions de clients', 'Conexións de clientes', 'Bezeroen konexioak'],
	client: ['Client', 'Cliente', 'Cliente', 'Client', 'Client', 'Client', 'Client', 'Client', 'Cliente', 'Bezeroa'],
	activity: ['Activity', 'Actividad', 'Atividade', 'Activité', 'Attività', 'Aktivität', 'Activiteit', 'Activitat', 'Actividade', 'Jarduera'],
	connected: ['Connected', 'Conectadas', 'Conectadas', 'Connectées', 'Connesse', 'Verbunden', 'Verbonden', 'Connectades', 'Conectadas', 'Konektatuta'],
	all: ['All', 'Todas', 'Todas', 'Toutes', 'Tutte', 'Alle', 'Alle', 'Totes', 'Todas', 'Guztiak'],
	filter: ['Filter by user, client, IP or activity', 'Filtrar por usuario, cliente, IP o actividad', 'Filtrar por usuário, cliente, IP ou atividade', 'Filtrer par utilisateur, client, IP ou activité', 'Filtra per utente, client, IP o attività', 'Nach Benutzer, Client, IP oder Aktivität filtern', 'Filteren op gebruiker, client, IP of activiteit', 'Filtra per usuari, client, IP o activitat', 'Filtrar por usuario, cliente, IP ou actividade', 'Iragazi erabiltzaile, bezero, IP edo jardueraren arabera'],
	connectedOf: ['{n} connected of {total}', '{n} conectadas de {total}', '{n} conectadas de {total}', '{n} connectées sur {total}', '{n} connesse su {total}', '{n} von {total} verbunden', '{n} van {total} verbonden', '{n} connectades de {total}', '{n} conectadas de {total}', '{total}tik {n} konektatuta'],
	none: ['None', 'Ninguna', 'Nenhuma', 'Aucune', 'Nessuna', 'Keine', 'Geen', 'Cap', 'Ningunha', 'Bat ere ez'],
	confirmOthers: ['Close your other sessions? Whoever uses them will have to log in again.', '¿Cerrar tus otras sesiones? Quien las use tendrá que volver a ingresar.', 'Fechar suas outras sessões? Quem as usa terá de entrar de novo.', 'Fermer vos autres sessions ? Ceux qui les utilisent devront se reconnecter.', 'Chiudere le tue altre sessioni? Chi le usa dovrà accedere di nuovo.', 'Ihre anderen Sitzungen schließen? Wer sie nutzt, muss sich erneut anmelden.', 'Uw andere sessies sluiten? Wie ze gebruikt, moet opnieuw inloggen.', 'Tancar les teves altres sessions? Qui les faci servir haurà de tornar a entrar.', 'Pechar as túas outras sesións? Quen as use terá que entrar de novo.', 'Zure beste saioak itxi? Erabiltzen dituenak berriro sartu beharko du.']
}
const LANGUAGES = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']
const textsOf = (locale: string) => {
	const i = Math.max(0, LANGUAGES.indexOf(locale.slice(0, 2)))
	return Object.fromEntries(Object.entries(ROWS).map(([key, texts]) => [key, texts[i]])) as Record<keyof typeof ROWS, string>
}

/** 5 min ago, in 11 h: from now, in the language */
const fromNow = (iso: string, locale: string): string => {
	const seconds = (new Date(iso).getTime() - Date.now()) / 1000
	const [size, unit] = Math.abs(seconds) < 60 ? [1, 'second'] as const : Math.abs(seconds) < 3600 ? [60, 'minute'] as const : Math.abs(seconds) < 86400 ? [3600, 'hour'] as const : [86400, 'day'] as const
	return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' }).format(Math.round(seconds / size), unit)
}

const activityOf = (s: ListedSession) => [s.activity?.schema, s.activity?.tab].filter(Boolean).join(' · ')
const isClient = (s: ListedSession) => !!s.client?.connection
/** without a socket (REST, MCP over HTTP) a client is never connected for the gateway: it is while it has just called */
const RECENT_MS = 5 * 60000
const isLive = (s: ListedSession) => s.current || s.connected || (isClient(s) && Date.now() - new Date(s.lastSeenAt).getTime() < RECENT_MS)
/** a session that can be closed: not the one asking, nor the connection of a client (it has none to close) */
const closable = (s: ListedSession) => !s.current && !isClient(s)
/** this one, the connected ones, and the last used first */
const inOrder = (a: ListedSession, b: ListedSession) => Number(b.current) - Number(a.current) || Number(isLive(b)) - Number(isLive(a)) || b.lastSeenAt.localeCompare(a.lastSeenAt)

/**
 * The sessions of a gateway: one's own (close one, close the others) and, with session.admin, every one by user, with its
 * roles once (revoke one, revoke all of a user). The sessions of the IDE apart from the connections of the clients;
 * the connected ones, or all. Read again every 10 s while shown.
 */
export const SessionsPanel: React.FC<{ client: ManagementClient, who: Who }> = ({ client, who }) => {
	const { t, locale, culture } = usePrefs()
	const x = textsOf(locale)
	const admin = who.permissions.includes('session.admin')
	const [mine, setMine] = useState<ListedSession[]>([])
	const [all, setAll] = useState<ListedSession[]>([])
	const [error, setError] = useState<string>()
	const [tab, setTab] = useState<'mine' | 'users'>('mine')
	const [shown, setShown] = useState<'connected' | 'all'>('connected')
	const [filter, setFilter] = useState('')
	/** what is asked before it is done */
	const [asking, setAsking] = useState<{ title: string, message: string, confirm: string, path: string }>()
	const when = (iso: string) => new Date(iso).toLocaleString(culture, { dateStyle: 'short', timeStyle: 'short' })
	const get = useCallback(async (path: string) => {
		const response = await client.fetch(`${client.base}${path}`)
		if (!response.ok) throw new Error((await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`)
		return response.json()
	}, [client])
	const load = useCallback(async () => {
		try {
			setMine(await get('/sessions'))
			if (admin) setAll(await get('/sessions?all=true'))
			setError(undefined)
		} catch (e: any) { setError(e?.message ?? String(e)) }
	}, [get, admin])
	useEffect(() => {
		load()
		const timer = setInterval(load, 10000)
		return () => clearInterval(timer)
	}, [load])
	const remove = async (path: string) => {
		const response = await client.fetch(`${client.base}${path}`, { method: 'DELETE' })
		const problem = response.ok ? undefined : (await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`
		await load()
		if (problem) setError(problem)
	}
	const listed = tab === 'mine' ? mine : all
	const looked = filter.trim().toLowerCase()
	const found = listed.filter(s => !looked || [s.credential, clientOf(s), s.ip, activityOf(s), ...(s.roles ?? [])].some(v => v?.toLowerCase().includes(looked)))
	const visible = found.filter(s => shown === 'all' || isLive(s)).sort(inOrder)
	const rolesText = (s?: ListedSession) => s?.roles?.join(', ') ?? ''

	const table = (label: string, sessions: ListedSession[], roles: string, action: string) => sessions.length > 0 && (
		<div className="dg-table-scroll">
			<table className="dg-table dg-session-table" aria-label={label}>
				<colgroup><col className="dg-col-client" /><col /><col className="dg-col-ip" /><col className="dg-col-time" /><col className="dg-col-time" /><col className="dg-col-action" /></colgroup>
				<thead><tr><th>{label} ({sessions.length})</th><th>{x.activity}</th><th>IP</th><th>{t.lastActivity}</th><th>{t.endsAt}</th><th /></tr></thead>
				<tbody>
					{sessions.map(s => (
						<tr key={s.id} className={isLive(s) ? undefined : 'dg-session-off'}>
							<td>
								<span className={isLive(s) ? 'dg-ready' : 'dg-muted'} role="img" aria-label={isLive(s) ? t.connected : t.notConnected} title={isLive(s) ? t.connected : t.notConnected}>●</span> {clientOf(s)}
								{s.current && <span className="dg-chip">{t.thisSession}</span>}
								{/* its roles, when they aren't the ones said for all of them */}
								{rolesText(s) !== roles && <div className="dg-muted">{rolesText(s) || '—'}</div>}
							</td>
							<td>{activityOf(s) ? <><span className="dg-muted">{isClient(s) ? t.called : t.lookingAt}</span> {activityOf(s)}</> : '—'}</td>
							<td>{s.ip ?? '—'}</td>
							<td title={when(s.lastSeenAt)}>{fromNow(s.lastSeenAt, locale)}</td>
							<td title={when(s.expiresAt)}>{fromNow(s.expiresAt, locale)}</td>
							<td>{closable(s) && (
								<button type="button" className="lw-tool" aria-label={`${action}: ${clientOf(s)}`} title={action} onClick={() => { void remove(`/sessions/${encodeURIComponent(s.id)}`) }}><X size={16} aria-hidden="true" /></button>
							)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	)
	const tables = (sessions: ListedSession[], action: string) => {
		const roles = rolesText(sessions[0])
		return (
			<>
				{roles && <p className="dg-session-roles"><span className="dg-muted">{t.roles}:</span> {roles}</p>}
				{table(t.sessions, sessions.filter(s => !isClient(s)), roles, action)}
				{table(x.clients, sessions.filter(isClient), roles, action)}
			</>
		)
	}
	const users = [...new Set(visible.map(s => s.credential))].sort((a, b) => a.localeCompare(b))
	return (
		<div className="dg-sessions">
			<PageFilter value={filter} onChange={setFilter} label={x.filter} />
			<PageTools tools={[
				{ label: t.reload, icon: RefreshCw, run: () => { void load() } },
				tab === 'mine' && {
					label: t.closeOthers,
					icon: LogOut,
					disabled: !mine.some(closable),
					run: () => setAsking({ title: t.mySessions, message: x.confirmOthers, confirm: t.closeOthers, path: `/sessions?credential=${encodeURIComponent(who.name)}&except=current` })
				}
			]} />
			<div className="dg-tool-tabs" role="tablist" aria-label={t.sessions}>
				<button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'dg-active' : ''} onClick={() => setTab('mine')}>{t.mySessions} ({mine.length})</button>
				{admin && <button type="button" role="tab" aria-selected={tab === 'users'} className={tab === 'users' ? 'dg-active' : ''} onClick={() => setTab('users')}>{x.byUser} ({all.length})</button>}
				<span className="dg-spacer" />
				<Toggle label={t.sessions} value={shown} onChange={setShown} options={[
					{ value: 'connected', label: `${x.connected} (${found.filter(isLive).length})` },
					{ value: 'all', label: `${x.all} (${found.length})` }
				]} />
			</div>
			<p className="dg-muted">{tab === 'mine' ? t.sessionsNote : t.connectionsNote}</p>
			{error && <div className="dg-error" role="alert">{error}</div>}
			{!visible.length && !error && <p className="dg-muted">{x.none}</p>}
			{tab === 'mine' && visible.length > 0 && <section className="dg-card">{tables(visible, t.closeSession)}</section>}
			{tab === 'users' && users.map(name => {
				const its = visible.filter(s => s.credential === name)
				const every = all.filter(s => s.credential === name)
				return (
					<details key={name} className="dg-card dg-session-group" open={users.length <= 5 || !!looked}>
						<summary>
							<strong>{name}</strong>
							<span className="dg-muted">{x.connectedOf.replace('{n}', String(every.filter(isLive).length)).replace('{total}', String(every.length))}</span>
							<span className="dg-spacer" />
							{every.some(closable) && (
								<button type="button" className="dg-danger" onClick={e => {
									// not the fold of the user
									e.preventDefault()
									setAsking({ title: name, message: t.confirmRevokeAll.replace('{name}', name), confirm: t.revokeAll, path: `/sessions?credential=${encodeURIComponent(name)}${name === who.name ? '&except=current' : ''}` })
								}}>{t.revokeAll}</button>
							)}
						</summary>
						{tables(its, t.revokeSession)}
					</details>
				)
			})}
			{asking && <ConfirmDialog title={asking.title} message={asking.message} confirm={asking.confirm} cancel={t.cancel} onConfirm={() => { void remove(asking.path) }} onClose={() => setAsking(undefined)} />}
		</div>
	)
}
