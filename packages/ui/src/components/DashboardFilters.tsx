import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { QueryApiPort } from '../application/ports'
import { dashboardMessagesOf } from '../domain/dashboardI18n'
import { format } from '../domain/i18n'
import type { Choice, Values } from '../domain/panelLinks'
import { labelOf, PanelVariable, rowsOf, VARIABLE_TYPES } from '../domain/panels'
import { Modal } from './dialogs'

/** a text or a number, said once it stops being written */
const TypedFilter: React.FC<{ variable: PanelVariable, label: string, value: unknown, onChange: (value: unknown) => void }> = ({ variable, label, value, onChange }) => {
	const shown = value === undefined || value === null ? '' : String(value)
	const [text, setText] = useState(shown)
	useEffect(() => setText(shown), [shown])
	const number = variable.type === 'number'
	const say = (next: string) => {
		if (next === shown) return
		if (next.trim() === '') onChange(undefined)
		else if (!number) onChange(next)
		else if (Number.isFinite(Number(next))) onChange(Number(next))
	}
	useEffect(() => {
		if (text === shown) return
		const timer = setTimeout(() => say(text), 500)
		return () => clearTimeout(timer)
	}, [text])
	return <input aria-label={label} type={number ? 'number' : 'text'} value={text} onChange={e => setText(e.target.value)} onBlur={() => say(text)} onKeyDown={e => { if (e.key === 'Enter') say(text) }} />
}

const ListFilter: React.FC<{ api: QueryApiPort, schema: string, variable: PanelVariable, label: string, value: unknown, onChange: (value: unknown) => void }> = ({ api, schema, variable, label, value, onChange }) => {
	const [read, setRead] = useState<unknown[]>([])
	const [error, setError] = useState<string>()
	const query = variable.query?.trim()
	useEffect(() => {
		setError(undefined)
		if (!query) { setRead([]); return }
		let alive = true
		api.execute(schema, query).then(
			result => { if (alive) setRead([...new Set(rowsOf(result).map(r => Object.values(r)[0]).filter(v => v !== undefined && v !== null))]) },
			e => { if (alive) setError(e?.message ?? String(e)) })
		return () => { alive = false }
	}, [api, schema, query])
	const given = [...(variable.options ?? []), ...read]
	// what a card chose may not be in the list
	const options = value === undefined || given.some(o => o === value) ? given : [value, ...given]
	return (
		<>
			<select aria-label={label} value={options.indexOf(value)} onChange={e => onChange(options[Number(e.target.value)])}>
				<option value={-1}>—</option>
				{options.map((o, i) => <option key={i} value={i}>{labelOf(o)}</option>)}
			</select>
			{error && <small className="lw-error-text" role="alert">{error}</small>}
		</>
	)
}

/** The filters, in a row over the cards, and what is chosen in the cards, to take it out */
export const DashboardFilters: React.FC<{
	api: QueryApiPort
	schema: string
	variables: PanelVariable[]
	/** the values there are now */
	values: Values
	choices: Choice[]
	titleOf: (card: string) => string
	/** what was chosen, as its card tells it */
	textOf?: (card: string, variable: string, value: unknown) => string
	onFilter: (name: string, value: unknown) => void
	onClear: (card: string) => void
	locale?: string
}> = ({ api, schema, variables, values, choices, titleOf, textOf = (_card, _variable, value) => labelOf(value), onFilter, onClear, locale }) => {
	const m = dashboardMessagesOf(locale)
	if (!variables.length && !choices.length) return null
	return (
		<div className="lw-dashboard-filters" role="group" aria-label={m.filters}>
			{variables.map(v => {
				const label = v.label || v.name
				const change = (value: unknown) => onFilter(v.name, value)
				return (
					<label key={v.name}><span>{label}</span>
						{v.type === 'list'
							? <ListFilter api={api} schema={schema} variable={v} label={label} value={values[v.name]} onChange={change} />
							: v.type === 'boolean'
								? (
									<select aria-label={label} value={String(values[v.name] ?? '')} onChange={e => change(e.target.value === '' ? undefined : e.target.value === 'true')}>
										<option value="">—</option><option value="true">{m.yes}</option><option value="false">{m.no}</option>
									</select>
									)
								: v.type === 'date'
									? <input type="date" aria-label={label} value={String(values[v.name] ?? '').slice(0, 10)} onChange={e => change(e.target.value || undefined)} />
									: <TypedFilter variable={v} label={label} value={values[v.name]} onChange={change} />}
					</label>
				)
			})}
			{choices.map(c => {
				const text = Object.entries(c.values).map(([name, value]) => `${variables.find(v => v.name === name)?.label || name}: ${textOf(c.card, name, value) || '—'}`).join(', ')
				return (
					<span key={c.card} className="lw-choice" title={`${m.chosen}: ${titleOf(c.card)}`}>{text}
						<button type="button" className="lw-icon-button" aria-label={format(m.clear, { name: text })} title={format(m.clear, { name: text })} onClick={() => onClear(c.card)}><X size={12} aria-hidden="true" /></button>
					</span>
				)
			})}
		</div>
	)
}

const typed = (text: string): unknown => { const t = text.trim(); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : t }

/** the options of a list as they are written, told when it is left (a comma at the end is not an option yet) */
const OptionsInput: React.FC<{ value?: unknown[], label: string, onChange: (options?: unknown[]) => void }> = ({ value, label, onChange }) => {
	const [text, setText] = useState((value ?? []).join(', '))
	return <input aria-label={label} value={text} onChange={e => {
		setText(e.target.value)
		const options = e.target.value.split(',').filter(o => o.trim()).map(typed)
		onChange(options.length ? options : undefined)
	}} />
}

/** The filters of a dashboard: added, changed and removed */
export const FiltersDialog: React.FC<{ variables: PanelVariable[], onChange: (variables: PanelVariable[]) => void, onClose: () => void, theme?: 'light' | 'dark', locale?: string }> = ({ variables, onChange, onClose, theme, locale }) => {
	const m = dashboardMessagesOf(locale)
	const types: Record<PanelVariable['type'], string> = { text: m.typeText, number: m.typeNumber, date: m.typeDate, boolean: m.typeBoolean, list: m.typeList }
	const set = (i: number, patch: Partial<PanelVariable>) => onChange(variables.map((v, j) => j === i ? { ...v, ...patch } : v))
	const add = () => {
		let n = variables.length + 1
		while (variables.some(v => v.name === `filter${n}`)) n++
		onChange([...variables, { name: `filter${n}`, type: 'text' }])
	}
	return (
		<Modal title={m.filters} onClose={onClose} theme={theme}>
			<div className="lw-form lw-filters-form">
				<p className="lw-muted">{m.filtersHint}</p>
				{variables.map((v, i) => (
					<fieldset key={i} className="lw-form-group">
						<div className="lw-filter-row">
							<label>{m.variable}<input aria-label={m.variable} spellCheck={false} value={v.name} onChange={e => { const name = e.target.value.replace(/\W/g, '').replace(/^\d+/, ''); if (!variables.some((o, j) => j !== i && o.name === name)) set(i, { name }) }} /></label>
							<label>{m.label}<input aria-label={m.label} value={v.label ?? ''} onChange={e => set(i, { label: e.target.value || undefined })} /></label>
							<label>{m.type}<select aria-label={m.type} value={v.type} onChange={e => set(i, { type: e.target.value as PanelVariable['type'], value: undefined })}>{VARIABLE_TYPES.map(t => <option key={t} value={t}>{types[t]}</option>)}</select></label>
							<label>{m.initial}{v.type === 'boolean'
								? <select aria-label={m.initial} value={String(v.value ?? '')} onChange={e => set(i, { value: e.target.value === '' ? undefined : e.target.value === 'true' })}><option value="">—</option><option value="true">{m.yes}</option><option value="false">{m.no}</option></select>
								: <input aria-label={m.initial} type={v.type === 'number' ? 'number' : v.type === 'date' ? 'date' : 'text'} value={String(v.value ?? '')} onChange={e => set(i, { value: e.target.value === '' ? undefined : v.type === 'number' ? Number(e.target.value) : v.type === 'list' && v.options?.includes(typed(e.target.value)) ? typed(e.target.value) : e.target.value })} />}</label>
							<button type="button" className="lw-danger" aria-label={`${m.remove} ${v.name}`} onClick={() => onChange(variables.filter((_, j) => j !== i))}>{m.remove}</button>
						</div>
						{v.type === 'list' && (
							<div className="lw-filter-row">
								<label>{m.options}<OptionsInput label={m.options} value={v.options} onChange={options => set(i, { options })} /></label>
								<label className="lw-filter-query">{m.optionsQuery}<input aria-label={m.optionsQuery} spellCheck={false} placeholder="Customers.distinct(p => ({ country: p.country }))" value={v.query ?? ''} onChange={e => set(i, { query: e.target.value || undefined })} /></label>
							</div>
						)}
					</fieldset>
				))}
				<div className="lw-form-actions">
					<button type="button" onClick={add}>{m.addFilter}</button>
					<button type="button" className="lw-primary" onClick={() => { onChange(variables.filter(v => v.name)); onClose() }}>{m.done}</button>
				</div>
			</div>
		</Modal>
	)
}
