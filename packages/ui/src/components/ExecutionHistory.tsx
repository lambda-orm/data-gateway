import React from 'react'
import { formatBytes, formatDuration } from '../domain/results'
import { HistoryEntry } from '../domain/workspace'
import { format, Locale, messagesOf } from '../domain/i18n'
import { FilePath } from './FilePath'

export interface ExecutionHistoryProps {
	entries: HistoryEntry[]
	/** an entry to the editor: its text, data and options */
	onRestore: (entry: HistoryEntry) => void
	onClear: () => void
	locale?: Locale
}

const when = (at: string, locale?: string): string => {
	const date = new Date(at)
	return Number.isNaN(date.getTime()) ? at : date.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'medium' })
}

/**
 * The executions of the schema, newest first: the query (it goes back to the editor), when, how it ended (its status
 * or its error), its rows, size and times (total, and until the first rows of a read in streaming), and the file it was
 * saved to. Never its rows.
 */
export const ExecutionHistory: React.FC<ExecutionHistoryProps> = ({ entries, onRestore, onClear, locale }) => {
	const m = messagesOf(locale)
	if (entries.length === 0) return <div className="lw-muted lw-history-empty">{m.historyEmpty}</div>
	return (
		<div className="lw-history">
			<div className="lw-table-scroll">
				<table className="lw-table">
					<thead>
						<tr>
							<th>{m.colWhen}</th><th>{m.query}</th><th>{m.colResult}</th><th>{m.colRows}</th><th>{m.colSize}</th>
							<th>{m.colTotal}</th><th>{m.colFirstRows}</th><th>{m.colFile}</th>
						</tr>
					</thead>
					<tbody>
						{entries.map((entry, i) => {
							const o = entry.outcome
							const file = o?.file
							return (
								<tr key={`${entry.at}-${i}`}>
									<td className="lw-nowrap">{when(entry.at, locale)}</td>
									<td>
										<button className="lw-link" title={m.historyRestore} onClick={() => onRestore(entry)}>
											{entry.mode === 'script' ? 'script: ' : ''}{entry.text.length > 160 ? `${entry.text.slice(0, 160)}…` : entry.text}
										</button>
									</td>
									<td className={o ? (o.ok && !(file && !file.complete) ? 'lw-ok' : 'lw-error') : undefined} title={o?.error}>
										{o ? `${o.status ?? (o.ok ? 200 : 'error')}${o.error ? ` ${o.error.split(':')[0]}` : ''}${o.stopped ? ` (${o.stopped})` : ''}` : ''}
									</td>
									<td className="lw-num">{o?.rows ?? ''}</td>
									<td className="lw-num lw-nowrap">{o?.bytes !== undefined ? formatBytes(o.bytes) : ''}</td>
									<td className="lw-num lw-nowrap">{o ? formatDuration(o.durationMs) : ''}</td>
									<td className="lw-num lw-nowrap">{o?.firstRowsMs !== undefined ? formatDuration(o.firstRowsMs) : ''}</td>
									<td title={file && !file.complete ? format(m.savedIncomplete, { n: o?.rows ?? 0, file: file.name }) : undefined}>
										{file && <FilePath name={file.name} path={file.path} mark={file.complete ? undefined : '⚠'} locale={locale} />}
									</td>
								</tr>
							)
						})}
					</tbody>
				</table>
			</div>
			<button onClick={onClear}>{m.clearHistory}</button>
		</div>
	)
}
