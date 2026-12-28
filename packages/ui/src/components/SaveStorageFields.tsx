import React from 'react'
import { backupMessagesOf } from '../domain/backupI18n'
import { compressionIn, compressionOf, compressionText, encryptsNext, isInside, protectionIn, StorageChoice, StoragePath } from '../domain/backups'
import { format } from '../domain/i18n'
import { CompressionSelect } from './BackupCompression'

export interface SaveStorageFieldsProps {
	to: StoragePath
	storages: StorageChoice[]
	storage?: StorageChoice
	onChange: (to: StoragePath) => void
	locale?: string
}

/** Where in the storages of the gateway the files of a query go, and how: what the storage says, unless it is changed here */
export const SaveStorageFields: React.FC<SaveStorageFieldsProps> = ({ to, storages, storage, onChange, locale }) => {
	const m = backupMessagesOf(locale)
	const protection = protectionIn(storage, to.path)
	const usual = compressionText(compressionIn(storage, to.path), m.uncompressed)
	return (
		<div className="lw-save-split">
			<label className="lw-check">Storage{' '}
				<select aria-label="export storage" value={to.storage} onChange={e => onChange({ storage: e.target.value, path: storages.find(s => s.name === e.target.value)?.paths[0] })}>
					{storages.map(s => <option key={s.name} value={s.name} title={s.description}>{s.name}</option>)}
				</select>
			</label>
			<label className="lw-check">Path{' '}
				<select aria-label="export path" value={to.path ?? ''} onChange={e => onChange({ ...to, path: e.target.value || undefined, encrypt: undefined })}>
					{(storage?.paths ?? []).map(path => <option key={path} value={path}>{path}</option>)}
					<option value="">{m.wholeStorage}</option>
				</select>
			</label>
			<label className="lw-check">{m.subfolder}{' '}
				<input type="text" aria-label="export folder" value={to.folder ?? ''} spellCheck={false} onChange={e => onChange({ ...to, folder: e.target.value || undefined })} />
			</label>
			{!isInside(to.folder ?? '') && <span className="lw-error-text" role="alert">{m.subfolderWrong}</span>}
			<label className="lw-check">{m.compression}{' '}
				<CompressionSelect label="export compression" usual={format(m.asStorage, { what: usual })} value={compressionOf(to.compression)} onChange={compression => onChange({ ...to, compression })} locale={locale} />
			</label>
			<label className="lw-check">{m.encryption}{' '}
				<select aria-label="export encryption" disabled={!protection?.encrypts || protection.required} value={to.encrypt === undefined || protection?.required ? '' : String(to.encrypt)}
					onChange={e => onChange({ ...to, encrypt: e.target.value === '' ? undefined : e.target.value === 'true' })}>
					<option value="">{format(m.asStorage, { what: encryptsNext(protection) ? m.encrypted : m.plain })}</option>
					{protection?.encrypts && <option value="true">{m.encrypted}</option>}
					{protection?.encrypts && <option value="false">{m.plain}</option>}
				</select>
			</label>
		</div>
	)
}
