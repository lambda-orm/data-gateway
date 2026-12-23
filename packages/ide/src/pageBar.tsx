import React, { useRef, useState } from 'react'
import { ConfirmDialog, InBar, useBarViews, useTabActions } from '@lambdaorm/ui'
import { LucideIcon, RotateCcw } from 'lucide-react'
import { securityTextsOf } from './securityTexts'
import { usePrefs } from './shared'

/*
 * The pages of the IDE (its connections, the administration of a gateway) in the bar over the tabs: what every item has
 * (edit, save, cancel, delete) in its place there, and what is only of a page as icons of its tools.
 */

export interface PageTool { label: string, icon: LucideIcon, run: () => void, disabled?: boolean }

/** What is only of this page (add, reload, execute), in the bar while its tab is the active one */
export const PageTools: React.FC<{ tools: (PageTool | false | undefined)[] }> = ({ tools }) => {
	// a label with its own + (Add a user): the icon says it
	const shown = tools.filter((x): x is PageTool => !!x).map(x => ({ ...x, label: x.label.replace(/^\+\s*/, '') }))
	if (!shown.length) return null
	return (
		<InBar place="tools">
			<span className="lw-tool-group" role="group">
				{shown.map(({ label, icon: Icon, run, disabled }) => (
					<button key={label} type="button" className="lw-tool" aria-label={label} title={label} disabled={disabled} onClick={run}><Icon size={18} strokeWidth={1.75} aria-hidden="true" /></button>
				))}
			</span>
		</InBar>
	)
}

/** What filters what a page lists, in the search box of the bar */
export const PageFilter: React.FC<{ value: string, onChange: (value: string) => void, label: string }> = ({ value, onChange, label }) => (
	<InBar place="search">
		<input type="search" className="lw-mapping-filter" value={value} placeholder={label} aria-label={label} spellCheck={false}
			onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onChange('') }} />
	</InBar>
)

/** How this page is seen (as a grid, as cards), in the View of the bar */
export const PageView = <T extends string, >({ label, value, options, onChange }: { label: string, value: T, options: { value: T, label: string }[], onChange: (value: T) => void }) => {
	useBarViews([{ label, options: options.map(o => ({ label: o.label, on: o.value === value, run: () => onChange(o.value) })) }])
	return null
}

export interface ItemActions {
	/** how it is called where it is asked to be deleted */
	name: string
	/** what is being edited; undefined: it is only shown */
	draft: unknown
	/** what it is compared with, when it is always being edited (a form without Edit); else, the draft as it started */
	saved?: unknown
	busy: boolean
	/** the draft can be saved */
	valid: boolean
	onEdit?: () => void
	/** false when it couldn't be saved */
	onSave?: () => Promise<boolean>
	onCancel?: () => void
	onRemove?: () => void
	/** what the administration changed is left: what the configuration says is back */
	onRevert?: () => void
	revertLabel?: string
	/** its Save when it is another thing (Move) */
	saveLabel?: string
	/** saving it asks first or restarts the gateway: Save all doesn't do it */
	alone?: boolean
}

/** Gives the bar what can be done with an item; what it returns goes in the page (its tools, the question before deleting) */
export const useItemActions = ({ name, draft, saved, busy, valid, onEdit, onSave, onCancel, onRemove, onRevert, revertLabel, saveLabel, alone }: ItemActions): React.ReactNode => {
	const { t, locale } = usePrefs()
	const s = securityTextsOf(locale)
	const [removing, setRemoving] = useState(false)
	const start = useRef<string>()
	if (draft === undefined) start.current = undefined
	else if (start.current === undefined) start.current = JSON.stringify(draft)
	const changed = draft !== undefined && JSON.stringify(draft) !== (saved !== undefined ? JSON.stringify(saved) : start.current)
	const always = saved !== undefined
	useTabActions({
		...(onEdit ? { edit: { run: onEdit, disabled: busy || draft !== undefined } } : {}),
		...(onSave ? { save: { run: () => { void onSave() }, disabled: busy || !changed || !valid, ...(saveLabel ? { label: saveLabel } : {}) } } : {}),
		...(onCancel ? { cancel: { run: onCancel, disabled: busy || draft === undefined || (always && !changed) } } : {}),
		...(onRemove ? { remove: { run: () => setRemoving(true), disabled: busy || (draft !== undefined && !always) } } : {}),
		...(onSave && changed && !alone ? { pending: async () => valid && !busy ? onSave() : false } : {})
	})
	return (
		<>
			<PageTools tools={[onRevert && { label: revertLabel ?? s.revert, icon: RotateCcw, run: onRevert, disabled: busy || (draft !== undefined && !always) }]} />
			{removing && onRemove && <ConfirmDialog title={name} message={s.confirmRemove} confirm={s.remove} cancel={t.cancel} onConfirm={onRemove} onClose={() => setRemoving(false)} />}
		</>
	)
}
