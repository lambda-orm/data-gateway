import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AdminApiPort, QueryApiPort, StageBackupsApiPort } from '../application/ports'
import { backupMessagesOf } from '../domain/backupI18n'
import { BackupCompression, BackupProtection, BackupStatus, compressionText, encryptsNext, hasBackup, isEncrypted, keysOf, isGoing, progressOf, StageBackupStatus } from '../domain/backups'
import { format } from '../domain/i18n'
import { formatBytes } from '../domain/results'
import { CompressionSelect, MadeWith, Took } from './BackupCompression'
import { BackupDestination, DestinationAdmin } from './BackupDestination'
import { EncryptCheck, PrivateKeyField, ProtectionMark } from './BackupProtection'
import { Modal } from './dialogs'
import { useFollow, usePermissions } from './useBackups'

export interface StageBackupsPanelProps {
	api: Pick<QueryApiPort, 'whoami'>
	backups: StageBackupsApiPort
	schema: string
	stage: string
	theme?: 'light' | 'dark'
	locale?: string
	/** to say where the ones of each source go (with the action infrastructure.write) */
	admin?: DestinationAdmin & Pick<AdminApiPort, 'stageRouting'>
	/** it changes when the schema is reloaded: they are read again */
	revision?: string | number
	pollMs?: number
}

const errorOf = (e: any): string => e?.message ?? String(e)

/**
 * The backups of a stage (docs/BACKUP.md): all its sources at once. How it goes, with each of its sources, and starting,
 * stopping, resuming, cancelling and deleting it. A source is restored from its own view.
 */
export const StageBackupsPanel: React.FC<StageBackupsPanelProps> = ({ api, backups, schema, stage, theme, locale, admin, revision, pollMs = 1000 }) => {
	const m = backupMessagesOf(locale)
	const [found, setFound] = useState<StageBackupStatus[]>()
	const [asked, setAsked] = useState<{ kind: 'cancel' | 'delete' | 'resume', status: StageBackupStatus }>()
	const [identity, setIdentity] = useState('')
	const [protection, setProtection] = useState<BackupProtection | null>()
	const [usual, setUsual] = useState<BackupCompression | null>()
	const [encrypt, setEncrypt] = useState<boolean>()
	const [compression, setCompression] = useState<BackupCompression>()
	// the sources of one that ended are seen when it is unfolded
	const [open, setOpen] = useState<string[]>([])
	const [configuring, setConfiguring] = useState(false)
	// its sources that can have a backup
	const [sources, setSources] = useState<string[]>([])
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const permissions = usePermissions(api, schema, revision, setError)
	const allowed = !!permissions?.includes('backup')
	const destructive = !!permissions?.includes('destructive')

	// the last read asked is the one that stays
	const reading = useRef(0)
	const read = useCallback(async () => {
		const turn = ++reading.current
		try {
			const list = await backups.list(schema, stage)
			if (turn === reading.current) { setFound(list.backups); setProtection(list.encryption); setUsual(list.compression); setError(undefined) }
		} catch (e) { if (turn === reading.current) setError(errorOf(e)) }
	}, [backups, schema, stage])
	useEffect(() => {
		setFound(undefined)
		if (allowed) read()
		return () => { reading.current++ }
	}, [read, allowed, revision])

	const configures = !!admin?.stageRouting && !!permissions?.includes('infrastructure.write')
	useEffect(() => {
		if (!configures) return
		let live = true
		admin!.stageRouting!(schema, stage).then(r => { if (live) setSources([...new Set(r.sources.filter(s => hasBackup(s.dialect)).map(s => s.name))]) }, () => undefined)
		return () => { live = false }
	}, [admin, configures, schema, stage, revision])

	const put = (now: StageBackupStatus) => setFound(all => (all ?? []).some(s => s.id === now.id) ? all!.map(s => s.id === now.id ? now : s) : [now, ...(all ?? [])])
	const going = (found ?? []).filter(isGoing)
	useFollow({ going, ask: s => backups.status(schema, stage, s.id), isGoing, put, read, pollMs })

	const run = async (task: () => Promise<StageBackupStatus | void>) => {
		setBusy(true)
		setError(undefined)
		try {
			const now = await task()
			setAsked(undefined)
			if (now) put(now)
			else await read()
		} catch (e) { setError(errorOf(e)) } finally { setBusy(false) }
	}

	const ask = (kind: 'cancel' | 'delete' | 'resume', status: StageBackupStatus) => { setIdentity(''); setAsked({ kind, status }) }
	const close = () => { setIdentity(''); setError(undefined); setAsked(undefined) }
	const resume = async (s: StageBackupStatus) => {
		if (!isEncrypted(s)) return await run(() => backups.resume(schema, stage, s.id))
		setBusy(true)
		setError(undefined)
		// who started it goes on without its key; else it is asked
		try { put(await backups.resume(schema, stage, s.id)) } catch (e) {
			setError(errorOf(e))
			ask('resume', s)
		} finally { setBusy(false) }
	}
	const howAsked = { ...(protection?.encrypts ? { encrypt: encryptsNext(protection, encrypt) } : {}), ...(compression ? { compression } : {}) }
	const start = () => run(() => Object.keys(howAsked).length > 0 ? backups.start(schema, stage, howAsked) : backups.start(schema, stage))
	const confirm = (status: StageBackupStatus) => run(async () => {
		if (asked!.kind === 'delete') return await backups.delete(schema, stage, status.id).then(() => undefined)
		if (asked!.kind === 'cancel') return await backups.cancel(schema, stage, status.id)
		const now = await backups.resume(schema, stage, status.id, { identity: identity.trim() })
		setIdentity('')
		return now
	})

	if (permissions && !allowed) return <div className="lw-view"><p className="lw-muted">{m.forbidden}</p></div>

	const when = (at: string) => new Date(at).toLocaleString(locale)
	const free = !busy && going.length === 0
	const button = (label: string, status: StageBackupStatus, onClick: () => void, disabled = busy, title?: string) =>
		<button type="button" aria-label={`${label} ${status.id}`} disabled={disabled} title={title} onClick={onClick}>{label}</button>
	/** its state, its progress and what it says */
	const how = (s: StageBackupStatus | BackupStatus, name: string) => (
		<>
			<span className={s.state === 'failed' ? 'lw-error-text' : undefined}>{m[s.state]}</span>
			<ProtectionMark status={s} locale={locale} />
			{isGoing(s) && <div><progress aria-label={name} value={progressOf(s)} /> {'current' in s && <span className="lw-type">{s.current}</span>}</div>}
			{!!s.warnings?.length && <details><summary>{m.warnings} ({s.warnings.length})</summary><ul>{s.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
		</>
	)
	const amounts = (s: StageBackupStatus | BackupStatus) => <><Took status={s} /><td>{s.objectsDone}/{s.objects}</td><td>{s.rows.toLocaleString(locale)}</td><td>{formatBytes(s.bytes)}</td><MadeWith status={s} locale={locale} /></>
	const notice = error && <div className="lw-notice" role="alert">{error}</div>

	return (
		<div className="lw-view">
			<div className="lw-toolbar">
				<button type="button" className="lw-primary" disabled={!allowed || !found || !free} onClick={start}>{m.start}</button>
				{protection && <EncryptCheck protection={protection} value={encrypt} onChange={setEncrypt} disabled={!free} locale={locale} />}
				<label className="lw-check">{m.compression} <CompressionSelect label="compression" value={compression} onChange={setCompression} usual={format(m.asStorage, { what: compressionText(usual, m.uncompressed) || m.ofEach })} disabled={!free} locale={locale} /></label>
				<button type="button" disabled={!allowed || busy} onClick={read}>{m.refresh}</button>
				{sources.length > 0 && <button type="button" disabled={!free} onClick={() => { setError(undefined); setConfiguring(true) }}>{m.destination}…</button>}
				<span className="lw-type">{m.stageNote}</span>
			</div>
			{!asked && notice}
			{found?.length === 0 && <p className="lw-muted">{m.none}</p>}
			{!!found?.length && (
				<table className="lw-table lw-form-table" aria-label={m.title}>
					<thead><tr><th>{m.started}</th><th>{m.by}</th><th>{m.state}</th><th>{m.took}</th><th>{m.progress}</th><th>{m.rows}</th><th>{m.size}</th><th>{m.compression}</th><th>{m.encryption}</th><th /></tr></thead>
					<tbody>
						{found.map(s => {
							// what went wrong in a source is in its line: in sight
							const unfolded = isGoing(s) || s.state === 'failed' || open.includes(s.id)
							return (
								<React.Fragment key={s.id}>
									<tr>
										<td>{when(s.startedAt)}</td>
										<td>{s.by ?? '—'}</td>
										<td>{how(s, `${m.title} ${s.id}`)}</td>
										{amounts(s)}
										<td>
											<div className="lw-toolbar">
												{s.state === 'running' && button(m.stop, s, () => run(() => backups.stop(schema, stage, s.id)))}
												{s.state === 'running' && button(`${m.cancel}…`, s, () => { setError(undefined); ask('cancel', s) })}
												{(s.state === 'stopped' || s.state === 'failed') && button(m.resume, s, () => { void resume(s) }, !free)}
												{!isGoing(s) && s.state !== 'cancelled' && button(`${m.delete}…`, s, () => { setError(undefined); ask('delete', s) }, !free || !destructive, destructive ? undefined : m.needsDestructive)}
												{!isGoing(s) && s.state !== 'failed' && (
													<button type="button" aria-expanded={unfolded} aria-label={`sources ${s.id}`} onClick={() => setOpen(ids => ids.includes(s.id) ? ids.filter(id => id !== s.id) : [...ids, s.id])}>
														{unfolded ? '▾' : '▸'} sources ({s.sources.length})
													</button>
												)}
											</div>
										</td>
									</tr>
									{unfolded && s.sources.map(of => (
										<tr key={of.source} className="lw-muted">
											<td colSpan={2}>↳ {of.source}</td>
											<td>{how(of, `${of.source} ${s.id}`)}{of.error && <div className="lw-error-text">{of.error}</div>}</td>
											{amounts(of)}
											<td />
										</tr>
									))}
									{unfolded && s.skipped.map(of => <tr key={of.source} className="lw-muted"><td>↳ {of.source}</td><td colSpan={9}>{m.skipped}: {of.reason}</td></tr>)}
								</React.Fragment>
							)
						})}
					</tbody>
				</table>
			)}
			{configuring && admin && (
				<BackupDestination admin={admin} schema={schema} sources={sources} theme={theme} locale={locale} onClose={() => setConfiguring(false)} onSaved={() => { setConfiguring(false); setEncrypt(undefined); setCompression(undefined); read() }} />
			)}
			{asked && (
				<Modal title={`${m[asked.kind]}: ${when(asked.status.startedAt)}`} onClose={close} theme={theme}>
					<p>{asked.kind === 'delete' ? format(m.deleteNote, { when: when(asked.status.startedAt) }) : asked.kind === 'cancel' ? m.cancelNote : m.resumeKey}</p>
					<p className="lw-type">{asked.status.sources.map(s => s.source).join(', ')}</p>
					{asked.kind === 'resume' && <PrivateKeyField keys={keysOf(asked.status)} value={identity} onChange={setIdentity} disabled={busy} locale={locale} />}
					{notice}
					<div className="lw-form-actions">
						<button type="button" disabled={busy} onClick={close}>{m.close}</button>
						<button type="button" className={asked.kind === 'resume' ? 'lw-primary' : 'lw-danger'} disabled={busy || (asked.kind === 'resume' && !identity.trim())} onClick={() => confirm(asked.status)}>
							{m[asked.kind]}
						</button>
					</div>
				</Modal>
			)}
		</div>
	)
}
