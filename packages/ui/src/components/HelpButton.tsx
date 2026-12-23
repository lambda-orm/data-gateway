import React, { useEffect, useRef, useState } from 'react'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { Locale } from '../domain/i18n'
import { helpLinks, HelpTopic, wikiHome } from '../domain/wikiHelp'
import { Icons } from './dialogs'

/** The Help of the bar: what the wiki explains of what the active tab shows, each one opened there (another tab of the browser) */
export const HelpButton: React.FC<{ topics: HelpTopic[], locale?: Locale }> = ({ topics, locale }) => {
	const x = explorerMessagesOf(locale)
	const [open, setOpen] = useState(false)
	const box = useRef<HTMLSpanElement>(null)
	useEffect(() => {
		if (!open) return
		const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
		const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
		document.addEventListener('mousedown', outside)
		document.addEventListener('keydown', escape)
		return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
	}, [open])
	const links = helpLinks(topics, locale)
	const item = (title: string, url: string) => (
		<a key={url} role="menuitem" href={url} title={url} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
			<span>{title}</span><Icons.external size={14} />
		</a>
	)
	return (
		<span className="lw-menu" ref={box}>
			<button type="button" className="lw-tool" aria-label={x.helpOf} title={x.helpOf} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icons.help size={18} /></button>
			{open && (
				<span role="menu" aria-label={x.helpOf} className="lw-menu-list lw-export-menu lw-help-menu">
					{(['IDE', 'λORM'] as const).map(of => {
						const own = links.filter(l => l.of === of)
						return own.length > 0 && (
							<span key={of} role="group" aria-label={of} className="lw-create-group">
								<strong>{of}</strong>
								{own.map(l => item(l.title, l.url))}
							</span>
						)
					})}
					<span className="lw-create-group lw-help-wiki">{item(x.openWiki, wikiHome(locale))}</span>
				</span>
			)}
		</span>
	)
}
