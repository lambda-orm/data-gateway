import React, { useEffect, useState } from 'react'
import { AdminApiPort } from '../application/ports'
import { backupMessagesOf } from '../domain/backupI18n'
import { compressionIn, compressionOf, compressionText, encryptsNext, isCompression, isInside, ownPlaceOf, protectionIn, sourceTo, StorageChoice, StoragePath, storagePathOf, writtenDestinationOf } from '../domain/backups'
import { variableOf } from '../domain/connectionForm'
import { connectionMessagesOf } from '../domain/connectionI18n'
import { format } from '../domain/i18n'
import { fromYaml } from '../domain/results'
import { CompressionSelect } from './BackupCompression'
import { Icons, Modal } from './dialogs'

export type DestinationAdmin = Pick<AdminApiPort, 'readSchema' | 'patchSchema' | 'storages'>

export interface BackupDestinationProps {
	admin: DestinationAdmin
	schema: string
	/** the ones it can be said of: of a stage, several to choose from */
	sources: string[]
	/** where they go now, as the gateway says it: it may be in a variable of the connection */
	current?: string
	onSaved: () => void
	onClose: () => void
	theme?: 'light' | 'dark'
	locale?: string
}

const errorOf = (e: any): string => e?.message ?? String(e)

/** Where the backups of a source go: a storage of the gateway, and where in it. How it is reached is said once, in the administration */
export const BackupDestination: React.FC<BackupDestinationProps> = ({ admin, schema, sources, current, onSaved, onClose, theme, locale }) => {
	const m = backupMessagesOf(locale)
	const [source, setSource] = useState(sources[0])
	/** the source as it was read, to change only what is still so */
	const [read, setRead] = useState<any>()
	const [chosen, setChosen] = useState<StoragePath>()
	const [storages, setStorages] = useState<StorageChoice[]>()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()

	useEffect(() => {
		let live = true
		setRead(undefined)
		setError(undefined)
		admin.readSchema(schema, true).then(file => {
			if (!live) return
			const element = ((fromYaml(file.text) as any)?.infrastructure?.sources ?? []).find((s: any) => s?.name === source)
			setRead(element)
			setChosen(storagePathOf(writtenDestinationOf(element)))
		}).catch(e => { if (live) setError(errorOf(e)) })
		return () => { live = false }
	}, [admin, schema, source])
	useEffect(() => {
		let live = true
		Promise.resolve(admin.storages?.() ?? []).then(list => { if (live) setStorages(list) }, e => { if (live) setError(errorOf(e)) })
		return () => { live = false }
	}, [admin])

	const save = async () => {
		setBusy(true)
		setError(undefined)
		try {
			await admin.patchSchema(schema, { op: 'set', at: ['infrastructure', 'sources', source], value: sourceTo(read, chosen), expected: read })
			onSaved()
		} catch (e) { setError(errorOf(e)) } finally { setBusy(false) }
	}

	const written = writtenDestinationOf(read)
	const inStorage = storagePathOf(written)
	// what it has and isn't a storage: it goes on as it is until one is chosen
	const variable = variableOf(written)
	const own = inStorage ? undefined : ownPlaceOf(written) ?? (variable ? `\${${variable}}` : current)
	const storage = storages?.find(s => s.name === chosen?.storage)
	const paths = [...new Set([...(storage?.paths ?? []), ...(chosen?.path ? [chosen.path] : [])])]
	const names = [...new Set([...(storages ?? []).map(s => s.name), ...(chosen ? [chosen.storage] : [])])]
	const inside = isInside(chosen?.folder ?? '')
	const protection = protectionIn(storage, chosen?.path)
	const compression = compressionOf(chosen?.compression)
	const place = chosen && [chosen.storage, chosen.path, chosen.folder?.trim().replace(/\/+$/, ''), schema].filter(Boolean).join(' / ')
	const choose = (name: string) => {
		const of = storages?.find(s => s.name === name)
		setChosen(name ? { storage: name, path: of?.paths[0] } : undefined)
	}
	return (
		<Modal title={sources.length > 1 ? m.destination : `${m.destination}: ${source}`} onClose={onClose} theme={theme}>
			{sources.length > 1 && (
				<label className="lw-form-field">
					<span>source</span>
					<select aria-label="source" value={source} disabled={busy} onChange={e => setSource(e.target.value)}>
						{sources.map(name => <option key={name} value={name}>{name}</option>)}
					</select>
				</label>
			)}
			<label className="lw-form-field">
				<span>Storage</span>
				<select aria-label="backup storage" disabled={!read || busy} value={chosen?.storage ?? ''} onChange={e => choose(e.target.value)}>
					<option value="">{own ? format(m.now, { place: own }) : connectionMessagesOf(locale).backupNone}</option>
					{names.map(name => <option key={name} value={name} title={storages?.find(s => s.name === name)?.description}>{name}</option>)}
				</select>
			</label>
			{chosen && (
				<>
					<label className="lw-form-field">
						<span>Path</span>
						<select aria-label="backup path" disabled={busy} value={chosen.path ?? ''} onChange={e => setChosen({ ...chosen, path: e.target.value || undefined, encrypt: undefined })}>
							{paths.map(path => <option key={path} value={path}>{path}</option>)}
							<option value="">{m.wholeStorage}</option>
						</select>
					</label>
					<label className="lw-form-field">
						<span>{m.subfolder}</span>
						<input type="text" aria-label="backup folder" disabled={busy} value={chosen.folder ?? ''} spellCheck={false} onChange={e => setChosen({ ...chosen, folder: e.target.value })} />
					</label>
					<label className="lw-form-field">
						<span>{m.encryption}</span>
						<select aria-label="backup encryption" disabled={busy || protection?.required || (!protection?.encrypts && chosen.encrypt === undefined)}
							value={protection?.required || chosen.encrypt === undefined ? '' : String(chosen.encrypt)}
							onChange={e => setChosen({ ...chosen, encrypt: e.target.value === '' ? undefined : e.target.value === 'true' })}>
							<option value="">{format(m.asStorage, { what: encryptsNext(protection) ? m.encrypted : m.plain })}</option>
							{(protection?.encrypts || chosen.encrypt === true) && <option value="true">{m.encrypted}</option>}
							<option value="false">{m.plain}</option>
						</select>
					</label>
					{(protection?.required || !protection?.encrypts) && <p className="lw-type">{protection?.required ? <><Icons.lock size={14} /> {m.encryptRequired}</> : m.encryptNoKeys}</p>}
					<label className="lw-form-field">
						<span>{m.compression}</span>
						<CompressionSelect label="backup compression" levels value={compression} disabled={busy} locale={locale} onChange={of => setChosen({ ...chosen, compression: of })}
							usual={chosen.compression && !compression ? String(chosen.compression) : format(m.asStorage, { what: compressionText(compressionIn(storage, chosen.path), m.uncompressed) || '?' })} />
					</label>
					{inside ? <p className="lw-type">{format(m.eachSchema, { place: place! })}</p> : <p className="lw-warning-text" role="note">{m.subfolderWrong}</p>}
				</>
			)}
			{storages?.length === 0 && <p className="lw-type">{m.noStorages}</p>}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-form-actions">
				<button type="button" disabled={busy} onClick={onClose}>{m.close}</button>
				<button type="button" className="lw-primary" disabled={busy || !read || !inside || (compression && !isCompression(compression)) || (!chosen && !inStorage)} onClick={save}>{m.save}</button>
			</div>
		</Modal>
	)
}
