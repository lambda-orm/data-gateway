import React, { useEffect, useState } from 'react'
import { Locale } from '../domain/i18n'
import { performanceMessagesOf, PerformanceMessages } from '../domain/performanceI18n'
import { addStep, changeStep, duplicateStep, GROUP_MODES, kindOfStep, labelOfStep, LIMITS, moveStep, PerfProblem, PerfStep, PerfTarget, PerfTest, removeStep, StepKind, stepAt } from '../domain/performanceTest'
import { Icons } from './dialogs'
import { repeatText } from './PerformanceDiagram'

/** A field kept as it is written, and given when it is left (or with Enter): half written it is not a value yet */
const Field: React.FC<{ label: string, value: string, onChange: (value: string) => void, placeholder?: string, long?: boolean, invalid?: (value: string) => string | undefined }> = ({ label, value, onChange, placeholder, long, invalid }) => {
	const [text, setText] = useState(value)
	const [error, setError] = useState<string>()
	useEffect(() => { setText(value); setError(undefined) }, [value])
	const give = () => {
		const wrong = invalid?.(text)
		setError(wrong)
		if (wrong === undefined && text !== value) onChange(text)
	}
	return (
		<label>{label}
			{long
				? <textarea aria-label={label} rows={6} spellCheck={false} value={text} placeholder={placeholder} onChange={e => setText(e.target.value)} onBlur={give} />
				: <input aria-label={label} spellCheck={false} value={text} placeholder={placeholder} onChange={e => setText(e.target.value)} onBlur={give} onKeyDown={e => { if (e.key === 'Enter') give() }} />}
			{error && <span className="lw-error-text" role="alert">{error}</span>}
		</label>
	)
}

/** 10; 1, 10, 50; something else stays as it is, and it is said among the problems */
const concurrencyOf = (text: string): number | number[] | undefined => {
	const list = text.split(',').map(t => t.trim()).filter(Boolean).map(t => /^\d+$/.test(t) ? Number(t) : t as unknown as number)
	return !list.length ? undefined : list.length === 1 ? list[0] : list
}
const numberOf = (text: string) => text.trim() === '' ? undefined : /^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : text as unknown as number

/** The steps as a tree, and the form of the chosen one (of the test, at the top) */
export const PerformanceTree: React.FC<{
	test: PerfTest
	onChange: (test: PerfTest) => void
	selected?: string
	onSelect: (id: string | undefined) => void
	targets: PerfTarget[]
	problems: PerfProblem[]
	stages: string[]
	views: string[]
	locale?: Locale
}> = ({ test, onChange, selected, onSelect, targets, problems, stages, views, locale }) => {
	const m = performanceMessagesOf(locale)
	const step = selected === undefined ? undefined : stepAt(test.steps, selected)
	const id = step ? selected : undefined
	const put = (next: { steps: PerfStep[], id: string } | undefined) => { if (next) { onChange({ ...test, steps: next.steps }); onSelect(next.id) } }
	const patch = (change: Partial<PerfStep>) => { if (id !== undefined) onChange({ ...test, steps: changeStep(test.steps, id, change) }) }
	const icons: Record<StepKind, React.ReactNode> = { call: <Icons.query />, sleep: <Icons.sleep />, group: <Icons.steps /> }
	const row = (s: PerfStep, at: string, level: number): React.ReactNode => {
		const kind = kindOfStep(s)
		const wrong = problems.filter(p => p.step === at)
		const target = kind === 'call' ? targets.find(t => t.ref === (s.run ? 'run' : 'saved') && t.name === (s.run ?? s.saved)) : undefined
		return (
			<React.Fragment key={at}>
				<button type="button" role="treeitem" aria-level={level} aria-selected={at === id} className={`lw-perf-row${at === id ? ' lw-active' : ''}${wrong.length ? ' lw-invalid' : ''}`}
					style={{ paddingLeft: 8 + (level - 1) * 18 }} title={wrong.map(p => p.message).join('\n') || undefined} onClick={() => onSelect(at)}>
					{target?.kind === 'script' ? <Icons.terminal /> : icons[kind]} <span>{labelOfStep(s)}</span>
					{kind === 'group' && s.name && <span className="lw-type">{s.mode ?? 'sequence'}</span>}
					<span className="lw-type">{repeatText(s)}</span>
					{wrong.length > 0 && <Icons.warning />}
				</button>
				{(s.steps ?? []).map((child, i) => row(child, `${at}.${i}`, level + 1))}
			</React.Fragment>
		)
	}
	const add = (label: string, icon: React.ReactNode, made: PerfStep) => <button type="button" onClick={() => put(addStep(test.steps, made, id))}>{icon} {label}</button>
	return (
		<div className="lw-perf-tree">
			<div className="lw-perf-steps">
				<div className="lw-toolbar" role="toolbar" aria-label={m.steps}>
					{add(m.call, <Icons.plus />, targets[0] ? { [targets[0].ref]: targets[0].name } : { run: '' })}
					{add(m.sleep, <Icons.plus />, { sleep: '1s' })}
					{add(m.group, <Icons.plus />, { name: m.group, mode: 'sequence', steps: [] })}
					<span className="lw-spacer" />
					<button type="button" className="lw-icon-button" aria-label={m.up} title={m.up} disabled={id === undefined || !moveStep(test.steps, id, -1)} onClick={() => put(moveStep(test.steps, id!, -1))}>↑</button>
					<button type="button" className="lw-icon-button" aria-label={m.down} title={m.down} disabled={id === undefined || !moveStep(test.steps, id, 1)} onClick={() => put(moveStep(test.steps, id!, 1))}>↓</button>
					<button type="button" className="lw-icon-button" aria-label={m.duplicate} title={m.duplicate} disabled={id === undefined} onClick={() => put(duplicateStep(test.steps, id!))}>⧉</button>
					<button type="button" className="lw-icon-button" aria-label={m.remove} title={m.remove} disabled={id === undefined} onClick={() => { onChange({ ...test, steps: removeStep(test.steps, id!) }); onSelect(undefined) }}><Icons.trash /></button>
				</div>
				<div role="tree" aria-label={m.steps}>
					<button type="button" role="treeitem" aria-level={1} aria-selected={id === undefined} className={`lw-perf-row${id === undefined ? ' lw-active' : ''}`} onClick={() => onSelect(undefined)}><Icons.performance /> <strong>{m.theTest}</strong></button>
					{test.steps.map((s, i) => row(s, String(i), 2))}
				</div>
				{!test.steps.length && <p className="lw-muted">{m.noSteps}</p>}
			</div>
			<div className="lw-form lw-perf-form" key={id ?? 'test'}>
				{!step && <TestForm {...{ m, test, onChange, stages, views }} />}
				{step && <StepForm {...{ m, step, patch, targets }} />}
				{problems.filter(p => p.step === id).map((p, i) => <div key={i} className="lw-error-text" role="alert">{p.message}</div>)}
			</div>
		</div>
	)
}

const TestForm: React.FC<{ m: PerformanceMessages, test: PerfTest, onChange: (test: PerfTest) => void, stages: string[], views: string[] }> = ({ m, test, onChange, stages, views }) => {
	const choice = (label: string, key: 'stage' | 'view', names: string[]) => (
		<label>{label}
			<select aria-label={label} value={test[key] ?? ''} onChange={e => onChange({ ...test, [key]: e.target.value || undefined })}>
				<option value="">{m.byDefault}</option>
				{[...new Set([...names, ...(test[key] ? [test[key]!] : [])])].map(name => <option key={name} value={name}>{name}</option>)}
			</select>
		</label>
	)
	const units = { p50: 'p50 (100ms)', p95: 'p95 (200ms)', p99: 'p99 (500ms)', errors: `${m.errors} (1%)`, perSecond: m.perSecond }
	return (
		<>
			{choice(m.stage, 'stage', stages)}
			{choice('View', 'view', views)}
			<Field label={m.timeout} value={String(test.timeout ?? '')} placeholder="30s" onChange={v => onChange({ ...test, timeout: v.trim() || undefined })} />
			<fieldset><legend>{m.limits}</legend>
				{LIMITS.map(name => <Field key={name} label={units[name]} value={String(test.limits?.[name] ?? '')} onChange={v => onChange({ ...test, limits: { ...test.limits, [name]: name === 'perSecond' ? numberOf(v) : v.trim() || undefined } })} />)}
			</fieldset>
		</>
	)
}

const StepForm: React.FC<{ m: PerformanceMessages, step: PerfStep, patch: (change: Partial<PerfStep>) => void, targets: PerfTarget[] }> = ({ m, step, patch, targets }) => {
	const kind = kindOfStep(step)
	const chosen = step.run !== undefined ? `run:${step.run}` : `saved:${step.saved ?? ''}`
	const known = targets.some(t => `${t.ref}:${t.name}` === chosen)
	const target = targets.find(t => `${t.ref}:${t.name}` === chosen)
	const options = (ref: 'run' | 'saved') => targets.filter(t => t.ref === ref).map(t => <option key={t.name} value={`${ref}:${t.name}`}>{t.name}{t.kind === 'script' ? ' (script)' : ''}</option>)
	const json = (text: string) => { try { if (text.trim()) JSON.parse(text); return undefined } catch (e: any) { return e?.message ?? String(e) } }
	return (
		<>
			<Field label={m.name} value={step.name ?? ''} onChange={v => patch({ name: v.trim() || undefined })} />
			{kind === 'sleep' && <Field label={m.sleepFor} value={String(step.sleep ?? '')} onChange={v => patch({ sleep: v.trim() })} />}
			{kind === 'call' && (
				<>
					<label>{m.what}
						<select aria-label={m.what} value={chosen} onChange={e => {
							const at = e.target.value.indexOf(':')
							const name = e.target.value.slice(at + 1)
							patch(e.target.value.startsWith('run') ? { run: name, saved: undefined } : { saved: name, run: undefined })
						}}>
							{!known && <option value={chosen}>{step.run || step.saved || '—'}</option>}
							<optgroup label={m.ofProjects}>{options('run')}</optgroup>
							<optgroup label={m.ofWorkbench}>{options('saved')}</optgroup>
						</select>
					</label>
					<Field label={m.data} long invalid={json} value={step.data === undefined ? '' : JSON.stringify(step.data, null, 2)} onChange={v => patch({ data: v.trim() ? JSON.parse(v) : undefined })}
						placeholder={target?.item?.data ?? `{ ${(target?.params ?? []).map(p => `"${p}": …`).join(', ')} }`} />
				</>
			)}
			{kind === 'group' && (
				<label>{m.mode}
					<select aria-label={m.mode} value={step.mode ?? 'sequence'} onChange={e => patch({ mode: e.target.value as PerfStep['mode'] })}>
						{GROUP_MODES.map(mode => <option key={mode} value={mode}>{mode} — {m[mode]}</option>)}
					</select>
				</label>
			)}
			{kind !== 'sleep' && (
				<>
					<Field label={m.concurrency} value={[step.concurrency ?? []].flat().join(', ')} onChange={v => patch({ concurrency: concurrencyOf(v) })} />
					<Field label={m.times} value={String(step.times ?? '')} onChange={v => patch({ times: numberOf(v) })} />
					<Field label={m.duration} value={String(step.duration ?? '')} onChange={v => patch({ duration: v.trim() || undefined })} />
					<label className="lw-inline"><input type="checkbox" checked={!!step.warmup} onChange={e => patch({ warmup: e.target.checked || undefined })} /> {m.warmup}</label>
				</>
			)}
		</>
	)
}
