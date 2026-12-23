import React, { useState } from 'react'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { InBar } from './BarPlace'

/** Looks for a text in an editor and goes to its match n (from 0, around): which one it is there and how many there are */
export type FindInText = (text: string, n: number) => { at: number, total: number }

/** The search box of the bar, over the text of an editor: Enter goes to the next match, Shift+Enter to the one before */
export const TextSearch: React.FC<{ find: FindInText, locale?: string }> = ({ find, locale }) => {
	const m = explorerMessagesOf(locale)
	const [text, setText] = useState('')
	const [found, setFound] = useState({ at: 0, total: 0 })
	const look = (value: string, n: number) => { setText(value); setFound(find(value, n)) }
	return (
		<InBar place="search" barOnly>
			<input type="search" value={text} placeholder={m.searchText} aria-label={m.searchText} title={`${m.searchText} (Enter ↓, Shift+Enter ↑)`} spellCheck={false}
				onChange={e => look(e.target.value, 0)}
				onKeyDown={e => {
					if (e.key === 'Enter') { e.preventDefault(); look(text, found.at + (e.shiftKey ? -1 : 1)) }
					if (e.key === 'Escape') look('', 0)
				}} />
			{text && <span className="lw-type lw-found-count" role="status">{found.total ? found.at + 1 : 0}/{found.total}</span>}
		</InBar>
	)
}
