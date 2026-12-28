import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BackupsApiPort, QueryApiPort } from '../application/ports'
import { backupMessagesOf } from '../domain/backupI18n'
import { BackupCompression, BackupStatus, compressionText, encryptsNext, isGoing, isOpened, openingOf, openingRequest, progressOf, SourceBackups } from '../domain/backups'
import { format } from '../domain/i18n'
import { formatBytes } from '../domain/results'
import { CompressionSelect, MadeWith, Took } from './BackupCompression'
import { BackupDestination, DestinationAdmin } from './BackupDestination'
import { CLOSED, EncryptCheck, Opening, OpeningFields, PrivateKeyField, ProtectionMark } from './BackupProtection'
import { Icons, Modal } from './dialogs'
import { useFollow, usePermissions } from './useBackups'

export interface BackupsPanelProps {
	api: Pick<QueryApiPort, 'whoami'>
	backups: BackupsApiPort
	schema: string
	source: string
	theme?: 'light' | 'dark'
	locale?: string
	/** it changes when the schema is reloaded: they are read again */
	revision?: string | number
	/** without a connection: nothing to back up */
	disconnected?: boolean
	/** the other sources a backup of this one can be restored in */
	targets: string[]
	/** to say where they go (with the action infrastructure.write) */
	admin?: DestinationAdmin
	pollMs?: number
}

type Asked = { kind: 'cancel' | 'delete', status: BackupStatus } | { kind: 'restore', status: BackupStatus, target: string, replace: boolean, opening: Opening } | { kind: 'resume', status: BackupStatus, identity: string }

const errorOf = (e: any): string => e?.message ?? String(e)
const keyOf = (s: BackupStatus) => `${s.kind} ${s.source} ${s.id}`

/**
 * The backups of a source (docs/BACKUP.md): where they go, how each one goes, and starting, stopping, resuming,
 * cancelling, restoring and deleting them. What loses data is asked first.
 */
export const BackupsPanel: React.FC<BackupsPanelProps> = ({ api, backups, schema, source, theme, locale, revision, disconnected, targets, admin, pollMs = 1000 }) => {
	const m = backupMessagesOf(locale)
	const [found, setFound] = useState<SourceBackups>()
	// the restores asked here in other sources: the list of this one doesn't have them
	const [elsewhere, setElsewhere] = useState<BackupStatus[]>([])
	const [asked, setAsked] = useState<Asked>()
	const [configuring, setConfiguring] = useState(false)
	const [encrypt, setEncrypt] = useState<boolean>()
	const [compression, setCompression] = useState<BackupCompression>()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const permissions = usePermissions(api, schema, revision, setError)
	const can = (permission: string) => !!permissions?.includes(permission)
	const allowed = can('backup')

	// the last read asked is the one that stays
	const reading = useRef(0)
	const read = useCallback(async () => {
		const turn = ++reading.current
		try {
			const list = await backups.list(schema, source)
			if (turn === reading.current) { setFound(list); setError(undefined) }
		} catch (e) { if (turn === reading.current) setError(errorOf(e)) }
	}, [backups, schema, source])
	useEffect(() => {
		setFound(undefined)
		setElsewhere([])
		if (allowed) read()
		return () => { reading.current++ }
	}, [read, allowed, revision])

	/** what is now of one, in its place */
	const put = (now: BackupStatus) => {
		const into = (list: BackupStatus[]) => list.some(s => keyOf(s) === keyOf(now)) ? list.map(s => keyOf(s) === keyOf(now) ? now : s) : [now, ...list]
		if (now.source !== source) setElsewhere(into)
		else setFound(all => all && (now.kind === 'backup' ? { ...all, backups: into(all.backups) } : { ...all, restores: into(all.restores) }))
	}
	const all = [...(found?.backups ?? []), ...(found?.restores ?? []), ...elsewhere]
	const going = all.filter(isGoing)

	useFollow({ going, ask: s => backups.status(schema, s.source, s.kind, s.id), isGoing, put, read, pollMs })

	const run = async (task: () => Promise<BackupStatus | void>) => {
		setBusy(true)
		setError(undefined)
		try {
			const now = await task()
			setAsked(undefined)
			if (now) put(now)
			else await read()
		} catch (e) { setError(errorOf(e)) } finally { setBusy(false) }
	}

	const resume = async (s: BackupStatus) => {
		if (!s.encrypted) return await run(() => backups.resume(schema, source, s.id))
		setBusy(true)
		setError(undefined)
		// who started it goes on without its key; else it is asked
		try { put(await backups.resume(schema, source, s.id)) } catch (e) {
			setError(errorOf(e))
			setAsked({ kind: 'resume', status: s, identity: '' })
		} finally { setBusy(false) }
	}

	if (permissions && !allowed) return <div className="lw-view"><p className="lw-muted">{m.forbidden}</p></div>

	const when = (at: string) => new Date(at).toLocaleString(locale)
	// one thing at a time on a source
	const free = !busy && !going.some(s => s.source === source)
	const button = (label: string, status: BackupStatus, onClick: () => void, disabled = busy, title?: string) =>
		<button type="button" aria-label={`${label} ${status.id}`} disabled={disabled} title={title} onClick={onClick}>{label}</button>

	const table = (rows: BackupStatus[], label: string) => (
		<table className="lw-table lw-form-table" aria-label={label}>
			<thead><tr><th>{m.started}</th><th>{m.by}</th><th>{m.state}</th><th>{m.took}</th><th>{m.progress}</th><th>{m.rows}</th><th>{m.size}</th><th>{m.compression}</th><th>{m.encryption}</th><th /></tr></thead>
			<tbody>
				{rows.map(s => (
					<tr key={keyOf(s)}>
						<td>{when(s.startedAt)}{s.source !== source && <> → {s.source}</>}</td>
						<td>{s.by ?? '—'}</td>
						<td>
							<span className={s.state === 'failed' ? 'lw-error-text' : undefined}>{m[s.state]}</span>
							{s.kind === 'backup' && <ProtectionMark status={s} locale={locale} />}
							{s.kind === 'backup' && !s.consistent && !isGoing(s) && <span className="lw-type"> · {m.notConsistent}</span>}
							{s.stage && s.kind === 'backup' && <span className="lw-type"> · {format(m.ofStage, { name: s.stage })}</span>}
							{isGoing(s) && <div><progress aria-label={`${label} ${s.id}`} value={progressOf(s)} /> <span className="lw-type">{s.current}</span></div>}
							{s.error && <div className="lw-error-text">{s.error}</div>}
							{!!s.warnings?.length && <details><summary>{m.warnings} ({s.warnings.length})</summary><ul>{s.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
						</td>
						<Took status={s} />
						<td>{s.objectsDone}/{s.objects}</td>
						<td>{s.rows.toLocaleString(locale)}</td>
						<td>{formatBytes(s.bytes)}</td>
						<MadeWith status={s} locale={locale} />
						<td>
							<div className="lw-toolbar">
								{s.kind === 'backup' && s.state === 'running' && button(m.stop, s, () => run(() => backups.stop(schema, source, s.id)))}
								{s.state === 'running' && (s.kind === 'backup' || can('restore')) && button(m.cancel, s, () => s.kind === 'backup' ? setAsked({ kind: 'cancel', status: s }) : run(() => backups.cancel(schema, s.source, s.kind, s.id)))}
								{s.kind === 'backup' && (s.state === 'stopped' || s.state === 'failed') && button(m.resume, s, () => { void resume(s) }, !free)}
								{s.kind === 'backup' && s.state === 'completed' && can('restore') && button(`${m.restore}…`, s, () => { setError(undefined); setAsked({ kind: 'restore', status: s, target: source, replace: false, opening: CLOSED }) }, !free)}
								{s.kind === 'backup' && !isGoing(s) && button(`${m.delete}…`, s, () => { setError(undefined); setAsked({ kind: 'delete', status: s }) }, !free || !can('destructive'), can('destructive') ? undefined : m.needsDestructive)}
							</div>
						</td>
					</tr>
				))}
			</tbody>
		</table>
	)

	const protection = found?.destination?.encryption
	const needs = asked?.kind === 'restore' ? openingOf(asked.status, protection) : undefined
	const how = { ...(protection?.encrypts ? { encrypt: encryptsNext(protection, encrypt) } : {}), ...(compression ? { compression } : {}) }
	const start = () => run(() => Object.keys(how).length > 0 ? backups.start(schema, source, how) : backups.start(schema, source))
	const restores = [...elsewhere, ...(found?.restores ?? [])]
	const notice = error && <div className="lw-notice" role="alert">{error}</div>
	return (
		<div className="lw-view">
			<div className="lw-toolbar">
				<button type="button" className="lw-primary" disabled={!found?.destination || !free || disconnected} onClick={start}>{m.start}</button>
				{found?.destination && <EncryptCheck protection={protection} value={encrypt} onChange={setEncrypt} disabled={!free} locale={locale} />}
				{found?.destination && <label className="lw-check">{m.compression} <CompressionSelect label="compression" value={compression} onChange={setCompression} usual={format(m.asStorage, { what: compressionText(found?.destination?.compression, m.uncompressed) || m.ofEach })} disabled={!free} locale={locale} /></label>}
				<button type="button" disabled={!allowed || busy} onClick={read}>{m.refresh}</button>
				{admin && can('infrastructure.write') && <button type="button" disabled={!free} onClick={() => setConfiguring(true)}>{m.destination}…</button>}
				{found?.destination && <span className="lw-type">{format(m.goTo, { place: found.destination.place })}</span>}
			</div>
			{!asked && notice}
			{found && !found.destination && <p className="lw-muted">{m.noDestination}</p>}
			{found?.destination && found.backups.length === 0 && <p className="lw-muted">{m.none}</p>}
			{!!found?.backups.length && table(found.backups, m.title)}
			{restores.length > 0 && <><h4>{m.restores}</h4>{table(restores, m.restores)}</>}

			{configuring && admin && (
				<BackupDestination admin={admin} schema={schema} sources={[source]} current={found?.destination?.place} theme={theme} locale={locale}
					onClose={() => setConfiguring(false)} onSaved={() => { setConfiguring(false); setEncrypt(undefined); setCompression(undefined); read() }} />
			)}
			{asked && (asked.kind === 'delete' || asked.kind === 'cancel') && (
				<Modal title={`${asked.kind === 'delete' ? m.delete : m.cancel}: ${when(asked.status.startedAt)}`} onClose={() => setAsked(undefined)} theme={theme}>
					<p>{asked.kind === 'delete' ? format(m.deleteNote, { when: when(asked.status.startedAt) }) : m.cancelNote}</p>
					{notice}
					<div className="lw-form-actions">
						<button type="button" disabled={busy} onClick={() => setAsked(undefined)}>{m.close}</button>
						<button type="button" className="lw-danger" disabled={busy}
							onClick={() => run(() => asked.kind === 'delete' ? backups.delete(schema, source, asked.status.id).then(() => undefined) : backups.cancel(schema, source, 'backup', asked.status.id))}>
							{asked.kind === 'delete' ? m.delete : m.cancel}
						</button>
					</div>
				</Modal>
			)}
			{asked?.kind === 'resume' && (
				<Modal title={`${m.resume}: ${when(asked.status.startedAt)}`} onClose={() => { setError(undefined); setAsked(undefined) }} theme={theme}>
					<p>{m.resumeKey}</p>
					<PrivateKeyField keys={asked.status.encryption?.keys} value={asked.identity} onChange={identity => setAsked({ ...asked, identity })} disabled={busy} locale={locale} />
					{notice}
					<div className="lw-form-actions">
						<button type="button" disabled={busy} onClick={() => { setError(undefined); setAsked(undefined) }}>{m.close}</button>
						<button type="button" className="lw-primary" disabled={busy || !asked.identity.trim()} onClick={() => run(() => backups.resume(schema, source, asked.status.id, { identity: asked.identity.trim() }))}>{m.resume}</button>
					</div>
				</Modal>
			)}
			{asked?.kind === 'restore' && needs && (
				<Modal title={format(m.restoreTitle, { when: when(asked.status.startedAt) })} onClose={() => setAsked(undefined)} theme={theme}>
					<label className="lw-form-field">
						<span>{m.target}</span>
						<select aria-label="target" value={asked.target} onChange={e => setAsked({ ...asked, target: e.target.value })}>
							{[source, ...targets].map(name => <option key={name} value={name}>{name}</option>)}
						</select>
					</label>
					<label className="lw-check">
						<input type="checkbox" aria-label="replace" checked={asked.replace} disabled={!can('destructive')} onChange={e => setAsked({ ...asked, replace: e.target.checked })} /> {m.replace}
					</label>
					{!can('destructive') && <p className="lw-type">{m.needsDestructive}</p>}
					{asked.replace && <p className="lw-warning-text"><Icons.warning size={14} /> {format(m.replaceNote, { source: asked.target })}</p>}
					<OpeningFields needs={needs} value={asked.opening} onChange={opening => setAsked({ ...asked, opening })} destructive={can('destructive')} disabled={busy} locale={locale} />
					{notice}
					<div className="lw-form-actions">
						<button type="button" disabled={busy} onClick={() => setAsked(undefined)}>{m.close}</button>
						<button type="button" className={asked.replace ? 'lw-danger' : 'lw-primary'} disabled={busy || !isOpened(needs, asked.opening)}
							onClick={() => run(() => backups.restore(schema, source, asked.status.id, { target: asked.target, replace: asked.replace, ...openingRequest(needs, asked.opening) }))}>{m.restore}</button>
					</div>
				</Modal>
			)}
		</div>
	)
}
