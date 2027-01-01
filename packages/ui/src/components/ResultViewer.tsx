import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { useBarViews } from './BarMenu'
import { useBarExports } from './Exports'
import { CodeEditor } from './CodeEditor'
import { format, Locale, messagesOf } from '../domain/i18n'
import { formatValue } from '../domain/culture'
import { cellText, columnsOf, formatBytes, isForbidden, isTable, QueryResult, toJson, toTsv, toYaml, formatDuration } from '../domain/results'
import { CheckIcon, CopyIcon, FilePath } from './FilePath'
import { FIRST_ROWS, firstRows, ROWS_TO_SHOW } from '../domain/resultFiles'

export type View = 'tree' | 'table' | 'json' | 'yaml'

export interface ResultViewerProps {
	result?: QueryResult
	/**
	 * The first rows every view (tree, table, JSON, YAML) shows of a larger result to start (FIRST_ROWS by default), with
	 * a banner that says how many of how many and offers them all: the downloads (and onSaveAll) have every row. A choice
	 * of the views changes it (ROWS_TO_SHOW: 20 … 5000, all)
	 */
	maxRows?: number
	/** "save to file(s)…" in the banner of a result larger than maxRows: runs the query again into files */
	onSaveAll?: () => void
	/** the largest result (its bytes) shown as text in the json and yaml views: past it, export it */
	maxTextBytes?: number
	/** a read in streaming is running: a button stops it */
	onStop?: () => void
	/** a button that lets go of the result (and the memory it takes in the browser) */
	onClear?: () => void
	/** File name of the downloads, without extension */
	fileName?: string
	/** Language of the labels (default English) */
	locale?: Locale
	/** the culture of the numbers and dates of the tree and the table (es-AR, en-US…); without it, as they came */
	culture?: string
	/** the theme of the editors of the json and yaml views */
	theme?: 'light' | 'dark'
	/** The view at the start (default tree) */
	initialView?: View
	/** A name of the error replaced by one the gateway suggests (`nme` → `name`): without it, no buttons */
	onSuggestion?: (name: string, replacement: string) => void
}

const download = (text: string, name: string, type: string) => {
	const url = URL.createObjectURL(new Blob([text], { type }))
	const link = document.createElement('a')
	link.href = url
	link.download = name
	document.body.appendChild(link)
	link.click()
	link.remove()
	URL.revokeObjectURL(url)
}


type Format = 'json' | 'yaml' | 'tsv'

/** Export: a button that opens the formats; a click outside or Escape closes it */
const ExportMenu: React.FC<{ label: string, formats: { format: Format, label: string }[], onChoose: (format: Format) => void }> = ({ label, formats, onChoose }) => {
	const [open, setOpen] = useState(false)
	const ref = useRef<HTMLDivElement>(null)
	useEffect(() => {
		if (!open) return
		const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
		const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
		document.addEventListener('mousedown', outside)
		document.addEventListener('keydown', escape)
		return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
	}, [open])
	return (
		<div className="lw-menu" ref={ref}>
			<button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label} ▾</button>
			{open && (
				<div role="menu" className="lw-menu-list">
					{formats.map(f => <button key={f.format} role="menuitem" onClick={() => { setOpen(false); onChoose(f.format) }}>{f.label}</button>)}
				</div>
			)}
		</div>
	)
}

/** a table of more rows than these draws only those in sight */
const PLAIN_TABLE_ROWS = 200

/** the height of a row of the table that draws only the rows in sight: one line each */
const ROW_HEIGHT = 26
/** the rows drawn above and below those in sight, so a scroll doesn't show them empty */
const OVERSCAN = 15

/**
 * A large table (thousands of rows, a read in streaming): all its rows can be scrolled, only those in sight are drawn
 * (a row before them and one after take the place of the rest). Its columns, those of its first 1 000 rows.
 */
const VirtualTable = React.memo<{ rows: Record<string, unknown>[], count: number, culture?: string }>(({ rows, count, culture }) => {
	const [top, setTop] = useState(0)
	const limit = Math.max(200, Math.min(600, Math.round((typeof window === 'undefined' ? 800 : window.innerHeight) * 0.6)))
	// the height it has: in the panel of a query, all of it (styles.css); elsewhere, at most the limit
	const box = useRef<HTMLDivElement>(null)
	const [seen, setSeen] = useState(0)
	useEffect(() => {
		if (!box.current || typeof ResizeObserver === 'undefined') return
		const observer = new ResizeObserver(() => { if (box.current?.clientHeight) setSeen(box.current.clientHeight) })
		observer.observe(box.current)
		return () => observer.disconnect()
	}, [])
	const height = Math.max(limit, seen)
	// the rows of a stream grow in place: count says when
	const columns = useMemo(() => columnsOf(rows.slice(0, 1000)), [rows, Math.min(count, 1000)])
	const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - OVERSCAN)
	const last = Math.min(count, Math.ceil((top + height) / ROW_HEIGHT) + OVERSCAN)
	const cell = (value: unknown) => formatValue(value, culture) ?? cellText(value)
	return (
		<div ref={box} className="lw-table-scroll" style={{ maxHeight: limit }} onScroll={e => setTop(e.currentTarget.scrollTop)}>
			<table className="lw-table lw-vtable">
				<thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
				<tbody>
					{first > 0 && <tr aria-hidden="true" style={{ height: first * ROW_HEIGHT }} />}
					{rows.slice(first, last).map((row, i) => (
						<tr key={first + i} style={{ height: ROW_HEIGHT }}>{columns.map(c => <td key={c} title={cellText(row[c])}>{cell(row[c])}</td>)}</tr>
					))}
					{last < count && <tr aria-hidden="true" style={{ height: (count - last) * ROW_HEIGHT }} />}
				</tbody>
			</table>
		</div>
	)
})
VirtualTable.displayName = 'VirtualTable'

/** A table of a few rows, all drawn */
const PlainTable = React.memo<{ rows: Record<string, unknown>[], count: number, culture?: string }>(({ rows, count, culture }) => {
	// the rows of a stream grow in place: count says when
	const columns = useMemo(() => columnsOf(rows), [rows, count])
	return (
		<table className="lw-table">
			<thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
			<tbody>
				{rows.map((row, i) => (
					<tr key={i}>{columns.map(c => <td key={c} title={formatValue(row[c], culture) !== undefined ? cellText(row[c]) : undefined}>{formatValue(row[c], culture) ?? cellText(row[c])}</td>)}</tr>
				))}
			</tbody>
		</table>
	)
})
PlainTable.displayName = 'PlainTable'

/** the children of a node of the tree drawn at a time: a button draws the next ones */
const TREE_PAGE = 100

/**
 * A value as a tree. The children of a node are drawn only while it is open, and TREE_PAGE at a time: a result of
 * hundreds of thousands of nested objects (includes of includes) would be that many elements in the page, folded or not.
 */
const Tree = React.memo<{ value: unknown, /** of a list that grows in place (a stream): how many it has now */ size?: number, name?: string, depth?: number, culture?: string, more: (n: number) => string }>(({ value, name, depth = 0, culture, more }) => {
	const [open, setOpen] = useState(depth < 2)
	const [limit, setLimit] = useState(TREE_PAGE)
	const label = name !== undefined ? <span className="lw-key">{name}: </span> : null
	if (value === null || typeof value !== 'object') {
		const kind = value === null ? 'null' : typeof value
		const shown = formatValue(value, culture)
		return <div className="lw-leaf">{label}<span className={`lw-${kind}`} title={shown !== undefined ? JSON.stringify(value) : undefined}>{shown ?? JSON.stringify(value)}</span></div>
	}
	const count = Array.isArray(value) ? value.length : Object.keys(value as object).length
	const summary = Array.isArray(value) ? `[${count}]` : `{${count}}`
	const entries = !open ? [] : Array.isArray(value)
		? value.slice(0, limit).map((v, i) => [String(i), v] as const)
		: Object.entries(value as object).slice(0, limit)
	return (
		<details className="lw-node" open={open} onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
			<summary>{label}<span className="lw-summary">{summary}</span></summary>
			{entries.map(([key, child]) => <Tree key={key} name={key} value={child} depth={depth + 1} culture={culture} more={more} />)}
			{open && count > limit && <button className="lw-tree-more" onClick={() => setLimit(limit + TREE_PAGE)}>{more(Math.min(TREE_PAGE, count - limit))}</button>}
		</details>
	)
})
Tree.displayName = 'Tree'

/** The result of an action: tree, table, JSON and YAML views, copy and download, status / time / rows / size */
export const ResultViewer: React.FC<ResultViewerProps> = ({ result, maxRows = FIRST_ROWS, maxTextBytes = 10 * 1024 * 1024, fileName = 'result', locale, initialView = 'tree', onSuggestion, theme = 'light', culture, onStop, onClear, onSaveAll }) => {
	const m = messagesOf(locale)
	const more = useCallback((n: number) => format(m.showMore, { n }), [m])
	const [copied, setCopied] = useState(false)
	useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(timer) }, [copied])
	const table = result?.ok && isTable(result.value)
	const [chosen, setView] = useState<View>(initialView)
	const view: View = chosen === 'table' && !table ? 'tree' : chosen
	// the views show the first rows of a larger result, as many as chosen (the rows of a stream grow in place: result
	// changes with them)
	const [limit, setLimit] = useState(maxRows)
	useEffect(() => setLimit(maxRows), [maxRows])
	const first = useMemo(() => firstRows(result?.ok ? result.value : undefined, limit), [result, limit])
	// the text only when it is asked for, and not past maxTextBytes (the views of text would hang): of the first rows,
	// or of the whole result when it has no more
	const wholeTooLarge = !!result?.ok && !first.cut && result.bytes > maxTextBytes
	const json = useMemo(() => result?.ok && view === 'json' && !wholeTooLarge && !result.streaming ? toJson(first.shown) : '', [result, first, view, wholeTooLarge])
	const yaml = useMemo(() => result?.ok && view === 'yaml' && !wholeTooLarge && !result.streaming ? toYaml(first.shown) : '', [result, first, view, wholeTooLarge])
	const tooLarge = wholeTooLarge || json.length > maxTextBytes || yaml.length > maxTextBytes
	// the size of the text that would be shown: of the whole result, or of the rows chosen
	const textBytes = wholeTooLarge ? (result?.bytes ?? 0) : Math.max(json.length, yaml.length)
	const exportAll = (format: Format) => {
		const value = result?.value
		if (format === 'json') download(toJson(value), `${fileName}.json`, 'application/json')
		else if (format === 'yaml') download(toYaml(value), `${fileName}.yaml`, 'application/yaml')
		else download(toTsv(value), `${fileName}.txt`, 'text/tab-separated-values')
	}
	const formats: { format: Format, label: string }[] = [{ format: 'json', label: 'JSON' }, { format: 'yaml', label: 'YAML' }, { format: 'tsv', label: m.tsv }]
	const barred = useBarExports(result?.ok && !result.saved ? formats.map(f => ({ of: 'result', label: f.label, run: () => exportAll(f.format) })) : [])
	const kinds = (['tree', 'table', 'json', 'yaml'] as View[]).filter(v => v !== 'table' || table).map(v => ({ view: v, label: v === 'tree' ? m.viewTree : v === 'table' ? m.viewTable : v }))
	// its tabs, in the View of the bar too
	useBarViews(result?.ok && !result.saved ? [{ label: explorerMessagesOf(locale).exportResult, options: kinds.map(k => ({ label: k.label, on: view === k.view, run: () => setView(k.view) })) }] : [])
	if (!result) return <div className="lw-result lw-empty">{m.runToSee}</div>
	const meta = (
		<div className="lw-meta" role="status">
			<span className={result.ok ? 'lw-ok' : 'lw-error'}>{result.status ?? (result.ok ? 200 : 'error')}</span>
			<span>{result.operation}</span>
			<span title={result.streaming ? undefined : format(m.total, { t: formatDuration(result.durationMs) })}>{formatDuration(result.durationMs)}</span>
			{result.firstRowsMs !== undefined && <span className="lw-muted">{format(m.firstRows, { t: formatDuration(result.firstRowsMs) })}</span>}
			{result.rows !== undefined && <span>{format(m.rows, { n: result.rows })}</span>}
			{(result.ok || result.bytes > 0) && <span>{formatBytes(result.bytes)}</span>}
			{result.streaming && <span className="lw-muted">{format(result.saved ? m.saving : m.reading, { n: result.rows ?? 0 })}</span>}
			{result.streaming && onStop && <button onClick={onStop}>{m.stop}</button>}
			{!result.streaming && onClear && <button className="lw-clear-result" title={m.clearResultHint} onClick={onClear}>{m.clearResult}</button>}
		</div>
	)
	if (!result.ok) {
		return (
			<div className="lw-result">
				{meta}
				{/* refused by the role of who calls: said plainly, with what it couldn't and how to go on */}
				{isForbidden(result.error) && (
					<div className="lw-notice lw-forbidden" role="note">
						<strong>{m.forbiddenTitle}</strong>
						{result.error?.details?.role && <> — {format(m.forbiddenRole, {
							role: result.error.details.view ? `${result.error.details.view}.${result.error.details.role}` : result.error.details.role,
							action: result.error.details.action ?? '',
							what: [result.error.details.entity, result.error.details.property].filter(Boolean).join('.')
						})}</>}
						. {m.forbiddenHint}
					</div>
				)}
				{result.saved && (
					<div className="lw-notice">
						{format(m.savedIncompleteTo, { n: result.rows ?? 0 })} <FilePath name={result.saved.file} path={result.saved.path} locale={locale} />
					</div>
				)}
				<div className="lw-error-box" role="alert">
					<strong>{result.error?.name}</strong>{result.error?.code ? ` (${result.error.code})` : ''}: {result.error?.message}
				</div>
				{onSuggestion && result.error?.suggestions && result.error.suggestions.length > 0 && (
					<div className="lw-suggestions">
						<span className="lw-muted">{m.didYouMean}</span>
						{result.error.suggestions.flatMap(suggestion => suggestion.didYouMean.map(replacement => (
							<button key={`${suggestion.name}→${replacement}`} title={`${suggestion.name} → ${replacement}`}
								onClick={() => onSuggestion(suggestion.name, replacement)}>{format(m.useName, { name: replacement })}</button>
						)))}
					</div>
				)}
			</div>
		)
	}
	// saved to a file: its rows aren't here, only where they went and how it ended
	if (result.saved) {
		return (
			<div className="lw-result">
				{meta}
				{result.stopped === 'stopped' && <div className="lw-notice">{format(m.stoppedAt, { n: result.rows ?? 0 })}</div>}
				{result.stopped === 'cut' && <div className="lw-notice">{format(m.savedCut, { n: result.rows ?? 0 })}</div>}
				{!result.streaming && <div className="lw-saved" role="note">{result.saved.parts && result.saved.parts > 1 ? format(m.savedRowsParts, { n: result.rows ?? 0, parts: result.saved.parts }) : format(m.savedRows, { n: result.rows ?? 0 })} <FilePath name={result.saved.file} path={result.saved.path} locale={locale} /></div>}
			</div>
		)
	}
	const value = result.value
	const { shown, cut, total } = first
	const count = (n: number) => { try { return new Intl.NumberFormat(culture ?? locale ?? 'en').format(n) } catch { return String(n) } }
	return (
		<div className="lw-result">
			{meta}
			<div className="lw-toolbar" role="tablist">
				{kinds.map(({ view: v, label }) => (
					<button key={v} role="tab" aria-selected={view === v} className={view === v ? 'lw-active' : ''} onClick={() => setView(v)}>{label}</button>
				))}
				<span className="lw-spacer" />
				{/* a list longer than the fewest rows: how many the views show */}
				{Array.isArray(value) && value.length > ROWS_TO_SHOW[0] && (
					<label className="lw-rows-to-show" title={m.rowsToShow}>
						<select aria-label={m.rowsToShow} value={Number.isFinite(limit) ? String(limit) : 'all'}
							onChange={e => setLimit(e.target.value === 'all' ? Number.POSITIVE_INFINITY : Number(e.target.value))}>
							{[...new Set([...ROWS_TO_SHOW, limit])].sort((a, b) => a - b).map(n => (
								<option key={n} value={Number.isFinite(n) ? String(n) : 'all'}>{Number.isFinite(n) ? count(n) : m.allRows}</option>
							))}
						</select>
					</label>
				)}
				<button className="lw-icon" aria-label={copied ? m.copied : m.copy} title={copied ? m.copied : m.copy}
					onClick={() => navigator.clipboard?.writeText(view === 'yaml' ? toYaml(value) : view === 'table' ? toTsv(value) : toJson(value)).then(() => setCopied(true), () => undefined)}>
					{copied ? <CheckIcon /> : <CopyIcon />}
				</button>
				{!barred && <ExportMenu label={m.export} formats={formats} onChoose={exportAll} />}
			</div>
			{result.stopped === 'stopped' && <div className="lw-notice">{format(m.stoppedAt, { n: result.rows ?? 0 })}</div>}
			{result.stopped === 'cut' && <div className="lw-notice">{format(m.cutAt, { n: result.rows ?? 0 })}</div>}
			{cut && (
				// every view shows the first rows: how many of how many, and how to have them all
				<div className="lw-notice lw-first-rows" aria-label={format(m.showing, { shown: count(limit), total: count(total!) })}>
					<strong>{format(m.showing, { shown: count(limit), total: count(total!) })}</strong>
					<span className="lw-muted">{m.firstRowsHint}</span>
					<ExportMenu label={m.downloadAll} formats={formats} onChoose={exportAll} />
					{onSaveAll && !result.streaming && <button title={m.saveToFileHint} onClick={onSaveAll}>{m.saveAllToFiles}</button>}
				</div>
			)}
			{tooLarge && (view === 'json' || view === 'yaml') && <div className="lw-notice">{format(m.tooLargeToShow, { size: formatBytes(textBytes) })}</div>}
			<div className="lw-view">
				{view === 'tree' && <Tree value={shown} size={Array.isArray(shown) ? shown.length : undefined} culture={culture} more={more} />}
				{view === 'table' && table && (shown as unknown[]).length > PLAIN_TABLE_ROWS && <VirtualTable rows={shown as Record<string, unknown>[]} count={(shown as unknown[]).length} culture={culture} />}
				{view === 'table' && table && (shown as unknown[]).length <= PLAIN_TABLE_ROWS && <PlainTable rows={shown as Record<string, unknown>[]} count={(shown as unknown[]).length} culture={culture} />}
				{(view === 'json' || view === 'yaml') && !tooLarge && !result.streaming && (
					// in Monaco, read only: colors, folding, search; in all the room there is
					<CodeEditor key={view} ariaLabel={`result ${view}`} language={view} readOnly theme={theme} value={view === 'json' ? json : yaml} onChange={() => undefined}
						height="fill" minHeight={120} />
				)}
			</div>
		</div>
	)
}
