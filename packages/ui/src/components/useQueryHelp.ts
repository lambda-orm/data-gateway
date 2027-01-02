import { useCallback, useEffect, useState } from 'react'
import type { QueryApiPort } from '../application/ports'
import type { DomainInfo } from '../domain/diagram'
import { functionsOf, lambdaCompletions, QueryCall } from '../domain/lambdaCompletion'
import { queryCallsFromList } from '../domain/queryCalls'
import { QUERYABLE_DECLARATIONS } from '../infrastructure/monaco/queryableDeclarations.generated'
import { setSchemaTypings } from '../infrastructure/monaco/monacoSetup'

const LAMBDA_FUNCTIONS = functionsOf(QUERYABLE_DECLARATIONS)

/**
 * The help of an editor of queries that is not the one of a query (a card of a dashboard): the domain of the schema, what
 * is suggested at a position, and the declarations of the model for its hovers and errors. `names`: the variables known.
 */
export const useQueryHelp = (api: QueryApiPort, schema: string, loadDomain?: () => Promise<DomainInfo>, names: string[] = [], revision?: string) => {
	const [domain, setDomain] = useState<DomainInfo>()
	const [calls, setCalls] = useState<QueryCall[]>([])
	useEffect(() => {
		let alive = true
		const read = loadDomain ?? (api.domain ? () => api.domain!(schema) : undefined)
		read?.().then(d => { if (alive) setDomain(d) }, () => undefined)
		api.queries?.(schema).then(list => { if (alive) setCalls(queryCallsFromList(list)) }, () => undefined)
		api.typings(schema).then(t => alive ? setSchemaTypings(t) : undefined).catch(() => undefined)
		return () => { alive = false }
	}, [api, schema, revision])
	const key = names.join(',')
	const suggest = useCallback((text: string, line: number, column: number) => {
		const lines = text.split('\n')
		const before = [...lines.slice(0, line - 1), (lines[line - 1] ?? '').slice(0, column - 1)].join('\n')
		const suggested = lambdaCompletions(before, domain, LAMBDA_FUNCTIONS, calls)
		if (!key || /\.\s*[\w$]*$/.test(before)) return suggested
		return [...key.split(',').map(name => ({ label: name, kind: 'parameter' as const, insertText: name, sortText: `0${name}` })), ...suggested]
	}, [domain, calls, key])
	return { domain, suggest }
}
