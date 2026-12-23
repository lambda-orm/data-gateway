import React, { useContext, useEffect, useRef, useState } from 'react'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { Locale, messagesOf } from '../domain/i18n'
import { TabExport } from '../domain/tabActions'
import { BarPlaceContext } from './BarPlace'
import { Icons } from './dialogs'
import { TabActionsContext } from './TabActionsContext'

/** a text as a file of its own; its extension once */
export const saveText = (text: string, name: string, extension: string, type = 'text/plain'): void => {
	const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
	const link = document.createElement('a')
	link.href = url
	link.download = name.endsWith(`.${extension}`) ? name : `${name}.${extension}`
	document.body.appendChild(link)
	link.click()
	link.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Gives the Export of the bar what this view can export now; false when there is no bar (out of the workspace, in a
 * dialog): the view shows its own buttons
 */
export const useBarExports = (items: TabExport[]): boolean => {
	const give = useContext(TabActionsContext)
	const there = useContext(BarPlaceContext) !== undefined && !!give
	const source = useRef({}).current
	useEffect(() => { if (there) give?.(source, { exports: items }) })
	useEffect(() => () => give?.(source), [])
	return there
}

/** The Export of the bar: all that what the active tab shows can be exported as, by what it is */
export const ExportButton: React.FC<{ items: TabExport[], locale?: Locale }> = ({ items, locale }) => {
	const x = explorerMessagesOf(locale)
	const label = messagesOf(locale).exportAs
	const titles: Record<TabExport['of'], string> = { definition: x.exportDefinition, text: x.exportText, diagram: x.exportDiagram, result: x.exportResult, plan: x.exportPlan, rows: x.exportRows }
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
	// nothing to export any more (another tab): closed
	useEffect(() => { if (!items.length) setOpen(false) }, [items.length])
	const groups = (Object.keys(titles) as TabExport['of'][]).map(of => ({ of, items: items.filter(i => i.of === of) })).filter(g => g.items.length > 0)
	return (
		<span className="lw-menu" ref={box}>
			<button type="button" className="lw-tool" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} disabled={!items.length} onClick={() => setOpen(!open)}><Icons.download size={18} /></button>
			{open && (
				<span role="menu" aria-label={label} className="lw-menu-list lw-export-menu">
					{groups.map(g => (
						<span key={g.of} role="group" aria-label={titles[g.of]} className="lw-create-group">
							<strong>{titles[g.of]}</strong>
							{g.items.map(item => <button type="button" key={item.label} role="menuitem" disabled={item.disabled} onClick={() => { setOpen(false); item.run() }}>{item.label}</button>)}
						</span>
					))}
				</span>
			)}
		</span>
	)
}
