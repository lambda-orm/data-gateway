import { performanceMessagesOf } from '../domain/performanceI18n'
import { eachStep, peakOf, readTest } from '../domain/performanceTest'
import React, { useState } from 'react'
import { useTabActions } from './TabActionsContext'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { informationMessagesOf } from '../domain/informationI18n'
import { SavedItem } from '../domain/savedItems'
import { Fact, Information, namesFact } from './Information'

export interface SavedInformationProps {
	item: SavedItem
	/** the folders it is in, from the top */
	folder?: string
	/** it is the tab shown: Edit, Save and Cancel of the bar are its own */
	shown: boolean
	/** keeps its name and its description; why it couldn't, if so */
	onSave: (values: { name: string, description: string }) => Promise<string | undefined>
	locale?: string
	culture?: string
}

/** its stage, what it runs, the calls there may be at once and its limits */
const performanceFacts = (definition: string, locale?: string): Fact[] => {
	const m = performanceMessagesOf(locale)
	const { test } = readTest(definition)
	if (!test) return []
	const runs = new Set<string>()
	eachStep(test.steps, step => { const name = step.run ?? step.saved; if (name) runs.add(name) })
	return [
		[m.stage, test.stage ?? m.byDefault],
		[m.what, namesFact([...runs]) ?? 0],
		[m.level, peakOf(test.steps)],
		[m.limits, Object.entries(test.limits ?? {}).map(([name, value]) => `${name} ${value}`).join(', ') || undefined]
	]
}

/** What an item of the workbench is: a query, a script, a diagram or a panel; its name and its description are edited here */
export const SavedInformation: React.FC<SavedInformationProps> = ({ item, folder, shown, onSave, locale, culture }) => {
	const t = informationMessagesOf(locale)
	const x = explorerMessagesOf(locale)
	const [draft, setDraft] = useState<{ name: string, description: string }>()
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()
	const changed = !!draft && (draft.name.trim() !== item.name || draft.description.trim() !== (item.description ?? ''))
	const save = async (): Promise<boolean> => {
		if (!draft) return true
		if (!draft.name.trim()) { setError(x.nameRequired); return false }
		setBusy(true)
		const problem = await onSave({ name: draft.name.trim(), description: draft.description.trim() }).catch(e => String(e?.message ?? e))
		setBusy(false)
		setError(problem)
		if (problem !== undefined) return false
		setDraft(undefined)
		return true
	}
	useTabActions({
		...(shown && !draft ? { edit: { run: () => setDraft({ name: item.name, description: item.description ?? '' }) } } : {}),
		...(shown && draft ? { save: { run: () => { save() }, disabled: busy || !changed || !draft.name.trim() }, cancel: { run: () => { setDraft(undefined); setError(undefined) }, disabled: busy } } : {}),
		...(changed ? { pending: save } : {})
	})
	const date = (text: string) => {
		const at = new Date(text)
		return Number.isNaN(at.getTime()) ? undefined : at.toLocaleString(culture ?? locale)
	}
	const facts: Fact[] = [
		[t.kind, item.kind === 'query' ? (item.mode === 'script' ? t.script : t.query) : item.kind === 'diagram' ? (item.stage ? t.stageDiagram : t.diagram) : item.kind === 'panel' ? t.panel : item.kind === 'performanceTest' ? performanceMessagesOf(locale).test : t.folder],
		[t.schema, `/${item.schema}`],
		[t.folder, folder],
		...(item.kind === 'diagram' ? [item.stage ? ['stage', item.stage] : [t.entities, namesFact(item.entities)]] as Fact[] : []),
		...(item.kind === 'panel' ? [[t.cards, namesFact(item.cards.map(c => c.title || c.id)) ?? 0], [t.refresh, item.refresh ? `${item.refresh} s` : t.byHand]] as Fact[] : []),
		...(item.kind === 'performanceTest' ? performanceFacts(item.definition, locale) : []),
		[t.created, date(item.createdAt)],
		[t.updated, date(item.updatedAt)]
	]
	return (
		<div className="lw-view lw-item-information" hidden={!shown}>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<Information name={draft?.name ?? item.name} description={draft?.description ?? item.description} locale={locale} facts={facts}
				onName={draft && (name => setDraft({ ...draft, name }))} onDescription={draft && (description => setDraft({ ...draft, description }))} />
		</div>
	)
}
