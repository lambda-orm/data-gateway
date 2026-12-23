import React from 'react'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { Locale, messagesOf } from '../domain/i18n'
import { TabExport } from '../domain/tabActions'
import { BarMenu, useBarItems } from './BarMenu'
import { Icons } from './dialogs'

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

/** Gives the Export of the bar what this view can export now; false when there is no bar */
export const useBarExports = (exports: TabExport[]): boolean => useBarItems({ exports })

/** The Export of the bar: all that what the active tab shows can be exported as, by what it is */
export const ExportButton: React.FC<{ items: TabExport[], locale?: Locale }> = ({ items, locale }) => {
	const x = explorerMessagesOf(locale)
	const titles: Record<TabExport['of'], string> = { definition: x.exportDefinition, text: x.exportText, diagram: x.exportDiagram, result: x.exportResult, plan: x.exportPlan, rows: x.exportRows, workbench: x.workbenchItems }
	const groups = (Object.keys(titles) as TabExport['of'][]).map(of => ({ of, items: items.filter(i => i.of === of) })).filter(g => g.items.length > 0)
	return (
		<BarMenu label={messagesOf(locale).exportAs} icon={<Icons.download size={18} />} empty={!items.length}>
			{close => groups.map(g => (
				<span key={g.of} role="group" aria-label={titles[g.of]} className="lw-create-group">
					<strong>{titles[g.of]}</strong>
					{g.items.map(item => <button type="button" key={item.label} role="menuitem" disabled={item.disabled} onClick={() => { close(); item.run() }}>{item.label}</button>)}
				</span>
			))}
		</BarMenu>
	)
}
