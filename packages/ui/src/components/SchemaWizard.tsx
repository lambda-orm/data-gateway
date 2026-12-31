import React, { useEffect, useState } from 'react'
import { AdminApiPort, SchemaVariable } from '../application/ports'
import { adminMessagesOf } from '../domain/adminI18n'
import { fromYaml } from '../domain/results'
import { schemaWizardMessagesOf } from '../domain/schemaWizardI18n'
import { sourceMessagesOf } from '../domain/sourceI18n'
import { Icons } from './dialogs'
import { SourceWizard } from './SourceWizard'
import { Steps } from './Steps'

export interface SchemaWizardProps {
	admin: AdminApiPort
	/** the schemas there are: their routes are taken, and any of them can be copied */
	schemas: { path: string, status?: string }[]
	/** the gateway can read a database. Who creates a schema may write it, whatever its roles in the others are */
	canSource: boolean
	theme?: 'light' | 'dark'
	locale?: string
	/** it exists now: what lists the schemas reads them again */
	onCreated: (schema: string) => void
	/** its lambdaORM.yaml was written */
	onWritten: (schema: string) => void
	/** the end: its page */
	onOpen: (schema: string) => void
	/** a source by its form, without steps */
	onByHand: (schema: string) => void
	onClose: () => void
}

type Step = 'schema' | 'start' | 'source' | 'summary'
type Start = 'source' | 'copy' | 'empty'
interface Made { entities: number, sources: { name: string, dialect: string, connected: boolean }[], stages: string[], views: string[], variables: SchemaVariable[] }

const errorOf = (e: any): string => e?.message ?? String(e)
const namesOf = (list: any): string[] => (Array.isArray(list) ? list : []).map(x => x?.name).filter(Boolean)

/**
 * A new schema, step by step, in a tab: its route and what it is, what it starts from and, from a database or a known
 * product, the steps of its source (its connection, tested, and its entities). At the end, what it has and what it lacks.
 * The schema is created once it is said what it starts from: its source is written in it.
 */
export const SchemaWizard: React.FC<SchemaWizardProps> = ({ admin, schemas, canSource, theme = 'light', locale, onCreated, onWritten, onOpen, onByHand, onClose }) => {
	const w = schemaWizardMessagesOf(locale)
	const m = sourceMessagesOf(locale)
	const a = adminMessagesOf(locale)
	const [step, setStep] = useState<Step>('schema')
	const [route, setRoute] = useState('')
	const [name, setName] = useState('')
	const [description, setDescription] = useState('')
	const [start, setStart] = useState<Start>()
	const [copyOf, setCopyOf] = useState(schemas[0]?.path ?? '')
	const [created, setCreated] = useState<string>()
	const [made, setMade] = useState<Made>()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const path = route.trim().replace(/^\/+|\/+$/g, '')
	// a schema at the root is the only one the gateway serves: the others would be under its routes
	const rootTaken = schemas.some(s => s.path === '')
	const taken = created === undefined && schemas.some(s => s.path === path)
	const steps: Step[] = ['schema', 'start', ...(start === 'source' ? ['source' as const] : []), 'summary']
	const labels: Record<Step, string> = { schema: w.stepSchema, start: w.stepStart, source: w.stepSource, summary: w.stepSummary }

	const create = async () => {
		setBusy(true)
		setError(undefined)
		try {
			const { path: at } = await admin.createWorkspace(path, start === 'copy' ? copyOf : undefined, { name: name.trim() || undefined, description: description.trim() || undefined })
			setCreated(at)
			onCreated(at)
			setStep(start === 'source' ? 'source' : 'summary')
		} catch (e) { setError(errorOf(e)) } finally { setBusy(false) }
	}
	// what it has at the end, as it was written
	useEffect(() => {
		if (step !== 'summary' || created === undefined) return undefined
		let alive = true
		Promise.all([admin.readSchema(created), admin.variables(created).then(r => r.variables, () => [])]).then(([file, variables]) => {
			if (!alive) return
			const doc: any = fromYaml(file.text) ?? {}
			setMade({
				entities: namesOf(doc.domain?.entities).length,
				sources: (doc.infrastructure?.sources ?? []).map((s: any) => ({ name: String(s?.name), dialect: String(s?.dialect ?? ''), connected: !!s?.connection })),
				stages: namesOf(doc.infrastructure?.stages),
				views: namesOf(doc.infrastructure?.views),
				variables: variables.filter(v => v.used)
			})
		}, e => { if (alive) setError(errorOf(e)) })
		return () => { alive = false }
	}, [step, created, admin])

	if (step === 'source' && created !== undefined) {
		return (
			<SourceWizard admin={admin} schema={created} theme={theme} locale={locale} title={a.newSchema}
				before={[w.stepSchema]} after={[w.stepSummary]} closeLabel={w.skipSource}
				onClose={() => setStep('summary')} onByHand={() => onByHand(created)}
				onDone={() => { onWritten(created); setStep('summary') }} />
		)
	}
	const option = (key: Start, icon: React.ReactNode, title: string, text: string, disabled = false) => (
		<button type="button" aria-label={title} aria-pressed={start === key} className={start === key ? 'lw-active' : ''} disabled={disabled} onClick={() => { setStart(key); setError(undefined) }}>
			{icon}<span><strong>{title}</strong><span className="lw-type">{text}</span></span>
		</button>
	)
	const status = schemas.find(s => s.path === created)?.status
	const missing = made?.variables.filter(v => !v.defined && !v.given) ?? []
	return (
		<div className={`lw-source-wizard lw-workbench lw-${theme}`}>
			<h3>{a.newSchema}{path && <> <code>/{created ?? path}</code></>}</h3>
			<div className="lw-wizard-head">
				<Steps steps={steps.map(id => ({ id, label: labels[id], fixed: created !== undefined }))} current={step} open={!start} disabled={busy} onBack={id => { setError(undefined); setStep(id as Step) }} />
				<div className="lw-form-actions">
					{step !== 'summary' && <button type="button" onClick={onClose}>{m.cancel}</button>}
					{step !== 'summary' && <button type="button" disabled={busy || step === 'schema'} onClick={() => { setError(undefined); setStep('schema') }}>{m.back}</button>}
					{step === 'schema' && <button type="button" className="lw-primary" disabled={path === '' || taken || rootTaken} onClick={() => setStep('start')}>{m.next}</button>}
					{step === 'start' && <button type="button" className="lw-primary" disabled={busy || !start || (start === 'copy' && !schemas.length)} onClick={() => { void create() }}>{w.createAndGo}</button>}
					{step === 'summary' && created !== undefined && <button type="button" className="lw-primary" onClick={() => onOpen(created)}>{w.openSchema}</button>}
				</div>
			</div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-source-wizard-body">
				{step === 'schema' && (
					<form className="lw-form lw-schema-form" onSubmit={e => { e.preventDefault(); if (path && !taken && !rootTaken) setStep('start') }}>
						{rootTaken && <div className="lw-notice" role="alert">{a.rootTaken}</div>}
						<label>{a.route}<input aria-label="route" value={route} placeholder="sales/v1" autoFocus onChange={e => { setRoute(e.target.value); setError(undefined) }} maxLength={200} spellCheck={false} /></label>
						<small className="lw-type">{a.routeHint}</small>
						{taken && <div className="lw-notice" role="alert">{w.routeTaken}</div>}
						<label>{a.schemaName}<input aria-label={a.schemaName} value={name} onChange={e => setName(e.target.value)} maxLength={200} /></label>
						<label>{a.schemaDescription}<textarea aria-label={a.schemaDescription} rows={3} value={description} onChange={e => setDescription(e.target.value)} /></label>
						<button type="submit" hidden />
					</form>
				)}
				{step === 'start' && (
					<>
						<div className="lw-origins" role="group" aria-label={w.stepStart}>
							{canSource && option('source', <Icons.sources size={20} />, w.fromSource, w.fromSourceText)}
							{option('copy', <Icons.schemaPlus size={20} />, w.fromCopy, w.fromCopyText, !schemas.length)}
							{option('empty', <Icons.plus size={20} />, w.fromEmpty, w.fromEmptyText)}
						</div>
						{start === 'copy' && (
							<label className="lw-form-field"><span>{w.copied}</span>
								<select aria-label="start from" value={copyOf} onChange={e => setCopyOf(e.target.value)}>{schemas.map(s => <option key={s.path} value={s.path}>{s.path || '/'}</option>)}</select>
							</label>
						)}
						<p className="lw-hint">{w.createdNow}</p>
					</>
				)}
				{step === 'summary' && made && (
					<>
						<table className="lw-table lw-wizard-made" aria-label={w.stepSummary}>
							<tbody>
								<tr><th scope="row">{a.route}</th><td><code>/{created}</code></td></tr>
								{name.trim() && <tr><th scope="row">{a.schemaName}</th><td>{name.trim()}</td></tr>}
								{description.trim() && <tr><th scope="row">{a.schemaDescription}</th><td>{description.trim()}</td></tr>}
								{status && <tr><th scope="row">{w.state}</th><td>{status}</td></tr>}
								<tr><th scope="row">{w.entities}</th><td>{made.entities}</td></tr>
								<tr><th scope="row">Sources</th><td>{made.sources.length ? made.sources.map(s => <div key={s.name}>{s.name} <span className="lw-type">{s.dialect}</span>{!s.connected && <> <Icons.disconnected size={13} /></>}</div>) : w.none}</td></tr>
								<tr><th scope="row">Stages</th><td>{made.stages.join(', ') || w.none}</td></tr>
								<tr><th scope="row">Views</th><td>{made.views.join(', ') || w.none}</td></tr>
								<tr><th scope="row">{w.variables}</th><td>{made.variables.map(v => v.name).join(', ') || w.none}</td></tr>
							</tbody>
						</table>
						{missing.length > 0 && <p className="lw-warning-text"><code>{missing.map(v => v.name).join(', ')}</code>: {w.notInEnv}</p>}
						{!made.sources.length && (
							<div className="lw-notice">{w.noSource}{canSource && <> <button type="button" onClick={() => { setMade(undefined); setStart('source'); setStep('source') }}>{w.addSource}</button></>}</div>
						)}
					</>
				)}
			</div>
		</div>
	)
}
