import React, { useRef, useState } from 'react'
import { ConnectionField, ConnectionForm, suggestedFieldVariable, takesVariable, variableOf } from '../domain/connectionForm'
import { ConnectionMessages } from '../domain/connectionI18n'

/** what a field needs to take its value from a variable; without it (the value of a variable) it is only written */
export interface FieldVariables {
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
export const Fields: React.FC<{ fields: ConnectionField[], form: ConnectionForm, editable: boolean, m: ConnectionMessages, prefix: string, variables?: FieldVariables, onChange: (form: ConnectionForm) => void }> = ({ fields, form, onChange, ...rest }) => (
	<>
		{fields.map(f => (
			<Field key={f.key} field={f} value={form.values[f.key]} {...rest}
				onChange={v => onChange({ ...form, values: { ...form.values, [f.key]: v } })} />
		))}
	</>
)
