import React, { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'

/** The places of the bar over the tabs for what the active tab shows: its search box and the tools of its diagram */
export interface BarPlace {
	search: HTMLElement | null
	tools: HTMLElement | null
}

/** The view of a tab that is not the active one: there is a bar, its places are not for it */
export const HIDDEN_PLACE: BarPlace = { search: null, tools: null }

/** None (a dialog, out of the workspace): each view has its search and its tools in a bar of its own */
export const BarPlaceContext = createContext<BarPlace | undefined>(undefined)

/** In its place of the bar over the tabs; without that bar, here (or nowhere: barOnly) */
export const InBar: React.FC<{ place: keyof BarPlace, barOnly?: boolean, children: React.ReactNode }> = ({ place, barOnly, children }) => {
	const bar = useContext(BarPlaceContext)
	if (!bar) return barOnly ? null : <>{children}</>
	const to = bar[place]
	return to ? createPortal(children, to) : null
}

/** What filters the rows of a view: in the search box of the bar */
export const BarFilter: React.FC<{ value: string, onChange: (value: string) => void, label: string, barOnly?: boolean }> = ({ value, onChange, label, barOnly }) => (
	<InBar place="search" barOnly={barOnly}>
		<input type="search" className="lw-mapping-filter" value={value} placeholder={label} aria-label={label} spellCheck={false}
			onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onChange('') }} />
	</InBar>
)

/** What a row says contains the text looked for */
export const rowHas = (text: string, ...values: unknown[]): boolean => {
	const looked = text.trim().toLowerCase()
	return !looked || values.some(v => v !== undefined && v !== null && String(v).toLowerCase().includes(looked))
}
