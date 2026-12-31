import React, { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, FolderCog, Info, KeyRound, Link2, Lock, Pencil, PlugZap, Rocket, ShieldCheck } from 'lucide-react'
import { ManagementClient } from './management'
import { PageTools, useItemActions } from './pageBar'
import { call, fill, Said, Tested, useRead, useTexts, useVariableNames, useWork, VaultState, Written } from './settingsShared'
import { SettingsTexts } from './settingsTexts'

/*
 * Where the gateway takes its things from (docs/SETTINGS.md): the repository of its configuration and the vault of its
 * variables. The same form: a card for the type, one for its connection, one for the access, and what to give to a gateway
 * that starts for the first time.
 */

type Draft = Record<string, string | number | boolean | undefined>
interface SourceField {
	key: string
	label: string
	placeholder?: string
	check?: boolean
	needed?: boolean
	/** one of these is enough */
	oneOf?: boolean
	/** a credential: it is written as a variable */
	secret?: boolean
	/** in the card of the access */
	access?: boolean
}

const textIn = (value: Draft[string]) => typeof value === 'boolean' ? '' : String(value ?? '').trim()
const isOn = (value: Draft[string]) => value === true || value === 'true'
const isFilled = (fields: SourceField[], draft: Draft) =>
	fields.every(f => !f.needed || !!textIn(draft[f.key])) && (!fields.some(f => f.oneOf) || fields.some(f => f.oneOf && !!textIn(draft[f.key])))

// ─── the pieces of the form ─────────────────────────────────────────────────

export const Card: React.FC<{ icon: typeof Lock, title: string, badge?: React.ReactNode, children: React.ReactNode }> = ({ icon: Icon, title, badge, children }) => (
	<section className="dg-card">
		<div className="dg-source-head"><Icon size={16} /><h3>{title}</h3>{badge}</div>
		{children}
	</section>
)

const Choice: React.FC<{ label: string, value: string, options: [string, string][], disabled?: boolean, onChange: (value: string) => void }> = ({ label, value, options, disabled, onChange }) => {
	const id = useId()
	return (
		<div className="dg-source-row">
			<label htmlFor={id}>{label}</label>
			<select id={id} aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>
		</div>
	)
}

const Switch: React.FC<{ label: string, note?: string, value: boolean, disabled?: boolean, onChange: (value: boolean) => void }> = ({ label, note, value, disabled, onChange }) => (
	<label className="dg-source-check"><input type="checkbox" aria-label={label} checked={value} disabled={disabled} onChange={e => onChange(e.target.checked)} /><span>{label}</span>{note && <small>{note}</small>}</label>
)

/** variables: the names that have a value, to suggest them */
const Input: React.FC<{ field: SourceField, value: string, variables?: string[], disabled?: boolean, onChange: (value: string) => void }> = ({ field, value, variables, disabled, onChange }) => {
	const id = useId()
	const input = (
		<input id={id} aria-label={field.label} aria-required={field.needed} value={value} placeholder={field.placeholder} disabled={disabled} spellCheck={false} autoComplete="off"
			list={field.secret ? `${id}-names` : undefined} onChange={e => onChange(e.target.value)} />
	)
	return (
		<div className="dg-source-row">
			<label htmlFor={id}>{field.label}{field.needed && <i aria-hidden="true"> *</i>}</label>
			{field.secret
				? <span className="dg-source-secret"><KeyRound size={14} />{input}<datalist id={`${id}-names`}>{variables?.map(name => <option key={name} value={`$${name}`} />)}</datalist></span>
				: input}
		</div>
	)
}

const Fields: React.FC<{ fields: SourceField[], draft: Draft, variables?: string[], disabled?: boolean, set: (key: string, value: string | boolean) => void }> = ({ fields, draft, variables, disabled, set }) => (
	<>
		{fields.map(f => f.check
			? <Switch key={f.key} label={f.label} value={isOn(draft[f.key])} disabled={disabled} onChange={value => set(f.key, value)} />
			: <Input key={f.key} field={f} value={textIn(draft[f.key])} variables={variables} disabled={disabled} onChange={value => set(f.key, value)} />)}
	</>
)

const Foot: React.FC<{ place: string, busy: boolean, valid: boolean, onTest: () => void, errors: (string | undefined)[], notice?: string }> = ({ place, busy, valid, onTest, errors, notice }) => {
	const s = useTexts()
	return (
		<section className="dg-card">
			<div className="dg-source-foot" style={{ borderTop: 0 }}>
				<code>{place}</code>
				<button type="button" disabled={busy || !valid} onClick={onTest}><PlugZap size={15} />{s.test}</button>
			</div>
			<div className="dg-source-said" style={errors.some(Boolean) || notice ? { paddingTop: 14 } : undefined}><Said errors={errors} notice={notice} /></div>
		</section>
	)
}

/** When it is changed here and when it isn't, with the case of this gateway marked */
const WhereChanged: React.FC<{ given: boolean, there: string, here: string }> = ({ given, there, here }) => {
	const s = useTexts()
	const row = (Icon: typeof Lock, text: string, own: boolean) => (
		<li className={own ? 'dg-own' : undefined} aria-current={own ? 'true' : undefined}><Icon size={15} /><span>{text}{own && <> <b>← {s.thisGateway}</b></>}</span></li>
	)
	return <Card icon={Info} title={s.whereChanged}><ul className="dg-source-where">{row(Lock, there, given)}{row(Pencil, here, !given)}</ul></Card>
}
/** What the deployment gives, only to see it: it isn't changed here */
const Given: React.FC<{ icon: typeof Lock, title: string, badge?: React.ReactNode, rows: [string, string][] }> = ({ icon, title, badge, rows }) => {
	const s = useTexts()
	return (
		<Card icon={icon} title={title} badge={badge ?? <span className="dg-badge dg-locked"><Lock size={13} />{s.givenOnly}</span>}>
			<div className="dg-source-body">
				<dl className="dg-source-given" aria-label={title}>{rows.map(([label, value]) => <React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl>
			</div>
		</Card>
	)
}
/** The fields that have a value, with it; a credential is the name of its variable */
const rowsOf = (fields: SourceField[], draft: Draft): [string, string][] =>
	fields.filter(f => f.check ? isOn(draft[f.key]) : !!textIn(draft[f.key])).map(f => [f.label, f.check ? '✓' : textIn(draft[f.key])])

/** One of them as a step of the wizard of a connection: whether there is one, what is being written, and how it is saved */
export interface SourceStep { there: boolean, setting: boolean, changed: boolean, valid: boolean, busy: boolean, save: () => Promise<boolean> }

const useStep = (step: ((state: SourceStep) => void) | undefined, state: Omit<SourceStep, 'save'>, save: () => Promise<boolean>) => {
	const last = useRef(save)
	last.current = save
	useEffect(() => { step?.({ ...state, save: () => last.current() }) }, [step, state.there, state.setting, state.changed, state.valid, state.busy])
}

/** There is none: to go on without it, or to set it now */
const Offer: React.FC<{ label: string, none: [string, string], set: [string, string], setting: boolean, onChange: (setting: boolean) => void }> = ({ label, none, set, setting, onChange }) => (
	<div className="lw-origins" role="group" aria-label={label}>
		{([[false, none, Check], [true, set, Pencil]] as const).map(([value, [title, text], Icon]) => (
			<button key={title} type="button" aria-label={title} aria-pressed={setting === value} className={setting === value ? 'lw-active' : ''} onClick={() => onChange(value)}>
				<Icon size={20} /><span><strong>{title}</strong><span className="lw-type">{text}</span></span>
			</button>
		))}
	</div>
)

// ─── the first start ────────────────────────────────────────────────────────

const variableOf = (prefix: string, key: string) => prefix + key.replace(/[A-Z]/g, c => `_${c}`).toUpperCase()
const quoted = (value: string) => /^[\w./:@-]*$/.test(value) ? value : `'${value}'`

/** What the deployment gives a gateway without files, as a file of variables (.env) */
export const firstStartOf = (vault: Written | undefined, repository: Written | undefined, s: SettingsTexts): string => {
	const lines: string[] = []
	const isSecret = (value: unknown) => typeof value === 'string' && /^\$\{?\w+\}?$/.test(value.trim())
	const add = (prefix: string, written: Written, without: string[], secret: (name: string, value: string) => string[]) => {
		for (const [key, value] of Object.entries(written)) {
			if (without.includes(key) || value === undefined || value === null || value === '' || value === false) continue
			const name = variableOf(prefix, key)
			if (isSecret(value)) lines.push(...secret(name, String(value).trim()))
			else lines.push(`${name}=${quoted(String(value))}`)
		}
	}
	if (vault) {
		lines.push('# Vault')
		// what opens the vault can't be in it
		add('DATA_GATEWAY_VAULT_', vault, [], (name, value) => [`# ${fill(s.valueOf, { name: value })}`, `${name}=`])
		lines.push('')
	}
	if (repository) {
		lines.push(`# ${s.repository}`)
		add('DATA_GATEWAY_REPOSITORY_', repository, ['loadOnStart'], (name, value) => vault
			? [`# ${fill(s.inVaultOrHere, { name: value })}`, `${name}='${value}'`]
			: [`# ${fill(s.valueOf, { name: value })}`, `${name}=`])
	}
	return lines.join('\n').trim()
}

const FirstStart: React.FC<{ vault?: Written, repository?: Written }> = ({ vault, repository }) => {
	const s = useTexts()
	const [copied, setCopied] = useState(false)
	const text = firstStartOf(vault, repository, s)
	useEffect(() => setCopied(false), [text])
	return (
		<section className="dg-card">
			<details>
				<summary className="dg-source-head"><Rocket size={16} /><h3>{s.firstStart}</h3><ChevronRight size={16} className="dg-source-turn" /></summary>
				<div className="dg-source-body">
					<p>{s.firstStartNote}</p>
					<pre aria-label={s.firstStart}>{text}</pre>
					<span className="dg-source-with"><span /><button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => setCopied(true)) }}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? s.copied : s.copyAll}</button></span>
				</div>
			</details>
		</section>
	)
}

// ─── the repository of the configuration ────────────────────────────────────

type RepositoryType = 'git' | 'spring-cloud-config' | 's3' | 'azure-blob' | 'google-cloud-storage' | 'ftp' | 'sftp' | 'directory'

const REPOSITORIES: [RepositoryType, string][] = [
	['git', 'Git'], ['spring-cloud-config', 'Spring Cloud Config'], ['s3', 'Amazon S3 (MinIO, R2…)'], ['azure-blob', 'Azure Blob Storage'],
	['google-cloud-storage', 'Google Cloud Storage'], ['ftp', 'FTP'], ['sftp', 'SFTP']
]

/** What each type has to be filled in; what every one has (compress, encrypt, load on start) is beside the type */
const repositoryFields = (type: RepositoryType, s: SettingsTexts): SourceField[] => {
	const folder: SourceField = { key: 'folder', label: s.folder, placeholder: 'gateways/production' }
	const secret = (key: string, label: string, placeholder: string, more: Partial<SourceField> = {}): SourceField => ({ key, label, placeholder, secret: true, access: true, ...more })
	const user = (key: string, placeholder: string, needed = false): SourceField => ({ key, label: s.user, placeholder, needed, access: true })
	switch (type) {
	case 'git':
		return [{ key: 'url', label: 'URL', placeholder: 'https://github.com/acme/gateway.git', needed: true }, { key: 'branch', label: s.branch, placeholder: 'main' }, folder, user('username', 'git'), secret('password', s.passwordVariable, '$GIT_TOKEN')]
	case 'spring-cloud-config':
		return [
			{ key: 'url', label: 'URL', placeholder: 'https://config.acme.com', needed: true }, { key: 'application', label: 'Application', placeholder: 'data-gateway', needed: true },
			{ key: 'profile', label: 'Profile', placeholder: 'default' }, { key: 'label', label: 'Label', placeholder: 'main' }, folder, user('username', 'user'), secret('password', s.passwordVariable, '$CONFIG_PASSWORD')
		]
	case 's3':
		return [
			{ key: 'bucket', label: 'Bucket', placeholder: 'acme-config', needed: true }, { key: 'region', label: 'Region', placeholder: 'eu-west-1' }, folder,
			{ key: 'endpoint', label: 'Endpoint', placeholder: 'https://minio.acme.com' }, { key: 'pathStyle', label: 'Path style', check: true },
			{ key: 'accessKeyId', label: 'Access key ID', placeholder: '$S3_KEY', access: true }, secret('secretAccessKey', 'Secret access key', '$S3_SECRET'), secret('sessionToken', 'Session token', '$S3_SESSION')
		]
	case 'azure-blob':
		return [
			{ key: 'account', label: 'Account', placeholder: 'acmeconfig', needed: true }, { key: 'container', label: 'Container', placeholder: 'config', needed: true }, folder,
			{ key: 'endpoint', label: 'Endpoint', placeholder: 'https://acmeconfig.blob.core.windows.net' },
			secret('accountKey', 'Account key', '$AZURE_KEY', { oneOf: true }), secret('sasToken', 'SAS token', '$AZURE_SAS', { oneOf: true })
		]
	case 'google-cloud-storage':
		return [
			{ key: 'bucket', label: 'Bucket', placeholder: 'acme-config', needed: true }, folder, { key: 'endpoint', label: 'Endpoint', placeholder: 'https://storage.googleapis.com', oneOf: true },
			secret('serviceAccountKey', 'Service account key (JSON)', '$GCS_KEY', { oneOf: true })
		]
	case 'sftp':
		return [
			{ key: 'host', label: 'Host', placeholder: 'sftp.acme.com', needed: true }, { key: 'port', label: 'Port', placeholder: '22' }, folder, { key: 'hostKey', label: s.hostKey, placeholder: 'SHA256:…' },
			user('user', 'gateway', true), secret('password', s.passwordVariable, '$SFTP_PASSWORD', { oneOf: true }), secret('privateKey', s.privateKey, '$SFTP_KEY', { oneOf: true }), secret('passphrase', s.passphrase, '$SFTP_PASSPHRASE')
		]
	case 'ftp':
		return [
			{ key: 'host', label: 'Host', placeholder: 'ftp.acme.com', needed: true }, { key: 'port', label: 'Port', placeholder: '21' }, folder, { key: 'tls', label: 'TLS (FTPS)', check: true },
			user('user', 'anonymous'), secret('password', s.passwordVariable, '$FTP_PASSWORD')
		]
	case 'directory':
		return [{ key: 'path', label: s.folder, placeholder: '/mnt/config', needed: true }]
	}
}
const repositoryTypeOf = (draft: Draft) => (draft.type || 'git') as RepositoryType
/** what is written: the fields of its type, without what is empty */
const repositoryOf = (draft: Draft, s: SettingsTexts): Written => {
	const type = repositoryTypeOf(draft)
	const out: Written = { type }
	for (const { key, check } of repositoryFields(type, s)) {
		if (check ? isOn(draft[key]) : textIn(draft[key])) out[key] = check ? true : textIn(draft[key])
	}
	for (const key of ['compress', 'encrypt', 'loadOnStart']) if (isOn(draft[key])) out[key] = true
	if (textIn(draft.encryptionKey)) out.encryptionKey = textIn(draft.encryptionKey)
	return out
}
/** the file the gateway looks for in the repository */
const configPathOf = (draft: Draft) => {
	const directory = repositoryTypeOf(draft) === 'directory'
	const path = textIn(draft[directory ? 'path' : 'folder']).replace(directory ? /\/+$/ : /^\/+|\/+$/g, '')
	return `${path ? `${path}/` : ''}data-gateway.config.yaml${isOn(draft.compress) ? '.zst' : ''}${isOn(draft.encrypt) ? '.age' : ''}`
}
/** config and schemas: what there is in its path; an older gateway doesn't say it */
interface TestedRepository extends Tested { config?: boolean, schemas?: string[] }

export const RepositoryTab: React.FC<{ client: ManagementClient, onChanged: () => void, step?: (state: SourceStep) => void }> = ({ client, onChanged, step }) => {
	const s = useTexts()
	const [setting, setSetting] = useState(false)
	const read = useRead<{ repository: Draft | null, environment?: boolean }>(client, '/settings/repository')
	const vault = useRead<{ vault: Draft | null }>(client, '/settings/vault')
	const variables = useVariableNames(client)
	const [draft, setDraft] = useState<Draft>()
	const [key, setKey] = useState<string>()
	const work = useWork()
	const savedOf = (repository?: Draft | null): Draft => ({ type: 'git', ...repository })
	useEffect(() => { if (read.value) setDraft(savedOf(read.value.repository)) }, [read.value])
	const given = !!read.value?.environment
	const there = !!read.value?.repository && !given
	const disabled = work.busy
	const type = draft ? repositoryTypeOf(draft) : 'git'
	const fields = repositoryFields(type, s)
	const written = draft && repositoryOf(draft, s)
	const valid = !!draft && isFilled(fields, draft) && (!isOn(draft.encrypt) || !!textIn(draft.encryptionKey))
	const write = (method: 'PUT' | 'DELETE') => work.run(async () => {
		await call(client, method, '/settings/repository', method === 'PUT' ? written : undefined)
		read.reload()
		onChanged()
		return s.saved
	})
	const test = () => work.run(async () => {
		const found = await call<TestedRepository>(client, 'POST', '/settings/repository/test', written)
		if (!found.ok) throw new Error(found.error ?? '')
		if (!found.branch) return s.noBranch
		if (found.config === false) throw new Error(fill(s.noConfig, { path: configPathOf(draft!) }))
		return found.schemas ? fill(s.foundConfig, { names: found.schemas.map(x => x || '/').join(', ') || s.none }) : s.testOk
	})
	const newKey = () => work.run(async () => { setKey((await call<{ key: string }>(client, 'POST', '/settings/repository/key')).key) })
	const bar = useItemActions({
		name: s.repository, draft: step ? undefined : written, saved: read.value ? repositoryOf(savedOf(read.value.repository), s) : written, busy: work.busy, valid,
		...(given || step ? {} : { onSave: () => write('PUT'), onCancel: () => setDraft(savedOf(read.value?.repository)) }), ...(there && !step ? { onRemove: () => { void write('DELETE') } } : {})
	})
	const isNew = !!read.value && !read.value.repository
	const changed = !given && !!read.value && (isNew ? setting : JSON.stringify(written) !== JSON.stringify(repositoryOf(savedOf(read.value.repository), s)))
	useStep(step, { there: !!read.value && !isNew, setting, changed, valid, busy: work.busy }, () => write('PUT'))
	const offered = !!step && isNew
	const set = (key: string, value: string | boolean) => { work.clear(); setDraft({ ...draft, [key]: value }) }
	const notes: Partial<Record<RepositoryType, string>> = { 'spring-cloud-config': s.springNote, sftp: s.sftpNote, directory: s.directoryNote }
	const access = fields.filter(f => f.access)
	return (
		<>
			{bar}
			{!step && <PageTools tools={[{ label: s.test, icon: PlugZap, run: () => { void test() }, disabled: work.busy || !valid }]} />}
			<p className="dg-muted">{s.repositoryNote}</p>
			{offered && <Offer label={s.repository} none={[s.withoutRepository, s.withoutRepositoryText]} set={[s.setRepository, s.setRepositoryText]} setting={setting} onChange={setSetting} />}
			{draft && (!offered || setting) && (
				<form className="dg-source" aria-label={s.repository} onSubmit={e => e.preventDefault()}>
					<WhereChanged given={given} there={s.repositoryThere} here={s.repositoryHere} />
					{given
						? <Given icon={FolderCog} title={s.repository} rows={[
							[s.repositoryType, REPOSITORIES.find(([key]) => key === type)?.[1] ?? s.directory], ...rowsOf(fields, draft),
							...rowsOf([{ key: 'compress', label: s.compress, check: true }, { key: 'encrypt', label: s.encrypt, check: true }, { key: 'encryptionKey', label: s.encryptionKey }, { key: 'loadOnStart', label: s.loadOnStart, check: true }], draft)
						]} />
						: <>
					<Card icon={FolderCog} title={s.keeping}>
						<div className="dg-source-body">
							<Choice label={s.repositoryType} value={type} options={[...REPOSITORIES, ['directory', s.directory]]} disabled={disabled} onChange={value => set('type', value)} />
							{notes[type] && <p>{notes[type]}</p>}
							<Switch label={s.compress} note={s.compressNote} value={isOn(draft.compress)} disabled={disabled} onChange={value => set('compress', value)} />
							<Switch label={s.encrypt} note={s.encryptNote} value={isOn(draft.encrypt)} disabled={disabled} onChange={value => set('encrypt', value)} />
							{isOn(draft.encrypt) && (
								<div className="dg-source-inside">
									<div className="dg-source-with">
										<Input field={{ key: 'encryptionKey', label: s.encryptionKey, placeholder: '$CONFIG_KEY', secret: true, needed: true }} value={textIn(draft.encryptionKey)} variables={variables} disabled={disabled} onChange={value => set('encryptionKey', value)} />
										{!key && <button type="button" disabled={work.busy} onClick={() => { void newKey() }}>{s.newKey}</button>}
									</div>
									{key && <div className="dg-source-row"><label>{s.newKey}</label><input readOnly aria-label={s.newKey} value={key} onFocus={e => e.target.select()} /></div>}
									{key && <span className="dg-source-note">{s.newKeyNote}</span>}
								</div>
							)}
							<Switch label={s.loadOnStart} note={s.loadOnStartNote} value={isOn(draft.loadOnStart)} disabled={disabled} onChange={value => set('loadOnStart', value)} />
						</div>
					</Card>
					<Card icon={Link2} title={s.connection}>
						<div className="dg-source-body"><Fields fields={fields.filter(f => !f.access)} draft={draft} disabled={disabled} set={set} /></div>
					</Card>
					{access.length > 0 && (
						<Card icon={ShieldCheck} title={s.access}>
							<div className="dg-source-body"><p>{s.accessNote}</p><Fields fields={access} draft={draft} variables={variables} disabled={disabled} set={set} /></div>
						</Card>
					)}
						</>}
					<Foot place={fill(s.looksFor, { path: configPathOf(draft) })} busy={work.busy} valid={valid} onTest={() => { void test() }} errors={[read.error, work.error]} notice={work.notice} />
					{!step && <FirstStart vault={vault.value?.vault ? vaultOf(vault.value.vault, s) : undefined} repository={written} />}
				</form>
			)}
			{!draft && <Said errors={[read.error]} />}
		</>
	)
}

// ─── the vault ──────────────────────────────────────────────────────────────

type VaultType = 'hashicorp' | 'aws-secrets-manager' | 'azure-key-vault' | 'google-secret-manager'
type VaultAuth = 'token' | 'approle' | 'kubernetes' | 'credential' | 'identity'

const VAULTS: [VaultType, string][] = [
	['hashicorp', 'HashiCorp Vault / OpenBao'], ['aws-secrets-manager', 'AWS Secrets Manager'], ['azure-key-vault', 'Azure Key Vault'], ['google-secret-manager', 'Google Secret Manager']
]
const authsOf = (type: VaultType, s: SettingsTexts): [VaultAuth, string][] => type === 'hashicorp'
	? [['token', 'Token'], ['approle', 'AppRole'], ['kubernetes', 'Kubernetes']]
	: [['identity', s.authIdentity], ['credential', s.authCredential]]
const vaultTypeOf = (draft: Draft) => (draft.type || 'hashicorp') as VaultType
/** the one that is written; without it, the one the gateway takes */
const authOf = (draft: Draft) => (draft.auth || (vaultTypeOf(draft) === 'hashicorp' ? 'token' : 'credential')) as VaultAuth

const vaultFields = (type: VaultType, auth: VaultAuth, s: SettingsTexts): SourceField[] => {
	const secret = (key: string, label: string, placeholder: string, needed = true): SourceField => ({ key, label, placeholder, secret: true, access: true, needed })
	const refresh: SourceField = { key: 'refresh', label: s.vaultRefresh, placeholder: type === 'hashicorp' ? '30s' : '5m' }
	const path: SourceField = { key: 'path', label: s.vaultPath, placeholder: 'data-gateway/production', needed: true }
	const each: SourceField[] = [{ key: 'prefix', label: s.vaultPrefix, placeholder: 'gw-' }, { ...path, placeholder: 'data-gateway', needed: false }]
	switch (type) {
	case 'hashicorp':
		return [
			{ key: 'url', label: 'URL', placeholder: 'https://vault.acme.com:8200', needed: true }, { key: 'mount', label: s.vaultMount, placeholder: 'secret' }, path, { key: 'namespace', label: 'Namespace', placeholder: 'admin' }, refresh,
			...(auth === 'approle'
				? [{ key: 'roleId', label: 'Role ID', needed: true, access: true }, secret('secretId', 'Secret ID', '$VAULT_SECRET_ID')]
				: auth === 'kubernetes' ? [{ key: 'role', label: 'Role', placeholder: 'data-gateway', needed: true, access: true }] : [secret('token', 'Token', '$VAULT_TOKEN')]),
			...(auth === 'token' ? [] : [{ key: 'authMount', label: s.vaultAuthMount, placeholder: auth, access: true }])
		]
	case 'aws-secrets-manager':
		return [
			{ key: 'region', label: 'Region', placeholder: 'eu-west-1', needed: true }, path, { key: 'endpoint', label: 'Endpoint', placeholder: 'https://secretsmanager.eu-west-1.amazonaws.com' }, refresh,
			...(auth === 'identity' ? [] : [{ key: 'accessKeyId', label: 'Access key ID', placeholder: '$AWS_ACCESS_KEY_ID', needed: true, access: true }, secret('secretAccessKey', 'Secret access key', '$AWS_SECRET_ACCESS_KEY'), secret('sessionToken', 'Session token', '$AWS_SESSION_TOKEN', false)])
		]
	case 'azure-key-vault':
		return [
			{ key: 'url', label: 'URL', placeholder: 'https://acme.vault.azure.net', needed: true }, ...each, refresh,
			...(auth === 'identity' ? [{ key: 'clientId', label: 'Client ID', access: true }] : [{ key: 'tenantId', label: 'Tenant ID', needed: true, access: true }, { key: 'clientId', label: 'Client ID', needed: true, access: true }, secret('clientSecret', 'Client secret', '$AZURE_CLIENT_SECRET')])
		]
	case 'google-secret-manager':
		return [{ key: 'project', label: 'Project', placeholder: 'acme-production', needed: true }, ...each, refresh, ...(auth === 'identity' ? [] : [secret('serviceAccountKey', 'Service account key (JSON)', '$GOOGLE_KEY')])]
	}
}
const vaultOf = (draft: Draft, s: SettingsTexts): Written => {
	const [type, auth] = [vaultTypeOf(draft), authOf(draft)]
	const out: Written = { type }
	for (const { key } of vaultFields(type, auth, s)) if (textIn(draft[key])) out[key] = textIn(draft[key])
	// an emulator, that the form doesn't show for Google
	if (type === 'google-secret-manager' && textIn(draft.endpoint)) out.endpoint = textIn(draft.endpoint)
	if (type === 'hashicorp' && textIn(draft.kvVersion) === '1') out.kvVersion = 1
	return { ...out, auth }
}
/** where it looks, as it is being written */
const vaultPlaceOf = (draft: Draft) => {
	const text = (key: string, none: string) => textIn(draft[key]) || none
	const own = textIn(draft.path) || `${textIn(draft.prefix)}*`
	switch (vaultTypeOf(draft)) {
	case 'hashicorp': return `${text('url', '…').replace(/\/+$/, '')}/${text('mount', 'secret')}/${text('path', '…')}`
	case 'aws-secrets-manager': return `${text('region', '…')} · ${text('path', '…')}`
	case 'azure-key-vault': return `${text('url', '…').replace(/\/+$/, '')}/secrets/${own}`
	case 'google-secret-manager': return `projects/${text('project', '…')}/secrets/${own}`
	}
}

/** Where the values of the variables are looked for before the environment. Its own credential is always a variable of the deployment */
export const VaultTab: React.FC<{ client: ManagementClient, onChanged: () => void, step?: (state: SourceStep) => void }> = ({ client, onChanged, step }) => {
	const s = useTexts()
	const [setting, setSetting] = useState(false)
	const read = useRead<{ vault: Draft | null, environment: boolean, state?: VaultState | null }>(client, '/settings/vault')
	const repository = useRead<{ repository: Draft | null }>(client, '/settings/repository')
	const [draft, setDraft] = useState<Draft>()
	const work = useWork()
	const savedOf = (vault?: Draft | null): Draft => vault ? { ...vault } : { type: 'hashicorp', auth: 'token' }
	useEffect(() => { if (read.value) setDraft(savedOf(read.value.vault)) }, [read.value])
	const given = !!read.value?.environment
	const there = !!read.value?.vault && !given
	const disabled = work.busy
	const [type, auth] = draft ? [vaultTypeOf(draft), authOf(draft)] : ['hashicorp' as const, 'token' as const]
	const fields = vaultFields(type, auth, s)
	const written = draft && vaultOf(draft, s)
	const valid = !!draft && isFilled(fields, draft)
	const write = (method: 'PUT' | 'DELETE') => work.run(async () => {
		await call(client, method, '/settings/vault', method === 'PUT' ? written : undefined)
		read.reload()
		onChanged()
		return s.saved
	})
	const test = () => work.run(async () => {
		const found = await call<{ ok: boolean, error?: string, variables?: string[] }>(client, 'POST', '/settings/vault/test', written)
		if (!found.ok) throw new Error(found.error ?? '')
		return fill(s.vaultFound, { names: found.variables?.join(', ') || s.none })
	})
	const bar = useItemActions({
		name: s.vault, draft: step ? undefined : written, saved: read.value ? vaultOf(savedOf(read.value.vault), s) : written, busy: work.busy, valid,
		...(given || step ? {} : { onSave: () => write('PUT'), onCancel: () => setDraft(savedOf(read.value?.vault)) }), ...(there && !step ? { onRemove: () => { void write('DELETE') } } : {})
	})
	const isNew = !!read.value && !read.value.vault
	const changed = !given && !!read.value && (isNew ? setting : JSON.stringify(written) !== JSON.stringify(vaultOf(savedOf(read.value.vault), s)))
	useStep(step, { there: !!read.value && !isNew, setting, changed, valid, busy: work.busy }, () => write('PUT'))
	const offered = !!step && isNew
	const change = (patch: Draft) => { work.clear(); setDraft({ ...draft, ...patch }) }
	const state = read.value?.state
	const badge = state && <span className={`dg-badge ${state.error ? 'dg-off' : ''}`}><Check size={14} />{s.vaultInUse} · {fill(s.vaultVariables, { count: String(state.variables) })}</span>
	return (
		<>
			{bar}
			{!step && <PageTools tools={[{ label: s.test, icon: PlugZap, run: () => { void test() }, disabled: work.busy || !valid }]} />}
			<p className="dg-muted">{s.vaultNote}</p>
			{offered && <Offer label={s.vault} none={[s.withoutVault, s.withoutVaultText]} set={[s.setVault, s.setVaultText]} setting={setting} onChange={setSetting} />}
			{state?.error && <p role="note">{state.error}</p>}
			{draft && (!offered || setting) && (
				<form className="dg-source" aria-label={s.vault} onSubmit={e => e.preventDefault()}>
					<WhereChanged given={given} there={s.vaultThere} here={s.vaultHere} />
					{given
						? <Given icon={Lock} title={s.vault} badge={badge || undefined} rows={[
							[s.vaultType, VAULTS.find(([key]) => key === type)?.[1] ?? type], ...rowsOf(fields.filter(f => !f.access), draft),
							[s.vaultAuth, authsOf(type, s).find(([key]) => key === auth)?.[1] ?? auth], ...rowsOf(fields.filter(f => f.access), draft)
						]} />
						: <>
					<Card icon={Lock} title={s.vault} badge={badge}>
						<div className="dg-source-body">
							<Choice label={s.vaultType} value={type} options={VAULTS} disabled={disabled} onChange={value => change({ type: value, auth: authsOf(value as VaultType, s)[0][0] })} />
							{type === 'hashicorp' && <Choice label="KV" value={textIn(draft.kvVersion) === '1' ? '1' : '2'} options={[['2', '2'], ['1', '1']]} disabled={disabled} onChange={value => change({ kvVersion: value })} />}
						</div>
					</Card>
					<Card icon={Link2} title={s.connection}>
						<div className="dg-source-body">
							<Fields fields={fields.filter(f => !f.access)} draft={draft} disabled={disabled} set={(key, value) => change({ [key]: value })} />
							{type === 'aws-secrets-manager' && <p>{s.vaultInside}</p>}
							{(type === 'azure-key-vault' || type === 'google-secret-manager') && <p>{s.vaultEach}</p>}
						</div>
					</Card>
					<Card icon={ShieldCheck} title={s.access}>
						<div className="dg-source-body">
							<Choice label={s.vaultAuth} value={auth} options={authsOf(type, s)} disabled={disabled} onChange={value => change({ auth: value })} />
							<Fields fields={fields.filter(f => f.access)} draft={draft} disabled={disabled} set={(key, value) => change({ [key]: value })} />
							<p>{auth === 'identity' ? s.identityNote : s.vaultCredential}</p>
						</div>
					</Card>
						</>}
					<Foot place={vaultPlaceOf(draft)} busy={work.busy} valid={valid} onTest={() => { void test() }} errors={[read.error, work.error]} notice={work.notice} />
					{!step && <FirstStart vault={written} repository={repository.value?.repository ? repositoryOf(repository.value.repository, s) : undefined} />}
				</form>
			)}
			{!draft && <Said errors={[read.error]} />}
		</>
	)
}
