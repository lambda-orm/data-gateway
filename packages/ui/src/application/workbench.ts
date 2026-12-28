import { availability, Operation, WhoAmI } from '../domain/operations'
import { failure, measure, outcomeOf, QueryResult, ResultError } from '../domain/results'
import { addToHistory, dataFromParameters, EditorMarker, HistoryEntry, markerFromError, parseObject, QueryParameter } from '../domain/workspace'
import { MetadataNode, PlanNode, QueryPlanValue } from '../domain/queryPlan'
import { FileSplit, PartFill, partFileName, partsFileName, saveBaseName, SaveOptions, namesAsOne, splitLines, storageOf, validSave } from '../domain/resultFiles'
import { compressionOf } from '../domain/backups'
import { ExportDone, FileFolder, FileSink, FileSinkPort, HistoryPort, Options, QueryApiPort, SchemaInfo } from './ports'
import { applyTraceEvent, TraceEvent, TraceSpan, traceOf } from '../domain/trace'
import { tracedIn, withTrace } from '../domain/queryOptions'

export type Mode = 'query' | 'script'

export interface WorkbenchState {
	schemas: SchemaInfo[]
	schema?: string
	whoami?: WhoAmI
	/** The domain of the schema as declarations, for the editor */
	typings?: string
	mode: Mode
	query: string
	script: string
	/** JSON text of the data and the options */
	data: string
	options: string
	topic: string
	chunk: string
	running?: Operation
	result?: QueryResult
	/** The last execution of each mode (execute, execute queued, execute script): its rows, apart from the other actions */
	executions: Partial<Record<Mode, QueryResult>>
	/** The last of the other actions (plan, metadata, model, parameters, constraints) */
	inspection?: QueryResult
	markers: EditorMarker[]
	history: HistoryEntry[]
	/** A problem loading the schema (credential, gateway down) */
	notice?: string
	/** a read in streaming is running: stop() ends it */
	streaming?: boolean
	/** run (execute of a query) asks for its trace too (docs/TRACE.md): the option trace of options, kept in step */
	trace?: boolean
	/** the trace of the last run with trace: its spans, live while it runs */
	traceSpans?: TraceSpan[]
	/** the last run asked for its trace and the gateway gave none (an older one) */
	traceMissing?: boolean
	/** when the last run with trace started (the clock of the controller, Date.now() by default) */
	traceStartedAt?: number
}

/** the most rows a read in streaming keeps in the browser: past them it stops and says so */
export const MAX_STREAM_ROWS = 100000
/** how often the rows of a read in streaming are shown while they come */
const STREAM_REFRESH_MS = 250

export const errorOf = (error: any): ResultError => ({
	name: error?.name ?? 'Error',
	message: error?.message ?? String(error),
	status: Number.isInteger(error?.status) ? error.status : undefined,
	code: error?.code,
	suggestions: Array.isArray(error?.suggestions) && error.suggestions.length > 0 ? error.suggestions : undefined,
	...(error?.details && typeof error.details === 'object' ? { details: error.details } : {})
})

/**
 * The state and actions of the workbench, without React (the components subscribe to it). Runs every action against
 * the QueryApiPort, keeps the last result, the λORM errors of the text as markers and the history per schema.
 */
export class WorkbenchController {
	private state: WorkbenchState
	private readonly listeners = new Set<() => void>()
	private validation: ReturnType<typeof setTimeout> | undefined
	private streamStop: ((why: 'stopped' | 'cut') => void) | undefined
	/** the most rows a read in streaming keeps (MAX_STREAM_ROWS) */
	public maxStreamRows = MAX_STREAM_ROWS
	private validationRun = 0

	constructor (
		private readonly api: QueryApiPort,
		private readonly history: HistoryPort | undefined,
		initial: Partial<WorkbenchState> = {},
		private readonly onResult?: (result: QueryResult) => void,
		private readonly clock: () => number = () => Date.now()
	) {
		this.state = { schemas: [], mode: 'query', query: '', script: '', data: '{}', options: '{}', topic: '', chunk: '', executions: {}, markers: [], history: [], ...initial }
		// the check of the trace is the option trace: one says what the other does
		if (initial.trace === true) this.state.options = withTrace(this.state.options, true)
		this.state.trace = tracedIn(this.state.options)
	}

	public getState = (): WorkbenchState => this.state

	public subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener)
		return () => { this.listeners.delete(listener) }
	}

	private set (patch: Partial<WorkbenchState>): void {
		this.state = { ...this.state, ...patch }
		for (const listener of this.listeners) listener()
	}

	public update (patch: Partial<Pick<WorkbenchState, 'query' | 'script' | 'data' | 'options' | 'topic' | 'chunk' | 'mode'>>): void {
		// options with trace check it, without it uncheck it
		this.set(patch.options === undefined ? patch : { ...patch, trace: tracedIn(patch.options) })
	}

	/** run asks for the trace of the query too, or no longer: the option trace of its options */
	public setTrace (trace: boolean): void {
		this.set({ trace, options: withTrace(this.state.options, trace) })
	}

	/** whether this run of the query asks for its trace */
	private tracing (): boolean {
		return this.state.trace === true && this.state.mode === 'query'
	}

	/** The schemas that can be chosen (ready ones) */
	public async loadSchemas (): Promise<void> {
		try {
			const schemas = (await this.api.schemas()).filter(s => s.status === 'ready')
			this.set({ schemas, notice: schemas.length ? undefined : 'no schema is ready' })
		} catch (error) {
			this.set({ notice: `schemas: ${errorOf(error).message}` })
		}
	}

	/** Who the credential is on the schema, its typings and its history */
	public async selectSchema (schema: string): Promise<void> {
		this.set({ schema, whoami: undefined, typings: undefined, result: undefined, executions: {}, inspection: undefined, traceSpans: undefined, traceMissing: undefined, markers: [], history: this.history?.load(schema) ?? [], notice: undefined })
		try {
			const [whoami, typings] = await Promise.all([this.api.whoami(schema), this.api.typings(schema).catch(() => undefined)])
			if (this.state.schema === schema) this.set({ whoami, typings })
		} catch (error) {
			const e = errorOf(error)
			if (this.state.schema === schema) this.set({ notice: e.status === 401 ? 'the credential is not valid for this schema' : `${e.name}: ${e.message}` })
		}
	}

	/** The schema was reloaded: its typings and the credential's permissions again, keeping the text and the result */
	public async refreshSchema (): Promise<void> {
		const schema = this.state.schema
		if (schema === undefined) return
		try {
			const [whoami, typings] = await Promise.all([this.api.whoami(schema), this.api.typings(schema).catch(() => undefined)])
			if (this.state.schema === schema) this.set({ whoami, typings })
		} catch { /* the next refresh */ }
	}

	public available (operation: Operation) {
		return availability(operation, this.state.whoami)
	}

	/** Runs an action on the text of the current mode; the result (or the error) replaces the previous one */
	public async run (operation: Operation): Promise<QueryResult | undefined> {
		const s = this.state
		if (s.schema === undefined || s.running) return undefined
		const started = this.clock()
		const executed = operation === 'execute' || operation === 'executeScript' || operation === 'executeQueued'
		// the previous result of the mode goes before the new one comes: never two large results in memory at once
		const traced = operation === 'execute' && this.tracing()
		this.set(executed
			? { running: operation, result: undefined, executions: { ...this.state.executions, [s.mode]: undefined }, ...(traced ? { traceSpans: [], traceMissing: undefined, traceStartedAt: started } : {}) }
			: { running: operation })
		let result: QueryResult
		// a query read in streaming (gateway ≥ 8.2): its rows shown as they come, never the whole JSON at once
		if (operation === 'execute' && s.mode === 'query' && this.api.stream) {
			try {
				result = await this.stream(started)
			} catch (error) {
				result = failure(operation, errorOf(error), this.clock() - started)
			}
			this.set({ running: undefined, streaming: undefined, result, executions: { ...this.state.executions, [s.mode]: result }, ...this.traceEnd(traced) })
			this.remember(s, result)
			this.onResult?.(result)
			return result
		}
		try {
			const value = await this.call(operation)
			result = measure(operation, value, this.clock() - started)
		} catch (error) {
			result = failure(operation, errorOf(error), this.clock() - started)
		}
		this.set(executed ? { running: undefined, result, executions: { ...this.state.executions, [s.mode]: result }, ...this.traceEnd(traced) } : { running: undefined, result, inspection: result })
		if (executed) this.remember(s, result)
		this.onResult?.(result)
		return result
	}

	/**
	 * Runs the query reading it in streaming into a file the user chooses (JSON Lines: a row per line, as the gateway
	 * sends them, never kept here), or into several (save.split: a new one every so many rows or bytes, in a folder the
	 * user chooses once where the port has folders). The files are named after the entity the query starts from and the
	 * date: Orders_20261213-093005.jsonl, or Orders_20261213-093005_1.jsonl, _2… With files written as they come
	 * (files.direct) it has no limit; else each file is in memory until its end: one file stops at maxStreamRows, several
	 * have no limit but each holds maxStreamRows at most. stop() ends it keeping the rows written. A file that failed
	 * halfway is kept with its rows (the result says it is incomplete); a first one with no row is discarded. undefined:
	 * the user cancelled the dialog, or it can't (no schema, running, a script, a gateway without streaming).
	 */
	public async saveToFile (files: FileSinkPort, save: boolean | Partial<SaveOptions> = false): Promise<QueryResult | undefined> {
		const s = this.state
		if (s.schema === undefined || s.running || s.mode !== 'query' || !this.api.stream || !this.available('execute').enabled) return undefined
		const gzip = typeof save === 'boolean' ? save : save.gzip ?? false
		const split: FileSplit = typeof save === 'boolean' ? { by: 'none' } : save.split ?? { by: 'none' }
		const several = split.by !== 'none'
		// the entity of the query and the local time of who saves it: Orders_20261207-003801
		const base = saveBaseName(s.query, new Date(this.clock()), s.schema)
		let folder: FileFolder | undefined
		/** a part of a save in several files: in the folder chosen, else a dialog of its own */
		const openPart = (part: number): Promise<FileSink | undefined> => {
			const name = partFileName(base, gzip, part)
			return folder ? folder.create(name, gzip) : files.open(name, gzip)
		}
		let first: FileSink | undefined
		let options: Record<string, any>
		let data: Record<string, any>
		try {
			// what is wrong in them is said before a file is asked for
			options = parseObject(s.options, 'options')
			data = parseObject(s.data, 'data')
			if (several && files.openFolder) {
				folder = await files.openFolder(gzip)
				if (!folder) return undefined
			}
			first = await (several ? openPart(1) : files.open(partFileName(base, gzip), gzip))
		} catch (error) {
			const result = failure('execute', errorOf(error), 0)
			this.set({ result, executions: { ...this.state.executions, query: result } })
			return result
		}
		if (!first) return undefined
		/** the file open (undefined once the last one is closed) and how many there are */
		let file: FileSink | undefined = first
		let parts = 1
		let fill: PartFill = { rows: 0, bytes: 0 }
		const started = this.clock()
		const direct = files.direct && !first.inMemory
		const limit = direct || several ? Number.POSITIVE_INFINITY : this.maxStreamRows
		// a file kept in memory until its end holds maxStreamRows at most
		const maxPartRows = direct ? Number.POSITIVE_INFINITY : this.maxStreamRows
		const hasOptions = Object.keys(options).length > 0
		let rows = 0
		let bytes = 0
		let firstRowsMs: number | undefined
		let stopped: 'stopped' | 'cut' | undefined
		let shown = 0
		const controller = new AbortController()
		this.streamStop = why => {
			if (stopped) return
			stopped = why
			controller.abort()
		}
		/** where they went: the file, or the files of a save in several (Orders_…_[1-3].jsonl, in its folder) */
		const savedOf = (complete: boolean): NonNullable<QueryResult['saved']> => {
			if (!several) return { file: first!.name, ...(first!.path ? { path: first!.path } : {}), gzip, complete }
			const name = parts > 1 || folder ? partsFileName(base, gzip, parts) : first!.name
			const path = folder?.path ? `${folder.path}${folder.path.includes('\\') ? '\\' : '/'}${name}` : parts === 1 ? first!.path : undefined
			return { file: folder?.name ? `${folder.name}/${name}` : name, ...(path ? { path } : {}), gzip, complete, parts }
		}
		const progress = (streaming: boolean, complete = false): QueryResult => ({
			operation: 'execute', ok: true, status: 200, durationMs: this.clock() - started, bytes, rows,
			...(firstRowsMs !== undefined ? { firstRowsMs } : {}),
			saved: savedOf(complete && !stopped),
			...(streaming ? { streaming } : {}), ...(stopped ? { stopped } : {})
		})
		const write = async (lines: string[]): Promise<void> => {
			const taken = lines.length > limit - rows ? lines.slice(0, limit - rows) : lines
			if (taken.length === 0 || !file) return
			if (firstRowsMs === undefined) firstRowsMs = this.clock() - started
			if (!several) {
				await file.write(taken.join('\n') + '\n')
				rows += taken.length
			} else {
				const { groups, fill: after } = splitLines(taken, split, fill, maxPartRows)
				for (const group of groups) {
					if (group.newPart) {
						const done: FileSink = file
						file = undefined
						await done.close()
						const next = await openPart(parts + 1)
						// the dialog of the next file cancelled: the files so far stay
						if (!next) { this.streamStop?.('stopped'); return }
						file = next
						parts++
					}
					await file!.write(group.lines.join('\n') + '\n')
					rows += group.lines.length
				}
				fill = after
			}
			if (rows >= limit) this.streamStop?.('cut')
		}
		/** closes the file open, if there is one */
		const close = async (): Promise<void> => {
			const open = file
			file = undefined
			await open?.close()
		}
		/** a result the gateway gave whole (an older gateway, or one that can't be streamed): its rows as lines */
		const writeValue = (value: unknown): Promise<void> => write(Array.isArray(value) ? value.map(row => JSON.stringify(row)) : [JSON.stringify(value ?? null)])
		this.set({ running: 'execute', streaming: true, result: progress(true), executions: { ...this.state.executions, query: progress(true) } })
		let result: QueryResult
		try {
			const outcome = await this.api.stream(s.schema, s.query, data, hasOptions ? options : undefined, async (lines, received) => {
				if (stopped) return
				bytes = received || bytes
				await write(lines as string[])
				const now = this.clock()
				if (now - shown >= STREAM_REFRESH_MS) {
					shown = now
					const partial = progress(true)
					this.set({ result: partial, executions: { ...this.state.executions, query: partial } })
				}
			}, controller.signal, true)
			if (outcome.value !== undefined) {
				bytes = new TextEncoder().encode(JSON.stringify(outcome.value)).length
				await writeValue(outcome.value)
			} else if (!stopped) bytes = outcome.bytes
			await close()
			result = progress(false, true)
		} catch (error: any) {
			if (stopped) {
				await close().catch(() => undefined)
				result = progress(false)
			} else {
				let failed: unknown = error
				if (error?.name === 'StreamNotSupportedError') {
					try {
						const value = await this.call('execute')
						bytes = new TextEncoder().encode(JSON.stringify(value ?? null)).length
						await writeValue(value)
						await close()
						failed = undefined
					} catch (again) { failed = again }
				}
				if (failed === undefined) result = progress(false, true)
				else if (rows === 0) {
					await file?.abort().catch(() => undefined)
					file = undefined
					result = failure('execute', errorOf(failed), this.clock() - started)
				} else {
					// the rows written until the error stay in the file: the result says it is incomplete
					await close().catch(() => undefined)
					result = { ...failure('execute', errorOf(failed), this.clock() - started), rows, bytes, saved: savedOf(false) }
				}
			}
		} finally {
			this.streamStop = undefined
			controller.abort()
		}
		this.set({ running: undefined, streaming: undefined, result, executions: { ...this.state.executions, query: result } })
		this.remember(s, result)
		this.onResult?.(result)
		return result
	}

	/**
	 * Runs the query leaving its rows in files of a storage: the gateway writes them and none comes here, so it has no
	 * limit. stop() ends it keeping the rows written; one that fails halfway says what there is of it. undefined: it can't.
	 */
	public async saveToStorage (save: SaveOptions): Promise<QueryResult | undefined> {
		const s = this.state
		const to = storageOf(save)
		const exporter = this.api.exports
		if (s.schema === undefined || s.running || s.mode !== 'query' || !exporter || !to || !validSave(save) || !this.available('execute').enabled) return undefined
		const schema = s.schema
		const started = this.clock()
		const show = (result: QueryResult, more: Partial<WorkbenchState> = {}) => this.set({ ...more, result, executions: { ...this.state.executions, query: result } })
		const place = [to.storage, to.path, to.folder?.trim()].filter(Boolean).join('/')
		let rows = 0
		const savedOf = (done: ExportDone, complete: boolean): NonNullable<QueryResult['saved']> => {
			const file = [done.place, namesAsOne(done.files)].filter(Boolean).join('/')
			return { file, path: file, storage: true, gzip: done.compression.algorithm === 'gzip', complete, parts: done.files.length }
		}
		const going = (): QueryResult => ({ operation: 'execute', ok: true, status: 200, durationMs: this.clock() - started, bytes: 0, rows, streaming: true, saved: { file: place, storage: true, gzip: false, complete: false } })
		let result: QueryResult
		const controller = new AbortController()
		let id: string | undefined
		let stopping = false
		// without its id yet, or one it doesn't answer: leaving is also stopping it
		const stop = () => { if (id === undefined) controller.abort(); else exporter.stop(schema, id).catch(() => controller.abort()) }
		this.streamStop = () => { if (!stopping) { stopping = true; stop() } }
		show(going(), { running: 'execute', streaming: true })
		try {
			const options = parseObject(s.options, 'options')
			const folder = to.folder?.trim().replace(/\/+$/, '')
			let shown = 0
			const done = await exporter.run(schema, {
				query: s.query,
				data: parseObject(s.data, 'data'),
				...(Object.keys(options).length > 0 ? { options } : {}),
				to: { storage: to.storage, ...(to.path ? { path: to.path } : {}), ...(folder ? { folder } : {}) },
				name: saveBaseName(s.query, new Date(this.clock()), s.schema).slice(-100).replace(/^[^A-Za-z0-9]+/, ''),
				...(save.split.by === 'rows' ? { split: { rows: save.split.rows } } : save.split.by === 'size' ? { split: { bytes: save.split.bytes } } : {}),
				...(compressionOf(to.compression) ? { compression: compressionOf(to.compression) } : {}),
				...(to.encrypt === undefined ? {} : { encrypt: to.encrypt })
			}, {
				start: given => { id = given },
				progress: count => {
					rows = count
					const now = this.clock()
					if (now - shown >= STREAM_REFRESH_MS) { shown = now; show(going()) }
				}
			}, controller.signal)
			result = { operation: 'execute', ok: true, status: 200, durationMs: this.clock() - started, bytes: done.bytes, rows: done.rows, ...(done.stopped ? { stopped: 'stopped' as const } : {}), saved: savedOf(done, !done.stopped) }
		} catch (error: any) {
			const failed = controller.signal.aborted
				? { ...going(), streaming: undefined, stopped: 'stopped' as const }
				: failure('execute', errorOf(error), this.clock() - started)
			const saved: ExportDone | undefined = error?.saved
			result = saved && saved.files.length > 0 ? { ...failed, rows: saved.rows, bytes: saved.bytes, saved: savedOf(saved, false) } : failed
		} finally { this.streamStop = undefined }
		show(result, { running: undefined, streaming: undefined })
		this.remember(s, result)
		this.onResult?.(result)
		return result
	}

	/** at the end of a run that asked for its trace: says so when the gateway gave none */
	private traceEnd (traced: boolean): Partial<WorkbenchState> {
		return traced && (this.state.traceSpans ?? []).length === 0 ? { traceMissing: true } : {}
	}

	/** Stops the read in streaming that is running: its rows so far stay as its result */
	public stop (): void {
		this.streamStop?.('stopped')
	}

	/**
	 * execute as a stream: the rows go to the result as they come (every STREAM_REFRESH_MS), up to maxStreamRows; stop()
	 * ends it keeping what came. A write, or a query that can't be streamed (across sources), runs as execute.
	 */
	private async stream (started: number): Promise<QueryResult> {
		const s = this.state
		const schema = s.schema!
		const traced = this.tracing()
		const options = { ...parseObject(s.options, 'options'), ...(traced ? { trace: true } : {}) }
		const data = parseObject(s.data, 'data')
		const hasOptions = Object.keys(options).length > 0
		const rows: unknown[] = []
		// the events of the trace, live: shown with the rows (every STREAM_REFRESH_MS) and at the end
		let spans: TraceSpan[] = []
		let traceShown = 0
		const onTrace = traced
			? (event: TraceEvent) => {
				spans = applyTraceEvent(spans, event)
				const now = this.clock()
				if (now - traceShown >= STREAM_REFRESH_MS || (event.event === 'end' && event.id === spans[0]?.id)) {
					traceShown = now
					this.set({ traceSpans: spans })
				}
			}
			: undefined
		let bytes = 0
		let stopped: 'stopped' | 'cut' | undefined
		let shown = 0
		const controller = new AbortController()
		this.streamStop = why => {
			if (stopped) return
			stopped = why
			controller.abort()
		}
		let firstRowsMs: number | undefined
		const partial = (streaming: boolean): QueryResult => ({
			operation: 'execute', ok: true, status: 200, durationMs: this.clock() - started, value: rows, bytes, rows: rows.length,
			...(firstRowsMs !== undefined ? { firstRowsMs } : {}),
			...(streaming ? { streaming } : {}), ...(stopped ? { stopped } : {})
		})
		this.set({ streaming: true })
		try {
			const outcome = await this.api.stream!(schema, s.query, data, hasOptions ? options : undefined, (batch, received) => {
				if (stopped) return
				if (firstRowsMs === undefined) firstRowsMs = this.clock() - started
				const room = this.maxStreamRows - rows.length
				for (let i = 0; i < batch.length && i < room; i++) rows.push(batch[i])
				bytes = received || bytes
				if (rows.length >= this.maxStreamRows) this.streamStop?.('cut')
				const now = this.clock()
				if (now - shown >= STREAM_REFRESH_MS) {
					shown = now
					const result = partial(true)
					this.set({ result, executions: { ...this.state.executions, query: result } })
				}
			}, controller.signal, false, onTrace)
			// an older gateway: the whole result, as execute
			if (outcome.value !== undefined) return measure('execute', traced ? this.untraced(outcome.value) : outcome.value, this.clock() - started)
			bytes = outcome.bytes
			return partial(false)
		} catch (error: any) {
			if (stopped) return partial(false)
			if (error?.name === 'StreamNotSupportedError') {
				// a write (or a query across sources): executed whole, its trace with it
				this.set({ traceSpans: [] })
				return measure('execute', await this.call('execute'), this.clock() - started)
			}
			throw error
		} finally {
			this.streamStop = undefined
			if (traced && spans.length > 0) this.set({ traceSpans: spans })
		}
	}

	/** the result of an execute with trace ({ result, trace }): its trace to the state, its result; as it is otherwise */
	private untraced (value: unknown): unknown {
		const answer = value as { result?: unknown, trace?: unknown } | undefined
		const spans = answer && typeof answer === 'object' && !Array.isArray(answer) && 'result' in answer ? traceOf(answer.trace) : undefined
		if (!spans) return value
		this.set({ traceSpans: spans })
		return answer!.result
	}

	/** The last execution of the current mode, if there is one */
	public lastExecution (): QueryResult | undefined {
		return this.state.executions[this.state.mode]
	}

	private call (operation: Operation): Promise<unknown> {
		const s = this.state
		const schema = s.schema!
		const options = parseObject(s.options, 'options')
		const hasOptions = Object.keys(options).length > 0
		if (operation === 'executeScript') return this.api.executeScript(schema, s.script, parseObject(s.data, 'data'), hasOptions ? options : undefined)
		const query = s.query
		switch (operation) {
		case 'plan': return this.plan(schema, query, hasOptions ? options : undefined)
		case 'execute': {
			if (!this.tracing()) return this.api.execute(schema, query, parseObject(s.data, 'data'), hasOptions ? options : undefined)
			// with its trace: { result, trace }; a failure has it in its details
			return this.api.execute(schema, query, parseObject(s.data, 'data'), { ...options, trace: true }).then(
				value => this.untraced(value),
				error => {
					const spans = traceOf(error?.details?.trace)
					if (spans) this.set({ traceSpans: spans })
					throw error
				})
		}
		case 'executeQueued': {
			if (!s.topic.trim()) return Promise.reject(Object.assign(new Error('a topic is required'), { name: 'QueueError' }))
			const chunk = s.chunk.trim() ? Number(s.chunk) : undefined
			return this.api.executeQueued(schema, { topic: s.topic, query, data: parseObject(s.data, 'data'), chunk, options: hasOptions ? options : undefined })
		}
		}
		return Promise.reject(new Error(`unknown operation ${operation}`))
	}

	/**
	 * The view Plan: the plan and the whole metadata of the query together (QueryPlanValue). The plan needs read, the
	 * metadata metadata.read: without it (403), or with a gateway that fails it, the plan alone and why
	 */
	private async plan (schema: string, query: string, options?: Options): Promise<QueryPlanValue> {
		const [plan, metadata] = await Promise.allSettled([this.api.plan(schema, query, options), this.api.metadata(schema, query, options)])
		if (plan.status === 'rejected') {
			// a query λORM can't compile fails in both: the error of the plan
			throw plan.reason
		}
		const value: QueryPlanValue = { plan: plan.value as PlanNode }
		if (metadata.status === 'fulfilled') value.metadata = metadata.value as MetadataNode
		else value.metadataError = errorOf(metadata.reason)
		return value
	}

	/** Completes the data with the parameters the query expects (POST /parameters: read) */
	public async fillParameters (): Promise<void> {
		const s = this.state
		if (s.schema === undefined || s.mode !== 'query' || !this.available('plan').enabled) return
		let parameters: QueryParameter[]
		try {
			parameters = await this.api.parameters(s.schema, s.query)
		} catch (error) {
			const e = errorOf(error)
			this.set({ markers: [markerFromError(`${e.name}: ${e.message}`, s.query)] })
			return
		}
		const data = dataFromParameters(parameters, parseObject(this.state.data, 'data'))
		this.set({ data: JSON.stringify(data, null, 2) })
	}

	/** Checks the query with λORM after a pause in the typing; its errors become markers */
	public scheduleValidation (delayMs = 500): void {
		if (this.validation) clearTimeout(this.validation)
		this.validation = setTimeout(() => { this.validate() }, delayMs)
	}

	public async validate (): Promise<EditorMarker[]> {
		const s = this.state
		const run = ++this.validationRun
		if (s.schema === undefined || s.mode !== 'query' || !s.query.trim() || !this.available('plan').enabled) {
			this.set({ markers: [] })
			return []
		}
		let markers: EditorMarker[] = []
		try {
			// the parameters: what λORM compiles of the query, with read (the metadata needs metadata.read and does more)
			await this.api.parameters(s.schema, s.query)
		} catch (error) {
			const e = errorOf(error)
			if (e.status === undefined || e.status < 500) markers = [markerFromError(`${e.name}: ${e.message}`, s.query)]
		}
		// a newer validation already answered
		if (run === this.validationRun) this.set({ markers })
		return markers
	}

	/** an execution to the history: its text, data and options as they were when it started, and how it went (no rows) */
	private remember (s: WorkbenchState, result: QueryResult): void {
		if (s.schema === undefined || !this.history || this.state.schema !== s.schema) return
		const entry: HistoryEntry = {
			mode: s.mode, text: s.mode === 'query' ? s.query : s.script, data: s.data, options: s.options,
			at: new Date(this.clock()).toISOString(), outcome: outcomeOf(result)
		}
		const history = addToHistory(this.state.history, entry)
		this.history.save(s.schema, history)
		this.set({ history })
	}

	public restore (entry: HistoryEntry): void {
		this.set(entry.mode === 'query'
			? { mode: 'query', query: entry.text, data: entry.data, options: entry.options }
			: { mode: 'script', script: entry.text, data: entry.data, options: entry.options })
	}

	/**
	 * Lets go of the results this workbench keeps (the last execution of each mode and the last inspection): a read of
	 * many rows takes hundreds of MB in the browser until another replaces it. Not while one is running.
	 */
	public clearResults (): void {
		if (this.state.running) return
		this.set({ result: undefined, inspection: undefined, executions: {}, traceSpans: undefined, traceMissing: undefined })
	}

	/** Whether it keeps a result to let go of */
	public hasResults (): boolean {
		const s = this.state
		return s.result !== undefined || s.inspection !== undefined || Object.values(s.executions).some(r => r !== undefined)
	}

	public clearHistory (): void {
		if (this.state.schema === undefined) return
		this.history?.clear(this.state.schema)
		this.set({ history: [] })
	}
}
