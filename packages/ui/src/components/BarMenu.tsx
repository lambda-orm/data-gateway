import React, { useContext, useEffect, useRef, useState } from 'react'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { Locale } from '../domain/i18n'
import { TabActions, TabImport, TabView } from '../domain/tabActions'
import { BarPlaceContext } from './BarPlace'
import { Icons } from './dialogs'
import { TabActionsContext } from './TabActionsContext'

/**
 * Gives the menus of the bar (Import, Export, View) what this view has for them; false when there is no bar (out of the
 * workspace, in a dialog): the view shows its own buttons
 */
export const useBarItems = (items: Pick<TabActions, 'exports' | 'imports' | 'views'>): boolean => {
	const give = useContext(TabActionsContext)
	const there = useContext(BarPlaceContext) !== undefined && !!give
	const source = useRef({}).current
	useEffect(() => { if (there) give?.(source, items) })
	useEffect(() => () => give?.(source), [])
	return there
}

/** Gives the View of the bar how what this view shows can be seen */
export const useBarViews = (views: TabView[]): boolean => useBarItems({ views })

/** A button of the bar that unfolds a menu: closed by a click out of it, by Escape or when it is left without anything */
export const BarMenu: React.FC<{ label: string, icon: React.ReactNode, empty: boolean, className?: string, children: (close: () => void) => React.ReactNode }> = ({ label, icon, empty, className = '', children }) => {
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
	// nothing in it any more (another tab): closed
	useEffect(() => { if (empty) setOpen(false) }, [empty])
	return (
		<span className="lw-menu" ref={box}>
			<button type="button" className="lw-tool" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} disabled={empty} onClick={() => setOpen(!open)}>{icon}</button>
			{open && <span role="menu" aria-label={label} className={`lw-menu-list lw-export-menu ${className}`}>{children(() => setOpen(false))}</span>}
		</span>
	)
}

/** The Import of the bar: what can be imported in what the active tab shows */
export const ImportButton: React.FC<{ items: TabImport[], locale?: Locale }> = ({ items, locale }) => {
	const x = explorerMessagesOf(locale)
	const titles: Record<TabImport['of'], string> = { workbench: x.workbenchItems, rows: x.exportRows }
	return (
		<BarMenu label={x.importWorkspace} icon={<Icons.upload size={18} />} empty={!items.length}>
			{close => (Object.keys(titles) as TabImport['of'][]).filter(of => items.some(i => i.of === of)).map(of => (
				<span key={of} role="group" aria-label={titles[of]} className="lw-create-group">
					<strong>{titles[of]}</strong>
					{items.filter(i => i.of === of).map(item => <button type="button" key={item.label} role="menuitem" disabled={item.disabled} onClick={() => { close(); item.run() }}>{item.label}</button>)}
				</span>
			))}
		</BarMenu>
	)
}

/** The View of the bar: how what the active tab shows can be seen. With more than one thing to choose it stays open */
export const ViewButton: React.FC<{ views: TabView[], locale?: Locale }> = ({ views, locale }) => {
	const x = explorerMessagesOf(locale)
	return (
		<BarMenu label={x.viewAs} icon={<Icons.views size={18} />} empty={!views.length} className="lw-view-menu">
			{close => views.map(view => (
				<span key={view.label} role="group" aria-label={view.label} className="lw-create-group">
					<strong>{view.label}</strong>
					{view.options.map(option => (
						<button type="button" key={option.label} role={view.any ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={option.on} disabled={option.disabled}
							onClick={() => { option.run(); if (views.length === 1 && !view.any) close() }}>
							<span className="lw-view-mark" aria-hidden="true">{option.on && <Icons.check size={14} />}</span>{option.label}
						</button>
					))}
				</span>
			))}
		</BarMenu>
	)
}
