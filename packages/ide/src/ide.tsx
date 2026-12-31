import { Explore, tracesOfEntity } from './observability'
import { OidcSettings, OidcTokens, renew, signIn, signOut as oidcSignOut } from './oidc'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AdministrationNode, BrowserSessionStore, performanceRunner, Workspace, WorkspaceConnection } from '@lambdaorm/ui'
import { desktopFiles } from './desktopFiles'
import { BarChart3, BookOpen, Bot, Cable, ClipboardCheck, Database, HardDrive, KeyRound, ListChecks, Lock, MessageSquareText, MonitorDot, Network, Play, Plug, ShieldCheck, PlugZap, Plus, ScrollText, Settings, ShieldPlus, SlidersHorizontal, User, UserCog, UserPlus, Users, Variable, Waypoints, Wrench } from 'lucide-react'
import { ConnectionPage, Credential, CredentialFields, getJson, headersOf, Kind, PermissionsOf, PreferencesPage, usePrefs, Who } from './shared'
import { AppMenu } from './appMenu'
import { PageTools, useItemActions } from './pageBar'
import { withHelp } from './pageHelp'
import { ManagementClient, ManagementState, testConnection, missingIn } from './management'
import { SessionsPanel } from './sessions'
import { ApprovalsPanel } from './approvals'
import { AccessPage, MeCard, ObservabilityPage, Signal } from './administration'
import { ActionsPage, AdminRolePage, AdminRolesPage, loadSecurity, NewKeyPage, SchemaRolePage, SchemaRolesPage, SecurityIndex, UserPage, UsersPage } from './security'
import { securityTextsOf } from './securityTexts'
import { loadStorages, SettingsPage, StoragePage, StoragesPage, VariablesPage } from './settings'
import { settingsTextsOf } from './settingsTexts'
import { EndpointConsole } from './console'
import { AiConnection, Available, availableOf, ENDPOINT_KINDS, EndpointPage, EndpointsPage, McpConnectionPage, mcpName, McpPromptPage, McpPromptsPage, McpResourcePage, McpResourcesPage, McpToolPage, McpToolsPage, schemaOfSource, ToolSource } from './ai'
import { aiTextsOf } from './aiTexts'
import { forbiddenTarget, unreachable, viaProxy } from './proxy'

/**
 * The IDE (its own image): no home, no login. It connects to data-gateways, each with the URL of its management and its
 * credential; their schemas, workspaces and projects stay in them, as a database IDE connects to databases. What it
 * keeps of each connection is in this browser: where it is and how it authenticates (the key only if asked to be
 * remembered; else in this tab, asked again after closing it). Every request goes through the backend of the IDE, which
 * reaches the gateway at that URL (docs/DATA_GATEWAY.md §11.9).
 */
export interface IdeConnection {
	id: string
	name: string
	protocol: 'http' | 'https'
	/** host, port and base path of its management, as the backend of the IDE reaches it: data-gateway:9292 */
	address: string
	kind: Kind
	header: string
	user: string
	/** kept only when remember */
	secret?: string
	remember: boolean
	/** the URLs of its REST, WebSocket and MCP when the backend of the IDE doesn't reach them at the ports the gateway
	 * tells, on its host (a proxy in front, another network) */
	restUrl?: string
	webSocketUrl?: string
	mcpUrl?: string
	/** OpenID Connect (kind oidc, docs/OIDC_LOGIN.md): its identity provider and its public client */
	issuer?: string
	clientId?: string
	scopes?: string
}

// the desktop app writes the saved results itself (the whole path); in a browser, undefined: the workbench's own
const files = desktopFiles()
const CONNECTIONS = 'data-gateway-ide.connections'
const SECRETS = 'data-gateway-ide.secrets'
/** the tokens of the logins of the connections (OpenID Connect): in the tab only */
const OIDC_TOKENS = 'data-gateway-ide.oidc'
const read = <T, >(storage: () => Storage, key: string, empty: T): T => { try { const text = storage().getItem(key); return text ? JSON.parse(text) : empty } catch { return empty } }
const write = (storage: () => Storage, key: string, value: unknown) => { try { storage().setItem(key, JSON.stringify(value)) } catch { /* private window */ } }
const local = () => window.localStorage
const tab = () => window.sessionStorage

export const urlOf = (c: Pick<IdeConnection, 'protocol' | 'address'>) => `${c.protocol}://${c.address.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '')}`
const credentialOf = (c: IdeConnection, secrets: Record<string, string>): Credential => ({ kind: c.kind, header: c.header, user: c.user, secret: c.secret ?? secrets[c.id] ?? '' })
const hasSecret = (c: IdeConnection, secrets: Record<string, string>) => c.kind === 'none' || !!(c.secret ?? secrets[c.id])
/** Its management, through the backend of the IDE */
const apiOf = (c: Pick<IdeConnection, 'protocol' | 'address'>) => viaProxy(urlOf(c))
const fixedOf = (c: IdeConnection) => ({ rest: c.restUrl, webSocket: c.webSocketUrl, mcp: c.mcpUrl })
/** What failed, said to the person: a target the IDE may not reach, a credential refused, a gateway not reached */
const problemOf = (e: any, t: { invalid: string, unreachable: string }): string =>
	forbiddenTarget(e) ? e.message : e?.status === 401 || e?.status === 403 ? t.invalid : unreachable(e) ? `${t.unreachable} ${e?.message ?? ''}`.trim() : (e?.message ?? String(e))

/** The form of a connection: where it is, how it authenticates; test it, save it, remove it; then who it is */
const ConnectionEditor: React.FC<{
	initial?: IdeConnection
	secret: string
	who?: Who
	problem?: string
	onSave: (connection: IdeConnection, secret: string) => void
	onRemove?: () => void
	/** its session of management: who it is there (its user and its roles) */
	client?: ManagementClient
	/** OpenID Connect: who signed in and until when; sign in, sign out */
	oidc?: { user?: string, expiresAt?: number, signIn: () => Promise<void>, signOut: () => void }
}> = ({ initial, secret: givenSecret, who, problem, onSave, onRemove, client, oidc }) => {
	const { t } = usePrefs()
	const [draft, setDraft] = useState<IdeConnection>(initial ?? { id: '', name: '', protocol: 'http', address: '', kind: 'apikey', header: 'X-Api-Key', user: '', remember: false })
	const [secret, setSecret] = useState(givenSecret)
	const [tested, setTested] = useState<{ ok: boolean, text: string }>()
	const [busy, setBusy] = useState(false)
	const credential: Credential = { kind: draft.kind, header: draft.header, user: draft.user, secret }
	const set = (patch: Partial<IdeConnection>) => { setDraft({ ...draft, ...patch }); setTested(undefined) }
	const test = async () => {
		setBusy(true)
		try {
			const version = await getJson(apiOf(draft), '/version').catch(() => undefined)
			// a session opened and closed at once: the credential works on its management
			const found = await testConnection(urlOf(draft), credential)
			setTested({ ok: true, text: `${t.connectedAs.replace('{name}', found.name)}${version?.version ? ` · data-gateway ${version.version}` : ''}` })
		} catch (e: any) {
			setTested({ ok: false, text: problemOf(e, t) })
		} finally { setBusy(false) }
	}
	const valid = draft.name.trim() && draft.address.trim() && (draft.kind !== 'oidc' || (!!draft.issuer?.trim() && !!draft.clientId?.trim()))
	const submit = async (): Promise<boolean> => {
		if (!valid) return false
		onSave({ ...draft, name: draft.name.trim() }, secret)
		return true
	}
	// one that is saved, in the bar; a new one is a form with its buttons
	const bar = useItemActions({
		name: `${t.connection}: ${initial?.name ?? ''}`,
		draft: { draft, secret },
		saved: { draft: initial ?? draft, secret: initial ? givenSecret : secret },
		busy: false,
		valid: !!valid,
		...(initial ? { onSave: submit, onCancel: () => { setDraft(initial); setSecret(givenSecret); setTested(undefined) } } : {}),
		...(onRemove ? { onRemove } : {})
	})
	// the problem is of what is saved: not of what is being written
	const edited = !!initial && JSON.stringify({ draft, secret }) !== JSON.stringify({ draft: initial, secret: givenSecret })
	const [signing, setSigning] = useState(false)
	const [signError, setSignError] = useState<string>()
	const { culture } = usePrefs()
	const signIn = async () => {
		if (!oidc) return
		setSigning(true)
		setSignError(undefined)
		try { await oidc.signIn() } catch (e: any) { setSignError(t.signInFailed.replace('{error}', e?.message ?? String(e))) } finally { setSigning(false) }
	}
	const form = (
		<section className="dg-card">
			<form className="dg-form dg-connection-form" onSubmit={e => { e.preventDefault(); void submit() }}>
				{bar}
				{initial && <PageTools tools={[{ label: busy ? t.checking : t.test, icon: PlugZap, disabled: busy || !valid, run: () => { void test() } }]} />}
				<label>{t.connectionName}<input aria-label={t.connectionName} value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="local" autoFocus={!initial} /></label>
				<span className="dg-url">
					<label>{t.protocol}
						<select aria-label={t.protocol} value={draft.protocol} onChange={e => set({ protocol: e.target.value as 'http' | 'https' })}>
							<option value="http">REST · http</option>
							<option value="https">REST · https</option>
						</select>
					</label>
					<label>{t.address}<input aria-label={t.address} value={draft.address} onChange={e => set({ address: e.target.value })} placeholder="host:port/base-path" spellCheck={false} /></label>
				</span>
				<CredentialFields allowOidc credential={credential} onChange={patch => { if (patch.secret !== undefined) { setSecret(patch.secret); setTested(undefined) } else set(patch as Partial<IdeConnection>) }} />
				{draft.kind === 'oidc' && (
					<>
						<label>{t.issuer}<input aria-label={t.issuer} value={draft.issuer ?? ''} onChange={e => set({ issuer: e.target.value.trim() || undefined })} placeholder="https://idp.example.com/realms/shop" spellCheck={false} /></label>
						<span className="dg-url">
							<label>{t.clientId}<input aria-label={t.clientId} value={draft.clientId ?? ''} onChange={e => set({ clientId: e.target.value.trim() || undefined })} placeholder="data-gateway-ide" spellCheck={false} /></label>
							<label>{t.scopes}<input aria-label={t.scopes} value={draft.scopes ?? ''} onChange={e => set({ scopes: e.target.value || undefined })} placeholder="openid profile" spellCheck={false} /></label>
						</span>
						<span className="dg-muted">{t.oidcNote}</span>
						{initial && oidc && (
							<span className="dg-form-actions dg-signin">
								{oidc.user
									? <><span className="dg-ok">{t.signedInAs.replace('{name}', oidc.user).replace('{time}', new Date(oidc.expiresAt ?? Date.now()).toLocaleTimeString(culture, { timeStyle: 'short' }))}</span><button type="button" onClick={oidc.signOut}>{t.signOut}</button></>
									: <><span className="dg-muted">{t.notSignedIn}</span><button type="button" className="dg-primary" disabled={signing} onClick={signIn}>{t.signIn}</button></>}
							</span>
						)}
						{signError && <div className="dg-error" role="alert">{signError}</div>}
					</>
				)}
				{draft.kind !== 'none' && draft.kind !== 'oidc' && <label className="dg-check"><input type="checkbox" checked={draft.remember} onChange={e => set({ remember: e.target.checked })} /> {t.rememberKey}</label>}
				<details className="dg-advanced">
					<summary>{t.publicUrls}</summary>
					<span className="dg-muted">{t.publicUrlsNote}</span>
					<label>{t.restUrl}<input aria-label={t.restUrl} value={draft.restUrl ?? ''} onChange={e => set({ restUrl: e.target.value || undefined })} placeholder="http://host:port" spellCheck={false} /></label>
					<label>{t.webSocketUrl}<input aria-label={t.webSocketUrl} value={draft.webSocketUrl ?? ''} onChange={e => set({ webSocketUrl: e.target.value || undefined })} placeholder="ws://host:port" spellCheck={false} /></label>
					<label>{t.mcpUrl}<input aria-label={t.mcpUrl} value={draft.mcpUrl ?? ''} onChange={e => set({ mcpUrl: e.target.value || undefined })} placeholder="http://host:port" spellCheck={false} /></label>
				</details>
				<span className="dg-muted">{t.connectionNote}</span>
				{tested && <div className={tested.ok ? 'dg-ok' : 'dg-error'} role="status">{tested.text}</div>}
				{!tested && !edited && problem && <div className="dg-error" role="alert">{problem}</div>}
				<span className="dg-form-actions">
					<span className="dg-spacer" />
					<button type="button" onClick={test} disabled={busy || !valid}>{busy ? t.checking : t.test}</button>
					{initial ? <button type="submit" hidden disabled={!valid} /> : <button type="submit" className="dg-primary" disabled={!valid}>{t.addConnection}</button>}
				</span>
			</form>
		</section>
	)
	return initial
		? <ConnectionPage name={initial.name} url={urlOf(initial)} credential={credentialOf(initial, { [initial.id]: givenSecret })} who={who}
			account={client && who && <MeCard client={client} fallback={<PermissionsOf who={who} />} />}>{form}</ConnectionPage>
		: <div className="dg-pane"><h2>{t.newConnection}</h2>{form}</div>
}

export const IdeApp: React.FC<{ dark: boolean }> = ({ dark }) => {
	const { t, locale, culture } = usePrefs()
	const [connections, setConnections] = useState<IdeConnection[]>(() => read(local, CONNECTIONS, []))
	const [secrets, setSecrets] = useState<Record<string, string>>(() => read(tab, SECRETS, {}))
	const [oidcTokens, setOidcTokens] = useState<Record<string, OidcTokens>>(() => read(tab, OIDC_TOKENS, {}))
	useEffect(() => { write(tab, OIDC_TOKENS, oidcTokens) }, [oidcTokens])
	const [openPage, setOpenPage] = useState<{ key: string, at: number }>(() => ({ key: read<IdeConnection[]>(local, CONNECTIONS, []).length ? '' : 'connection:new', at: Date.now() }))
	const openOf = (key: string) => setOpenPage({ key, at: Date.now() })
	// the connection about to be removed (its confirmation)
	useEffect(() => { write(local, CONNECTIONS, connections) }, [connections])
	useEffect(() => { write(tab, SECRETS, secrets) }, [secrets])
	// a client of the management of each connection: its session, who it is, its events (docs/DATA_GATEWAY_SESSIONS_PLAN.md §8)
	const clients = useRef(new Map<string, { client: ManagementClient, signature: string }>())
	// the fetch of each connection, stable and from its first render: it waits for the client of its session (made in an
	// effect, after that render) and goes through it, so no request leaves without the session ("management needs a
	// session") and the workspace keeps one api per connection
	const waiting = useRef(new Map<string, ((client: ManagementClient) => void)[]>())
	const clientOf = (id: string): Promise<ManagementClient> => {
		const client = clients.current.get(id)?.client
		if (client) return Promise.resolve(client)
		return new Promise(resolve => waiting.current.set(id, [...(waiting.current.get(id) ?? []), resolve]))
	}
	const fetches = useRef(new Map<string, typeof fetch>())
	const fetchOf = (id: string): typeof fetch => {
		let f = fetches.current.get(id)
		if (!f) {
			f = (async (input: RequestInfo | URL, init?: RequestInit) => (await clientOf(id)).fetch(input, init)) as typeof fetch
			fetches.current.set(id, f)
		}
		return f
	}
	// always the same for a connection, as its fetch: a new one would redraw its explorer
	const runners = useRef(new Map<string, ReturnType<typeof performanceRunner>>())
	const runnerOf = (c: IdeConnection) => {
		const url = viaProxy(urlOf(c), 'perf')
		const key = `${c.id}|${url}`
		if (!runners.current.has(key)) runners.current.set(key, performanceRunner(url, fetchOf(c.id)))
		return runners.current.get(key)!
	}
	const [states, setStates] = useState<Record<string, ManagementState>>({})
	const now = useRef({ connections, secrets })
	now.current = { connections, secrets }
	/** connections saved again without changes: connect again (after a revocation, say) */
	const reconnecting = useRef(new Set<string>())
	useEffect(() => {
		const seen = new Set<string>()
		for (const c of connections) {
			seen.add(c.id)
			// a token of a login renewed is the same credential: its next login (when its session ends) takes the new one
			const signature = `${urlOf(c)}|${c.kind}|${c.header}|${c.user}|${hasSecret(c, secrets) ? (c.kind === 'oidc' ? 'signed in' : credentialOf(c, secrets).secret) : ''}`
			const existing = clients.current.get(c.id)
			if (existing && existing.signature === signature) {
				if (reconnecting.current.delete(c.id)) existing.client.reconnect().catch(() => undefined)
				continue
			}
			reconnecting.current.delete(c.id)
			// another gateway or credential: the session of the old one ends
			if (existing) { existing.client.logout().catch(() => undefined); existing.client.close() }
			const credential = () => {
				const current = now.current.connections.find(x => x.id === c.id)
				return current && hasSecret(current, now.current.secrets) ? credentialOf(current, now.current.secrets) : undefined
			}
			const client = new ManagementClient(c.id, urlOf(c), credential, { invalid: t.invalid, unreachable: t.unreachable, needsKey: c.kind === 'oidc' ? t.notSignedIn : t.needsKey, sessionEnded: t.sessionEnded })
			client.subscribe(state => setStates(all => ({ ...all, [c.id]: state })))
			clients.current.set(c.id, { client, signature })
			for (const resolve of waiting.current.get(c.id) ?? []) resolve(client)
			waiting.current.delete(c.id)
			;(existing ? client.reconnect() : client.start()).catch(() => undefined)
		}
		for (const [id, { client }] of clients.current) {
			if (seen.has(id)) continue
			client.logout().catch(() => undefined)
			client.close()
			clients.current.delete(id)
			fetches.current.delete(id)
		}
	}, [connections, secrets, t])
	useEffect(() => () => { for (const { client } of clients.current.values()) client.close() }, [])
	const whos = useMemo(() => Object.fromEntries(Object.entries(states).map(([id, state]) => [id, state.who])), [states])
	// where the traces of each gateway are seen: its configuration tells it (observability.explore), not the connection
	const [explores, setExplores] = useState<Record<string, Explore | undefined>>({})
	const addresses = connections.map(c => `${c.id}|${urlOf(c)}`).join(',')
	useEffect(() => {
		let alive = true
		for (const c of connections) {
			getJson(apiOf(c), '/observability').then((o: { explore?: Explore }) => o?.explore, () => undefined)
				.then(explore => { if (alive) setExplores(e => ({ ...e, [c.id]: explore })) })
		}
		return () => { alive = false }
	}, [addresses])
	// what the administration of each gateway answers it doesn't have (501): its pages are not in the tree
	const [missing, setMissing] = useState<Record<string, string[]>>({})
	// with its permissions: after a reload they are known a moment after its name
	const signedIn = connections.filter(c => whos[c.id]).map(c => `${c.id}|${whos[c.id]?.name}|${whos[c.id]?.permissions.join(' ')}`).join(',')
	useEffect(() => {
		let alive = true
		for (const c of connections) {
			const client = whos[c.id] && clients.current.get(c.id)?.client
			if (!client) continue
			missingIn(client, whos[c.id]!.permissions).then(pages => { if (alive) setMissing(all => ({ ...all, [c.id]: pages })) }, () => undefined)
		}
		return () => { alive = false }
	}, [signedIn, addresses])
	// the users, the roles and the permissions of each gateway (with the action roles): the children of its Security
	const [security, setSecurity] = useState<Record<string, SecurityIndex>>({})
	const [adminRefresh, setAdminRefresh] = useState(0)
	const canRoles = connections.filter(c => whos[c.id]?.permissions.includes('roles')).map(c => c.id).join(',')
	const loadIndex = useCallback(async (id: string): Promise<void> => {
		const client = clients.current.get(id)?.client
		if (!client) return
		const index = await loadSecurity(client).catch(() => undefined)
		if (index) setSecurity(all => ({ ...all, [id]: index }))
	}, [])
	useEffect(() => { for (const id of canRoles.split(',').filter(Boolean)) loadIndex(id).catch(() => undefined) }, [canRoles, adminRefresh, loadIndex])
	// the storages of each gateway (with the action settings): the children of its Storages
	const [storagesBy, setStoragesBy] = useState<Record<string, string[]>>({})
	const canSettings = connections.filter(c => whos[c.id]?.permissions.includes('settings') && missing[c.id] && !missing[c.id].includes('settings')).map(c => c.id).join(',')
	const loadStoragesOf = useCallback(async (id: string): Promise<void> => {
		const client = clients.current.get(id)?.client
		const names = client && await loadStorages(client).catch(() => undefined)
		if (names) setStoragesBy(all => ({ ...all, [id]: names }))
	}, [])
	useEffect(() => { for (const id of canSettings.split(',').filter(Boolean)) loadStoragesOf(id).catch(() => undefined) }, [canSettings, adminRefresh, loadStoragesOf])
	// what the AI and Endpoints pages of a connection need: its management, the URLs of its transports, its credential
	const aiConnectionOf = (c: IdeConnection): AiConnection | undefined => {
		const client = clients.current.get(c.id)?.client
		return client && { client, management: urlOf(c), fixed: fixedOf(c), headers: () => headersOf(credentialOf(c, secrets)), credential: { kind: c.kind, header: c.header } }
	}
	// the endpoints each connection may use (its transports and its data permissions): the children of its Endpoints;
	// and the schemas with an MCP for it: the children of AI › MCP
	const [availableBy, setAvailableBy] = useState<Record<string, Available>>({})
	useEffect(() => {
		let alive = true
		const stops = connections.map(c => {
			const ai = whos[c.id] && aiConnectionOf(c)
			if (!ai) return undefined
			const read = () => { availableOf(ai).then(available => { if (alive) setAvailableBy(all => JSON.stringify(all[c.id]) === JSON.stringify(available) ? all : { ...all, [c.id]: available }) }, () => undefined) }
			read()
			// a schema added or removed: once for what comes together
			let timer: ReturnType<typeof setTimeout> | undefined
			const stop = ai.client.changes(() => { clearTimeout(timer); timer = setTimeout(read, 1000) })
			return () => { clearTimeout(timer); stop() }
		})
		return () => { alive = false; for (const stop of stops) stop?.() }
	}, [signedIn, addresses])
	// the tools opened in tabs (connection, source, name): kept in this tab of the browser, as its pages
	const [toolTabs, setToolTabs] = useState<{ id: string, source: ToolSource, name: string }[]>(() => read(tab, 'data-gateway-ide.ai.toolTabs', []))
	useEffect(() => { write(tab, 'data-gateway-ide.ai.toolTabs', toolTabs) }, [toolTabs])
	const toolKey = (id: string, source: ToolSource, name: string) => `admin:mcptool:${id}:${source}:${name}`
	const openTool = (id: string, source: ToolSource, name: string) => {
		setToolTabs(all => all.some(x => x.id === id && x.source === source && x.name === name) ? all : [...all, { id, source, name }])
		// the page exists once the state above is rendered
		setTimeout(() => openOf(toolKey(id, source, name)), 0)
	}
	// the resources opened in tabs (connection, source, URI), as the tools
	const [resourceTabs, setResourceTabs] = useState<{ id: string, source: ToolSource, uri: string }[]>(() => read(tab, 'data-gateway-ide.ai.resourceTabs', []))
	useEffect(() => { write(tab, 'data-gateway-ide.ai.resourceTabs', resourceTabs) }, [resourceTabs])
	const resourceKey = (id: string, source: ToolSource, uri: string) => `admin:mcpresource:${id}:${source}:${uri}`
	const openResource = (id: string, source: ToolSource, uri: string) => {
		setResourceTabs(all => all.some(x => x.id === id && x.source === source && x.uri === uri) ? all : [...all, { id, source, uri }])
		setTimeout(() => openOf(resourceKey(id, source, uri)), 0)
	}
	// the prompts opened in tabs (connection, source, name), as the tools
	const [promptTabs, setPromptTabs] = useState<{ id: string, source: ToolSource, name: string }[]>(() => read(tab, 'data-gateway-ide.ai.promptTabs', []))
	useEffect(() => { write(tab, 'data-gateway-ide.ai.promptTabs', promptTabs) }, [promptTabs])
	const promptKey = (id: string, source: ToolSource, name: string) => `admin:mcpprompt:${id}:${source}:${name}`
	const openPrompt = (id: string, source: ToolSource, name: string) => {
		setPromptTabs(all => all.some(x => x.id === id && x.source === source && x.name === name) ? all : [...all, { id, source, name }])
		setTimeout(() => openOf(promptKey(id, source, name)), 0)
	}
	/** a user, a role or a permission saved or removed: the tree and the pages read them again */
	const securityChanged = async (id: string) => { await loadIndex(id); setAdminRefresh(n => n + 1) }
	const storagesChanged = async (id: string) => { await loadStoragesOf(id); setAdminRefresh(n => n + 1) }
	const st = securityTextsOf(locale)
	const sx = settingsTextsOf(locale)
	const problems = useMemo(() => Object.fromEntries(Object.entries(states).map(([id, state]) => [id, state.problem ?? (state.expiring ? t.sessionExpiring : undefined)])), [states, t])
	const save = (existing: IdeConnection | undefined) => (connection: IdeConnection, secret: string) => {
		const id = existing?.id ?? `c${Date.now().toString(36)}`
		// a token of a login never stays beyond the tab
		const kept: IdeConnection = { ...connection, id, ...(connection.kind === 'oidc' ? { remember: false } : {}), secret: connection.kind !== 'oidc' && connection.remember && secret ? secret : undefined }
		setConnections(all => existing ? all.map(c => c.id === id ? kept : c) : [...all, kept])
		if (connection.kind !== 'oidc') setSecrets(s => ({ ...s, [id]: secret }))
		if (existing) reconnecting.current.add(id)
		if (!existing) openOf(`connection:${id}`)
	}
	const remove = (id: string) => {
		setConnections(all => all.filter(c => c.id !== id))
		setSecrets(s => { const n = { ...s }; delete n[id]; return n })
		setOidcTokens(s => { const n = { ...s }; delete n[id]; return n })
	}
	// OpenID Connect (docs/OIDC_LOGIN.md §2): the tokens of a login in the tab, its access token the secret of the connection
	const oidcSettingsOf = (c: IdeConnection): OidcSettings => ({ issuer: c.issuer ?? '', clientId: c.clientId ?? '', scopes: c.scopes })
	const keepTokens = (id: string, tokens: OidcTokens | undefined) => {
		setOidcTokens(all => { const n = { ...all }; if (tokens) n[id] = tokens; else delete n[id]; return n })
		setSecrets(s => { const n = { ...s }; if (tokens) n[id] = tokens.access; else delete n[id]; return n })
	}
	const oidcOf = (c: IdeConnection) => c.kind !== 'oidc' ? undefined : {
		user: oidcTokens[c.id]?.user,
		expiresAt: oidcTokens[c.id]?.expiresAt,
		signIn: async () => { keepTokens(c.id, await signIn(oidcSettingsOf(c))) },
		signOut: () => {
			const tokens = oidcTokens[c.id]
			keepTokens(c.id, undefined)
			if (tokens) oidcSignOut(oidcSettingsOf(c), tokens).catch(() => undefined)
		}
	}
	// a minute before its access token ends, the refresh token renews it; when it can't, sign in again
	useEffect(() => {
		const timers = Object.entries(oidcTokens).map(([id, tokens]) => {
			const c = connections.find(x => x.id === id)
			if (!c || c.kind !== 'oidc') return undefined
			return setTimeout(() => {
				renew(oidcSettingsOf(c), tokens).then(renewed => keepTokens(id, renewed), () => keepTokens(id, undefined))
			}, Math.max(5000, tokens.expiresAt - Date.now() - 60000))
		})
		return () => { for (const timer of timers) if (timer) clearTimeout(timer) }
	}, [oidcTokens, connections])
	/** the MCPs of a connection: that of its administration and one for each schema its credential may use */
	const mcpsOf = (id: string): ToolSource[] => ['admin', ...(availableBy[id]?.mcps ?? []).map((schema): ToolSource => `schema:${schema}`)]
	/**
	 * The administration of a gateway in its explorer (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1), by what its credential
	 * may do: its users, its security (how one comes in, its roles of the administration and its actions), its activity
	 * (sessions, the writes that wait), its observability, where it keeps its state, its tools
	 */
	const administrationOf = (c: IdeConnection): WorkspaceConnection['administration'] => {
		const who = whos[c.id]
		if (!who) return undefined
		const has = (p: string) => who.permissions.includes(p)
		const lacks = (page: string) => missing[c.id]?.includes(page)
		const icon = (I: React.FC<any>) => <I size={14} aria-hidden="true" />
		const page = (key: string, label: string, I: React.FC<any>, extra: Partial<AdministrationNode> = {}): AdministrationNode => ({ key, label, icon: icon(I), onOpen: () => openOf(`admin:${key}:${c.id}`), ...extra })
		const index = security[c.id]
		const nodes: AdministrationNode[] = []
		const settings = has('settings') && !!missing[c.id] && !lacks('settings')
		// how the gateway is; also where its administration is kept (the tab Persist), that has permissions of its own
		if (settings || has('roles') || has('persist')) nodes.push(page('settings', sx.settings, SlidersHorizontal))
		// who comes in and what they may do: the people and their roles, how they come in and who is in, and its own credentials
		nodes.push({
			key: 'security', label: st.security, icon: icon(Lock),
			children: [
				...(has('roles')
					? [
							page('users', st.users, Users, {
								actions: [{ label: st.addUser, icon: icon(Plus), onClick: () => openOf(`admin:user-new:${c.id}`) }],
								children: (index?.users ?? []).map(name => ({ key: `user:${name}`, label: name, icon: icon(User), onOpen: () => openOf(`admin:user:${c.id}:${name}`) }))
							}),
							page('adminroles', t.roles, UserCog, {
								actions: [{ label: st.addRole, icon: icon(Plus), onClick: () => openOf(`admin:adminrole-new:${c.id}`) }],
								children: (index?.adminRoles ?? []).map(name => ({ key: `adminrole:${name}`, label: name, icon: icon(UserCog), onOpen: () => openOf(`admin:adminrole:${c.id}:${name}`) }))
							}),
							// by schema, what the gateway adds to its roles of λORM (stages, actions, limits): no longer inside each schema,
							// whose roles are in its views
							{
								key: 'schemaroles', label: st.schemaRolesNode, icon: icon(Database),
								children: Object.entries(index?.schemas ?? {}).map(([schema, of]) => ({
									key: `schemaroles:${schema}`, label: schema || '/', icon: icon(Database), onOpen: () => openOf(`admin:schemaroles:${c.id}:${schema}`),
									actions: [{ label: st.addRole, icon: icon(Plus), onClick: () => openOf(`admin:schemarole-new:${c.id}:${schema}`) }],
									children: (of.roles.length ? of.roles : ['default']).map(name => ({ key: `schemarole:${schema}:${name}`, label: name, icon: icon(UserCog), onOpen: () => openOf(`admin:schemarole:${c.id}:${schema}:${name}`) }))
								}))
							},
							page('actions', st.permissions, ListChecks),
							page('access', t.authentication, KeyRound)
						]
					: []),
				page('sessions', t.sessions, MonitorDot),
				...(settings ? [page('variables', sx.variables, Variable)] : [])
			]
		})
		// where it keeps files
		if (settings) {
			nodes.push(page('storages', sx.storages, HardDrive, {
				actions: [{ label: sx.newStorage, icon: icon(Plus), onClick: () => openOf(`admin:storage-new:${c.id}`) }],
				children: (storagesBy[c.id] ?? []).map(name => ({ key: `storage:${name}`, label: name, icon: icon(HardDrive), onOpen: () => openOf(`admin:storage:${c.id}:${name}`) }))
			}))
		}
		// how it is used from outside. Endpoints: by the transports its credential may use; AI: the tools of its MCPs
		const ai = aiTextsOf(locale)
		nodes.push({
			key: 'interfaces', label: sx.interfaces, icon: icon(Plug),
			children: [
				page('endpoints', ai.endpoints, Network, { children: (availableBy[c.id]?.endpoints ?? []).map(kind => page(`endpoint-${kind}`, ai[kind], Cable)) }),
				{
					key: 'ai', label: ai.ai, icon: icon(Bot),
					children: [{ key: 'mcp', label: ai.mcp, icon: icon(Plug), children: mcpsOf(c.id).map(source => ({
						key: `mcp:${source}`, label: source === 'admin' ? t.administration : schemaOfSource(source) || '/', title: mcpName(ai, source), icon: icon(source === 'admin' ? ShieldCheck : Database),
						children: [
							page(`mcpconnection:${source}`, ai.connection, Cable),
							page(`mcptools:${source}`, ai.tools, Wrench),
							page(`mcpresources:${source}`, ai.resources, BookOpen),
							page(`mcpprompts:${source}`, ai.prompts, MessageSquareText)
						]
					})) }]
				}
			]
		})
		if (has('observability') && !lacks('observability')) {
			nodes.push({
				key: 'observability', label: t.obsTitle, icon: icon(BarChart3),
				children: [page('metrics', t.obsMetrics, BarChart3), page('logs', t.obsLogs, ScrollText), page('traces', t.obsTraces, Waypoints)]
			})
		}
		// not configuration but what waits for a decision: at hand, not inside another one
		if (!lacks('approvals')) nodes.push(page('approvals', t.approvals, ClipboardCheck))
		// the same, in the + of the bar
		const create = (schema?: string) => !has('roles')
			? []
			: [
					{ label: st.newUser, icon: icon(UserPlus), onClick: () => openOf(`admin:user-new:${c.id}`) },
					{ label: st.newKey, icon: icon(KeyRound), onClick: () => openOf(`admin:key-new:${c.id}`) },
					{ label: st.newAdminRole, icon: icon(ShieldPlus), onClick: () => openOf(`admin:adminrole-new:${c.id}`) },
					...(schema !== undefined && index?.schemas[schema]
						? [{ label: st.newSchemaRole.replace('{schema}', schema || '/'), icon: icon(UserCog), onClick: () => openOf(`admin:schemarole-new:${c.id}:${schema}`) }]
						: [])
				]
		return { title: t.administration, nodes, create }
	}
	const specs = useMemo(() => connections.map(c => {
		return {
			administration: administrationOf(c),
			id: c.id,
			name: c.name,
			description: urlOf(c),
			baseUrl: apiOf(c),
			// its session in every request (the credential only in its login), and a new login when it expires
			fetch: fetchOf(c.id),
			// its performance tests: run by the backend of the IDE, with its session
			performance: runnerOf(c),
			// the gateway says what changed: read at once; the polling, slower while its events come
			changes: clients.current.get(c.id)?.client.changes,
			// its session: a change of another session is announced (with who), one's own is not
			session: clients.current.get(c.id)?.client.session,
			// the link of an entity to its traces, when its gateway says where Grafana is
			tracesUrl: explores[c.id] ? (_schema: string, entity: string) => tracesOfEntity(explores[c.id]!, entity) : undefined,
			refreshMs: states[c.id]?.live ? 60000 : undefined,
			// what is saved without the gateway's workspaces: per gateway and per user of the credential
			workspaceKey: `${urlOf(c)}|${whos[c.id]?.name ?? c.user ?? ''}`,
			problem: problems[c.id],
			// its page (edit, test, remove): a click on its name
			onOpen: () => openOf(`connection:${c.id}`)
		}
	}), [connections, states, problems, whos, explores, missing, security, t, availableBy, locale, storagesBy])
	const pages = useMemo(() => withHelp({
		preferences: { title: t.preferences, icon: <Settings size={14} aria-hidden="true" />, render: () => <PreferencesPage /> },
		'connection:new': { title: t.newConnection, icon: <Plus size={14} aria-hidden="true" />, render: () => <ConnectionEditor secret="" onSave={save(undefined)} /> },
		...Object.fromEntries(connections.map(c => [`connection:${c.id}`, {
			title: `${t.connection}: ${c.name}`,
			icon: <Cable size={14} aria-hidden="true" />,
			of: { connection: c.id },
			render: () => <ConnectionEditor key={c.id} initial={c} secret={credentialOf(c, secrets).secret} who={whos[c.id]} problem={problems[c.id]} onSave={save(c)} onRemove={() => remove(c.id)}
				client={clients.current.get(c.id)?.client} oidc={oidcOf(c)} />
		}])),
		// its administration (the nodes of its explorer), with its session
		...Object.fromEntries(connections.flatMap(c => {
			const client = clients.current.get(c.id)?.client
			const who = whos[c.id]
			if (!client || !who) return []
			const of = (key: string, title: string, icon: React.ReactNode, render: () => React.ReactNode) => [`admin:${key}:${c.id}`, { title: `${title} · ${c.name}`, icon, of: { connection: c.id }, render }] as const
			const changed = () => { securityChanged(c.id).catch(() => undefined) }
			const index = security[c.id]
			const tab = (key: string, title: string, icon: React.ReactNode, render: () => React.ReactNode, schema?: string) => [key, { title: `${title} · ${c.name}`, icon, of: { connection: c.id, schema }, render }] as const
			const userIcon = <User size={14} aria-hidden="true" />
			const roleIcon = <UserCog size={14} aria-hidden="true" />
			// a tab of an earlier session, or of another version of the gateway
			const lacks = (page: string) => missing[c.id]?.includes(page)
			const notInGateway = (title: string) => <div className="dg-pane"><h2>{title}</h2><p className="dg-muted">{t.notInGateway}</p></div>
			const signal = (s: Signal, title: string, icon: React.ReactNode) => of(s, title, icon, () => lacks('observability') ? notInGateway(`${t.obsTitle}: ${title}`) : <ObservabilityPage key={`${c.id}:${s}`} client={client} signal={s} />)
			const schemas = Object.entries(index?.schemas ?? {})
			return [
				// its users and its roles of the administration
				of('users', st.users, <Users size={14} aria-hidden="true" />, () => <UsersPage client={client} refresh={adminRefresh} onOpen={name => openOf(`admin:user:${c.id}:${name}`)} onAdd={() => openOf(`admin:user-new:${c.id}`)} />),
				tab(`admin:user-new:${c.id}`, st.newUser, userIcon, () => <UserPage client={client} refresh={adminRefresh} onSaved={name => { securityChanged(c.id).then(() => openOf(`admin:user:${c.id}:${name}`), () => undefined) }} onRemoved={() => undefined} />),
				...(index?.users ?? []).map(name => tab(`admin:user:${c.id}:${name}`, `${st.userName}: ${name}`, userIcon, () => <UserPage key={name} client={client} name={name} refresh={adminRefresh} onSaved={changed} onRemoved={changed} />)),
				of('key-new', st.newKey, <KeyRound size={14} aria-hidden="true" />, () => <NewKeyPage client={client} users={index?.users ?? []} onCreated={changed} />),
				of('access', t.authentication, <KeyRound size={14} aria-hidden="true" />, () => <AccessPage client={client} />),
				of('adminroles', st.adminRoles, roleIcon, () => <AdminRolesPage client={client} refresh={adminRefresh} onOpen={name => openOf(`admin:adminrole:${c.id}:${name}`)} onAdd={() => openOf(`admin:adminrole-new:${c.id}`)} />),
				tab(`admin:adminrole-new:${c.id}`, st.newRole, roleIcon, () => <AdminRolePage client={client} refresh={adminRefresh} onSaved={name => { securityChanged(c.id).then(() => openOf(`admin:adminrole:${c.id}:${name}`), () => undefined) }} onRemoved={() => undefined} />),
				...(index?.adminRoles ?? []).map(name => tab(`admin:adminrole:${c.id}:${name}`, `${st.adminRoles}: ${name}`, roleIcon, () => <AdminRolePage key={name} client={client} name={name} refresh={adminRefresh} onSaved={changed} onRemoved={changed} />)),
				of('actions', st.actions, <ListChecks size={14} aria-hidden="true" />, () => <ActionsPage client={client} refresh={adminRefresh} />),
				// the roles of each schema
				...schemas.flatMap(([schema, x]) => [
					tab(`admin:schemaroles:${c.id}:${schema}`, `${st.roles} · ${schema || '/'}`, roleIcon, () => <SchemaRolesPage client={client} schema={schema} refresh={adminRefresh} onOpen={name => openOf(`admin:schemarole:${c.id}:${schema}:${name}`)} onAdd={() => openOf(`admin:schemarole-new:${c.id}:${schema}`)} />, schema),
					tab(`admin:schemarole-new:${c.id}:${schema}`, `${st.newRole} · ${schema || '/'}`, roleIcon, () => <SchemaRolePage client={client} schema={schema} refresh={adminRefresh} onSaved={name => { securityChanged(c.id).then(() => openOf(`admin:schemarole:${c.id}:${schema}:${name}`), () => undefined) }} onRemoved={() => undefined} />, schema),
					...x.roles.map(name => tab(`admin:schemarole:${c.id}:${schema}:${name}`, `${st.roleName}: ${schema || '/'}.${name}`, roleIcon, () => <SchemaRolePage key={`${schema}.${name}`} client={client} schema={schema} name={name} refresh={adminRefresh} onSaved={changed} onRemoved={changed} />, schema))
				]),
				// its settings, its storages and its variables
				of('settings', sx.settings, <SlidersHorizontal size={14} aria-hidden="true" />, () => <SettingsPage key={c.id} client={client} theme={dark ? 'dark' : 'light'} permissions={who.permissions.filter(p => p !== 'settings' || !lacks('settings'))} onChanged={() => { storagesChanged(c.id).catch(() => undefined) }} />),
				of('storages', sx.storages, <HardDrive size={14} aria-hidden="true" />, () => lacks('settings') ? notInGateway(sx.storages) : <StoragesPage client={client} refresh={adminRefresh} onOpen={name => openOf(`admin:storage:${c.id}:${name}`)} onAdd={() => openOf(`admin:storage-new:${c.id}`)} />),
				tab(`admin:storage-new:${c.id}`, sx.newStorage, <HardDrive size={14} aria-hidden="true" />, () => <StoragePage client={client} refresh={adminRefresh} onSaved={name => { storagesChanged(c.id).then(() => openOf(`admin:storage:${c.id}:${name}`), () => undefined) }} onRemoved={() => undefined} />),
				...(storagesBy[c.id] ?? []).map(name => tab(`admin:storage:${c.id}:${name}`, `Storage: ${name}`, <HardDrive size={14} aria-hidden="true" />, () => <StoragePage key={name} client={client} name={name} refresh={adminRefresh} onSaved={saved => { storagesChanged(c.id).then(() => { if (saved !== name) openOf(`admin:storage:${c.id}:${saved}`) }, () => undefined) }} onRemoved={() => { storagesChanged(c.id).catch(() => undefined) }} />)),
				of('variables', sx.variables, <Variable size={14} aria-hidden="true" />, () => lacks('settings') ? notInGateway(sx.variables) : <VariablesPage key={c.id} client={client} />),
				of('sessions', t.sessions, <Users size={14} aria-hidden="true" />, () => <div className="dg-pane"><h2>{t.sessions}</h2><SessionsPanel client={client} who={who} /></div>),
				of('approvals', t.approvals, <ClipboardCheck size={14} aria-hidden="true" />, () => lacks('approvals') ? notInGateway(t.approvals) : <div className="dg-pane"><h2>{t.approvals}</h2><ApprovalsPanel client={client} self={who.name} /></div>),
				// AI › MCP: each MCP with its connection, tools, resources and prompts; each of them opened, and the Endpoints
				...(() => {
					const ai = aiTextsOf(locale)
					const connection = aiConnectionOf(c)
					if (!connection) return []
					const theme = dark ? 'dark' : 'light'
					const nameOfMcp = (source: ToolSource) => source === 'admin' ? t.administration : schemaOfSource(source) || '/'
					return [
						...mcpsOf(c.id).flatMap(source => [
							of(`mcpconnection:${source}`, `${ai.mcp} ${nameOfMcp(source)}: ${ai.connection}`, <Cable size={14} aria-hidden="true" />, () => <McpConnectionPage key={source} connection={connection} source={source} theme={theme} />),
							of(`mcptools:${source}`, `${ai.mcp} ${nameOfMcp(source)}: ${ai.tools}`, <Wrench size={14} aria-hidden="true" />, () => <McpToolsPage key={source} connection={connection} source={source} onOpen={(from, name) => openTool(c.id, from, name)} />),
							of(`mcpresources:${source}`, `${ai.mcp} ${nameOfMcp(source)}: ${ai.resources}`, <BookOpen size={14} aria-hidden="true" />, () => <McpResourcesPage key={source} connection={connection} source={source} onOpen={(from, uri) => openResource(c.id, from, uri)} />),
							of(`mcpprompts:${source}`, `${ai.mcp} ${nameOfMcp(source)}: ${ai.prompts}`, <MessageSquareText size={14} aria-hidden="true" />, () => <McpPromptsPage key={source} connection={connection} source={source} onOpen={(from, name) => openPrompt(c.id, from, name)} />)
						]),
						...toolTabs.filter(x => x.id === c.id).map(x => tab(toolKey(c.id, x.source, x.name), `${x.name}${schemaOfSource(x.source) ? ` · ${schemaOfSource(x.source) || '/'}` : ''}`, <Wrench size={14} aria-hidden="true" />,
							() => <McpToolPage key={toolKey(c.id, x.source, x.name)} connection={connection} source={x.source} name={x.name} theme={theme} />)),
						...resourceTabs.filter(x => x.id === c.id).map(x => tab(resourceKey(c.id, x.source, x.uri), `${x.uri.replace(/^lambdaorm:\/\//, '')}${schemaOfSource(x.source) ? ` · ${schemaOfSource(x.source) || '/'}` : ''}`, <BookOpen size={14} aria-hidden="true" />,
							() => <McpResourcePage key={resourceKey(c.id, x.source, x.uri)} connection={connection} source={x.source} uri={x.uri} theme={theme} />)),
						...promptTabs.filter(x => x.id === c.id).map(x => tab(promptKey(c.id, x.source, x.name), `${x.name}${schemaOfSource(x.source) ? ` · ${schemaOfSource(x.source) || '/'}` : ''}`, <MessageSquareText size={14} aria-hidden="true" />,
							() => <McpPromptPage key={promptKey(c.id, x.source, x.name)} connection={connection} source={x.source} name={x.name} theme={theme} />)),
						of('endpoints', ai.endpoints, <Network size={14} aria-hidden="true" />, () => <EndpointsPage connection={connection} onOpen={kind => openOf(`admin:endpoint-${kind}:${c.id}`)} onTry={kind => openOf(`admin:console-${kind}:${c.id}`)} />),
						...ENDPOINT_KINDS.flatMap(kind => [
							of(`endpoint-${kind}`, ai[kind], <Cable size={14} aria-hidden="true" />, () => <EndpointPage key={kind} connection={connection} kind={kind} theme={theme} onTry={() => openOf(`admin:console-${kind}:${c.id}`)} />),
							of(`console-${kind}`, `${ai[kind]}: ${ai.tryIt}`, <Play size={14} aria-hidden="true" />, () => <EndpointConsole key={kind} connection={connection} kind={kind} theme={theme} />)
						])
					]
				})(),
				signal('metrics', t.obsMetrics, <BarChart3 size={14} aria-hidden="true" />),
				signal('logs', t.obsLogs, <ScrollText size={14} aria-hidden="true" />),
				signal('traces', t.obsTraces, <Waypoints size={14} aria-hidden="true" />)
			]
		})),
	}), [connections, secrets, whos, problems, t, dark, oidcTokens, missing, security, adminRefresh, availableBy, toolTabs, resourceTabs, promptTabs, locale, storagesBy])
	// where the IDE was (its tabs across the connections): in this browser; its active tab, told to the gateways as what
	// the person is looking at (session.activity)
	const session = useMemo(() => {
		const browser = new BrowserSessionStore('data-gateway-ide.session')
		return {
			load: () => browser.load(),
			save: (state: unknown) => {
				const kept = state as { tabs?: { kind: string, title: string, schema?: string }[], active?: number } | undefined
				const active = kept?.tabs?.[kept.active ?? -1]
				if (active) for (const { client } of clients.current.values()) client.activity({ schema: active.schema, tab: `${active.kind}: ${active.title}` })
				return browser.save(state)
			}
		}
	}, [])
	return (
		<div className="dg-page">
			<Workspace connections={specs} theme={dark ? 'dark' : 'light'} locale={locale} culture={culture} pages={pages} openPage={openPage} session={session} files={files}
				connectionsHeading={{
					title: t.connections,
					lead: <AppMenu onPreferences={() => openOf('preferences')} />
				}}
				newItems={[{ label: t.newConnection, icon: <Plug size={16} aria-hidden="true" />, onClick: () => openOf('connection:new') }]} />
		</div>
	)
}
