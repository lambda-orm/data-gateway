import React, { useEffect, useMemo, useRef, useState } from 'react'
import { QueryApiPort } from '../application/ports'
import { CodeEditor } from './CodeEditor'
import { CountKey, FlagKey, OptionsFields, optionsFieldsOf, optionsTextOf, validNumber, viewRoleOf } from '../domain/queryOptions'
import { optionsMessagesOf } from '../domain/optionsI18n'
import { OptionsGroupKey, optionsGroupOf } from '../domain/optionsGroupsI18n'
import { format } from '../domain/i18n'

export interface OptionsFormProps {
	/** the options as JSON text: what the query keeps */
	value: string
	onChange: (value: string) => void
	/** the stages of the schema are its choices */
	api: QueryApiPort
	schema?: string
	/** a script has its own options (timeout, maxIterations, rollback), a query trace and those of a read */
	mode: 'query' | 'script'
	theme: 'light' | 'dark'
	locale?: string
	/** the label over the form */
	label: string
	/** show the label over the form (in a dialog its title says it) */
	heading?: boolean
	/**
	 * A stage or a view chosen: the schema works with them too (its session; its tab and the tree follow). Without it,
	 * they are only of the query
	 */
	onChoose?: (choice: { view?: string, stage?: string }) => void
	/** changes when a stage or a view of the schema is chosen elsewhere: its default is read again */
	scopeRevision?: number
	/** more groups after its own (OptionsGroup): what goes with the query but isn't one of its options */
	children?: React.ReactNode
}

/** Options that go together, under what they are for */
export const OptionsGroup: React.FC<{ title: string, children?: React.ReactNode }> = ({ title, children }) => (
	<fieldset className="lw-options-group"><legend>{title}</legend>{children}</fieldset>
)

/** The options in one line: what is set (or that none is), for the bar of a query */
export const optionsSummary = (text: string, locale?: string): { text: string, invalid: boolean } => {
	const m = optionsMessagesOf(locale)
	const read = optionsFieldsOf(text)
	if (read.error) return { text: m.invalidShort, invalid: true }
	const f = read.fields
	const yesNo = (flag: string) => flag === 'true' ? m.yes : m.no
	const parts = [
		f.stage && `${m.stage}: ${f.stage}`,
		f.view && `${m.view}: ${f.view}`,
		f.maxRows && `${m.maxRows}: ${f.maxRows}`,
		f.includeNull && `${m.includeNull}: ${yesNo(f.includeNull)}`,
		f.includeEmpty && `${m.includeEmpty}: ${yesNo(f.includeEmpty)}`,
		f.includeCacheSize && `${m.includeCacheSize}: ${f.includeCacheSize}`,
		f.trace && `${m.trace}: ${yesNo(f.trace)}`,
		f.chunkSize && `${m.chunkSize}: ${f.chunkSize}`,
		f.tryAllCan && `${m.tryAllCan}: ${yesNo(f.tryAllCan)}`,
		f.transactional && `${m.transactional}: ${yesNo(f.transactional)}`,
		f.maxConnections && `${m.maxConnections}: ${f.maxConnections}`,
		f.maxConnectionsPerSource && `${m.maxConnectionsPerSource}: ${f.maxConnectionsPerSource}`,
		f.headers.length > 0 && format(m.headersCount, { n: f.headers.length }),
		f.timeout && `${m.timeout}: ${f.timeout}`,
		f.maxIterations && `${m.maxIterations}: ${f.maxIterations}`,
		f.rollback && `${m.rollback}: ${yesNo(f.rollback)}`,
		...Object.keys(read.extra)
	].filter(Boolean) as string[]
	return { text: parts.length ? parts.join(' · ') : m.none, invalid: false }
}

/**
 * The options of a query (QueryOptions / ScriptOptions of λORM) as a form: each field may stay empty, and says what is
 * valid; stage offers those of the schema; trace is the check next to run (one option, two places). The JSON stays
 * what is kept, and can be written as such (JSON).
 */
export const OptionsForm: React.FC<OptionsFormProps> = ({ value, onChange, api, schema, mode, theme, locale, label, heading = true, onChoose, scopeRevision, children }) => {
	const m = optionsMessagesOf(locale)
	const [asJson, setAsJson] = useState(false)
	const read = useMemo(() => optionsFieldsOf(value), [value])
	// an invalid text can only be fixed as JSON
	const json = asJson || !!read.error
	// what is being typed (a header without its name yet, a number not valid yet) lives here; the JSON gets what is valid.
	// A JSON changed from elsewhere (as JSON, the history, a saved query) starts it again.
	const [fields, setFields] = useState<OptionsFields>(read.fields)
	const sent = useRef(value)
	useEffect(() => {
		if (value === sent.current) return
		sent.current = value
		setFields(optionsFieldsOf(value).fields)
	}, [value])
	const set = (patch: Partial<OptionsFields>) => {
		const next = { ...fields, ...patch }
		setFields(next)
		const text = optionsTextOf(next, read.extra)
		sent.current = text
		onChange(text)
	}

	// the stages and the views the roles of the credential let it choose (data-gateway 4.4); before, the stages of the
	// schema. And the ones the schema works with (chosen in its tab, else its default): what an empty one takes
	const [choices, setChoices] = useState<{ stages?: string[], views?: string[], stage?: string, view?: string }>({})
	useEffect(() => {
		if (schema === undefined) { setChoices({}); return }
		let alive = true
		Promise.resolve(api.whoami(schema)).catch(() => undefined).then(async whoami => {
			const stages = whoami?.stages ?? await Promise.resolve(api.stages?.(schema)).catch(() => undefined)
			if (alive) setChoices({ stages, views: whoami?.views, stage: whoami?.stage, view: whoami?.view })
		})
		return () => { alive = false }
	}, [api, schema, scopeRevision])
	// one chosen: the schema works with it too, the other one as it is (the one of the query, else the one of the schema)
	const chooseIn = (key: 'stage' | 'view', name: string) => {
		if (!onChoose || !name) return
		const other = key === 'stage' ? 'view' : 'stage'
		const kept = fields[other].trim() || choices[other]
		onChoose({ [key]: name, ...(kept ? { [other]: kept } : {}) })
	}

	const id = useMemo(() => `lw-options-${Math.random().toString(36).slice(2, 8)}`, [])
	/** a choice of the schema (a name kept that is not in it any more is still shown, marked); empty, the one of the schema, named */
	const selectOf = (key: 'stage' | 'view' | 'role', current: string, names: string[], byDefault: string | undefined, hint: string, onSelect: (name: string) => void, optional = true) => (
		<div className="lw-option">
			<span className="lw-option-label" aria-hidden="true">{m[key]}</span>
			<div>
				<select id={`${id}-${key}`} aria-label={`${label} · ${m[key]}`} value={current} onChange={e => onSelect(e.target.value)}>
					{(optional || !current) && <option value="">{byDefault ? `${byDefault} ${m.byDefault}` : m.byDefault}</option>}
					{names.map(name => <option key={name} value={name}>{name}</option>)}
					{current && !names.includes(current) && <option value={current}>{current} ({m.notInSchema})</option>}
				</select>
				<div className="lw-hint">{hint}</div>
			</div>
		</div>
	)
	const stageHint = onChoose ? m.stageHint : m.stageHintQuery
	const stageChoice = () => choices.stages
		? selectOf('stage', fields.stage, choices.stages, choices.stage, stageHint, name => { set({ stage: name }); chooseIn('stage', name) })
		: (
			<div className="lw-option">
				<span className="lw-option-label" aria-hidden="true">{m.stage}</span>
				<div>
					<input id={`${id}-stage`} aria-label={`${label} · ${m.stage}`} value={fields.stage} onChange={e => set({ stage: e.target.value })} placeholder={m.byDefault} spellCheck={false} />
					<div className="lw-hint">{stageHint}</div>
				</div>
			</div>
		)
	// the option view is the view and the role together (view.role): a choice of each, among those of the credential
	const viewChoices = (views: string[]) => {
		const all = views.map(name => ({ name, ...viewRoleOf(name) }))
		const current = viewRoleOf(fields.view.trim())
		const byDefault = viewRoleOf(choices.view ?? '')
		// no view chosen: the roles of the one it takes
		const within = current.view || byDefault.view
		const pick = (name: string) => { set({ view: name }); chooseIn('view', name) }
		const nameOf = (view: string, role: string) => all.find(v => v.view === view && v.role === role)?.name
		return (
			<>
				{/* another view: with the role it has by default there, else its first one */}
				{selectOf('view', current.view, [...new Set(all.map(v => v.view))], byDefault.view, m.viewHint,
					view => pick(view && ((view === byDefault.view ? nameOf(view, byDefault.role) : undefined) ?? all.find(v => v.view === view)?.name ?? view)))}
				{selectOf('role', current.role, all.filter(v => v.view === within && v.role).map(v => v.role), current.view ? undefined : byDefault.role, m.roleHint,
					role => pick(role && (nameOf(within, role) ?? `${within}.${role}`)), !current.view)}
			</>
		)
	}
	const count = (key: CountKey, hint: string) => {
		const valid = validNumber(key, fields[key])
		const rule = key === 'includeCacheSize' ? m.wholeNumberOrZero : m.wholeNumber
		return (
			<div className="lw-option">
				<span className="lw-option-label" aria-hidden="true">{m[key]}</span>
				<div>
					<input id={`${id}-${key}`} aria-label={`${label} · ${m[key]}`} inputMode="numeric" value={fields[key]} placeholder={m.byDefault} aria-invalid={!valid} title={rule}
						className={valid ? '' : 'lw-invalid'} onChange={e => set({ [key]: e.target.value })} />
					<div className={valid ? 'lw-hint' : 'lw-hint lw-error-text'}>{valid ? hint : rule}</div>
				</div>
			</div>
		)
	}
	// yes, no or the default (empty)
	const flag = (key: FlagKey, hint: string) => (
		<div className="lw-option">
			<span className="lw-option-label" aria-hidden="true">{m[key]}</span>
			<div>
				<select id={`${id}-${key}`} aria-label={`${label} · ${m[key]}`} value={fields[key]} onChange={e => set({ [key]: e.target.value as OptionsFields[typeof key] })}>
					<option value="">{m.byDefault}</option>
					<option value="true">{m.yes}</option>
					<option value="false">{m.no}</option>
				</select>
				<div className="lw-hint">{hint}</div>
			</div>
		</div>
	)
	const headers = fields.headers
	const setHeader = (index: number, at: 0 | 1, text: string) => set({ headers: headers.map((h, i) => i === index ? (at === 0 ? [text, h[1]] : [h[0], text]) as [string, string] : h) })
	const extraNames = Object.keys(read.extra)
	const group = (key: OptionsGroupKey, content: React.ReactNode) => <OptionsGroup title={optionsGroupOf(key, locale)}>{content}</OptionsGroup>

	return (
		<div className="lw-options">
			<div className="lw-options-head">
				{heading ? <span className="lw-label">{label}</span> : <span className="lw-spacer" />}
				<span className="lw-modes lw-modes-small" role="radiogroup" aria-label={label}>
					<button type="button" role="radio" aria-checked={!json} className={!json ? 'lw-active' : ''} disabled={!!read.error} onClick={() => setAsJson(false)}>{m.form}</button>
					<button type="button" role="radio" aria-checked={json} className={json ? 'lw-active' : ''} onClick={() => setAsJson(true)}>{m.json}</button>
				</span>
			</div>
			{json
				? (
					<>
						<CodeEditor ariaLabel="options" language="json" theme={theme} value={value} onChange={onChange} height={110} />
						{read.error && <div className="lw-hint lw-error-text">{m.invalid}</div>}
						{children && <div className="lw-options-form">{children}</div>}
					</>
				)
				: (
					<div className="lw-options-form">
						{group('where', <>{stageChoice()}{choices.views && viewChoices(choices.views)}</>)}
						{/* a read: its rows, without the properties null, "" or [] (λORM ≥ 5) unless these keep them */}
						{mode === 'query' && group('rows', <>{count('maxRows', m.maxRowsHint)}{flag('includeNull', m.includeNullHint)}{flag('includeEmpty', m.includeEmptyHint)}</>)}
						{group('writes', (
							<>
								{flag('transactional', m.transactionalHint)}
								{mode === 'script' && flag('rollback', m.rollbackHint)}
								{flag('tryAllCan', m.tryAllCanHint)}
								{count('chunkSize', m.chunkSizeHint)}
							</>
						))}
						{group('speed', (
							<>
								{mode === 'script' && count('timeout', m.timeoutHint)}
								{mode === 'script' && count('maxIterations', m.maxIterationsHint)}
								{count('maxConnections', m.maxConnectionsHint)}
								{count('maxConnectionsPerSource', m.maxConnectionsPerSourceHint)}
								{count('includeCacheSize', m.includeCacheSizeHint)}
							</>
						))}
						{group('follow', (
							<>
								{/* the same as the check next to run */}
								{mode === 'query' && flag('trace', m.traceHint)}
								<div className="lw-option">
									<span className="lw-option-label">{m.headers}</span>
									<div>
										{headers.map(([name, text], index) => (
											<div key={index} className="lw-option-pair">
												<input aria-label={`${label} · ${m.headers} · ${m.headerName}`} placeholder={m.headerName} value={name} onChange={e => setHeader(index, 0, e.target.value)} spellCheck={false} />
												<input aria-label={`${label} · ${m.headers} · ${m.headerValue}`} placeholder={m.headerValue} value={text} onChange={e => setHeader(index, 1, e.target.value)} spellCheck={false} />
												<button type="button" className="lw-icon" aria-label={m.removeHeader} title={m.removeHeader} onClick={() => set({ headers: headers.filter((_, i) => i !== index) })}>×</button>
											</div>
										))}
										<button type="button" onClick={() => set({ headers: [...headers, ['', '']] })}>+ {m.addHeader}</button>
										<div className="lw-hint">{m.headersHint}</div>
									</div>
								</div>
							</>
						))}
						{children}
						{extraNames.length > 0 && <div className="lw-hint">{format(m.kept, { names: extraNames.join(', ') })}</div>}
					</div>
				)}
		</div>
	)
}
