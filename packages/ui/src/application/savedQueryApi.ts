import { Options, QueryApiPort } from './ports'

/**
 * The API of a gateway for a query of a project: its text runs by the name its signature says (POST
 * /{schema}/queries/{name}, as its clients call it) while nameOf gives one, whole; else as any query. The rest (its
 * plan, its parameters, the read to a file) is that of its text.
 */
export const savedQueryApi = (api: QueryApiPort, nameOf: (query: string) => string | undefined): QueryApiPort => {
	const named = (query: string) => api.query ? nameOf(query) : undefined
	return Object.assign(Object.create(api) as QueryApiPort, {
		execute: (schema: string, query: string, data?: unknown, options?: Options) => {
			const name = named(query)
			return name === undefined ? api.execute(schema, query, data, options) : api.query!(schema, name, data, options)
		}
	}, api.stream
		? {
			// a query by its name has no streaming: the workbench runs it whole (execute); its rows to a file, by its text
			stream: ((schema, query, data, options, onRows, signal, lines, onTrace) => !lines && named(query) !== undefined
				? Promise.reject(Object.assign(new Error('a query by its name is not read in streaming'), { name: 'StreamNotSupportedError' }))
				: api.stream!(schema, query, data, options, onRows, signal, lines, onTrace)) as NonNullable<QueryApiPort['stream']>
		}
		: {})
}
