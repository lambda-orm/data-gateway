import React, { useEffect, useState } from 'react'
import { AdminApiPort, SchemaVariable } from '../application/ports'
import { backupMessagesOf } from '../domain/backupI18n'
import { Destination, DESTINATION_TYPES, destinationFields, destinationOf, DestinationType, isComplete, sourceTo, writtenDestinationOf, backupOf } from '../domain/backups'
import { plainSecretIn, variableOf, variableValueOf } from '../domain/connectionForm'
import { connectionMessagesOf } from '../domain/connectionI18n'
import { format } from '../domain/i18n'
import { fromYaml } from '../domain/results'
import { Fields } from './ConnectionFields'
import { Modal } from './dialogs'

export type DestinationAdmin = Pick<AdminApiPort, 'readSchema' | 'patchSchema' | 'variables' | 'setVariables'>

export interface BackupDestinationProps {
	admin: DestinationAdmin
	schema: string
	/** the ones it can be said of: of a stage, several to choose from */
	sources: string[]
	onSaved: () => void
	onClose: () => void
	theme?: 'light' | 'dark'
	locale?: string
}

const errorOf = (e: any): string => e?.message ?? String(e)

/** Where the backups of a source go: a folder of the gateway, an FTP or an S3. It is written in the source, beside its connection */
export const BackupDestination: React.FC<BackupDestinationProps> = ({ admin, schema, sources, onSaved, onClose, theme, locale }) => {
	const m = backupMessagesOf(locale)
	const c = connectionMessagesOf(locale)
	const [source, setSource] = useState(sources[0])
	/** the source as it was read, to change only what is still so */
	const [read, setRead] = useState<any>()
	const [destination, setDestination] = useState<Destination>()
	const [variables, setVariables] = useState<SchemaVariable[]>()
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
			setDestination(destinationOf(writtenDestinationOf(element)))
		}).catch(e => { if (live) setError(errorOf(e)) })
		return () => { live = false }
	}, [admin, schema, source])
	useEffect(() => {
		let live = true
		admin.variables(schema).then(r => { if (live) setVariables(r.variables) }, () => undefined)
		return () => { live = false }
	}, [admin, schema])

	const attempt = async (task: () => Promise<void>): Promise<boolean> => {
		setBusy(true)
		setError(undefined)
		try { await task(); return true } catch (e) { setError(errorOf(e)); return false } finally { setBusy(false) }
	}
	const saveVariable = (name: string, field: string, text: string) => attempt(async () => {
		setVariables((await admin.setVariables(schema, { set: { [name]: variableValueOf(undefined, field, text) } })).variables)
	})
	const save = async () => {
		const saved = await attempt(async () => {
			await admin.patchSchema(schema, { op: 'set', at: ['infrastructure', 'sources', source], value: sourceTo(read, destination), expected: read })
		})
		if (saved) onSaved()
	}

	const written = writtenDestinationOf(read)
	// what is written can't be a form: a variable that has all of it
	const variable = !destination && variableOf(written)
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
				<span>{m.goToType}</span>
				<select aria-label="backup type" disabled={!read || busy} value={destination?.type ?? ''}
					onChange={e => setDestination(e.target.value ? { type: e.target.value as DestinationType, form: { values: {}, extra: {} } } : undefined)}>
					<option value="">{variable ? `\${${variable}}` : c.backupNone}</option>
					{DESTINATION_TYPES.map(type => <option key={type} value={type}>{type === 'file' ? c.backupFile : type.toUpperCase()}</option>)}
				</select>
			</label>
			{destination && (
				<Fields fields={destinationFields(destination.type)} form={destination.form} editable={!busy} m={c} prefix="backup "
					variables={{ source: `${source}_BACKUP`, names: variables?.filter(v => v.defined).map(v => v.name), connects: false, save: saveVariable }}
					onChange={form => setDestination({ ...destination, form })} />
			)}
			{destination?.type === 'file' && <p className="lw-type">{m.folderNote}</p>}
			{destination && plainSecretIn(backupOf(destination)) && <p className="lw-warning-text" role="note">{format(m.plainSecret, { button: '${ }' })}</p>}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-form-actions">
				<button type="button" disabled={busy} onClick={onClose}>{m.close}</button>
				<button type="button" className="lw-primary" disabled={busy || !read || (destination ? !isComplete(destination) : !!variable)} onClick={save}>{m.save}</button>
			</div>
		</Modal>
	)
}
