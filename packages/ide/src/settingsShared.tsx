import React, { useCallback, useEffect, useState } from 'react'
import { ManagementClient } from './management'
import { settingsTextsOf } from './settingsTexts'
import { usePrefs } from './shared'

// ─── what the pages of the settings share ───────────────────────────────────

/** The vault in use; error: why it couldn't be read the last time (what it had goes on) */
export interface VaultState { place: string, environment: boolean, variables: number, error?: string | null }

export type Written = Record<string, unknown>
export interface Tested { ok: boolean, error?: string | null, branch?: boolean, ms?: number }
/** schema null: of the configuration of the gateway; restart: it changed, and what uses it is read when the gateway starts */
export interface Variable { name: string, schema: string | null, from: 'vault' | 'file' | 'environment' | '.env' | null, changed: string | null, restart: boolean }
/** place: the folder where the deployment leaves the secrets, if it does; unused: the ones there that nothing names */
export interface Variables { variables: Variable[], unused: string[], place: string | null, vault?: string | null }

export const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '')
export const errorOf = (e: unknown): string => e instanceof Error ? e.message : String(e)

export const call = async <T, >(client: ManagementClient, method: string, path: string, body?: unknown): Promise<T> => {
	const file = body instanceof Blob
	const response = await client.fetch(`${client.base}/admin${path}`, {
		method,
		...(body !== undefined ? { headers: { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }, body: file ? body : JSON.stringify(body) } : {})
	})
	if (!response.ok) throw new Error((await response.json().catch(() => undefined))?.message ?? `HTTP ${response.status}`)
	return response.json()
}

/** Something of the gateway, read again when asked */
export const useRead = <T, >(client: ManagementClient, path: string | undefined, refresh = 0) => {
	const [value, setValue] = useState<T>()
	const [error, setError] = useState<string>()
	const [n, setN] = useState(0)
	useEffect(() => {
		if (!path) return undefined
		let alive = true
		call<T>(client, 'GET', path).then(v => { if (alive) { setValue(v); setError(undefined) } }, e => { if (alive) setError(errorOf(e)) })
		return () => { alive = false }
	}, [client, path, refresh, n])
	return { value, error, reload: useCallback(() => setN(x => x + 1), []) }
}

/** What is being done, and how it went */
export const useWork = () => {
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const run = async (task: () => Promise<string | undefined | void>): Promise<boolean> => {
		setBusy(true)
		setError(undefined)
		setNotice(undefined)
		try { setNotice(await task() || undefined); return true } catch (e) { setError(errorOf(e)); return false } finally { setBusy(false) }
	}
	const clear = () => { setError(undefined); setNotice(undefined) }
	return { busy, error, notice, run, clear }
}

export const Said: React.FC<{ errors: (string | undefined)[], notice?: string }> = ({ errors, notice }) => (
	<>
		{errors.filter(Boolean).map(e => <div key={e} className="dg-error" role="alert">{e}</div>)}
		{notice && <div className="dg-ok" role="status">{notice}</div>}
	</>
)

export const useTexts = () => settingsTextsOf(usePrefs().locale)

/** the names of the variables that have a value for the configuration, to suggest them */
export const useVariableNames = (client: ManagementClient): string[] | undefined => {
	const { value } = useRead<Variables>(client, '/settings/variables')
	return value && [...new Set([...value.variables.filter(v => v.schema === null && v.from).map(v => v.name), ...value.unused])]
}

export const Field: React.FC<{ label: string, value: string, placeholder?: string, disabled?: boolean, onChange: (value: string) => void }> = ({ label, value, placeholder, disabled, onChange }) => (
	<label>
		{label}
		<input aria-label={label} value={value} placeholder={placeholder} disabled={disabled} spellCheck={false} autoComplete="off" onChange={e => onChange(e.target.value)} />
	</label>
)
