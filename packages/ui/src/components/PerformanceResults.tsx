import React from 'react'
import { format, Locale } from '../domain/i18n'
import { formatNumber } from '../domain/panels'
import { performanceMessagesOf } from '../domain/performanceI18n'
import { changeOf, compareReports, PerfSummary, StoredReport } from '../domain/performanceTest'
import { formatDuration } from '../domain/results'
import { LineChart } from './charts'
import { Icons } from './dialogs'

export const statusClass = (status: string) => status === 'passed' ? 'lw-ok' : status === 'failed' ? 'lw-error' : 'lw-muted'

/** The runs of a test, one of them whole, and next to another one if it is chosen */
export const PerformanceResults: React.FC<{
	reports: StoredReport[]
	/** the one shown (none, the last), and the one it is compared with */
	shown?: string
	against?: string
	onShow: (id: string) => void
	onCompare: (id: string | undefined) => void
	onRemove: (id: string) => void
	locale?: Locale
	culture?: string
}> = ({ reports, shown, against, onShow, onCompare, onRemove, locale, culture }) => {
	const m = performanceMessagesOf(locale)
	const n = (value: number) => formatNumber(value, culture)
	const ms = (value: number) => `${n(value)} ms`
	const percent = (value: number) => `${n(Math.round(value * 1000) / 10)} %`
	const date = (r: StoredReport) => new Date(r.report.startedAt).toLocaleString(culture ?? locale)
	const current = reports.find(r => r.id === shown) ?? reports[0]
	if (!current) return <p className="lw-muted">{m.noReports}</p>
	const before = reports.find(r => r.id === against && r.id !== current.id)
	const { report } = current
	const said = (summary: PerfSummary) => summary.count ? summary.errors / summary.count : 0
	/** what it was before, and how much it changed: worse in red, better in green, less than 5 % as it is */
	const cell = (key: 'p50' | 'p95' | 'p99' | 'mean' | 'perSecond' | 'count' | 'errors', now?: PerfSummary, old?: PerfSummary) => {
		const change = key === 'count' ? undefined : changeOf(now?.[key], old?.[key])
		const worse = change !== undefined && (key === 'perSecond' ? change < 0 : change > 0)
		return (
			<td className="lw-number-cell">
				{now ? n(now[key]) : '—'}
				{before && old && <span className={change === undefined || Math.abs(change) < 0.05 ? 'lw-muted' : worse ? 'lw-error' : 'lw-ok'}> ({n(old[key])}{change !== undefined ? ` · ${change > 0 ? '+' : ''}${Math.round(change * 100)} %` : ''})</span>}
			</td>
		)
	}
	const cells = (now?: PerfSummary, old?: PerfSummary) => (['count', 'errors', 'perSecond', 'mean', 'p50', 'p95', 'p99'] as const).map(key => <React.Fragment key={key}>{cell(key, now, old)}</React.Fragment>)
	const heads = <><th>{m.calls}</th><th>{m.errors}</th><th>{m.perSecond}</th><th>{m.mean} (ms)</th><th>p50 (ms)</th><th>p95 (ms)</th><th>p99 (ms)</th></>
	const nameOf = (id: string) => current.steps[id]?.name ?? id
	const rows = compareReports(current, before)
	const levels = rows.some(r => r.level !== undefined)
	const labels = report.timeline.points.map((_, i) => formatDuration(i * report.timeline.intervalMs))
	return (
		<div className="lw-perf-results">
			<section aria-label={m.runs} className="lw-table-scroll lw-perf-runs">
				<table className="lw-table">
					<thead><tr><th>{m.date}</th><th>{m.result}</th><th>{m.stage}</th><th>{m.duration.replace(/ \(.*/, '')}</th><th>{m.calls}</th><th>{m.errors}</th><th>{m.perSecond}</th><th>p95 (ms)</th><th /></tr></thead>
					<tbody>
						{reports.map(r => (
							<tr key={r.id} aria-current={r.id === current.id}>
								<td><button type="button" className="lw-link" onClick={() => onShow(r.id)}>{date(r)}</button></td>
								<td className={statusClass(r.report.status)}>{m[r.report.status]}</td>
								<td>{r.stage ?? <span className="lw-muted">{m.byDefault}</span>}</td>
								<td>{formatDuration(r.report.ms)}</td>
								<td className="lw-number-cell">{n(r.report.totals.count)}</td>
								<td className="lw-number-cell">{percent(said(r.report.totals))}</td>
								<td className="lw-number-cell">{n(r.report.totals.perSecond)}</td>
								<td className="lw-number-cell">{n(r.report.totals.p95)}</td>
								<td><button type="button" className="lw-icon-button" aria-label={`${m.removeReport} ${date(r)}`} title={m.removeReport} onClick={() => onRemove(r.id)}><Icons.trash /></button></td>
							</tr>
						))}
					</tbody>
				</table>
			</section>
			<div className="lw-header">
				<strong>{date(current)}</strong> <span className={statusClass(report.status)}>{m[report.status]}</span>
				<span className="lw-spacer" />
				<label className="lw-inline">{m.compareWith}
					<select aria-label={m.compareWith} value={before?.id ?? ''} onChange={e => onCompare(e.target.value || undefined)}>
						<option value="">{m.nothing}</option>
						{reports.filter(r => r.id !== current.id).map(r => <option key={r.id} value={r.id}>{date(r)} · {m[r.report.status]}</option>)}
					</select>
				</label>
			</div>
			{before && before.definition !== current.definition && <div className="lw-notice" role="note">{m.changed}</div>}
			{report.ramps.map(ramp => {
				const broken = ramp.levels.find(l => !l.ok)
				return (
					<div key={ramp.step}>
						{ramp.best !== undefined && <span className="lw-ok">{format(m.capacity, { name: nameOf(ramp.step), n: ramp.best })}</span>}
						{ramp.best !== undefined && broken && ' · '}
						{broken && <span className="lw-error">{format(m.broke, { name: nameOf(ramp.step), n: broken.level })}</span>}
					</div>
				)
			})}
			{report.limits.length > 0 && (
				<ul className="lw-perf-limits" aria-label={m.limits}>
					{report.limits.map(l => {
						const text = (value: number) => l.limit === 'errors' ? percent(value) : l.limit === 'perSecond' ? n(value) : ms(value)
						return <li key={l.limit} className={l.ok ? 'lw-ok' : 'lw-error'}>{l.ok ? '✓' : '✕'} {l.limit === 'errors' ? m.errors : l.limit === 'perSecond' ? m.perSecond : l.limit}: {text(l.got)} {l.limit === 'perSecond' ? '≥' : '≤'} {text(l.wanted)}</li>
					})}
				</ul>
			)}
			<div className="lw-table-scroll">
				<table className="lw-table" aria-label={m.steps}>
					<thead><tr><th>{m.step}</th>{levels && <th>{m.level}</th>}{heads}</tr></thead>
					<tbody>
						<tr><td><strong>{m.theTest}</strong></td>{levels && <td />}{cells(report.totals, before?.report.totals)}</tr>
						{rows.map((r, i) => (
							<tr key={i}><td>{r.name}{r.kind === 'group' && <span className="lw-type"> {m.group}</span>}</td>{levels && <td className="lw-number-cell">{r.level ?? ''}</td>}{cells(r.now, r.before)}</tr>
						))}
					</tbody>
				</table>
			</div>
			{report.timeline.points.length > 1 && (
				<div className="lw-perf-charts">
					<div><strong>ms</strong><LineChart title="ms" culture={culture} data={{ labels, series: [{ name: 'p95', values: report.timeline.points.map(p => p.p95) }, { name: 'p50', values: report.timeline.points.map(p => p.p50) }] }} /></div>
					<div><strong>{m.perSecond}</strong><LineChart title={m.perSecond} culture={culture} data={{ labels, series: [{ name: m.calls, values: report.timeline.points.map(p => p.count / (report.timeline.intervalMs / 1000)) }, { name: m.errors, values: report.timeline.points.map(p => p.errors / (report.timeline.intervalMs / 1000)) }] }} /></div>
				</div>
			)}
			{report.failures.length > 0 && (
				<div className="lw-table-scroll">
					<table className="lw-table" aria-label={m.errors}>
						<thead><tr><th>{m.step}</th><th>HTTP</th><th>{m.errors}</th><th>{m.calls}</th></tr></thead>
						<tbody>{report.failures.map((f, i) => <tr key={i}><td>{nameOf(f.step)}</td><td>{f.status ?? '—'}</td><td>{f.message}</td><td className="lw-number-cell">{n(f.count)}</td></tr>)}</tbody>
					</table>
				</div>
			)}
		</div>
	)
}
