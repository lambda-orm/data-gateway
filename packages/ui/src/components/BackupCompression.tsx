import React from 'react'
import { backupMessagesOf } from '../domain/backupI18n'
import { BackupCompression, BackupStatus, COMPRESSIONS, CompressionAlgorithm, compressionsOf, compressionText, elapsedOf, encryptionsOf, isEncrypted, keysOf, LAST_LEVEL, shortKey, StageBackupStatus } from '../domain/backups'
import { formatDuration } from '../domain/results'
import { Icons } from './dialogs'

export interface CompressionSelectProps {
	/** undefined: as `usual` says */
	value?: BackupCompression
	onChange: (value: BackupCompression | undefined) => void
	/** what the first option says: how it is without choosing */
	usual: string
	label: string
	/** also its level: how much it tries */
	levels?: boolean
	disabled?: boolean
	locale?: string
}

/** How something is compressed: its algorithm and, if asked, its level */
export const CompressionSelect: React.FC<CompressionSelectProps> = ({ value, onChange, usual, label, levels, disabled, locale }) => {
	const m = backupMessagesOf(locale)
	const last = value ? LAST_LEVEL[value.algorithm] : 0
	return (
		<span className="lw-connection-field">
			<select aria-label={label} disabled={disabled} value={value?.algorithm ?? ''} onChange={e => onChange(e.target.value ? { algorithm: e.target.value as CompressionAlgorithm } : undefined)}>
				<option value="">{usual}</option>
				{COMPRESSIONS.map(c => <option key={c} value={c}>{compressionText({ algorithm: c }, m.uncompressed)}</option>)}
			</select>
			{levels && value && last > 0 && (
				<input type="number" aria-label={`${label} level`} min={1} max={last} placeholder={`${m.level} 1–${last}`} title={m.levelNote} disabled={disabled} value={value.level ?? ''}
					onChange={e => onChange({ algorithm: value.algorithm, ...(e.target.value === '' ? {} : { level: Number(e.target.value) }) })} />
			)}
		</span>
	)
}

/** How long it took, or has been going */
export const Took: React.FC<{ status: BackupStatus | StageBackupStatus }> = ({ status }) => {
	const ms = elapsedOf(status)
	// one from before only knows its seconds
	const short = status.elapsedMs === undefined && ms !== undefined && ms < 1000
	return <td>{ms === undefined ? '—' : short ? '< 1 s' : formatDuration(ms)}</td>
}

/** With what a backup was made: its compression, its encryption and the references of the keys that open it */
export const MadeWith: React.FC<{ status: BackupStatus | StageBackupStatus, locale?: string }> = ({ status, locale }) => {
	const m = backupMessagesOf(locale)
	const keys = keysOf(status)
	return (
		<>
			<td>{compressionsOf(status, m.uncompressed) || '—'}</td>
			<td>
				{isEncrypted(status)
					? <span title={[encryptionsOf(status), ...keys].join('\n')}><span role="img" aria-label={m.encrypted}><Icons.lock size={14} /></span> {encryptionsOf(status).split(' ')[0] || m.encrypted}{keys.map(key => <div key={key}><code className="lw-type">{shortKey(key)}</code></div>)}</span>
					: m.plain}
			</td>
		</>
	)
}
