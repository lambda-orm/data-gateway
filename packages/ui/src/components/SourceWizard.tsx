import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AdminApiPort, SourceStructure, SourceTable, WizardPreview, WizardTarget } from '../application/ports'
import { passwordInVariable, plainSecretIn, suggestedFieldVariable, suggestedVariable } from '../domain/connectionForm'
import { format } from '../domain/i18n'
import { namePattern } from '../domain/namePattern'
import { fromYaml } from '../domain/results'
import {
	chosenColumns, columnType, emptyChoice, flipTable, keyColumns, KnownTable, knownTable, knownTables, newColumns, relatedTables, selectionOf, sourcesOf,
	stagesOf, WizardChoice, withColumns
} from '../domain/sourceWizard'
import { SourceWizardMessages, sourceWizardMessagesOf } from '../domain/sourceWizardI18n'
import { SourceMessages, sourceMessagesOf } from '../domain/sourceI18n'
import { ConnectionEditor } from './ConnectionEditor'
import { SchemaDiff } from './CommandsPanel'

export interface SourceWizardProps {
	admin: AdminApiPort
	schema: string
	/** the source it starts with; without it, a new connection */
	source?: string
	theme?: 'light' | 'dark'
	locale?: string
	onClose: () => void
	/** the schema was written */
	onDone: () => void
}

const STEPS = ['source', 'entities', 'properties', 'review'] as const
type Step = typeof STEPS[number]

const DIALECTS = ['PostgreSQL', 'MySQL', 'MariaDB', 'SqlServer', 'Oracle', 'MongoDB', 'SQLjs']
const NEW = ''
const errorOf = (e: any): string => e?.message ?? String(e)

/**
 * Entities from a database, step by step (docs/SOURCE.md §11), in a tab of its own: the source (one of the schema, or a new
 * connection), its tables, the columns of each one, and what changes in the lambdaORM.yaml. Nothing is written until the
 * last step, and the database is only read.
 */
export const SourceWizard: React.FC<SourceWizardProps> = ({ admin, schema, source: initial, theme = 'light', locale, onClose, onDone }) => {
	const w = sourceWizardMessagesOf(locale)
	const m = sourceMessagesOf(locale)
	const [step, setStep] = useState<Step>('source')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()

	// the schema as it is
	const [doc, setDoc] = useState<any>()
	const [defined, setDefined] = useState<string[]>([])

	// the source: one of the schema by its name, or a new one
	const [saved, setSaved] = useState(initial ?? NEW)
	const [source, setSource] = useState<{ name: string, dialect: string, connection?: unknown }>({ name: '', dialect: 'PostgreSQL' })
	const [variables, setVariables] = useState<Record<string, string>>({})
	const [stage, setStage] = useState<string>()

	// what was read, for which source, and what was chosen of it
	const [read, setRead] = useState<{ key: string, structure: SourceStructure }>()
	const [choice, setChoice] = useState<WizardChoice>(emptyChoice)
	const [preview, setPreview] = useState<WizardPreview>()

	const sources = useMemo(() => sourcesOf(doc), [doc])
	const stages = useMemo(() => stagesOf(doc), [doc])
	const known = useMemo(() => saved === NEW ? {} : knownTables(doc, saved), [doc, saved])
	const structure = read?.structure
	const tables = useMemo(() => [...(structure?.entities ?? [])].sort((x, y) => x.mapping.localeCompare(y.mapping)), [structure])

	// a password goes to a variable of the .env, one that isn't used: only the password when the form of the connection
	// has it (host, user… are seen in the schema), else the whole connection
	const secret = saved === NEW && plainSecretIn(source.connection)
	const alone = secret && passwordInVariable(source.dialect, source.connection, 'X') !== undefined
	const variable = useMemo(() => {
		const wanted = alone ? suggestedFieldVariable(source.name, 'password') : suggestedVariable(source.name)
		let name = wanted
		for (let n = 2; defined.includes(name) || variables[name] !== undefined; n++) name = `${wanted}_${n}`
		return name
	}, [source.name, alone, defined, variables])

	const target = (): WizardTarget => {
		const kept = !secret
			? { connection: source.connection }
			: passwordInVariable(source.dialect, source.connection, variable)
				?? { connection: `\${${variable}}`, value: typeof source.connection === 'string' ? source.connection : JSON.stringify(source.connection) }
		// the variables saved while filling in the form that it no longer uses are not kept
		const text = JSON.stringify(kept.connection ?? '')
		const given = Object.fromEntries(Object.entries(variables).filter(([name]) => new RegExp(`\\$\\{?${name}\\b`).test(text)))
		if ('value' in kept) given[variable] = kept.value
		return {
			schema,
			source: saved === NEW ? { name: source.name.trim(), dialect: source.dialect, connection: kept.connection } : { name: saved },
			...(saved === NEW && Object.keys(given).length ? { variables: given } : {})
		}
	}

	// the form of a connection works on a schema: here nothing is saved yet, so its variables are kept until the end
	const current = useRef({ variables, target })
	current.current = { variables, target }
	const draft = useMemo<AdminApiPort>(() => Object.assign(Object.create(admin) as AdminApiPort, {
		variables: async () => ({ variables: [...defined, ...Object.keys(current.current.variables)].map(name => ({ name, defined: true, usedBy: [], used: false })) }),
		setVariables: async (_schema: string, change: { set?: Record<string, string> }) => {
			const next = { ...current.current.variables, ...change.set }
			setVariables(next)
			return { variables: [...defined, ...Object.keys(next)].map(name => ({ name, defined: true, usedBy: [], used: false })) }
		},
		// a test that reads what the next step shows
		testConnection: async () => {
			const start = Date.now()
			const asked = current.current.target()
			try {
				await admin.wizardStructure!({ ...asked, source: { ...asked.source, name: asked.source.name || 'test' } })
				return { ok: true, ms: Date.now() - start }
			} catch (e) { return { ok: false, ms: Date.now() - start, error: errorOf(e) } }
		}
	}), [admin, defined])

	const attempt = async (task: () => Promise<void>) => {
		setBusy(true)
		setError(undefined)
		try { await task() } catch (e) { setError(errorOf(e)) } finally { setBusy(false) }
	}

	useEffect(() => {
		attempt(async () => {
			const [file, env] = await Promise.all([admin.readSchema(schema), admin.variables(schema).then(r => r.variables.filter(v => v.defined).map(v => v.name), () => [])])
			const found: any = fromYaml(file.text)
			setDoc(found ?? {})
			setDefined(env)
			setStage(stagesOf(found)[0])
		})
	}, [admin, schema])

	const toEntities = () => attempt(async () => {
		const asked = target()
		const key = JSON.stringify([asked.schema, asked.source, asked.variables])
		if (read?.key !== key) {
			const structure = await admin.wizardStructure!(asked)
			setRead({ key, structure })
			setChoice(emptyChoice())
		}
		setStep('entities')
	})
	const toReview = () => attempt(async () => {
		setPreview(await admin.wizardPreview!({ ...target(), ...(stage ? { stage } : {}), ...selectionOf(structure!, choice, known) }))
		setStep('review')
	})
	const apply = () => attempt(async () => {
		// the connection finds its variable when the schema loads
		const { variables: given } = target()
		if (given) await admin.setVariables(schema, { set: given })
		await admin.writeSchema(schema, preview!.text, preview!.version!)
		onDone()
	})

	const at = STEPS.indexOf(step)
	const ready: Record<Step, boolean> = {
		source: !!doc && (saved !== NEW || (source.name.trim() !== '' && source.connection !== undefined && source.connection !== '' && !sources.some(s => s.name === source.name.trim()))),
		entities: choice.tables.length > 0,
		properties: true,
		review: !!preview
	}
	const next: Record<Step, () => void> = { source: toEntities, entities: () => { setError(undefined); setStep('properties') }, properties: toReview, review: apply }
	const labels: Record<Step, string> = { source: w.stepSource, entities: m.stepEntities, properties: m.stepProperties, review: m.stepReview }

	return (
		<div className={`lw-source-wizard lw-workbench lw-${theme}`}>
			<h3>{w.title} <code>/{schema}</code></h3>
			<ol className="lw-steps">{STEPS.map(s => <li key={s} className={s === step ? 'lw-active' : ''} aria-current={s === step ? 'step' : undefined}>{labels[s]}</li>)}</ol>
			<div className="lw-source-wizard-body">
				{step === 'source' && (
					<div>
						{sources.length > 0 && (
							<label className="lw-form-field"><span>source</span>
								<select aria-label="source" value={saved} onChange={e => setSaved(e.target.value)}>
									{sources.map(s => <option key={s.name} value={s.name}>{s.name} · {s.dialect}</option>)}
									<option value={NEW}>{w.newSource}</option>
								</select>
							</label>
						)}
						{saved === NEW && (
							<>
								<label className="lw-form-field"><span>{w.sourceName}</span>
									<input aria-label="source name" value={source.name} onChange={e => setSource({ ...source, name: e.target.value.replace(/[^A-Za-z0-9_-]/g, '') })} />
								</label>
								<label className="lw-form-field"><span>{w.dialect}</span>
									<select aria-label="dialect" value={source.dialect} onChange={e => setSource({ ...source, dialect: e.target.value })}>{DIALECTS.map(d => <option key={d} value={d}>{d}</option>)}</select>
								</label>
								<ConnectionEditor admin={draft} schema={schema} source={source.name} dialect={source.dialect} value={source.connection}
									onChange={connection => setSource(s => ({ ...s, connection }))} editable canAdmin saved={false} keepsSecrets locale={locale} />
								{secret && <p className="lw-hint">{format(w.keptIn, { name: variable })}</p>}
							</>
						)}
						{stages.length > 1 && (
							<label className="lw-form-field"><span>stage</span>
								<select aria-label="stage" value={stage} onChange={e => setStage(e.target.value)}>{stages.map(s => <option key={s} value={s}>{s}</option>)}</select>
							</label>
						)}
					</div>
				)}

				{step === 'entities' && structure && <Entities w={w} m={m} structure={structure} tables={tables} choice={choice} known={known} onChange={setChoice} />}
				{step === 'properties' && <Properties w={w} m={m} tables={tables.filter(t => choice.tables.includes(t.mapping))} choice={choice} known={known} onChange={setChoice} />}

				{step === 'review' && preview && (
					<div className="lw-preview">
						<p><strong>{format(w.changes, { name: schema || '/' })}</strong></p>
						<ul className="lw-wizard-summary">{preview.entities.map(e => <li key={e.name}><code>{e.name}</code> <span className="lw-type">{e.properties} · {e.new ? m.statusNew : m.statusDiffers}</span></li>)}</ul>
						{preview.warnings.length > 0 && <ul className="lw-warning-text">{preview.warnings.map(x => <li key={x}>{x}</li>)}</ul>}
						<p className="lw-type">{w.readOnly}</p>
						<SchemaDiff diff={preview.diff} locale={locale} />
					</div>
				)}
			</div>
			{busy && doc && step === 'source' && <p className="lw-type" role="status">{w.reading}</p>}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-form-actions">
				<button type="button" onClick={onClose}>{m.cancel}</button>
				{at > 0 && <button type="button" disabled={busy} onClick={() => { setError(undefined); setStep(STEPS[at - 1]) }}>{m.back}</button>}
				<button type="button" className="lw-primary" disabled={busy || !ready[step]} onClick={next[step]}>{step !== 'review' ? m.next : w.apply}</button>
			</div>
		</div>
	)
}

interface StepProps {
	w: SourceWizardMessages
	m: SourceMessages
	tables: SourceTable[]
	choice: WizardChoice
	known: Record<string, KnownTable>
	onChange: (choice: WizardChoice) => void
}

/** The tables of the database: the ones to take, and the name of the entity of each one */
const Entities: React.FC<StepProps & { structure: SourceStructure }> = ({ w, m, structure, tables, choice, known, onChange }) => {
	const [filter, setFilter] = useState('')
	const [only, setOnly] = useState(false)
	const keep = useMemo(() => namePattern(filter), [filter])
	const shown = tables.filter(t => (keep(t.mapping) || keep(t.name)) && (!only || choice.tables.includes(t.mapping)))
	// a table the schema has whole has nothing to take
	const takes = (t: SourceTable) => newColumns(t, knownTable(known, t.mapping)).length > 0
	const able = shown.filter(takes).map(t => t.mapping)
	const related = relatedTables(structure, choice, known)
	return (
		<>
			<div className="lw-source-wizard-top">
				<div className="lw-toolbar">
					<input type="search" aria-label={m.filter} placeholder={m.filter} value={filter} onChange={e => setFilter(e.target.value)} />
					<button type="button" onClick={() => onChange({ ...choice, tables: [...new Set([...choice.tables, ...able])] })}>{w.all}</button>
					<button type="button" onClick={() => onChange({ ...choice, tables: choice.tables.filter(t => !able.includes(t)) })}>{w.none}</button>
					<label className="lw-type"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> {w.onlyChosen}</label>
					<label className="lw-type">{m.tablePrefix} <input aria-label={m.tablePrefix} size={8} value={choice.tablePrefix} onChange={e => onChange({ ...choice, tablePrefix: e.target.value })} /></label>
					<span className="lw-type" role="status">{format(w.chosen, { n: choice.tables.length, total: tables.length })}</span>
					{structure.dbSchema && <span className="lw-type">{format(m.dbSchema, { schema: structure.dbSchema })}</span>}
				</div>
				{tables.length === 0 && <p>{w.noTables}</p>}
				{related.length > 0 && (
					<div className="lw-notice">
						{w.related} <code>{related.join(', ')}</code>{' '}
						<button type="button" onClick={() => onChange({ ...choice, tables: [...choice.tables, ...related] })}>{w.addThem}</button>
					</div>
				)}
			</div>
			<table className="lw-table lw-form-table" aria-label={m.stepEntities}>
				<thead><tr><th /><th>{m.table}</th><th>{w.entity}</th><th>{w.columns}</th><th /></tr></thead>
				<tbody>
					{shown.map(t => {
						const has = knownTable(known, t.mapping)
						const on = choice.tables.includes(t.mapping)
						return (
							<tr key={t.mapping}>
								<td><input type="checkbox" aria-label={t.mapping} checked={on} disabled={!takes(t)} onChange={() => onChange(flipTable(choice, t.mapping))} /></td>
								<td><code>{t.mapping}</code></td>
								<td>{has || !on
									? has?.entity ?? <span className="lw-type">{t.name}</span>
									: <input aria-label={`${w.entity} ${t.mapping}`} placeholder={t.name} value={choice.names[t.mapping] ?? ''} onChange={e => onChange({ ...choice, names: { ...choice.names, [t.mapping]: e.target.value } })} />}</td>
								<td>{t.properties?.length ?? 0}</td>
								<td className="lw-type">{[t.view && w.view, has && w.inSchema, has && takes(t) && format(w.newInTable, { n: newColumns(t, has).length })].filter(Boolean).join(' · ')}</td>
							</tr>
						)
					})}
				</tbody>
			</table>
		</>
	)
}

/** The columns of each table chosen: the list of the tables, and the columns of the one shown */
const Properties: React.FC<StepProps> = ({ w, m, tables, choice, known, onChange }) => {
	const [shown, setShown] = useState(tables[0]?.mapping)
	const table = tables.find(t => t.mapping === shown) ?? tables[0]
	if (!table) return null
	const has = knownTable(known, table.mapping)
	const picked = chosenColumns(choice, table, has)
	const free = newColumns(table, has)
	const key = keyColumns(table, has)
	return (
		<div className="lw-wizard-columns">
			<ul role="listbox" aria-label={m.stepEntities}>
				{tables.map(t => {
					const its = knownTable(known, t.mapping)
					return (
						<li key={t.mapping} role="option" aria-selected={t === table}>
							<button type="button" className={t === table ? 'lw-active' : ''} onClick={() => setShown(t.mapping)}>
								{t.mapping} <span className="lw-type">{chosenColumns(choice, t, its).length}/{newColumns(t, its).length}</span>
							</button>
						</li>
					)
				})}
			</ul>
			<div>
				<div className="lw-toolbar">
					<strong>{has?.entity ?? (choice.names[table.mapping]?.trim() || table.mapping)}</strong>
					<button type="button" onClick={() => onChange(withColumns(choice, table, free, has))}>{w.all}</button>
					<button type="button" onClick={() => onChange(withColumns(choice, table, [], has))}>{w.none}</button>
				</div>
				<table className="lw-table lw-form-table" aria-label={table.mapping}>
					<thead><tr><th /><th>{m.column}</th><th>{w.property}</th><th>{w.type}</th><th /></tr></thead>
					<tbody>
						{(table.properties ?? []).map(p => {
							const isNew = free.includes(p.mapping)
							const on = !isNew || picked.includes(p.mapping)
							const id = `${table.mapping}.${p.mapping}`
							return (
								<tr key={p.mapping}>
									<td><input type="checkbox" aria-label={id} checked={on} disabled={!isNew || key.includes(p.mapping)}
										onChange={() => onChange(withColumns(choice, table, on ? picked.filter(c => c !== p.mapping) : [...picked, p.mapping], has))} /></td>
									<td><code>{p.mapping}</code></td>
									<td>{isNew && on
										? <input aria-label={`${w.property} ${id}`} placeholder={p.name} value={choice.names[id] ?? ''} onChange={e => onChange({ ...choice, names: { ...choice.names, [id]: e.target.value } })} />
										: <span className="lw-type">{p.name}</span>}</td>
									<td><code>{columnType(p)}</code></td>
									<td className="lw-type">{[p.primaryKey && 'PK', p.required && 'not null', !isNew && w.inSchema].filter(Boolean).join(' · ')}</td>
								</tr>
							)
						})}
					</tbody>
				</table>
			</div>
		</div>
	)
}
