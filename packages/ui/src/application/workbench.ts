import { availability, Operation, WhoAmI } from '../domain/operations'
import { failure, measure, QueryResult, ResultError } from '../domain/results'
import { addToHistory, dataFromParameters, EditorMarker, HistoryEntry, markerFromError, parseObject } from '../domain/workspace'
import { HistoryPort, QueryApiPort, SchemaInfo } from './ports'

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
		this.set(patch)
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
		this.set({ schema, whoami: undefined, typings: undefined, result: undefined, executions: {}, inspection: undefined, markers: [], history: this.history?.load(schema) ?? [], notice: undefined })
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
		this.set({ running: operation })
		let result: QueryResult
		// a query read in streaming (gateway ≥ 8.2): its rows shown as they come, never the whole JSON at once
		if (operation === 'execute' && s.mode === 'query' && this.api.stream) {
			try {
				result = await this.stream(started)
				this.remember()
			} catch (error) {
				result = failure(operation, errorOf(error), this.clock() - started)
			}
			this.set({ running: undefined, streaming: undefined, result, executions: { ...this.state.executions, [s.mode]: result } })
			this.onResult?.(result)
			return result
		}
		try {
			const value = await this.call(operation)
			result = measure(operation, value, this.clock() - started)
			if (operation === 'execute' || operation === 'executeScript' || operation === 'executeQueued') this.remember()
		} catch (error) {
			result = failure(operation, errorOf(error), this.clock() - started)
		}
		const executed = operation === 'execute' || operation === 'executeScript' || operation === 'executeQueued'
		this.set(executed ? { running: undefined, result, executions: { ...this.state.executions, [s.mode]: result } } : { running: undefined, result, inspection: result })
		this.onResult?.(result)
		return result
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
		const options = parseObject(s.options, 'options')
		const data = parseObject(s.data, 'data')
		const hasOptions = Object.keys(options).length > 0
		const rows: unknown[] = []
		let bytes = 0
		let stopped: 'stopped' | 'cut' | undefined
		let shown = 0
		const controller = new AbortController()
		this.streamStop = why => {
			if (stopped) return
			stopped = why
			controller.abort()
		}
		const partial = (streaming: boolean): QueryResult => ({
			operation: 'execute', ok: true, status: 200, durationMs: this.clock() - started, value: rows, bytes, rows: rows.length,
			...(streaming ? { streaming } : {}), ...(stopped ? { stopped } : {})
		})
		this.set({ streaming: true })
		try {
			const outcome = await this.api.stream!(schema, s.query, data, hasOptions ? options : undefined, (batch, received) => {
				if (stopped) return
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
			}, controller.signal)
			// an older gateway: the whole result, as execute
			if (outcome.value !== undefined) return measure('execute', outcome.value, this.clock() - started)
			bytes = outcome.bytes
			return partial(false)
		} catch (error: any) {
			if (stopped) return partial(false)
			if (error?.name === 'StreamNotSupportedError') return measure('execute', await this.call('execute'), this.clock() - started)
			throw error
		} finally {
			this.streamStop = undefined
		}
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
		case 'plan': return this.api.plan(schema, query, hasOptions ? options : undefined)
		case 'metadata': return this.api.metadata(schema, query)
		case 'model': return this.api.model(schema, query)
		case 'parameters': return this.api.parameters(schema, query)
		case 'constraints': return this.api.constraints(schema, query)
		case 'execute': return this.api.execute(schema, query, parseObject(s.data, 'data'), hasOptions ? options : undefined)
		case 'executeQueued': {
			if (!s.topic.trim()) return Promise.reject(Object.assign(new Error('a topic is required'), { name: 'QueueError' }))
			const chunk = s.chunk.trim() ? Number(s.chunk) : undefined
			return this.api.executeQueued(schema, { topic: s.topic, query, data: parseObject(s.data, 'data'), chunk, options: hasOptions ? options : undefined })
		}
		}
		return Promise.reject(new Error(`unknown operation ${operation}`))
	}

	/** Completes the data with the parameters the query expects */
	public async fillParameters (): Promise<void> {
		const s = this.state
		if (s.schema === undefined) return
		const result = await this.run('parameters')
		if (!result?.ok || !Array.isArray(result.value)) return
		const data = dataFromParameters(result.value as any, parseObject(s.data, 'data'))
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
		if (s.schema === undefined || s.mode !== 'query' || !s.query.trim() || !this.available('metadata').enabled) {
			this.set({ markers: [] })
			return []
		}
		let markers: EditorMarker[] = []
		try {
			await this.api.metadata(s.schema, s.query)
		} catch (error) {
			const e = errorOf(error)
			if (e.status === undefined || e.status < 500) markers = [markerFromError(`${e.name}: ${e.message}`, s.query)]
		}
		// a newer validation already answered
		if (run === this.validationRun) this.set({ markers })
		return markers
	}

	private remember (): void {
		const s = this.state
		if (s.schema === undefined || !this.history) return
		const entry: HistoryEntry = { mode: s.mode, text: s.mode === 'query' ? s.query : s.script, data: s.data, options: s.options, at: new Date(this.clock()).toISOString() }
		const history = addToHistory(s.history, entry)
		this.history.save(s.schema, history)
		this.set({ history })
	}

	public restore (entry: HistoryEntry): void {
		this.set(entry.mode === 'query'
			? { mode: 'query', query: entry.text, data: entry.data, options: entry.options }
			: { mode: 'script', script: entry.text, data: entry.data, options: entry.options })
	}

	public clearHistory (): void {
		if (this.state.schema === undefined) return
		this.history?.clear(this.state.schema)
		this.set({ history: [] })
	}
}
