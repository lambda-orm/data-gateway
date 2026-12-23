import React, { useState } from 'react'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { messagesOf } from '../domain/i18n'
import { TabAction, TabActionName, TabActions } from '../domain/tabActions'
import { wizardMessagesOf } from '../domain/wizardI18n'
import { Icons } from './dialogs'

export interface ActionBarProps {
	actions: TabActions
	/** the bar over the tabs: what doesn't apply stays in its place, disabled; without it, it isn't there */
	fixed?: boolean
	/** Save All: how many tabs have changes not saved */
	saveAll?: { count: number, busy?: boolean, run: () => void }
	/** what goes after what is always there, before the tools of a text: the search box */
	children?: React.ReactNode
	locale?: string
}

/** What can be done with an element, as icons with their tooltips: with it, with its changes, with its text */
export const ActionBar: React.FC<ActionBarProps> = ({ actions, fixed = false, saveAll, locale, children }) => {
	const m = applicationMessagesOf(locale)
	const x = explorerMessagesOf(locale)
	const w = messagesOf(locale)
	const wz = wizardMessagesOf(locale)
	const [copied, setCopied] = useState(false)
	const tool = (name: TabActionName, usual: string, Icon: typeof Icons.edit, keys?: string, always = fixed) => {
		const action: TabAction | undefined = actions[name]
		if (!action && !always) return null
		const label = action?.label ?? usual
		return (
			<button key={name} type="button" className="lw-tool" aria-label={label} title={keys ? `${label} (${keys})` : label} disabled={!action || action.disabled} onClick={() => action?.run()}>
				<Icon size={18} />
			</button>
		)
	}
	const group = (...tools: React.ReactNode[]) => tools.some(Boolean) ? <span className="lw-save lw-save-tools">{tools}</span> : null
	const copy = actions.copy && {
		...actions.copy,
		run: () => { actions.copy!.run(); setCopied(true); setTimeout(() => setCopied(false), 1500) }
	}
	return (
		<>
			{group(tool('edit', m.edit, Icons.edit), tool('save', x.save, Icons.save, 'Ctrl+S'), tool('saveAs', x.saveAs, Icons.saveAs),
				saveAll && (
					<button key="saveAll" type="button" className="lw-tool lw-save-all" aria-label={x.saveAll} title={saveAll.count ? `${x.saveAll} (${saveAll.count})` : x.saveAll} disabled={!saveAll.count || saveAll.busy} onClick={saveAll.run}>
						<Icons.saveAll size={18} />{saveAll.count > 0 && <span className="lw-count" aria-hidden="true">{saveAll.count}</span>}
					</button>
				),
				tool('cancel', m.cancel, Icons.close))}
			{group(tool('undo', x.undo, Icons.undo, 'Ctrl+Z'), tool('redo', x.redo, Icons.redo, 'Ctrl+Y'))}
			{group(tool('rename', m.renameElement, Icons.rename), tool('remove', m.deleteElement, Icons.trash))}
			{children}
			{group(
				copy && <button key="copy" type="button" className="lw-tool" aria-label={w.copyQuery} title={copied ? w.copiedQuery : w.copyQuery} disabled={copy.disabled} onClick={copy.run}><Icons.copy size={18} /></button>,
				tool('format', w.formatQueryText, Icons.format, undefined, false),
				actions.wizard && <button key="wizard" type="button" className="lw-tool" aria-label={wz.wizard} title={wz.title} disabled={actions.wizard.disabled} onClick={actions.wizard.run}><Icons.wizard size={18} /></button>,
				copied && <span key="copied" className="lw-type" role="status">{w.copiedQuery}</span>
			)}
		</>
	)
}
