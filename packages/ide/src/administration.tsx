import React, { useCallback, useEffect, useState } from 'react'
import { useItemActions } from './pageBar'
import { CodeEditor } from '@lambdaorm/ui'
import { ManagementClient } from './management'
import { usePrefs } from './shared'
import { securityTextsOf } from './securityTexts'

// ─── what the gateway says ──────────────────────────────────────────────────

/** An authentication of the configuration (GET /admin/access): what it takes, never a secret; the keys are of the users */
interface DescribedAuthentication {
	where?: { level: 'global' } | { level: 'transport', transport: string } | { level: 'schema', schema: string }
	adapter: 'none' | 'local' | 'jwt' | 'methods'
	type?: 'apikey' | 'bearer' | 'basic'
	header?: string
	jwt?: { issuer: string, audience: string[], name: string, roles: string, context: Record<string, string> }
	methods?: DescribedAuthentication[]
}

export interface Access { permissions: string[], authentications: DescribedAuthentication[] }

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
const contextText = (context?: Record<string, unknown>) => Object.entries(context ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join(', ')
const failed = async (response: Response) => (await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`

/** Reads a resource of the administration (again when asked): its value, or why it couldn't */
const useAdmin = <T, >(client: ManagementClient, path: string, refresh = 0): { value?: T, error?: string, reload: () => void } => {
	const [value, setValue] = useState<T>()
	const [error, setError] = useState<string>()
	const [n, setN] = useState(0)
	useEffect(() => {
		let alive = true
		client.fetch(`${client.base}${path}`)
			.then(async r => { if (!r.ok) throw new Error(await failed(r)); return r.json() })
			.then(v => { if (alive) { setValue(v); setError(undefined) } }, e => { if (alive) setError(e?.message ?? String(e)) })
		return () => { alive = false }
	}, [client, path, refresh, n])
	return { value, error, reload: useCallback(() => setN(x => x + 1), []) }
}

// ─── Access ─────────────────────────────────────────────────────────────────

/** The methods of an authentication, one by one (methods: several, in order) */
const methodsOf = (a: DescribedAuthentication): DescribedAuthentication[] => a.adapter === 'methods' ? a.methods ?? [] : [a]

/** How one comes in, by level (global, a transport, a schema): its methods; a jwt, its claims (docs/DATA_GATEWAY_AUTHORIZATION.md) */
export const AccessPage: React.FC<{ client: ManagementClient }> = ({ client }) => {
	const { t, locale } = usePrefs()
	const s = securityTextsOf(locale)
	const access = useAdmin<Access>(client, '/admin/access')
	const whereOf = (a: DescribedAuthentication) => !a.where || a.where.level === 'global'
		? t.accessGlobal
		: a.where.level === 'transport' ? fill(t.accessTransport, { name: a.where.transport }) : fill(t.accessSchema, { name: a.where.schema || '/' })
	const methodName = (m: DescribedAuthentication) => m.adapter === 'jwt' ? 'JWT' : m.adapter === 'none' ? t.none : m.type === 'apikey' ? `${t.apikey}${m.header ? ` (${m.header})` : ''}` : m.type === 'bearer' ? t.bearer : t.basic
	const rows = (access.value?.authentications ?? []).flatMap(a => methodsOf(a).map((m, i) => {
		const where = whereOf(a)
		const what = m.adapter === 'none'
			? <span className="dg-muted">{t.accessNone}</span>
			: m.adapter === 'jwt' && m.jwt
				? <span className="dg-muted">{m.jwt.issuer} · {fill(s.jwtClaims, { name: m.jwt.name, roles: m.jwt.roles })}</span>
				: <span className="dg-muted">{s.users}</span>
		return <tr key={`${where}:${i}`}><td>{where}</td><td>{methodName(m)}</td><td>{what}</td><td>{m.jwt ? contextText(m.jwt.context) : ''}</td></tr>
	}))
	return (
		<div className="dg-pane">
			<h2>{t.authentication}</h2>
			<p className="dg-muted">{s.authenticationNote}</p>
			{access.error && <div className="dg-error" role="alert">{access.error}</div>}
			<section className="dg-card">
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{t.accessWhere}</th><th>{t.accessMethod}</th><th>{t.accessCredential}</th><th>{t.accessContext}</th></tr></thead>
					<tbody>{rows}</tbody>
				</table></div>
			</section>
		</div>
	)
}

// ─── Observability ──────────────────────────────────────────────────────────

type Raw = Record<string, any>

/** The observability of a gateway as the administration shows it (GET /admin/observability) */
interface ObservabilityView { yaml?: Raw, override?: Raw, effective?: Raw, updatedAt?: string, updatedBy?: string, prometheus: boolean }

export type Signal = 'metrics' | 'logs' | 'traces'

/** Where a person sees a signal in Grafana: its Explore with its datasource */
const exploreUrl = (explore: Raw | undefined, signal: Signal): string | undefined => {
	if (!explore?.grafana) return undefined
	const uid = signal === 'traces' ? explore.tempo ?? 'tempo' : signal === 'metrics' ? explore.prometheus ?? 'prometheus' : explore.loki ?? 'loki'
	const queries = signal === 'traces'
		? [{ refId: 'A', datasource: { type: 'tempo', uid }, queryType: 'traceql', query: '{ resource.service.name = "data-gateway" }' }]
		: signal === 'metrics'
			? [{ refId: 'A', datasource: { type: 'prometheus', uid }, expr: 'sum by (http_route) (rate(http_server_request_duration_seconds_count[5m]))' }]
			: [{ refId: 'A', datasource: { type: 'loki', uid }, expr: '{service_name="data-gateway"}' }]
	const panes = { dg: { datasource: uid, queries, range: { from: 'now-1h', to: 'now' } } }
	return `${explore.grafana}/explore?schemaVersion=1&orgId=${explore.orgId ?? 1}&panes=${encodeURIComponent(JSON.stringify(panes))}`
}

interface ObservabilityDraft {
	exporterEndpoint: string
	exporterProtocol: string
	enabled: boolean
	// metrics
	exportIntervalMs: string
	entityAttribute: boolean
	// logs
	level: string
	otelLogs: boolean
	consoleLogs: boolean
	// traces
	ratio: string
	parentBased: boolean
	queryText: string
	// explore
	grafana: string
	datasource: string
	orgId: string
}

const draftOf = (view: ObservabilityView, signal: Signal): ObservabilityDraft => {
	const e = view.effective ?? {}
	const section: Raw = e[signal] ?? {}
	const adapters: Raw[] = e.logs?.adapters ?? []
	const otlp = (section.exporters as Raw[] | undefined)?.find(x => x.type === 'opentelemetry')
	return {
		exporterEndpoint: e.exporter?.endpoint ?? '',
		exporterProtocol: e.exporter?.protocol ?? '',
		enabled: signal === 'logs' ? adapters.some(a => a.type === 'opentelemetry') : !!section.enabled,
		exportIntervalMs: otlp?.exportIntervalMs ? String(otlp.exportIntervalMs) : '',
		entityAttribute: section.entityAttribute !== false,
		level: e.logs?.level ?? '',
		otelLogs: adapters.some(a => a.type === 'opentelemetry'),
		consoleLogs: adapters.some(a => a.type === 'console'),
		ratio: section.sampler?.ratio !== undefined ? String(section.sampler.ratio) : '',
		parentBased: section.sampler?.parentBased !== false,
		queryText: section.queryText ?? '',
		grafana: e.explore?.grafana ?? '',
		datasource: e.explore?.[signal === 'traces' ? 'tempo' : signal === 'metrics' ? 'prometheus' : 'loki'] ?? '',
		orgId: e.explore?.orgId ? String(e.explore.orgId) : ''
	}
}

/** The sections a draft says of a signal, on top of what the override already has (the other signals stay as they are) */
const overrideOf = (view: ObservabilityView, signal: Signal, d: ObservabilityDraft): Raw => {
	const e = view.effective ?? {}
	const next: Raw = { ...(view.override ?? {}) }
	next.exporter = d.exporterEndpoint.trim()
		? { ...(e.exporter ?? {}), type: 'otlp', endpoint: d.exporterEndpoint.trim(), ...(d.exporterProtocol ? { protocol: d.exporterProtocol } : {}) }
		: null
	if (!d.exporterProtocol && next.exporter) delete next.exporter.protocol
	if (signal === 'metrics') {
		const others = ((e.metrics?.exporters ?? []) as Raw[]).filter(x => x.type !== 'opentelemetry')
		next.metrics = {
			...(e.metrics ?? {}),
			enabled: d.enabled,
			entityAttribute: d.entityAttribute,
			exporters: [...others, ...(d.enabled ? [{ type: 'opentelemetry', ...(d.exportIntervalMs.trim() ? { exportIntervalMs: Number(d.exportIntervalMs) } : {}) }] : [])]
		}
	} else if (signal === 'logs') {
		const others = ((e.logs?.adapters ?? []) as Raw[]).filter(a => a.type !== 'opentelemetry' && a.type !== 'console')
		next.logs = {
			...(e.logs ?? {}),
			...(d.level ? { level: d.level } : {}),
			adapters: [...others, ...(d.consoleLogs ? [{ type: 'console' }] : []), ...(d.otelLogs ? [{ type: 'opentelemetry' }] : [])]
		}
		if (!d.level) delete next.logs.level
	} else {
		next.traces = {
			...(e.traces ?? {}),
			enabled: d.enabled,
			...(d.ratio.trim() ? { sampler: { ratio: Number(d.ratio), parentBased: d.parentBased } } : {}),
			...(d.queryText ? { queryText: d.queryText } : {})
		}
		if (!d.ratio.trim()) delete next.traces.sampler
		if (!d.queryText) delete next.traces.queryText
	}
	const uidKey = signal === 'traces' ? 'tempo' : signal === 'metrics' ? 'prometheus' : 'loki'
	if (d.grafana.trim()) {
		next.explore = { ...(e.explore ?? {}), grafana: d.grafana.trim(), ...(d.datasource.trim() ? { [uidKey]: d.datasource.trim() } : {}), ...(d.orgId.trim() ? { orgId: Number(d.orgId) } : {}) }
		if (!d.datasource.trim()) delete next.explore[uidKey]
	} else next.explore = null
	return next
}

/**
 * A signal of the observability of the gateway (metrics, logs, traces): where it goes (the OTLP exporter, shared by
 * the three), what is sent, and where a person sees it (Grafana). Saved over the configuration of the gateway, which
 * applies it at once: its edge restarts, and the schemas whose telemetry changed reload.
 */
export const ObservabilityPage: React.FC<{ client: ManagementClient, signal: Signal }> = ({ client, signal }) => {
	const { t, culture } = usePrefs()
	const [refresh, setRefresh] = useState(0)
	const view = useAdmin<ObservabilityView>(client, '/admin/observability', refresh)
	const [draft, setDraft] = useState<ObservabilityDraft>()
	const [error, setError] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const [busy, setBusy] = useState(false)
	useEffect(() => { if (view.value) setDraft(draftOf(view.value, signal)) }, [view.value, signal])
	const title = signal === 'metrics' ? t.obsMetrics : signal === 'logs' ? t.obsLogs : t.obsTraces
	const link = exploreUrl(view.value?.effective?.explore, signal)
	const changed = view.value?.override && Object.keys(view.value.override).length > 0
	const when = (iso: string) => new Date(iso).toLocaleString(culture, { dateStyle: 'short', timeStyle: 'short' })
	const send = async (init: RequestInit): Promise<boolean> => {
		setBusy(true)
		try {
			const response = await client.fetch(`${client.base}/admin/observability`, init)
			if (!response.ok) { setError(await failed(response)); return false }
			setError(undefined)
			setNotice(t.obsApplied)
			// the edge restarts: what it answers now, a moment later
			setTimeout(() => setRefresh(n => n + 1), 3000)
			return true
		} catch (e: any) {
			setError(e?.message ?? String(e))
			return false
		} finally { setBusy(false) }
	}
	const save = async (): Promise<boolean> => {
		if (!draft || !view.value) return false
		return send({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: overrideOf(view.value, signal, draft) }) })
	}
	const bar = useItemActions({
		name: `${t.obsTitle}: ${title}`,
		draft,
		saved: view.value ? draftOf(view.value, signal) : draft,
		busy,
		valid: true,
		onSave: save,
		onCancel: () => { if (view.value) setDraft(draftOf(view.value, signal)) },
		...(changed ? { onRevert: () => { void send({ method: 'DELETE' }) }, revertLabel: t.obsReset } : {})
	})
	const set = (patch: Partial<ObservabilityDraft>) => { setDraft({ ...draft!, ...patch }); setNotice(undefined) }
	const text = (key: keyof ObservabilityDraft, label: string, placeholder?: string, hint?: string) => (
		<label>
			{label}
			<input aria-label={label} value={draft![key] as string} placeholder={placeholder} onChange={e => set({ [key]: e.target.value } as Partial<ObservabilityDraft>)} spellCheck={false} />
			{hint && <span className="dg-muted">{hint}</span>}
		</label>
	)
	const check = (key: keyof ObservabilityDraft, label: string) => (
		<label className="dg-check"><input type="checkbox" aria-label={label} checked={draft![key] as boolean} onChange={e => set({ [key]: e.target.checked } as Partial<ObservabilityDraft>)} /> {label}</label>
	)
	return (
		<div className="dg-pane">
			<h2>{t.obsTitle}: {title}</h2>
			{bar}
			<p className="dg-muted">{t.obsNote}</p>
			{view.error && <div className="dg-error" role="alert">{view.error}</div>}
			{error && <div className="dg-error" role="alert">{error}</div>}
			{notice && <div className="dg-ok" role="status">{notice}</div>}
			{view.value && (
				<p className="dg-muted">
					{changed && view.value.updatedBy ? fill(t.obsChangedBy, { name: view.value.updatedBy, time: when(view.value.updatedAt!) }) : t.obsFromConfig}
					{link && <> · <a href={link} target="_blank" rel="noreferrer">{t.obsOpenGrafana}</a></>}
				</p>
			)}
			{draft && (
				<form className="dg-form dg-observability-form" onSubmit={e => { e.preventDefault(); void save() }} aria-label={title}>
					<section className="dg-card">
						<h3>{title}</h3>
						{signal === 'metrics' && (
							<>
								<p className="dg-muted">{view.value?.prometheus ? t.obsScrape : t.obsNoScrape}</p>
								{check('enabled', t.obsSendOtlp)}
								{text('exportIntervalMs', t.obsInterval, '60000')}
								{check('entityAttribute', t.obsEntityAttribute)}
							</>
						)}
						{signal === 'logs' && (
							<>
								{check('otelLogs', t.obsSendOtlp)}
								{check('consoleLogs', t.obsConsole)}
								<label>{t.obsLevel}
									<select aria-label={t.obsLevel} value={draft.level} onChange={e => set({ level: e.target.value })}>
										<option value="">—</option>
										{['debug', 'info', 'warn', 'error'].map(l => <option key={l} value={l}>{l}</option>)}
									</select>
								</label>
							</>
						)}
						{signal === 'traces' && (
							<>
								{check('enabled', t.obsSendOtlp)}
								{text('ratio', t.obsRatio, '1', t.obsRatioHint)}
								{check('parentBased', t.obsParentBased)}
								<label>{t.obsQueryText}
									<select aria-label={t.obsQueryText} value={draft.queryText} onChange={e => set({ queryText: e.target.value })}>
										<option value="">—</option>
										{['none', 'sanitized', 'full'].map(l => <option key={l} value={l}>{l}</option>)}
									</select>
								</label>
							</>
						)}
					</section>
					<section className="dg-card">
						<h3>{t.obsExporter}</h3>
						<p className="dg-muted">{t.obsExporterNote}</p>
						{text('exporterEndpoint', t.obsEndpoint, 'http://alloy:4318')}
						<label>{t.protocol}
							<select aria-label={t.protocol} value={draft.exporterProtocol} onChange={e => set({ exporterProtocol: e.target.value })}>
								<option value="">http/protobuf</option>
								<option value="http/json">http/json</option>
							</select>
						</label>
					</section>
					<section className="dg-card">
						<h3>{t.obsWhereSeen}</h3>
						{text('grafana', t.obsGrafana, 'https://grafana.example.com')}
						{text('datasource', signal === 'traces' ? t.obsTempo : signal === 'metrics' ? t.obsPrometheus : t.obsLoki, signal === 'traces' ? 'tempo' : signal === 'metrics' ? 'prometheus' : 'loki')}
						{text('orgId', t.obsOrgId, '1')}
					</section>
					<button type="submit" hidden disabled={busy} />
				</form>
			)}
		</div>
	)
}

// ─── who I am ───────────────────────────────────────────────────────────────

/** its role of λORM in a schema (view.role), and what the gateway adds to it: none of its stages, the stage of the schema */
interface MySchemaRole { name: string, stages: string[], actions: string[], maxRows?: number, approval?: string }
interface Me { name: string, via?: string, permissions: string[], context?: Record<string, unknown>, roles: { name: string, actions: string[], unknown?: boolean }[], schemas: { path: string, roles: MySchemaRole[] }[] }

/** What a schema says of who calls (its whoami): its role of λORM (view.role), its stage, or why it has none there */
interface Here { view?: string, stage?: string, stages?: string[], refused?: string }

/** the role of λORM as λORM names it: default is default.owner */
const fullName = (name?: string) => name === 'default' ? 'default.owner' : name

/**
 * Who the connection is in its gateway (GET /admin/me): its user (how it came in, its context), its roles of the
 * administration and, in each schema it serves, the role of λORM it is connected with (view.role), the stage it works
 * in and the actions of its role there
 */
export const MeCard: React.FC<{ client: ManagementClient, fallback?: React.ReactNode }> = ({ client, fallback }) => {
	const { t, locale } = usePrefs()
	const s = securityTextsOf(locale)
	const me = useAdmin<Me>(client, '/admin/me')
	const served = useAdmin<{ path: string }[]>(client, '/schemas')
	// in each schema served: its role of λORM (view.role) and the stage it works in, as the schema says it (its whoami)
	const [here, setHere] = useState<Record<string, Here>>({})
	const paths = (served.value ?? []).map(x => x.path).join('\n')
	useEffect(() => {
		let alive = true
		for (const path of paths ? paths.split('\n') : []) {
			client.fetch(`${client.base}${path ? `/${path}` : ''}/whoami`)
				.then(async r => r.json())
				.then((w: Here) => { if (alive) setHere(all => ({ ...all, [path]: w })) }, () => undefined)
		}
		return () => { alive = false }
	}, [client, paths])
	if (me.error) return <>{fallback ?? <div className="dg-error" role="alert">{me.error}</div>}</>
	if (!me.value) return null
	const schemas = [...new Set([...(served.value ?? []).map(x => x.path), ...me.value.schemas.map(x => x.path)])].sort()
	return (
		<section className="dg-card dg-me">
			<h3>{t.meTitle}</h3>
			<dl className="dg-facts">
				<dt>{t.meUser}</dt><dd><strong>{me.value.name}</strong>{me.value.via ? <span className="dg-muted"> · {me.value.via}</span> : null}</dd>
				{me.value.context && Object.keys(me.value.context).length > 0 && <><dt>{t.accessContext}</dt><dd>{contextText(me.value.context)}</dd></>}
				<dt>{s.adminRoles}</dt>
				<dd>{me.value.roles.length ? me.value.roles.map(r => <span key={r.name} className="dg-chip" title={r.actions.join(', ')}>{r.name}{r.unknown ? ` · ${t.meUnknownRole}` : ''}</span>) : '—'}</dd>
			</dl>
			{schemas.length > 0 && (
				<div className="dg-table-scroll"><table className="dg-table">
					<thead><tr><th>{t.schema}</th><th>{s.viewRole}</th><th>{s.stageInUse}</th><th>{s.stages}</th><th>{s.actions}</th></tr></thead>
					<tbody>
						{schemas.map(path => {
							const roles = me.value!.schemas.find(x => x.path === path)?.roles ?? []
							const w = here[path]
							const name = fullName(w?.view ?? roles[0]?.name)
							// the one it works with (what it chose, else its first), and its other roles there
							const role = roles.find(r => fullName(r.name) === name) ?? roles[0]
							const others = roles.map(r => fullName(r.name)).filter(r => r !== name)
							return (
								<tr key={path} aria-label={path || '/'}>
									<td><strong>{path || '/'}</strong></td>
									<td>{name
										? <><code className="dg-chip">{name}</code> <span className="dg-muted">{fill(s.viewAndRole, { view: name.split('.')[0], role: name.split('.')[1] ?? '—' })}</span>{others.length > 0 && <span className="dg-muted"> · {others.join(', ')}</span>}</>
										: <span className="dg-muted" title={w?.refused}>{s.noRole}</span>}</td>
									<td>{w?.stage ?? '—'}</td>
									<td>{w?.stages?.join(', ') ?? (role ? (role.stages.length ? role.stages.map(x => x === '*' ? s.everyStage : x).join(', ') : s.schemaStage) : '—')}</td>
									<td className="dg-wrap">{(role?.actions ?? []).join(', ') || '—'}</td>
								</tr>
							)
						})}
					</tbody>
				</table></div>
			)}
			<p className="dg-muted">{t.meNote}</p>
		</section>
	)
}

// ─── where the administration is kept ───────────────────────────────────────

/** Where the gateway keeps what is its own (GET /admin/state): never a secret */
interface StateDescription {
	kind: 'sqlite' | 'orm' | 'memory'
	dialect?: string
	connection?: unknown
	file?: string
	where: string
	managedBy: string
	configured: boolean
	refreshMs: number
	required: boolean
	available: boolean
	schema?: string
	persisted?: boolean
	mappingEditable?: boolean
}

/**
 * Persist: where the gateway keeps its administration (sessions, roles, its observability, the writes that wait): the
 * source, how it is read, how often the replicas read it again, and whether it can be read now
 */
export const PersistPage: React.FC<{ client: ManagementClient }> = ({ client }) => {
	const { t } = usePrefs()
	const state = useAdmin<StateDescription>(client, '/admin/state')
	const s = state.value
	const connection = s?.connection === undefined ? undefined : typeof s.connection === 'string' ? s.connection : JSON.stringify(s.connection)
	return (
		<div className="dg-pane">
			<h2>{t.persistTitle}</h2>
			<p className="dg-muted">{t.persistNote}</p>
			{state.error && <div className="dg-error" role="alert">{state.error}</div>}
			{s && (
				<section className="dg-card">
					<dl className="dg-facts">
						<dt>{t.persistWhere}</dt><dd><strong>{s.where}</strong></dd>
						{s.dialect && <><dt>{t.persistDialect}</dt><dd>{s.dialect}</dd></>}
						{s.file && <><dt>{t.persistFile}</dt><dd><code>{s.file}</code></dd></>}
						{connection && s.kind === 'orm' && <><dt>{t.persistConnection}</dt><dd><code className="dg-wrap">{connection}</code></dd></>}
						<dt>{t.persistManagedBy}</dt><dd>{s.managedBy}</dd>
						<dt>{t.persistFrom}</dt><dd>{s.persisted ? t.persistFromAdmin : s.configured ? t.persistConfigured : s.kind === 'memory' ? t.persistMemory : t.persistVolume}</dd>
						<dt>{t.persistRefresh}</dt><dd>{s.refreshMs ? `${s.refreshMs / 1000} s` : '—'}</dd>
						<dt>{t.persistRequired}</dt><dd>{s.required ? '✓' : '—'}</dd>
						<dt>{t.persistAvailable}</dt><dd className={s.available ? 'dg-ok' : 'dg-error'}>{s.available ? '✓' : t.persistUnavailable}</dd>
					</dl>
					{s.kind === 'memory' && <p className="dg-muted">{t.persistMemoryNote}</p>}
				</section>
			)}
		</div>
	)
}

/** What a change of where the state is kept answered: the rows copied and where it is now */
interface Moved { rows: number, where: string }

/** Sends a change of Persist: the state is copied (λORM) and the gateway restarts with it */
const usePersistChange = (client: ManagementClient) => {
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const [moved, setMoved] = useState<Moved>()
	const send = async (path: string, init: RequestInit): Promise<boolean> => {
		setBusy(true)
		setError(undefined)
		setMoved(undefined)
		try {
			const response = await client.fetch(`${client.base}/admin/persist${path}`, init)
			if (!response.ok) { setError(await failed(response)); return false }
			setMoved(await response.json())
			return true
		} catch (e: any) {
			setError(e?.message ?? String(e))
			return false
		} finally { setBusy(false) }
	}
	return { busy, error, moved, send }
}

/**
 * Persist › Config: the lambdaORM.yaml of the administration (the system schema of the state). Its mapping (the tables
 * and the columns of each entity) is edited here in a database through λORM: saved, the state is copied to the new
 * tables and the gateway restarts; the rest is the gateway's, read only. Without secrets.
 */
export const StateConfigPage: React.FC<{ client: ManagementClient, theme: 'light' | 'dark', canEdit: boolean }> = ({ client, theme, canEdit }) => {
	const { t } = usePrefs()
	const [refresh, setRefresh] = useState(0)
	const state = useAdmin<StateDescription>(client, '/admin/state', refresh)
	const [text, setText] = useState<string>()
	const change = usePersistChange(client)
	useEffect(() => { if (state.value?.schema !== undefined) setText(state.value.schema) }, [state.value?.schema])
	const editable = canEdit && !!state.value?.mappingEditable
	const fmt = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
	const save = async (): Promise<boolean> => {
		if (!text || !window.confirm(t.persistConfirm)) return false
		if (!await change.send('/schema', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })) return false
		setTimeout(() => setRefresh(n => n + 1), 4000)
		return true
	}
	const bar = useItemActions({
		name: t.stateConfigTitle,
		draft: text,
		saved: state.value?.schema,
		busy: change.busy,
		valid: !!text,
		alone: true,
		...(editable ? { onSave: save, onCancel: () => setText(state.value?.schema), saveLabel: t.stateConfigSave } : {})
	})
	return (
		<div className="dg-pane dg-pane-editor">
			<h2>{t.stateConfigTitle}</h2>
			{bar}
			<p className="dg-muted">{editable ? t.stateConfigEditNote : state.value?.managedBy === 'node:sqlite' ? t.stateConfigSqliteNote : t.stateConfigNote}</p>
			{(state.error ?? change.error) && <div className="dg-error" role="alert">{state.error ?? change.error}</div>}
			{change.moved && <div className="dg-ok" role="status">{fmt(t.persistMoved, { rows: change.moved.rows, where: change.moved.where })}</div>}
			{state.value && (text !== undefined
				? <CodeEditor value={text} onChange={editable ? setText : () => undefined} language="yaml" readOnly={!editable} height="fill" theme={theme} ariaLabel="lambdaORM.yaml" />
				: <p className="dg-muted">{t.persistMemoryNote}</p>)}
		</div>
	)
}

const DIALECTS = ['SQLite', 'PostgreSQL', 'MySQL', 'MariaDB', 'SqlServer', 'Oracle']

/**
 * Persist › Connection: the database where the gateway keeps its administration. Another one: the state is copied there
 * with λORM (push, export, import) and the gateway restarts with it; back to the configuration, the same the other way.
 */
export const PersistConnectionPage: React.FC<{ client: ManagementClient, canEdit: boolean }> = ({ client, canEdit }) => {
	const { t } = usePrefs()
	const [refresh, setRefresh] = useState(0)
	const state = useAdmin<StateDescription>(client, '/admin/state', refresh)
	const [dialect, setDialect] = useState('PostgreSQL')
	const [connection, setConnection] = useState('')
	const [reason, setReason] = useState('')
	const change = usePersistChange(client)
	useEffect(() => { if (state.value?.dialect) setDialect(state.value.dialect) }, [state.value?.dialect])
	const s = state.value
	const current = s?.connection === undefined ? '' : typeof s.connection === 'string' ? s.connection : JSON.stringify(s.connection)
	const fmt = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
	const after = () => setTimeout(() => setRefresh(n => n + 1), 4000)
	const parsed = (): unknown => {
		const value = connection.trim()
		if (dialect === 'SQLite') return { file: value }
		if (value.startsWith('{')) { try { return JSON.parse(value) } catch { return value } }
		return value
	}
	const move = async (): Promise<boolean> => {
		if (!connection.trim() || !window.confirm(t.persistConfirm)) return false
		if (await change.send('/connection', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dialect, connection: parsed(), ...(reason.trim() ? { reason: reason.trim() } : {}) }) })) { setConnection(''); after(); return true }
		return false
	}
	const back = async () => {
		if (!window.confirm(t.persistConfirm)) return
		if (await change.send('', { method: 'DELETE' })) after()
	}
	const empty = { dialect: s?.dialect ?? 'PostgreSQL', connection: '', reason: '' }
	const bar = useItemActions({
		name: t.persistConnectionTitle,
		draft: { dialect, connection, reason },
		saved: empty,
		busy: change.busy,
		valid: !!connection.trim(),
		alone: true,
		...(canEdit
			? {
					onSave: move,
					saveLabel: t.persistMove,
					onCancel: () => { setDialect(empty.dialect); setConnection(''); setReason('') },
					...(s?.persisted ? { onRevert: () => { void back() }, revertLabel: t.persistBack } : {})
				}
			: {})
	})
	return (
		<div className="dg-pane">
			<h2>{t.persistConnectionTitle}</h2>
			{bar}
			{change.busy && <p className="dg-muted" role="status">{t.persistMoving}</p>}
			<p className="dg-muted">{t.persistConnectionNote}</p>
			{(state.error ?? change.error) && <div className="dg-error" role="alert">{state.error ?? change.error}</div>}
			{change.moved && <div className="dg-ok" role="status">{fmt(t.persistMoved, { rows: change.moved.rows, where: change.moved.where })}</div>}
			{s && (
				<section className="dg-card">
					<h3>{t.persistNow}</h3>
					<dl className="dg-facts">
						<dt>{t.persistWhere}</dt><dd><strong>{s.where}</strong></dd>
						{current && <><dt>{t.persistConnection}</dt><dd><code className="dg-wrap">{current}</code></dd></>}
						<dt>{t.persistFrom}</dt><dd>{s.persisted ? t.persistFromAdmin : s.configured ? t.persistConfigured : s.kind === 'memory' ? t.persistMemory : t.persistVolume}</dd>
					</dl>
				</section>
			)}
			{canEdit && (
				<form className="dg-form dg-persist-form" onSubmit={e => { e.preventDefault(); void move() }} aria-label={t.persistConnectionTitle}>
					<section className="dg-card">
						<h3>{t.persistAnother}</h3>
						<label>{t.persistDialect}
							<select aria-label={t.persistDialect} value={dialect} onChange={e => setDialect(e.target.value)}>
								{DIALECTS.map(d => <option key={d} value={d}>{d}</option>)}
							</select>
						</label>
						<label>{dialect === 'SQLite' ? t.persistFile : t.persistConnection}
							<input aria-label={t.persistConnection} value={connection} onChange={e => setConnection(e.target.value)} spellCheck={false}
								placeholder={dialect === 'SQLite' ? '/workspace/.data-gateway/state.sqlite' : dialect === 'PostgreSQL' ? 'postgres://user:password@host:5432/gateway' : '{ "host": "…", "user": "…", "password": "…", "database": "…" }'} />
							<span className="dg-muted">{t.persistConnectionHint}</span>
						</label>
						<label>{t.roleReason}<input aria-label={t.roleReason} value={reason} onChange={e => setReason(e.target.value)} /></label>
						<button type="submit" hidden disabled={change.busy || !connection.trim()} />
					</section>
				</form>
			)}
		</div>
	)
}
