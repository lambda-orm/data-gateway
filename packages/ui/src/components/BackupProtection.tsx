import React from 'react'
import { backupMessagesOf } from '../domain/backupI18n'
import { BackupProtection, BackupStatus, encryptsNext, StageBackupStatus, signatureOf, OpeningNeeds } from '../domain/backups'
import { Icons } from './dialogs'

/** Whether the next backup is encrypted: as its destination says until somebody changes it, and fixed when its destination requires it or has no keys */
export const EncryptCheck: React.FC<{ protection?: BackupProtection | null, value?: boolean, onChange: (value: boolean) => void, disabled?: boolean, locale?: string }> = ({ protection, value, onChange, disabled, locale }) => {
	const m = backupMessagesOf(locale)
	const can = !!protection?.encrypts
	const title = protection?.error ?? (protection?.required ? m.encryptRequired : can ? undefined : m.encryptNoKeys)
	return (
		<label className="lw-check" title={title}>
			<input type="checkbox" aria-label="encrypt" checked={encryptsNext(protection, value)} disabled={disabled || !can || protection.required} onChange={e => onChange(e.target.checked)} /> {m.encrypt}
			{title && <span className="lw-type"> · {title}</span>}
		</label>
	)
}

/** What is said of one next to its state: that its signature isn't good */
export const ProtectionMark: React.FC<{ status: BackupStatus | StageBackupStatus, locale?: string }> = ({ status, locale }) => {
	const m = backupMessagesOf(locale)
	const signature = signatureOf(status)
	return (
		<>
			{(signature === 'invalid' || signature === 'untrusted') && <div className="lw-error-text">{m[signature]}</div>}
		</>
	)
}

/** The private key of an encrypted backup: it goes with the request and nothing keeps it */
export const PrivateKeyField: React.FC<{ keys?: string[], value: string, onChange: (value: string) => void, disabled?: boolean, locale?: string }> = ({ keys = [], value, onChange, disabled, locale }) => {
	const m = backupMessagesOf(locale)
	return (
		<>
			<label className="lw-form-field">
				<span>{m.privateKey}</span>
				<input type="password" aria-label="private key" autoComplete="off" spellCheck={false} placeholder="AGE-SECRET-KEY-PQ-1…" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />
			</label>
			{keys.length > 0 && <div className="lw-type">{m.opensWith}{keys.map(key => <div key={key}><code>{key}</code></div>)}</div>}
			<p className="lw-type">{m.privateKeyNote}</p>
		</>
	)
}

export interface Opening { identity: string, unsigned: boolean }
export const CLOSED: Opening = { identity: '', unsigned: false }

/** What a restore asks to open a backup: its private key, or to accept that nobody signed it */
export const OpeningFields: React.FC<{ needs: OpeningNeeds, value: Opening, onChange: (value: Opening) => void, destructive: boolean, disabled?: boolean, locale?: string }> = ({ needs, value, onChange, destructive, disabled, locale }) => {
	const m = backupMessagesOf(locale)
	return (
		<>
			{needs.refused && <p className="lw-error-text">{m[needs.refused]}</p>}
			{needs.key && !needs.refused && <PrivateKeyField keys={needs.keys} value={value.identity} onChange={identity => onChange({ ...value, identity })} disabled={disabled} locale={locale} />}
			{needs.unsigned && (
				<>
					<label className="lw-check">
						<input type="checkbox" aria-label="unsigned" checked={value.unsigned} disabled={disabled || !destructive} onChange={e => onChange({ ...value, unsigned: e.target.checked })} /> {m.unsigned}
					</label>
					<p className="lw-warning-text"><Icons.warning size={14} /> {m.unsignedNote}</p>
				</>
			)}
		</>
	)
}
