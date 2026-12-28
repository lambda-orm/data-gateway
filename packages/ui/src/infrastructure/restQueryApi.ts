import { WhoAmI } from '../domain/operations'
import { DomainInfo } from '../domain/diagram'
import { QueryParameter } from '../domain/workspace'

/** names from a list of names or of objects with a name (the stages come as objects, the views as names) */
const namesOf = (list: unknown): string[] => Array.isArray(list)
	? list.map(item => typeof item === 'string' ? item : (item as { name?: unknown })?.name).filter((name): name is string => typeof name === 'string')
	: []
import type { TraceEvent } from '../domain/trace'
import type { StorageChoice } from '../domain/backups'
import { BackupsApiPort, ExportDone, ExportRequest, ExportsApiPort, StageBackupsApiPort, Options, QueryApiPort, SchemaInfo, FileProperty, SignedUpload, MappingInfo, StreamOutcome } from '../application/ports'

export type HeadersProvider = () => Record<string, string> | Promise<Record<string, string>>

/** An answer of the gateway that is not 2xx, with its JSON error ({ error, message, code }) */
export class GatewayRequestError extends Error {
	constructor (public readonly status: number, name: string, message: string, public readonly code?: string,
		/** names of the query that don't exist, with the closest ones */
		public readonly suggestions?: { name: string, didYouMean: string[] }[],
		/** what the caller needs to go on: the issues of an invalid schema, what there is now after a conflict */
		public readonly details?: any) {
		super(message)
		this.name = name
	}
}

/** The REST API of a data-gateway with fetch. The library keeps no credential: headers() gives it on every request. */
export class RestQueryApi implements QueryApiPort {
	private readonly baseUrl: string

	constructor (baseUrl: string, private readonly headers: HeadersProvider = () => ({}), private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {
		this.baseUrl = baseUrl.replace(/\/+$/, '')
	}

	private url (schema: string, path: string): string {
		return `${this.baseUrl}${schema ? `/${schema}` : ''}${path}`
	}

	public readonly backups: BackupsApiPort = {
		list: (schema, source) => this.request(this.elementUrl(schema, 'sources', source, 'backups')),
		status: (schema, source, kind, id) => this.request(this.elementUrl(schema, 'sources', source, `${kind}s`, id)),
		start: (schema, source, request = {}) => this.request(this.elementUrl(schema, 'sources', source, 'backups'), request),
		stop: (schema, source, id) => this.request(this.elementUrl(schema, 'sources', source, 'backups', id, 'stop'), {}),
		resume: (schema, source, id, request = {}) => this.request(this.elementUrl(schema, 'sources', source, 'backups', id, 'resume'), request),
		cancel: (schema, source, kind, id) => this.request(this.elementUrl(schema, 'sources', source, `${kind}s`, id, 'cancel'), {}),
		restore: (schema, source, id, request = {}) => this.request(this.elementUrl(schema, 'sources', source, 'backups', id, 'restore'), request),
		delete: (schema, source, id) => this.request(this.elementUrl(schema, 'sources', source, 'backups', id), undefined, 'json', 'DELETE')
	}

	public readonly stageBackups: StageBackupsApiPort = {
		list: (schema, stage) => this.request(this.elementUrl(schema, 'stages', stage, 'backups')),
		status: (schema, stage, id) => this.request(this.elementUrl(schema, 'stages', stage, 'backups', id)),
		start: (schema, stage, request = {}) => this.request(this.elementUrl(schema, 'stages', stage, 'backups'), request),
		stop: (schema, stage, id) => this.request(this.elementUrl(schema, 'stages', stage, 'backups', id, 'stop'), {}),
		resume: (schema, stage, id, request = {}) => this.request(this.elementUrl(schema, 'stages', stage, 'backups', id, 'resume'), request),
		cancel: (schema, stage, id) => this.request(this.elementUrl(schema, 'stages', stage, 'backups', id, 'cancel'), {}),
		delete: (schema, stage, id) => this.request(this.elementUrl(schema, 'stages', stage, 'backups', id), undefined, 'json', 'DELETE')
	}

	public readonly exports: ExportsApiPort = {
		storages: async schema => ((await this.request(this.url(schema, '/exports'))).storages as (Omit<StorageChoice, 'description'> & { description?: string | null })[])
			.map(({ description, ...of }) => ({ ...of, ...(description ? { description } : {}) })),
		run: (schema, request, on, signal) => this.export(schema, request, on, signal),
		stop: (schema, id) => this.request(this.elementUrl(schema, 'exports', id, 'stop'), {})
	}

	/** POST /exports: an event a line, the last one {"@end":…} or {"@error":…} */
	private async export (schema: string, request: ExportRequest, on: Parameters<ExportsApiPort['run']>[2], signal?: AbortSignal): Promise<ExportDone> {
		const headers: Record<string, string> = { ...(await this.headers()), 'content-type': 'application/json', accept: 'application/x-ndjson' }
		const response = await this.fetcher(this.url(schema, '/exports'), { method: 'POST', headers, body: JSON.stringify(request), signal })
		if (!response.ok || !response.body) {
			const text = await response.text()
			let error: any = {}
			try { error = JSON.parse(text) } catch { /* not JSON */ }
			throw new GatewayRequestError(response.status, error.error ?? `HTTP ${response.status}`, error.message ?? (text || response.statusText), error.code, error.suggestions, error.details)
		}
		const reader = response.body.getReader()
		const decoder = new TextDecoder()
		let pending = ''
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
			pending = lines.pop() ?? ''
			for (const line of lines.filter(Boolean)) {
				const event = JSON.parse(line)
				if (event['@start']) on.start(event['@start'].id)
				if (event['@progress']) on.progress(event['@progress'].rows, event['@progress'].files)
				if (event['@end']) return event['@end']
				if (event['@error']) {
					const { status, error, message, code, suggestions, details, saved } = event['@error']
					throw Object.assign(new GatewayRequestError(status ?? 500, error ?? 'Error', message ?? '', code, suggestions, details), { saved })
				}
			}
		}
		throw new GatewayRequestError(502, 'StreamCutError', 'the answer was cut before its end')
	}

	private elementUrl (schema: string, ...path: string[]): string {
		return this.url(schema, ['', ...path].map(encodeURIComponent).join('/'))
	}

	private async request (url: string, body?: unknown, accept: 'json' | 'text' = 'json', method = body !== undefined ? 'POST' : 'GET'): Promise<any> {
		const headers: Record<string, string> = { ...(await this.headers()) }
		if (body !== undefined) headers['content-type'] = 'application/json'
		const response = await this.fetcher(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
		const text = await response.text()
		if (!response.ok) {
			let error: any = {}
			try { error = JSON.parse(text) } catch { /* not JSON */ }
			throw new GatewayRequestError(response.status, error.error ?? `HTTP ${response.status}`, error.message ?? (text || response.statusText), error.code, error.suggestions, error.details)
		}
		if (accept === 'text') return text
		return text ? JSON.parse(text) : undefined
	}

	public schemas (): Promise<SchemaInfo[]> { return this.request(`${this.baseUrl}/schemas`) }
	public whoami (schema: string): Promise<WhoAmI> { return this.request(this.url(schema, '/whoami')) }
	public typings (schema: string): Promise<string> { return this.request(this.url(schema, '/typings'), undefined, 'text') }
	public domain (schema: string): Promise<DomainInfo> { return this.request(this.url(schema, '/domain')) }
	public mapping (schema: string, name: string): Promise<MappingInfo> { return this.request(this.url(schema, `/mappings/${encodeURIComponent(name)}`)) }
	public async stages (schema: string): Promise<string[]> { return namesOf(await this.request(this.url(schema, '/stages'))) }
	public async views (schema: string): Promise<string[]> { return namesOf(await this.request(this.url(schema, '/views'))) }
	public plan (schema: string, query: string, options?: Options) { return this.request(this.url(schema, '/plan'), { query, options }) }
	public metadata (schema: string, query: string, options?: Options) { return this.request(this.url(schema, '/metadata'), options ? { query, options } : { query }) }
	public model (schema: string, query: string) { return this.request(this.url(schema, '/model'), { query }) }
	public parameters (schema: string, query: string): Promise<QueryParameter[]> { return this.request(this.url(schema, '/parameters'), { query }) }
	public constraints (schema: string, query: string) { return this.request(this.url(schema, '/constraints'), { query }) }
	public execute (schema: string, query: string, data?: unknown, options?: Options) { return this.request(this.url(schema, '/execute'), { query, data, options }) }
	/**
	 * POST /execute with Accept: application/x-ndjson (gateway ≥ 8.2): a row per line, the last one {"@end":…} or
	 * {"@error":…}; the batches go to onRows as they arrive (a whole number of lines each). An answer in JSON (an older
	 * gateway, or a result that isn't rows) comes whole in value. A stream that ends without its last line was cut. The
	 * next piece is read after onRows ends (its promise), so a slow writer holds the read, down to the gateway. lines:
	 * the rows as the text of their line, not parsed.
	 */
	public async stream (schema: string, query: string, data: unknown, options: Options | undefined, onRows: (rows: unknown[], bytes: number) => unknown, signal?: AbortSignal, lines = false, onTrace?: (event: TraceEvent) => void): Promise<StreamOutcome> {
		const headers: Record<string, string> = { ...(await this.headers()), 'content-type': 'application/json', accept: 'application/x-ndjson' }
		const response = await this.fetcher(this.url(schema, '/execute'), { method: 'POST', headers, body: JSON.stringify({ query, data, options }), signal })
		if (!response.ok) {
			const text = await response.text()
			let error: any = {}
			try { error = JSON.parse(text) } catch { /* not JSON */ }
			throw new GatewayRequestError(response.status, error.error ?? `HTTP ${response.status}`, error.message ?? (text || response.statusText), error.code, error.suggestions, error.details)
		}
		if (!(response.headers.get('content-type') ?? '').includes('ndjson') || !response.body) {
			const text = await response.text()
			const value = text ? JSON.parse(text) : undefined
			return { rows: Array.isArray(value) ? value.length : 0, bytes: new TextEncoder().encode(text).length, value }
		}
		const reader = response.body.getReader()
		const decoder = new TextDecoder()
		let pending = ''
		let rows = 0
		let bytes = 0
		let ended = false
		for (;;) {
			const { done, value } = await reader.read()
			if (done) break
			bytes += value.byteLength
			pending += decoder.decode(value, { stream: true })
			const cut = pending.lastIndexOf('\n')
			if (cut === -1) continue
			const batch: unknown[] = []
			for (const line of pending.slice(0, cut).split('\n')) {
				if (!line) continue
				if (line.startsWith('{"@end"')) { ended = true; continue }
				// an event of the trace (options.trace): never a row
				if (line.startsWith('{"@trace"')) { onTrace?.(JSON.parse(line)['@trace']); continue }
				if (line.startsWith('{"@error"')) {
					if (batch.length > 0) await onRows(batch, 0)
					const e = JSON.parse(line)['@error']
					throw new GatewayRequestError(e.status ?? 500, e.error ?? 'Error', e.message ?? '', e.code, e.suggestions, e.details)
				}
				batch.push(lines ? line : JSON.parse(line))
			}
			pending = pending.slice(cut + 1)
			rows += batch.length
			if (batch.length > 0) await onRows(batch, bytes)
		}
		if (!ended) throw new GatewayRequestError(502, 'StreamCutError', 'the answer was cut before its end')
		return { rows, bytes }
	}

	public executeQueued (schema: string, request: { topic: string, query: string, data?: unknown, chunk?: number, options?: Options }) {
		return this.request(this.url(schema, '/execute-queued'), request)
	}

	public executeScript (schema: string, script: string, data?: unknown, options?: Options) { return this.request(this.url(schema, '/script'), { script, data, options }) }
	public queries (schema: string): Promise<{ name: string, signature?: string, entity?: string, description?: string, writes?: boolean }[]> { return this.request(this.url(schema, '/queries')) }
	public query (schema: string, name: string, data?: unknown, options?: Options) { return this.request(this.url(schema, `/queries/${encodeURIComponent(name)}`), { data, options }) }

	// the files of some properties (docs/FILES_AND_PANELS.md): URLs signed for the storage, never the bytes
	public files (schema: string): Promise<FileProperty[]> { return this.request(this.url(schema, '/files')) }
	public fileUpload (schema: string, entity: string, property: string, file: { name: string, type: string, size: number }): Promise<SignedUpload> {
		return this.request(this.url(schema, `/files/${encodeURIComponent(entity)}/${encodeURIComponent(property)}/upload`), file)
	}

	public fileUrl (schema: string, entity: string, property: string, key: string): Promise<{ url: string, expiresAt: string }> {
		return this.request(this.url(schema, `/files/${encodeURIComponent(entity)}/${encodeURIComponent(property)}/url?key=${encodeURIComponent(key)}`))
	}
}
