import React from 'react'
import { informationMessagesOf } from '../domain/informationI18n'
import { Icons } from './dialogs'

/** Something relevant of an item, in its tab Information: not shown without a value (0 is one) */
export type Fact = [label: string, value: React.ReactNode]

/** a list of names as a value: how many, and which (the first ones, when they are many) */
export const namesFact = (names: string[], most = 12): React.ReactNode =>
	names.length === 0 ? undefined : `${names.length}: ${names.slice(0, most).join(', ')}${names.length > most ? '…' : ''}`

/** the names of a list of the schema (entities, roles, sources) */
export const namesIn = (value: unknown): string[] => Array.isArray(value) ? value.map(x => String(x?.name ?? '')).filter(Boolean) : []

/** What is relevant of an item: a label and its value by row */
export const Facts: React.FC<{ facts: Fact[] }> = ({ facts }) => {
	const shown = facts.filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== false)
	return shown.length === 0
		? null
		: <dl className="lw-facts">{shown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

/** The first tab of an item */
export const InformationTab: React.FC<{ selected: boolean, onSelect: () => void, locale?: string }> = ({ selected, onSelect, locale }) => (
	<button type="button" role="tab" aria-selected={selected} className={selected ? 'lw-active' : ''} onClick={onSelect}><Icons.info size={14} />{informationMessagesOf(locale).information}</button>
)

export interface InformationProps {
	name: string
	/** undefined: nothing says one */
	description?: string
	/** with them, what is typed */
	onName?: (name: string) => void
	onDescription?: (description: string) => void
	/** an item that has no description (the domain, a file) */
	noDescription?: boolean
	facts?: Fact[]
	locale?: string
	children?: React.ReactNode
}

/** What an item is: its name, its description and what is relevant of it */
export const Information: React.FC<InformationProps> = ({ name, description, onName, onDescription, noDescription, facts = [], locale, children }) => {
	const t = informationMessagesOf(locale)
	return (
		<div className="lw-information">
			<label className="lw-form-field"><span>{t.name}</span><input aria-label={t.name} readOnly={!onName} value={name} onChange={e => onName?.(e.target.value)} /></label>
			{!noDescription && (
				<label className="lw-form-field lw-form-wide"><span>{t.description}</span>
					<textarea aria-label={t.description} rows={4} readOnly={!onDescription} value={description ?? ''} onChange={e => onDescription?.(e.target.value)} />
				</label>
			)}
			{children}
			<Facts facts={facts} />
		</div>
	)
}
