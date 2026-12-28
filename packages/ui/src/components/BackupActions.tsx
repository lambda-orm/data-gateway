import React, { useCallback, useEffect, useState } from 'react'
import { QueryApiPort } from '../application/ports'
import { backupMessagesOf } from '../domain/backupI18n'
import { BackupProtection, BackupStatus, isGoing, isOpened, openingOf, openingRequest, progressOf, RestoreChoice, restoreChoicesOf, StageBackupStatus } from '../domain/backups'
import { format } from '../domain/i18n'
import { formatBytes } from '../domain/results'
import { ActionItem } from './ActionList'
import { CLOSED, OpeningFields } from './BackupProtection'
import { Icons } from './dialogs'
import { useFollow, usePermissions } from './useBackups'

type BackupsApi = Pick<QueryApiPort, 'whoami' | 'backups' | 'stageBackups'>

/** whose backups they are: of a source, that can be restored in others too, or of a stage */
export type BackupsOwner = { source: string, targets: string[] } | { stage: string }

const errorOf = (e: any): string => e?.message ?? String(e)
const nothing = async () => undefined

/** How one goes, in a line: its state, its progress and what it has copied */
const StatusLine: React.FC<{ status: BackupStatus | StageBackupStatus, name: string, locale?: string }> = ({ status: s, name, locale }) => {
	const m = backupMessagesOf(locale)
	return (
		<div role="status">
			<strong>{name}</strong> <span className={s.state === 'failed' ? 'lw-error-text' : undefined}>{m[s.state]}</span>
			{isGoing(s) && <> <progress aria-label={name} value={progressOf(s)} /></>}
			<span className="lw-type"> · {m.progress} {s.objectsDone}/{s.objects} · {m.rows} {s.rows.toLocaleString(locale)} · {formatBytes(s.bytes)}</span>
			{s.error && <div className="lw-error-text">{s.error}</div>}
		</div>
	)
}

interface DetailProps { api: BackupsApi, schema: string, owner: BackupsOwner, locale?: string, pollMs: number }

/** The backup just started, followed until it ends */
const StartedBackup: React.FC<DetailProps & { status: BackupStatus | StageBackupStatus, onStatus: (now: BackupStatus | StageBackupStatus) => void }> = ({ api, schema, owner, locale, pollMs, status, onStatus }) => {
	useFollow<BackupStatus | StageBackupStatus>({
		going: isGoing(status) ? [status] : [],
		ask: s => 'stage' in owner ? api.stageBackups!.status(schema, owner.stage, s.id) : api.backups!.status(schema, owner.source, 'backup', s.id),
		isGoing, put: onStatus, read: nothing, pollMs
	})
	return (
		<>
			<StatusLine status={status} name={'stage' in owner ? owner.stage : owner.source} locale={locale} />
			{'sources' in status && status.sources.map(s => <StatusLine key={s.source} status={s} name={`↳ ${s.source}`} locale={locale} />)}
		</>
	)
}

/** The backups there are, to choose the one to restore, and how its restore goes */
const RestoreChooser: React.FC<DetailProps & { destructive: boolean }> = ({ api, schema, owner, locale, pollMs, destructive }) => {
	const m = backupMessagesOf(locale)
	const ofStage = 'stage' in owner
	const [choices, setChoices] = useState<RestoreChoice[]>()
	const [chosen, setChosen] = useState<RestoreChoice>()
	const [protection, setProtection] = useState<BackupProtection | null>()
	const [opening, setOpening] = useState(CLOSED)
	// of the backup of a stage, the sources that are restored
	const [sources, setSources] = useState<string[]>([])
	const [target, setTarget] = useState(ofStage ? '' : owner.source)
	const [replace, setReplace] = useState(false)
	const [restores, setRestores] = useState<BackupStatus[]>([])
	const [refused, setRefused] = useState<{ source: string, error: string }[]>([])
	const [error, setError] = useState<string>()
	const [busy, setBusy] = useState(false)

	useEffect(() => {
		let live = true
		const list = ofStage
			? api.stageBackups!.list(schema, owner.stage).then(found => ({ backups: found.backups, encryption: found.encryption }))
			: api.backups!.list(schema, owner.source).then(found => ({ backups: found.backups, encryption: found.destination?.encryption }))
		list.then(found => { if (live) { setChoices(restoreChoicesOf(found.backups)); setProtection(found.encryption) } }, e => { if (live) setError(errorOf(e)) })
		return () => { live = false }
	}, [])

	const put = useCallback((now: BackupStatus) => setRestores(all => [...all.filter(s => s.source !== now.source), now]), [])
	const going = restores.filter(isGoing)
	useFollow({ going, ask: s => api.backups!.status(schema, s.source, 'restore', s.id), isGoing, put, read: nothing, pollMs })

	const choose = (choice: RestoreChoice) => {
		setChosen(choice)
		setSources(choice.sources)
		setOpening(CLOSED)
		setRestores([])
		setRefused([])
	}
	const needs = chosen ? openingOf(chosen, protection) : undefined
	const restore = async () => {
		setBusy(true)
		setRefused([])
		const failed: typeof refused = []
		await Promise.all(sources.map(source =>
			api.backups!.restore(schema, source, chosen!.id, { target: ofStage ? source : target, replace, ...openingRequest(needs!, opening) }).then(put, e => { failed.push({ source, error: errorOf(e) }) })))
		setRefused(failed)
		// again, only the ones that didn't start
		if (ofStage && failed.length) setSources(failed.map(f => f.source))
		if (!failed.length) setOpening(CLOSED)
		setBusy(false)
	}
	const waits = busy || going.length > 0

	if (error) return <div className="lw-notice" role="alert">{error}</div>
	if (!choices) return null
	if (choices.length === 0) return <p className="lw-muted">{m.none}</p>
	return (
		<>
			<p>{m.choose}</p>
			<table className="lw-table lw-form-table" aria-label={m.title}>
				<thead><tr><th /><th>{m.started}</th><th>{m.progress}</th><th>{m.rows}</th><th>{m.size}</th><th /></tr></thead>
				<tbody>
					{choices.map(c => (
						<tr key={c.id} className={c.id === chosen?.id ? 'lw-active' : undefined}>
							<td><input type="radio" name="backup" aria-label={`backup ${c.id}`} checked={c.id === chosen?.id} disabled={waits} onChange={() => choose(c)} /></td>
							<td>{new Date(c.startedAt).toLocaleString(locale)}{c.encrypted && <span role="img" aria-label={m.encrypted} title={m.encrypted}> <Icons.lock size={14} /></span>}</td>
							<td>{c.objects}</td>
							<td>{c.rows.toLocaleString(locale)}</td>
							<td>{formatBytes(c.bytes)}</td>
							<td className="lw-type">{ofStage ? c.sources.join(', ') : c.stage && format(m.ofStage, { name: c.stage })}</td>
						</tr>
					))}
				</tbody>
			</table>
			{chosen && needs && (
				<>
					{ofStage
						? chosen.sources.map(name => (
							<label key={name} className="lw-check">
								<input type="checkbox" aria-label={`restore ${name}`} checked={sources.includes(name)} disabled={waits}
									onChange={e => setSources(e.target.checked ? [...sources, name] : sources.filter(s => s !== name))} /> {name}
							</label>
						))
						: (
							<label className="lw-form-field">
								<span>{m.target}</span>
								<select aria-label="target" value={target} disabled={waits} onChange={e => setTarget(e.target.value)}>
									{[owner.source, ...owner.targets].map(name => <option key={name} value={name}>{name}</option>)}
								</select>
							</label>
							)}
					<label className="lw-check">
						<input type="checkbox" aria-label="replace" checked={replace} disabled={!destructive || waits} onChange={e => setReplace(e.target.checked)} /> {m.replace}
					</label>
					{!destructive && <p className="lw-type">{m.needsDestructive}</p>}
					{replace && <p className="lw-warning-text"><Icons.warning size={14} /> {format(m.replaceNote, { source: ofStage ? sources.join(', ') : target })}</p>}
					<OpeningFields needs={needs} value={opening} onChange={setOpening} destructive={destructive} disabled={waits} locale={locale} />
					<div className="lw-form-actions">
						<button type="button" className={replace ? 'lw-danger' : 'lw-primary'} disabled={waits || sources.length === 0 || !isOpened(needs, opening)} onClick={restore}>{m.restore}</button>
					</div>
				</>
			)}
			{refused.map(f => <div key={f.source} className="lw-notice" role="alert">{ofStage && `${f.source}: `}{f.error}</div>)}
			{restores.map(s => <StatusLine key={s.source} status={s} name={`${m.restore} → ${s.source}`} locale={locale} />)}
		</>
	)
}

export interface BackupActions {
	actions: ActionItem[]
	/** the one shown, and what it asks or answers */
	at?: 'backup' | 'restore'
	detail?: React.ReactNode
	/** another action runs: what these show leaves */
	clear: () => void
}

/**
 * The backup and the restore of a source or of a stage (docs/BACKUP.md), for its tab Actions: the backup starts and
 * its progress is seen there; the restore lists the backups there are, to choose one. The rest is in the tab Backups.
 */
export const useBackupActions = ({ api, schema, owner, locale, revision, disabled, onBackups, pollMs = 1000 }: {
	api?: BackupsApi
	schema: string
	/** undefined: it can't have backups */
	owner?: BackupsOwner
	locale?: string
	revision?: string | number
	disabled?: boolean
	/** goes to the tab Backups */
	onBackups: () => void
	pollMs?: number
}): BackupActions => {
	const m = backupMessagesOf(locale)
	const [at, setAt] = useState<'backup' | 'restore'>()
	const [status, setStatus] = useState<BackupStatus | StageBackupStatus>()
	const [error, setError] = useState<string>()
	const [starting, setStarting] = useState(false)
	const has = !!owner && !!api?.backups && (!('stage' in owner) || !!api.stageBackups)
	const permissions = usePermissions(has ? api : undefined, schema, revision, setError)
	const clear = useCallback(() => setAt(undefined), [])
	const key = !owner ? '' : 'stage' in owner ? `stage ${owner.stage}` : `source ${owner.source}`
	useEffect(() => { setAt(undefined); setStatus(undefined); setError(undefined) }, [schema, key])
	if (!has) return { actions: [], clear }

	const start = async () => {
		setAt('backup')
		setStatus(undefined)
		setError(undefined)
		setStarting(true)
		try {
			setStatus('stage' in owner ? await api!.stageBackups!.start(schema, owner.stage) : await api!.backups!.start(schema, owner.source))
		} catch (e) { setError(errorOf(e)) } finally { setStarting(false) }
	}
	const can = (permission: string) => !permissions || permissions.includes(permission)
	const waits = disabled || !permissions || starting || (!!status && isGoing(status))
	const common = { api: api!, schema, owner, locale, pollMs }
	return {
		actions: [
			{ key: 'backup', name: 'backup', icon: <Icons.exportData size={18} />, text: m.doBackup, allowed: can('backup'), disabled: waits, onRun: start },
			{ key: 'restore', name: 'restore', icon: <Icons.importData size={18} />, text: m.doRestore, allowed: can('backup') && can('restore'), disabled: waits, asks: true, onRun: () => setAt('restore') }
		],
		at,
		clear,
		detail: at && (
			<div className="lw-job" role="region" aria-label={at}>
				{at === 'backup' && error && <div className="lw-notice" role="alert">{error}</div>}
				{at === 'backup' && status && <StartedBackup {...common} status={status} onStatus={setStatus} />}
				{at === 'restore' && <RestoreChooser key={key} {...common} destructive={!!permissions?.includes('destructive')} />}
				<p><button type="button" onClick={onBackups}>{m.title}</button></p>
			</div>
		)
	}
}
