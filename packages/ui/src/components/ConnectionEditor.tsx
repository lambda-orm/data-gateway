import React, { useEffect, useRef, useState } from 'react'
import { AdminApiPort, ConnectionTest, SchemaVariable } from '../application/ports'
import { connectionMessagesOf, ConnectionMessages, format } from '../domain/connectionI18n'
import {
	ConnectionField, ConnectionForm, ConnectionMode, connectionOf, fieldsOf, formForDialect, formOf, fromRaw, initialForm,
	modeOf, plainSecretIn, rawOf, suggestedFieldVariable, suggestedVariable, takesVariable, variableOf, variableValueOf
} from '../domain/connectionForm'

import { backupOf, Destination, DESTINATION_TYPES, destinationFields, destinationOf, DestinationType, hasBackup } from '../domain/backups'

export interface ConnectionEditorProps {
	admin: AdminApiPort
	schema: string
	/** the name of the source (the messages of a test, the name of its variable) */
	source?: string
	dialect?: string
	/** the connection as the source has it (draft.connection) */
	value: unknown
	onChange: (connection: unknown) => void
	editable: boolean
	/** infrastructure.write: test a connection that is not saved, set variables of the .env */
	canAdmin: boolean
	/** the source is saved and its connection is the one the schema has: Test checks it as the schema serves it */
	saved: boolean
	/** who uses it keeps a password out of the lambdaORM.yaml: nothing to warn about */
	keepsSecrets?: boolean
	/** its frame and its title, among other fields (by default); alone in a tab that says it already, without them */
	framed?: boolean
	locale?: string
}

const empty = (value: unknown) => value === undefined || value === null || value === ''
/** a connection not written yet starts as a form (its dialect chosen later) */
const modeFor = (dialect: string | undefined, value: unknown): ConnectionMode => empty(value) ? 'form' : modeOf(dialect, value)
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const errorOf = (e: any): string => e?.message ?? String(e)

/** what a field needs to take its value from a variable; without it (the value of a variable) it is only written */
interface FieldVariables {
	source?: string
	/** the variables of the .env; undefined: not read */
	names?: string[]
	/** Test connected: a variable that isn't in the .env is in the environment of the gateway */
	connects: boolean
	/** keeps a value in the .env; absent: the credential can't */
	save?: (name: string, field: string, text: string) => Promise<boolean>
}

/** a field: its value, or the variable that has it (${NAME}) with its state in the .env and a value for it */
const Field: React.FC<{ field: ConnectionField, value: string | boolean | undefined, editable: boolean, m: ConnectionMessages, prefix: string, variables?: FieldVariables, onChange: (value: string | boolean) => void }> = ({ field: f, value, editable, m, prefix, variables, onChange }) => {
	const label = f.label && (m as any)[f.label] ? (m as any)[f.label] as string : f.key
	const aria = `${prefix}${f.key}`
	const text = typeof value === 'string' ? value : ''
	const variable = variables ? variableOf(text) : undefined
	// what was written before it was a variable: it comes back, and is offered as the value of the variable
	const written = useRef('')
	const [given, setGiven] = useState<string>()

	if (f.kind === 'checkbox') {
		return (
			<label className="lw-form-field">
				<span>{label}</span>
				<input type="checkbox" aria-label={aria} disabled={!editable} checked={typeof value === 'boolean' ? value : f.default === true} onChange={e => onChange(e.target.checked)} />
			</label>
		)
	}
	const toggle = () => {
		if (variable) {
			onChange(written.current)
			setGiven(undefined)
			return
		}
		written.current = text
		onChange(`\${${suggestedFieldVariable(variables?.source, f.key)}}`)
		if (text && variables?.save) setGiven(text)
	}
	const save = async () => {
		if (variable && given && await variables!.save!(variable, f.key, given)) setGiven(undefined)
	}
	const defined = variable && variables?.names ? variables.names.includes(variable) : undefined
	return (
		<>
			<div className="lw-connection-field">
				<label className="lw-form-field">
					<span>{label}</span>
					{/* the name of a variable is not a secret: it is shown */}
					<input aria-label={aria} type={f.kind === 'password' && !variable ? 'password' : 'text'} autoComplete="off" inputMode={f.kind === 'number' && !variable ? 'numeric' : undefined}
						readOnly={!editable} placeholder={f.placeholder} value={text} onChange={e => onChange(e.target.value)} />
				</label>
				{variables && editable && takesVariable(f) && (
					<button type="button" className={`lw-variable-toggle ${variable ? 'lw-active' : ''}`} aria-pressed={!!variable} aria-label={`${m.fromVariable}: ${label}`} title={m.fromVariable} onClick={toggle}>{'${ }'}</button>
				)}
			</div>
			{variable && (
				<div className="lw-connection-variable">
					{defined !== undefined && (
						<span className={defined || variables!.connects ? 'lw-hint' : 'lw-warning-text'}>
							{defined ? m.variableDefined : variables!.connects ? m.variableFromEnvironment : m.variableNotDefined}
						</span>
					)}
					{editable && variables!.save && (given === undefined
						? <button type="button" aria-label={`${m.setValue}: ${label}`} onClick={() => setGiven('')}>{m.setValue}</button>
						: (
							<>
								<input aria-label={`value of ${aria}`} type={f.kind === 'password' ? 'password' : 'text'} autoComplete="off" value={given} onChange={e => setGiven(e.target.value)} />
								<button type="button" disabled={!given} onClick={save}>{m.saveVariable}</button>
								<button type="button" aria-label={`cancel ${aria}`} onClick={() => setGiven(undefined)}>✕</button>
							</>
						))}
				</div>
			)}
		</>
	)
}

/** the fields of a form of a connection */
const Fields: React.FC<{ fields: ConnectionField[], form: ConnectionForm, editable: boolean, m: ConnectionMessages, prefix: string, variables?: FieldVariables, onChange: (form: ConnectionForm) => void }> = ({ fields, form, onChange, ...rest }) => (
	<>
		{fields.map(f => (
			<Field key={f.key} field={f} value={form.values[f.key]} {...rest}
				onChange={v => onChange({ ...form, values: { ...form.values, [f.key]: v } })} />
		))}
	</>
)

/** where the backups of the source go (its `backup`): a folder of the gateway, an FTP or an S3, with its fields */
const BackupFields: React.FC<{ form: ConnectionForm, editable: boolean, m: ConnectionMessages, prefix: string, variables?: FieldVariables, onChange: (form: ConnectionForm) => void }> = ({ form, editable, m, prefix, variables, onChange }) => {
	const destination = destinationOf(form.extra.backup)
	const change = (next: Destination | undefined) => {
		const extra = { ...form.extra }
		if (next) extra.backup = backupOf(next)
		else delete extra.backup
		onChange({ ...form, extra })
	}
	return (
		<fieldset className="lw-form-group" aria-label={`${prefix}backup`}>
			<legend>{m.backup}</legend>
			<label className="lw-form-field">
				<span>{m.backup}</span>
				<select aria-label={`${prefix}backup type`} disabled={!editable} value={destination?.type ?? ''}
					onChange={e => change(e.target.value ? { type: e.target.value as DestinationType, form: { values: {}, extra: {} } } : undefined)}>
					<option value="">{m.backupNone}</option>
					{DESTINATION_TYPES.map(type => <option key={type} value={type}>{type === 'file' ? m.backupFile : type.toUpperCase()}</option>)}
				</select>
			</label>
			{destination && (
				<Fields fields={destinationFields(destination.type)} form={destination.form} editable={editable} m={m} prefix={`${prefix}backup `}
					variables={variables && { ...variables, source: `${variables.source ?? 'SOURCE'}_BACKUP` }} onChange={next => change({ ...destination, form: next })} />
			)}
		</fieldset>
	)
}

/** what the form doesn't show, as JSON: the backups have their own fields, unless those can't show them (a variable) */
const extraShown = (extra: ConnectionForm['extra']): string => {
	const { backup, ...rest } = extra
	const shown = backup === undefined || destinationOf(backup) ? rest : extra
	return Object.keys(shown).length ? JSON.stringify(shown, null, 2) : ''
}

/**
 * The connection of a source (docs/SOURCE.md §10), like DBeaver's: a form by dialect (host, port with its default,
 * database, user, password, its options), a variable of the .env that has it, or its JSON as it is; and Test, which asks
 * the gateway to open it. A field alone can be a variable too (its button ${ }), with its value kept in the .env from
 * here. A password written in the form goes to the lambdaORM.yaml: the form says so, and keeps the
 * connection in a variable instead with one click.
 */
export const ConnectionEditor: React.FC<ConnectionEditorProps> = ({ admin, schema, source, dialect, value, onChange, editable, canAdmin, saved, keepsSecrets = false, framed = true, locale }) => {
	const m = connectionMessagesOf(locale)
	const fields = fieldsOf(dialect)
	const [mode, setMode] = useState<ConnectionMode>(() => modeFor(dialect, value))
	const [form, setForm] = useState<ConnectionForm>(() => formOf(dialect, value) ?? initialForm(dialect))
	const [extraText, setExtraText] = useState(() => extraShown(form.extra))
	const [extraInvalid, setExtraInvalid] = useState(false)
	const [rawText, setRawText] = useState(() => rawOf(value))
	const [variable, setVariable] = useState(() => variableOf(value) ?? suggestedVariable(source))
	const [variables, setVariables] = useState<SchemaVariable[]>()
	// the value of the variable, written in a form of its own (never read: the gateway doesn't show it)
	const [valueForm, setValueForm] = useState<ConnectionForm>()
	// keeping the connection in a variable: its name
	const [keeping, setKeeping] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const [error, setError] = useState<string>()
	const [testing, setTesting] = useState(false)
	const [result, setResult] = useState<ConnectionTest>()

	// what this form wrote: another value (read again, another element) is shown as it is
	const emitted = useRef<unknown>(value)
	const lastDialect = useRef(dialect)
	const emit = (connection: unknown) => { emitted.current = connection; onChange(connection) }
	const showForm = (next: ConnectionForm) => {
		setForm(next)
		setExtraText(extraShown(next.extra))
		setExtraInvalid(false)
	}
	useEffect(() => {
		const previous = lastDialect.current
		lastDialect.current = dialect
		if (value === emitted.current) {
			// the dialect changed while editing: what both have stays (host, user…), the port is the new one's
			if (dialect !== previous && editable && (mode === 'form' || empty(value))) {
				const next = formForDialect(previous, dialect, mode === 'form' ? form : undefined)
				setMode('form')
				showForm(next)
				if (!empty(value)) emit(connectionOf(dialect, next))
				setResult(undefined)
			}
			return
		}
		emitted.current = value
		setMode(modeFor(dialect, value))
		showForm(formOf(dialect, value) ?? initialForm(dialect))
		setRawText(rawOf(value))
		setVariable(variableOf(value) ?? suggestedVariable(source))
		setResult(undefined)
	}, [value, dialect])

	const loadVariables = () => {
		if (!admin.variables) return
		admin.variables(schema).then(r => setVariables(r.variables), () => setVariables(undefined))
	}
	const usesVariables = mode === 'variable' || (mode === 'form' && (fields.some(f => variableOf(form.values[f.key])) || Object.values(destinationOf(form.extra.backup)?.form.values ?? {}).some(variableOf)))
	useEffect(() => { if (usesVariables) loadVariables() }, [usesVariables, schema])

	useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(undefined), 4000); return () => clearTimeout(t) }, [notice])

	const changeForm = (next: ConnectionForm) => { setForm(next); emit(connectionOf(dialect, next)) }
	const changeExtra = (text: string) => {
		setExtraText(text)
		// the backups shown in their own fields are not in the text
		const backup = destinationOf(form.extra.backup) ? { backup: form.extra.backup } : {}
		if (!text.trim()) { setExtraInvalid(false); changeForm({ ...form, extra: backup }); return }
		try {
			const extra = JSON.parse(text)
			if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) throw new Error('not an object')
			setExtraInvalid(false)
			changeForm({ ...form, extra: { ...backup, ...extra } })
		} catch { setExtraInvalid(true) }
	}
	const changeVariable = (name: string) => {
		const clean = name.replace(/[^A-Za-z0-9_]/g, '')
		setVariable(clean)
		if (VARIABLE_NAME.test(clean)) emit(`\${${clean}}`)
	}
	const switchMode = (next: ConnectionMode) => {
		if (next === mode) return
		setError(undefined)
		if (next === 'variable') changeVariable(variable || suggestedVariable(source))
		else if (next === 'form') {
			const shown = formOf(dialect, value) ?? form
			showForm(shown)
			emit(connectionOf(dialect, shown))
		} else setRawText(rawOf(value))
		setMode(next)
	}

	/** what Test sends: the connection as the form has it now */
	const current = (): unknown => mode === 'form' ? connectionOf(dialect, form) : value
	const canCheck = saved && !!source && !!admin.checkSources
	const canTest = !!admin.testConnection && canAdmin
	const test = async () => {
		setTesting(true)
		setResult(undefined)
		setError(undefined)
		try {
			if (canCheck) {
				const checked = (await admin.checkSources!(schema, { sources: [source!] })).checks.find(c => c.source === source)
				setResult(checked ?? { ok: false, ms: 0, error: source })
			} else {
				setResult(await admin.testConnection!(schema, { dialect: dialect!, connection: current(), ...(source ? { name: source } : {}) }))
			}
		} catch (e) { setError(errorOf(e)) } finally { setTesting(false) }
	}

	/** the variable gets the value (a JSON of the connection, as λORM reads it) and the source uses ${NAME} */
	const saveInVariable = async (name: string, connection: unknown) => {
		setError(undefined)
		try {
			const text = typeof connection === 'string' ? connection : JSON.stringify(connection)
			setVariables((await admin.setVariables(schema, { set: { [name]: text } })).variables)
			setNotice(format(m.variableSaved, { name }))
			return true
		} catch (e) { setError(errorOf(e)); return false }
	}
	const keep = async () => {
		const name = keeping?.trim() ?? ''
		if (!VARIABLE_NAME.test(name)) return
		if (await saveInVariable(name, current())) {
			setKeeping(undefined)
			setVariable(name)
			emit(`\${${name}}`)
			setMode('variable')
		}
	}
	const saveValue = async () => {
		if (!valueForm || !VARIABLE_NAME.test(variable)) return
		if (await saveInVariable(variable, connectionOf(dialect, valueForm))) setValueForm(undefined)
	}

	const fieldVariables = (encoded: string | undefined): FieldVariables => ({
		source,
		names: variables?.filter(v => v.defined).map(v => v.name),
		connects: result?.ok === true,
		...(canAdmin ? { save: (name: string, field: string, text: string) => saveInVariable(name, variableValueOf(encoded, field, text)) } : {})
	})
	const defined = variables ? variables.find(v => v.name === variable)?.defined === true : undefined
	const secret = mode !== 'variable' && plainSecretIn(current())
	const testTitle = !admin.testConnection && !admin.checkSources ? m.testUnavailable : canCheck ? m.testSaved : m.testDraft
	const testDisabled = testing || !dialect || (!canCheck && !canTest)

	return (
		<fieldset className={`lw-form-group lw-connection-editor${framed ? '' : ' lw-unframed'}`} aria-label="connection">
			{framed && <legend>connection</legend>}
			{editable && (
				<div className="lw-toolbar">
					<span className="lw-segmented" role="group" aria-label="connection mode">
						{(['form', 'variable', 'raw'] as ConnectionMode[]).map(k => (
							<button key={k} type="button" aria-pressed={mode === k} className={mode === k ? 'lw-active' : ''} disabled={k === 'form' && fields.length === 0}
								onClick={() => switchMode(k)}>{k === 'form' ? m.modeForm : k === 'variable' ? m.modeVariable : m.modeRaw}</button>
						))}
					</span>
				</div>
			)}
			{!dialect && editable && <p className="lw-hint">{m.chooseDialect}</p>}

			{mode === 'form' && (
				<>
					<Fields fields={fields} form={form} editable={editable} m={m} prefix="" onChange={changeForm} variables={fieldVariables(dialect)} />
					{hasBackup(dialect) && (editable || !!destinationOf(form.extra.backup)) && (
						<BackupFields form={form} editable={editable} m={m} prefix="" onChange={changeForm} variables={{ ...fieldVariables(undefined), connects: false }} />
					)}
					{(editable || extraText) && (
						<label className="lw-form-field">
							<span>{m.extra}</span>
							<textarea aria-label="extra" rows={Math.min(8, Math.max(2, extraText.split('\n').length))} readOnly={!editable} value={extraText}
								placeholder="{}" onChange={e => changeExtra(e.target.value)} />
						</label>
					)}
					{extraInvalid && <p className="lw-error-text" role="alert">{m.extraInvalid}</p>}
				</>
			)}

			{mode === 'variable' && (
				<>
					<label className="lw-form-field">
						<span>{m.variableName}</span>
						<input aria-label="variable" readOnly={!editable} value={editable ? variable : `\${${variable}}`} placeholder="ORM_MAIN_CNX" onChange={e => changeVariable(e.target.value)} />
					</label>
					{/* not in the .env: the gateway may have it from its own environment (a container's), then Test connects */}
					{defined !== undefined && <p className={defined || result?.ok ? 'lw-hint' : 'lw-warning-text'}><code>{variable}</code> {defined ? m.variableDefined : result?.ok ? m.variableFromEnvironment : m.variableNotDefined}</p>}
					{editable && canAdmin && VARIABLE_NAME.test(variable) && fields.length > 0 && (valueForm
						? (
							<div className="lw-form-group">
								<Fields fields={fields} form={valueForm} editable m={m} prefix="value " onChange={setValueForm} />
								{hasBackup(dialect) && <BackupFields form={valueForm} editable m={m} prefix="value " onChange={setValueForm} />}
								<div className="lw-form-actions">
									<button type="button" onClick={saveValue}>{m.saveVariable}</button>
									<button type="button" onClick={() => setValueForm(undefined)}>✕</button>
								</div>
							</div>
						)
						: <button type="button" onClick={() => setValueForm(initialForm(dialect))}>{m.setValue}</button>)}
				</>
			)}

			{mode === 'raw' && (
				<>
					{fields.length > 0 && formOf(dialect, value) === undefined && !variableOf(value) && <p className="lw-hint">{m.noForm}</p>}
					<textarea aria-label="connection json" rows={Math.min(12, Math.max(3, rawText.split('\n').length))} readOnly={!editable} value={rawText}
						placeholder={m.rawHint} onChange={e => { setRawText(e.target.value); emit(fromRaw(e.target.value)) }} />
				</>
			)}

			{secret && editable && !keepsSecrets && (
				<div className="lw-notice lw-warning-text" role="note">
					{m.plainSecret}{' '}
					{canAdmin && (keeping === undefined
						? <button type="button" onClick={() => setKeeping(suggestedVariable(source))}>{m.keepInVariable}</button>
						: (
							<span className="lw-form-inline">
								<input aria-label="new variable" value={keeping} onChange={e => setKeeping(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))} />
								<button type="button" disabled={!VARIABLE_NAME.test(keeping)} onClick={keep}>{m.saveVariable}</button>
								<button type="button" onClick={() => setKeeping(undefined)}>✕</button>
							</span>
						))}
				</div>
			)}

			<div className="lw-toolbar">
				<button type="button" disabled={testDisabled} title={testTitle} onClick={test}>{testing ? m.testing : m.test}</button>
				{result && (
					<span role="status" className={result.ok ? 'lw-ok' : 'lw-error'}>
						{result.ok ? format(m.testOk, { ms: result.ms }) : format(m.testFailed, { ms: result.ms, error: result.error ?? '' })}
					</span>
				)}
				{result?.note && <span className="lw-hint">{result.note}</span>}
			</div>
			{notice && <div className="lw-notice" role="status">{notice}</div>}
			{error && <div className="lw-error-text" role="alert">{error}</div>}
		</fieldset>
	)
}
