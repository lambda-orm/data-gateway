import React, { useState } from 'react'
import { Modal } from './dialogs'
import { Locale, messagesOf } from '../domain/i18n'
import { DEFAULT_PART_MB, DEFAULT_PART_ROWS, MB, partFileName, SaveOptions } from '../domain/resultFiles'

export interface SaveToFileDialogProps {
	/** what was chosen the last time */
	initial: SaveOptions
	/** the name of the files without extension (the entity of the query and the date), to show them */
	baseName: string
	locale?: Locale
	theme?: 'light' | 'dark'
	onSave: (options: SaveOptions) => void
	onClose: () => void
}

/** a whole number greater than 0, or undefined */
const positive = (text: string): number | undefined => {
	const n = Number(text.trim())
	return text.trim() !== '' && Number.isInteger(n) && n > 0 ? n : undefined
}

/**
 * "save to file…": JSON Lines, gzipped or not, in one file or in several (a new one every so many rows, or every so many
 * MB), with the names the files will have.
 */
export const SaveToFileDialog: React.FC<SaveToFileDialogProps> = ({ initial, baseName, locale, theme, onSave, onClose }) => {
	const m = messagesOf(locale)
	const [gzip, setGzip] = useState(initial.gzip)
	const [several, setSeveral] = useState(initial.split.by !== 'none')
	const [by, setBy] = useState<'rows' | 'size'>(initial.split.by === 'size' ? 'size' : 'rows')
	const [rowsText, setRowsText] = useState(String(initial.split.by === 'rows' ? initial.split.rows : DEFAULT_PART_ROWS))
	const [mbText, setMbText] = useState(String(initial.split.by === 'size' ? Math.max(1, Math.round(initial.split.bytes / MB)) : DEFAULT_PART_MB))
	const limit = positive(by === 'rows' ? rowsText : mbText)
	const invalid = several && limit === undefined
	const names = several
		? `${partFileName(baseName, gzip, 1)}, ${partFileName(baseName, gzip, 2)}…`
		: partFileName(baseName, gzip)
	const submit = (e: React.FormEvent) => {
		e.preventDefault()
		if (invalid) return
		onSave({ gzip, split: !several ? { by: 'none' } : by === 'rows' ? { by: 'rows', rows: limit! } : { by: 'size', bytes: limit! * MB } })
	}
	return (
		<Modal title={m.saveTitle} onClose={onClose} theme={theme}>
			<form className="lw-form lw-save-dialog" onSubmit={submit}>
				<p className="lw-muted">{m.saveFormat}</p>
				<label className="lw-check"><input type="checkbox" checked={gzip} onChange={e => setGzip(e.target.checked)} /> {m.saveGzip}</label>
				<label className="lw-check"><input type="checkbox" checked={several} onChange={e => setSeveral(e.target.checked)} /> {m.saveSplit}</label>
				{several && (
					<fieldset className="lw-save-split">
						<label className="lw-check">
							<input type="radio" name="lw-save-by" checked={by === 'rows'} onChange={() => setBy('rows')} /> {m.saveByRows}
							<input aria-label={m.saveByRows} inputMode="numeric" value={rowsText} disabled={by !== 'rows'} onChange={e => setRowsText(e.target.value)} />
						</label>
						<label className="lw-check" title={m.saveSizeHint}>
							<input type="radio" name="lw-save-by" checked={by === 'size'} onChange={() => setBy('size')} /> {m.saveBySize}
							<input aria-label={m.saveBySize} inputMode="numeric" value={mbText} disabled={by !== 'size'} onChange={e => setMbText(e.target.value)} />
							{gzip && <span className="lw-muted">({m.saveSizeHint})</span>}
						</label>
						{invalid && <span className="lw-error-text" role="alert">{m.saveInvalid}</span>}
						<p className="lw-muted">{m.saveFolderHint}</p>
					</fieldset>
				)}
				<div>{m.saveNames}: <code aria-label={m.saveNames}>{names}</code></div>
				<div className="lw-form-actions">
					<button type="button" onClick={onClose}>{m.saveCancel}</button>
					<button type="submit" className="lw-primary" disabled={invalid}>{m.save}</button>
				</div>
			</form>
		</Modal>
	)
}
