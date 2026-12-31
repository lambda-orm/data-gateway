import React, { useEffect, useRef, useState } from 'react'
import { Steps } from '@lambdaorm/ui'
import { Cable, ClipboardCheck, PlugZap, ShieldCheck, TriangleAlert, Variable as VariableIcon } from 'lucide-react'
import { apiOf, IdeConnection, problemOf, urlOf } from './connections'
import { connectionWizardTextsOf } from './connectionWizardTexts'
import { ManagementClient, missingIn } from './management'
import { OidcTokens, signIn } from './oidc'
import { forbiddenTarget, unreachable } from './proxy'
import { fill, useRead, useTexts, Variables, VaultState } from './settingsShared'
import { Card, RepositoryTab, SourceStep, VaultTab } from './settingsSources'
import { CredentialFields, getJson, usePrefs, Who } from './shared'

/*
 * A new connection, step by step, in a tab: where the gateway is, who one is there (tested: the next steps are read with
 * that session), its vault and the repository of its configuration (seen, or set when it has none), its variables, and a
 * summary. The connection is kept at the end; the vault and the repository are saved in the gateway in their steps, in
 * that order: the credential of the repository may be in the vault.
 */

type Step = 'gateway' | 'access' | 'vault' | 'repository' | 'variables' | 'summary'
/** what the gateway says of itself to this credential, once it enters */
interface Entered { client: ManagementClient, who: Who, version?: string, has: { vault: boolean, repository: boolean, variables: boolean } }

const NEW: IdeConnection = { id: '', name: '', protocol: 'http', address: '', kind: 'apikey', header: 'X-Api-Key', user: '', remember: false }
const isLocal = (address: string) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/i.test(address.trim())

export const ConnectionWizard: React.FC<{ dark: boolean, onDone: (connection: IdeConnection, secret: string, tokens?: OidcTokens) => void, onCancel: () => void }> = ({ dark, onDone, onCancel }) => {
	const { t, locale } = usePrefs()
	const w = connectionWizardTextsOf(locale)
	const s = useTexts()
	const [step, setStep] = useState<Step>('gateway')
	const [draft, setDraft] = useState<IdeConnection>(NEW)
	const [secret, setSecret] = useState('')
	const [tokens, setTokens] = useState<OidcTokens>()
	const [version, setVersion] = useState<string>()
	const [entered, setEntered] = useState<Entered>()
	const [source, setSource] = useState<SourceStep>()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	// its session ends with the wizard: the connection opens its own
	const open = useRef<ManagementClient>()
	const alive = useRef(true)
	const leave = () => {
		const client = open.current
		open.current = undefined
		client?.logout().catch(() => undefined)
		client?.close()
	}
	useEffect(() => { alive.current = true; return () => { alive.current = false; leave() } }, [])

	const credential = { kind: draft.kind, header: draft.header, user: draft.user, secret: draft.kind === 'oidc' ? tokens?.access ?? '' : secret }
	/** another gateway or another credential: what was read is of the one before */
	const forget = () => { leave(); setEntered(undefined); setError(undefined) }
	const set = (patch: Partial<IdeConnection>) => { setDraft({ ...draft, ...patch }); forget() }
	const attempt = async (task: () => Promise<void>) => {
		setBusy(true)
		setError(undefined)
		try { await task() } catch (e) { setError(problemOf(e, t)) } finally { setBusy(false) }
	}
	const reach = () => attempt(async () => {
		// a gateway that answers something else is there: who enters says the rest
		const found = await getJson(apiOf(draft), '/version').catch((e: any) => { if (unreachable(e) || forbiddenTarget(e)) throw e; return undefined })
		setVersion(found?.version)
		setStep('access')
	})
	const enter = async (): Promise<Entered> => {
		if (entered) return entered
		leave()
		const client = new ManagementClient(`new-${Date.now().toString(36)}`, urlOf(draft), () => credential, { invalid: t.invalid, unreachable: t.unreachable, needsKey: t.needsKey, sessionEnded: t.sessionEnded })
		open.current = client
		const who = await client.login()
		const lacks = await missingIn(client, who.permissions)
		const sees = who.permissions.includes('settings') && !lacks.includes('settings')
		// a gateway of before doesn't have some of them
		const has = async (path: string) => sees && !!(await client.fetch(`${client.base}/admin/settings/${path}`).catch(() => undefined))?.ok
		const [vault, repository, variables] = await Promise.all([has('vault'), has('repository'), has('variables')])
		const found = { client, who, version, has: { vault, repository, variables } }
		if (!alive.current || open.current !== client) { client.logout().catch(() => undefined); client.close() } else setEntered(found)
		return found
	}
	const login = () => attempt(async () => { setTokens(await signIn({ issuer: draft.issuer ?? '', clientId: draft.clientId ?? '', scopes: draft.scopes })); forget() })
	const finish = () => { leave(); onDone({ ...draft, name: draft.name.trim() }, secret, tokens) }

	const stepsOf = (e: Entered | undefined): Step[] => ['gateway', 'access', ...(e ? [...(['vault', 'repository', 'variables'] as const).filter(x => e.has[x]), 'summary' as const] : [])]
	const steps = stepsOf(entered)
	const labels: Record<Step, string> = { gateway: 'Gateway', access: s.access, vault: s.vault, repository: s.repository, variables: s.variables, summary: w.stepSummary }
	const go = (to: Step) => { setError(undefined); setSource(undefined); setStep(to) }
	const at = steps.indexOf(step)
	const isSource = step === 'vault' || step === 'repository'
	const ready: Record<Step, boolean> = {
		gateway: !!draft.name.trim() && !!draft.address.trim(),
		access: draft.kind === 'none' || (draft.kind === 'oidc' ? !!tokens : !!secret && (draft.kind !== 'basic' || !!draft.user.trim())),
		vault: !!source && !source.busy && (!source.changed || source.valid),
		repository: !!source && !source.busy && (!source.changed || source.valid),
		variables: true,
		summary: true
	}
	const next = async () => {
		if (step === 'gateway') return reach()
		if (step === 'access') return attempt(async () => { go(stepsOf(await enter())[2]) })
		if (step === 'summary') return finish()
		if (isSource && source?.changed && !await source.save()) return undefined
		return go(steps[at + 1])
	}
	const canNext = !busy && ready[step]
	return (
		<div className={`dg-wizard lw-source-wizard lw-workbench lw-${dark ? 'dark' : 'light'}`}>
			<h3>{t.newConnection}{draft.name.trim() && ` · ${draft.name.trim()}`}</h3>
			<div className="lw-wizard-head">
				<Steps steps={steps.map(id => ({ id, label: labels[id] }))} current={step} open={!entered} disabled={busy || source?.busy} onBack={id => go(id as Step)} />
				<div className="lw-form-actions">
					<button type="button" onClick={onCancel}>{t.cancel}</button>
					<button type="button" disabled={busy || source?.busy || at <= 0} onClick={() => go(steps[at - 1])}>{w.back}</button>
					<button type="button" className="lw-primary" disabled={!canNext} onClick={() => { void next() }}>{busy ? t.checking : step === 'summary' ? w.finish : isSource && source?.changed ? w.saveNext : w.next}</button>
				</div>
			</div>
			{error && (
				<div className="dg-error" role="alert">{error}{' '}
					{(step === 'gateway' || step === 'access') && <button type="button" className="lw-link" disabled={!ready.gateway || (draft.kind === 'oidc' && !(draft.issuer && draft.clientId))} onClick={finish}>{w.addAnyway}</button>}
				</div>
			)}
			<div className="lw-source-wizard-body">
				{(step === 'gateway' || step === 'access') && (
					<form className="dg-source" aria-label={labels[step]} onSubmit={e => { e.preventDefault(); if (canNext) void next() }}>
						{step === 'gateway' && (
							<Card icon={Cable} title="Gateway">
								<div className="dg-source-body dg-form">
									<p>{w.gatewayNote}</p>
									<label>{t.connectionName}<input aria-label={t.connectionName} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="local" autoFocus /></label>
									<label>{t.protocol}
										<select aria-label={t.protocol} value={draft.protocol} onChange={e => set({ protocol: e.target.value as 'http' | 'https' })}>
											<option value="http">REST · http</option>
											<option value="https">REST · https</option>
										</select>
									</label>
									<label>{t.address}<input aria-label={t.address} value={draft.address} onChange={e => set({ address: e.target.value })} placeholder="host:port/base-path" spellCheck={false} /></label>
									{draft.protocol === 'http' && !!draft.address.trim() && !isLocal(draft.address) && <p role="note" className="dg-wizard-warning"><TriangleAlert size={14} /> {w.plainHttp}</p>}
									<details className="dg-advanced">
										<summary>{t.publicUrls}</summary>
										<span className="dg-muted">{t.publicUrlsNote}</span>
										{([['restUrl', t.restUrl, 'http://host:port'], ['webSocketUrl', t.webSocketUrl, 'ws://host:port'], ['mcpUrl', t.mcpUrl, 'http://host:port']] as const).map(([key, label, placeholder]) => (
											<label key={key}>{label}<input aria-label={label} value={draft[key] ?? ''} onChange={e => setDraft({ ...draft, [key]: e.target.value || undefined })} placeholder={placeholder} spellCheck={false} /></label>
										))}
									</details>
								</div>
							</Card>
						)}
						{step === 'access' && (
							<>
								<Card icon={ShieldCheck} title={s.access}>
									<div className="dg-source-body dg-form">
										<p>{w.accessNote}</p>
										<CredentialFields allowOidc credential={{ ...credential, secret }} onChange={patch => { if (patch.secret !== undefined) { setSecret(patch.secret); forget() } else { setTokens(undefined); set(patch as Partial<IdeConnection>) } }} />
										{draft.kind === 'oidc' && (
											<>
												<label>{t.issuer}<input aria-label={t.issuer} value={draft.issuer ?? ''} onChange={e => { setTokens(undefined); set({ issuer: e.target.value.trim() || undefined }) }} placeholder="https://idp.example.com/realms/shop" spellCheck={false} /></label>
												<label>{t.clientId}<input aria-label={t.clientId} value={draft.clientId ?? ''} onChange={e => { setTokens(undefined); set({ clientId: e.target.value.trim() || undefined }) }} placeholder="data-gateway-ide" spellCheck={false} /></label>
												<label>{t.scopes}<input aria-label={t.scopes} value={draft.scopes ?? ''} onChange={e => { setTokens(undefined); set({ scopes: e.target.value || undefined }) }} placeholder="openid profile" spellCheck={false} /></label>
												<p>{t.oidcNote}</p>
												<span className="dg-form-actions"><button type="button" disabled={busy || !draft.issuer || !draft.clientId} onClick={() => { void login() }}>{t.signIn}</button>{tokens?.user && <span className="dg-ok">{tokens.user}</span>}</span>
											</>
										)}
										{draft.kind !== 'none' && draft.kind !== 'oidc' && <label className="dg-check"><input type="checkbox" checked={draft.remember} onChange={e => setDraft({ ...draft, remember: e.target.checked })} /> {t.rememberKey}</label>}
									</div>
								</Card>
								<section className="dg-card">
									<div className="dg-source-foot" style={{ borderTop: 0 }}>
										<code>{urlOf(draft)}{version && ` · data-gateway ${version}`}</code>
										<button type="button" disabled={!canNext} onClick={() => { void attempt(async () => { await enter() }) }}><PlugZap size={15} />{t.test}</button>
									</div>
									{entered && <div className="dg-source-said" style={{ paddingTop: 14 }}><div className="dg-ok" role="status">{t.connectedAs.replace('{name}', entered.who.name)}</div></div>}
								</section>
							</>
						)}
						<button type="submit" hidden disabled={!canNext} />
					</form>
				)}
				{entered && step === 'vault' && <VaultTab client={entered.client} onChanged={() => undefined} step={setSource} />}
				{entered && step === 'repository' && <RepositoryTab client={entered.client} onChanged={() => undefined} step={setSource} />}
				{entered && step === 'variables' && <VariablesStep client={entered.client} />}
				{entered && step === 'summary' && <Summary entered={entered} connection={draft} />}
			</div>
		</div>
	)
}

const missingOf = (variables: Variables) => [...new Set(variables.variables.filter(v => !v.from).map(v => v.name))]
const countOf = (variables: Variables) => new Set(variables.variables.map(v => v.name)).size

/** The variables of its configuration and its schemas: whether each one has a value, and where it comes from */
const VariablesStep: React.FC<{ client: ManagementClient }> = ({ client }) => {
	const { locale } = usePrefs()
	const w = connectionWizardTextsOf(locale)
	const s = useTexts()
	const { value, error, reload } = useRead<Variables>(client, '/settings/variables')
	const missing = value ? missingOf(value) : []
	const from = (v: Variables['variables'][number]) => v.from === 'vault' ? s.vault : v.from === 'file' ? s.fromFile : v.from === 'environment' ? s.fromEnvironment : v.from === '.env' ? s.fromDotEnv : s.notSet
	return (
		<div className="dg-source">
			{error && <div className="dg-error" role="alert">{error}</div>}
			{value && (
				<Card icon={VariableIcon} title={s.variables}>
					<div className="dg-source-body">
						<p className={missing.length ? 'dg-wizard-warning' : 'dg-ok'} role="status">{missing.length ? <><TriangleAlert size={14} /> {fill(w.variablesMissing, { names: missing.join(', ') })}</> : fill(w.variablesGiven, { count: String(countOf(value)) })}</p>
						<div className="dg-table-scroll">
							<table className="dg-table" aria-label={s.variables}>
								<tbody>
									{[...value.variables].sort((a, b) => Number(!!a.from) - Number(!!b.from)).map(v => (
										<tr key={`${v.schema}|${v.name}`}><td><code>{v.name}</code></td><td className="dg-muted">{v.schema === null ? s.configuration : v.schema || '/'}</td><td className={v.from ? '' : 'dg-error'}>{from(v)}</td></tr>
									))}
								</tbody>
							</table>
						</div>
						<span className="dg-form-actions"><button type="button" onClick={reload}>{s.refresh}</button></span>
					</div>
				</Card>
			)}
		</div>
	)
}

interface Information { vault?: VaultState | null, repository?: { place?: string, url: string } | null, storages: number, restart: string[], plainSecrets: string[] }

const Summary: React.FC<{ entered: Entered, connection: IdeConnection }> = ({ entered: { client, who, version, has }, connection }) => {
	const { t, locale } = usePrefs()
	const w = connectionWizardTextsOf(locale)
	const s = useTexts()
	const sees = has.vault || has.repository || has.variables
	const { value: info } = useRead<Information>(client, sees ? '/settings' : undefined)
	const { value: variables } = useRead<Variables>(client, has.variables ? '/settings/variables' : undefined)
	const [schemas, setSchemas] = useState<{ path: string, status: string }[]>()
	useEffect(() => {
		let alive = true
		client.fetch(`${client.base}/schemas`).then(r => r.ok ? r.json() : []).then(found => { if (alive) setSchemas(Array.isArray(found) ? found : []) }, () => undefined)
		return () => { alive = false }
	}, [client])
	const missing = variables ? missingOf(variables) : []
	const rows: [string, React.ReactNode][] = [
		[t.connectionName, connection.name.trim()],
		[t.address, <><code>{urlOf(connection)}</code>{version && ` · data-gateway ${version}`}</>],
		[w.identity, who.name],
		...(connection.kind === 'none' || connection.kind === 'oidc' ? [] : [[w.keyKept, connection.remember ? w.keyRemembered : w.keyOfTab] as [string, string]]),
		...(info && has.vault ? [[s.vault, info.vault ? <><code>{info.vault.place}</code> · {fill(s.vaultVariables, { count: String(info.vault.variables) })}</> : s.none] as [string, React.ReactNode]] : []),
		...(info && has.repository ? [[s.repository, info.repository ? <code>{info.repository.place ?? info.repository.url}</code> : s.none] as [string, React.ReactNode]] : []),
		...(variables ? [[s.variables, missing.length ? <span className="dg-wizard-warning"><TriangleAlert size={14} /> {fill(w.variablesMissing, { names: missing.join(', ') })}</span> : fill(w.variablesGiven, { count: String(countOf(variables)) })] as [string, React.ReactNode]] : []),
		...(info ? [[s.storages, info.storages] as [string, React.ReactNode]] : []),
		...(schemas ? [[s.schemas, schemas.length ? schemas.map(x => <div key={x.path}>{x.path || '/'} <span className="dg-muted">{x.status}</span></div>) : w.noSchemas] as [string, React.ReactNode]] : [])
	]
	return (
		<div className="dg-source">
			<Card icon={ClipboardCheck} title={w.stepSummary}>
				<div className="dg-source-body">
					<dl className="dg-source-given" aria-label={w.stepSummary}>{rows.map(([label, value]) => <React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl>
					{!sees && <p role="note">{w.notSeen}</p>}
					{!!info?.restart.length && <p role="note" className="dg-wizard-warning"><TriangleAlert size={14} /> {fill(s.restart, { names: info.restart.join(', ') })}</p>}
					{!!info?.plainSecrets.length && <p role="note" className="dg-wizard-warning"><TriangleAlert size={14} /> {fill(s.plainSecrets, { names: info.plainSecrets.join(', ') })}</p>}
					<p>{w.summaryNote}</p>
				</div>
			</Card>
		</div>
	)
}
