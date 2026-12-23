import React, { useState } from 'react'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { messagesOf } from '../domain/i18n'
import { wizardMessagesOf } from '../domain/wizardI18n'
import { Icons } from './dialogs'

export interface QueryElementToolbarProps {
	locale?: string
	/** the text of the query, to copy it */
	text: string
	editing: boolean
	/** a new one: its Save creates it */
	created: boolean
	busy: boolean
	/** what can be done now; without it, its button isn't there */
	onEdit?: () => void
	onRename?: () => void
	onSave?: () => void
	canSave: boolean
	onCancel?: () => void
	onDelete?: () => void
	/** on the text, only while it is edited */
	onUndo: () => void
	onRedo: () => void
	onFormat: () => void
	onWizard: () => void
	canWizard: boolean
}

/** The bar of a query of a project, as the one of a query of the workbench: what is done with it, then with its text */
export const QueryElementToolbar: React.FC<QueryElementToolbarProps> = ({ locale, text, editing, created, busy, onEdit, onRename, onSave, canSave, onCancel, onDelete, onUndo, onRedo, onFormat, onWizard, canWizard }) => {
	const m = applicationMessagesOf(locale)
	const x = explorerMessagesOf(locale)
	const w = messagesOf(locale)
	const wz = wizardMessagesOf(locale)
	const [copied, setCopied] = useState(false)
	const tool = (label: string, Icon: typeof Icons.edit, onClick: () => void, disabled = false, hint = label) => (
		<button type="button" className="lw-tool" aria-label={label} title={hint} disabled={disabled} onClick={onClick}><Icon size={18} /></button>
	)
	const copy = () => navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => undefined)
	return (
		<>
			{(onEdit || onRename || onSave || onCancel || onDelete) && (
				<span className="lw-save lw-save-tools">
					{onEdit && tool(m.edit, Icons.edit, onEdit, busy)}
					{onRename && tool(m.renameElement, Icons.rename, onRename, busy)}
					{onSave && tool(created ? m.save : m.create, Icons.save, onSave, busy || !canSave, `${created ? m.save : m.create} (Ctrl+S)`)}
					{onCancel && tool(m.cancel, Icons.close, onCancel, busy)}
					{onDelete && tool(m.deleteElement, Icons.trash, onDelete, busy)}
				</span>
			)}
			<span className="lw-save lw-save-tools">
				{tool(x.undo, Icons.undo, onUndo, !editing, `${x.undo} (Ctrl+Z)`)}
				{tool(x.redo, Icons.redo, onRedo, !editing, `${x.redo} (Ctrl+Y)`)}
			</span>
			<span className="lw-save lw-save-tools">
				{tool(w.copyQuery, Icons.copy, copy, !text.trim(), copied ? w.copiedQuery : w.copyQuery)}
				{tool(w.formatQueryText, Icons.format, onFormat, !editing || !text.trim())}
				{copied && <span className="lw-type" role="status">{w.copiedQuery}</span>}
			</span>
			<span className="lw-save">
				<button type="button" onClick={onWizard} disabled={!editing || !canWizard} title={wz.title}><Icons.wizard /> {wz.wizard}</button>
			</span>
		</>
	)
}
