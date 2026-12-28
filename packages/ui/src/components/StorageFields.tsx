import React from 'react'
import { backupOf, destinationFields, destinationOf, DESTINATION_TYPES, DestinationType } from '../domain/backups'
import { gatewayVariableMessagesOf } from '../domain/connectionI18n'
import { Fields } from './ConnectionFields'

export interface StorageFieldsProps {
	/** `{ type, … }`: how it is reached, as it is written */
	value: Record<string, unknown>
	onChange: (value: Record<string, unknown>) => void
	editable: boolean
	/** the variable its credentials are suggested with: `<NAME>_PASSWORD` */
	name: string
	/** the variables that have a value */
	variables?: string[]
	locale?: string
}

/** How a storage of the gateway is reached: a folder, an FTP or an S3, with the same form the destination of a source has */
export const StorageFields: React.FC<StorageFieldsProps> = ({ value, onChange, editable, name, variables, locale }) => {
	const c = gatewayVariableMessagesOf(locale)
	const destination = destinationOf(value) ?? { type: 'file' as DestinationType, form: { values: {}, extra: {} } }
	return (
		<>
			<label className="lw-form-field">
				<span>type</span>
				<select aria-label="storage type" disabled={!editable} value={destination.type} onChange={e => onChange({ type: e.target.value })}>
					{DESTINATION_TYPES.map(type => <option key={type} value={type}>{type === 'file' ? c.backupFile : type.toUpperCase()}</option>)}
				</select>
			</label>
			<Fields fields={destinationFields(destination.type)} form={destination.form} editable={editable} m={c} prefix="storage "
				variables={{ source: name, names: variables, connects: false }}
				onChange={form => onChange(backupOf({ ...destination, form }))} />
		</>
	)
}
