import React, { useEffect, useMemo, useRef } from 'react'
import { FileSinkPort, HistoryPort, QueryApiPort } from '../application/ports'
import { savedQueryApi } from '../application/savedQueryApi'
import { WorkbenchController } from '../application/workbench'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { parseSignature } from '../domain/functionSignature'
import { Locale } from '../domain/i18n'
import { Operation } from '../domain/operations'
import { LocalStorageHistory } from '../infrastructure/localStorageHistory'
import { QueryDock } from './QueryDock'
import { useFillHeight } from './useFillHeight'

const OPERATIONS: Operation[] = ['plan', 'execute', 'executeQueued']

export interface QueryElementTestProps {
	api: QueryApiPort
	schema: string
	/** the query in its application (its project, its folders, its name): its history is its own */
	path: string
	/** its text and its signature as they are now */
	query: string
	signature: string
	/** the name it is called by, when what is shown is what is saved: it runs by it; else, its text */
	savedName?: string
	hidden: boolean
	revision?: string
	theme?: 'light' | 'dark'
	locale?: string
	culture?: string
	maxViewRows?: number
	files?: FileSinkPort | false
	history?: HistoryPort | false
	/** while it is edited: the text of an execution of the history, or with a suggestion taken */
	onQueryChange?: (query: string) => void
}

/** the parameters of a signature, empty */
const emptyDataOf = (signature: string): string => {
	const params = parseSignature(signature)?.params ?? []
	return params.length ? JSON.stringify(Object.fromEntries(params.map(p => [p.name, null])), null, 2) : '{}'
}

/** The tab Test of a query of a project: what goes under a query of the workbench (QueryDock), in all its room */
export const QueryElementTest: React.FC<QueryElementTestProps> = ({ api, schema, path, query, signature, savedName, hidden, revision, theme, locale, culture, maxViewRows, files, history, onQueryChange }) => {
	const m = applicationMessagesOf(locale)
	const saved = useRef<{ query: string, name?: string }>({ query, name: savedName })
	saved.current = { query, name: savedName }
	const testApi = useMemo(() => savedQueryApi(api, text => text === saved.current.query ? saved.current.name : undefined), [api])
	const controller = useMemo(() => {
		const kept = history === false ? undefined : history ?? new LocalStorageHistory()
		const key = (of: string) => `${of}#${path}`
		return new WorkbenchController(testApi, kept && { load: of => kept.load(key(of)), save: (of, entries) => kept.save(key(of), entries), clear: of => kept.clear(key(of)) },
			{ query, data: emptyDataOf(signature) })
	}, [testApi, schema, path])
	useEffect(() => { controller.selectSchema(schema) }, [controller, schema])
	const seen = useRef(revision)
	useEffect(() => {
		if (seen.current === revision) return
		seen.current = revision
		controller.refreshSchema()
	}, [controller, revision])
	useEffect(() => { if (controller.getState().query !== query) controller.update({ query }) }, [controller, query])
	// its data starts with its parameters, and follows its signature until someone writes it
	const given = useRef(emptyDataOf(signature))
	useEffect(() => {
		const next = emptyDataOf(signature)
		if (controller.getState().data === given.current && next !== given.current) controller.update({ data: next })
		given.current = next
	}, [controller, signature])
	const box = useRef<HTMLDivElement>(null)
	const height = useFillHeight(box)
	return (
		<div ref={box} className="lw-query-test" hidden={hidden} style={{ height: height ?? '60vh' }}>
			<QueryDock fill hidden={hidden} controller={controller} api={testApi} operations={OPERATIONS} theme={theme} locale={locale as Locale | undefined} culture={culture} maxViewRows={maxViewRows}
				files={files} history={history !== false} onQueryChange={onQueryChange}
				note={savedName !== undefined ? <code title={m.runsSaved}>{savedName}</code> : <span className="lw-type">{m.runsDraft}</span>}
				onRestore={entry => {
					// only read: its data and its options, the query stays the one saved
					controller.update({ data: entry.data, options: entry.options })
					onQueryChange?.(entry.text)
				}} />
		</div>
	)
}
