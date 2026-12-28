import React, { useState } from 'react'
import { StorageChoice } from '../domain/backups'
import { Locale, messagesOf } from '../domain/i18n'
import { optionsGroupOf } from '../domain/optionsGroupsI18n'
import { SaveStorageFields as StorageFields } from './SaveStorageFields'
import { DEFAULT_PART_MB, DEFAULT_PART_ROWS, FileSplit, MB, partFileName, SaveOptions, validSplit } from '../domain/resultFiles'

export interface SaveToFileOptionsProps {
	value: SaveOptions
	onChange: (options: SaveOptions) => void
	/** the name of the files without extension (the entity of the query and the date), to show them */
	baseName: string
	/** the storages of the gateway its files can go to; none: it can't */
	storages?: StorageChoice[]
	/** it can ask where: a browser that can, or the desktop IDE. Else each file is always a download */
	asks: boolean
	/** it can go straight to the downloads of the browser (the desktop IDE always asks) */
	downloads: boolean
	/** a download is kept in memory until it ends: this browser lends no disk */
	inMemory: boolean
	locale?: Locale
}

/** a whole number greater than 0; 0, not valid */
const positive = (text: string): number => {
	const n = Number(text.trim())
	return text.trim() !== '' && Number.isInteger(n) && n > 0 ? n : 0
}

/**
 * How "save to file" saves: JSON Lines, gzipped or not, in one file or in several (a new one every so many rows, or
 * every so many MB), where, and the names the files will have. The button next to run does it.
 */
export const SaveToFileOptions: React.FC<SaveToFileOptionsProps> = ({ value, onChange, baseName, storages = [], asks, downloads, inMemory, locale }) => {
	const m = messagesOf(locale)
	const { gzip, split } = value
	const [rowsText, setRowsText] = useState(String(split.by === 'rows' && split.rows > 0 ? split.rows : DEFAULT_PART_ROWS))
	const [mbText, setMbText] = useState(String(split.by === 'size' && split.bytes > 0 ? Math.max(1, Math.round(split.bytes / MB)) : DEFAULT_PART_MB))
	const splitBy = (by: FileSplit['by'], rows = rowsText, mb = mbText) =>
		onChange({ ...value, split: by === 'none' ? { by } : by === 'rows' ? { by, rows: positive(rows) } : { by, bytes: positive(mb) * MB } })
	const several = split.by !== 'none'
	const to = value.inStorage ? value.storage : undefined
	const storage = storages.find(s => s.name === to?.storage)
	const names = to ? '' : several ? `${partFileName(baseName, gzip, 1)}, ${partFileName(baseName, gzip, 2)}…` : partFileName(baseName, gzip)
	const where = [
		...(downloads ? [{ key: 'saveDownloads' as const, checked: !to && (!value.ask || !asks), set: { ask: false, inStorage: false } }] : []),
		...(asks ? [{ key: 'saveAsk' as const, checked: !to && (!!value.ask || !downloads), set: { ask: true, inStorage: false } }] : []),
		...(storages.length > 0 ? [{ key: 'saveStorage' as const, checked: !!to, set: { inStorage: true, storage: storages.some(s => s.name === value.storage?.storage) ? value.storage : { storage: storages[0].name, path: storages[0].paths[0] } } }] : [])
	]
	return (
		<div className="lw-save-options">
			<p className="lw-muted">{m.saveFormat}</p>
			{where.length > 1 && (
				<div role="radiogroup" aria-label={optionsGroupOf('saveWhere', locale)} className="lw-save-where">
					{where.map(w => (
						<label key={w.key} className="lw-check"><input type="radio" name="lw-save-where" checked={w.checked} onChange={() => onChange({ ...value, ...w.set })} /> {optionsGroupOf(w.key, locale)}</label>
					))}
				</div>
			)}
			{to && <StorageFields to={to} storages={storages} storage={storage} onChange={next => onChange({ ...value, storage: next })} locale={locale} />}
			{!to && <label className="lw-check"><input type="checkbox" checked={gzip} onChange={e => onChange({ ...value, gzip: e.target.checked })} /> {m.saveGzip}</label>}
			<label className="lw-check"><input type="checkbox" checked={several} onChange={e => splitBy(e.target.checked ? 'rows' : 'none')} /> {m.saveSplit}</label>
			{several && (
				<div className="lw-save-split">
					<label className="lw-check">
						<input type="radio" name="lw-save-by" checked={split.by === 'rows'} onChange={() => splitBy('rows')} /> {m.saveByRows}
						<input aria-label={m.saveByRows} inputMode="numeric" value={rowsText} disabled={split.by !== 'rows'} onChange={e => { setRowsText(e.target.value); splitBy('rows', e.target.value) }} />
					</label>
					<label className="lw-check" title={m.saveSizeHint}>
						<input type="radio" name="lw-save-by" checked={split.by === 'size'} onChange={() => splitBy('size')} /> {m.saveBySize}
						<input aria-label={m.saveBySize} inputMode="numeric" value={mbText} disabled={split.by !== 'size'} onChange={e => { setMbText(e.target.value); splitBy('size', rowsText, e.target.value) }} />
						{(gzip || to) && <span className="lw-muted">({m.saveSizeHint})</span>}
					</label>
					{!validSplit(split) && <span className="lw-error-text" role="alert">{m.saveInvalid}</span>}
				</div>
			)}
			{!to && downloads && inMemory && !(asks && value.ask) && <p className="lw-muted">{optionsGroupOf('saveDownloadsHint', locale)}</p>}
			{!to && <div>{m.saveNames}: <code aria-label={m.saveNames}>{names}</code></div>}
		</div>
	)
}
