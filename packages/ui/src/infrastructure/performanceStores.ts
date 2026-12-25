import { PerformanceReports, PerformanceRunner, WorkspaceStore } from '../application/ports'
import { StoredReport } from '../domain/performanceTest'
import { SavedItem } from '../domain/savedItems'

/** The reports kept of each test: the ones before go */
export const REPORTS_KEPT = 50

const lastFirst = (reports: StoredReport[]) => reports.sort((a, b) => b.report.startedAt.localeCompare(a.report.startedAt))

export class MemoryPerformanceReports implements PerformanceReports {
	private reports: StoredReport[] = []
	async of (test: string) { return lastFirst(this.reports.filter(r => r.test === test)) }
	async put (report: StoredReport) {
		this.reports = [...this.reports.filter(r => r.id !== report.id), report]
		await this.remove((await this.of(report.test)).slice(REPORTS_KEPT).map(r => r.id))
	}

	async remove (ids: string[]) { this.reports = this.reports.filter(r => !ids.includes(r.id)) }
	async removeOf (tests: string[]) { this.reports = this.reports.filter(r => !tests.includes(r.test)) }
}

const STORE = 'reports'

/** In the IndexedDB of the browser, as the tests; in memory when it can't be opened */
export class IndexedDbPerformanceReports implements PerformanceReports {
	private db?: Promise<IDBDatabase | undefined>
	private readonly memory = new MemoryPerformanceReports()

	constructor (private readonly key: string, private readonly factory: IDBFactory | undefined = (globalThis as any).indexedDB) {}

	private open (): Promise<IDBDatabase | undefined> {
		this.db ??= new Promise(resolve => {
			if (!this.factory) { resolve(undefined); return }
			let opening: IDBOpenDBRequest
			try { opening = this.factory.open(`lambdaorm-performance:${this.key}`, 1) } catch { resolve(undefined); return }
			opening.onupgradeneeded = () => {
				if (!opening.result.objectStoreNames.contains(STORE)) opening.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('test', 'test')
			}
			opening.onsuccess = () => resolve(opening.result)
			opening.onerror = opening.onblocked = () => resolve(undefined)
		})
		return this.db
	}

	private async run<T> (mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
		const db = (await this.open())!
		return new Promise((resolve, reject) => {
			const transaction = db.transaction(STORE, mode)
			const request = work(transaction.objectStore(STORE))
			transaction.oncomplete = () => resolve(request ? request.result : undefined)
			transaction.onerror = transaction.onabort = () => reject(transaction.error)
		})
	}

	async of (test: string): Promise<StoredReport[]> {
		if (!await this.open()) return this.memory.of(test)
		return lastFirst(await this.run('readonly', store => store.index('test').getAll(test) as IDBRequest<StoredReport[]>) ?? [])
	}

	async put (report: StoredReport): Promise<void> {
		if (!await this.open()) return this.memory.put(report)
		await this.run('readwrite', store => { store.put(report) })
		await this.remove((await this.of(report.test)).slice(REPORTS_KEPT).map(r => r.id))
	}

	async remove (ids: string[]): Promise<void> {
		if (!await this.open()) return this.memory.remove(ids)
		if (ids.length) await this.run('readwrite', store => { for (const id of ids) store.delete(id) })
	}

	async removeOf (tests: string[]): Promise<void> {
		for (const test of tests) await this.remove((await this.of(test)).map(r => r.id))
	}
}

const isTest = (item: SavedItem) => item.kind === 'performanceTest'

/**
 * What is saved, with the performance tests always in this browser: the workbench of a gateway doesn't have them. They
 * are in its folders all the same; one whose folder is gone (someone else removed it) is at the top.
 */
export class WithLocalTests implements WorkspaceStore {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly items: WorkspaceStore, private readonly tests: WorkspaceStore, private readonly reports?: PerformanceReports) {}

	async all (): Promise<SavedItem[]> {
		const [items, tests] = await Promise.all([this.items.all(), this.tests.all()])
		const ids = new Set(items.map(i => i.id))
		return [...items, ...tests.map(t => t.parentId && !ids.has(t.parentId) ? { ...t, parentId: undefined } : t)]
	}

	async put (items: SavedItem[]): Promise<void> {
		const others = items.filter(i => !isTest(i))
		if (others.length) await this.items.put(others)
		if (others.length < items.length) await this.tests.put(items.filter(isTest))
	}

	async remove (ids: string[]): Promise<void> {
		const tests = new Set((await this.tests.all()).map(t => t.id))
		const here = ids.filter(id => tests.has(id))
		// first those of the gateway: it may refuse them
		if (here.length < ids.length) await this.items.remove(ids.filter(id => !tests.has(id)))
		if (!here.length) return
		await this.tests.remove(here)
		await this.reports?.removeOf(here)
	}

	async clear (): Promise<void> {
		await this.items.clear()
		await this.tests.clear()
	}

	durable (): Promise<boolean> { return this.items.durable() }
}

/** The runner of the backend of the IDE: the plan to its URL, its progress and its report a line each */
export const performanceRunner = (url: string, fetcher: typeof fetch): PerformanceRunner => async (plan, onProgress, signal) => {
	// closing the request would lose the report: the last progress is what a stopped run gives
	const response = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan), signal })
	if (!response.ok || !response.body) {
		const error = await response.json().catch(() => undefined)
		throw Object.assign(new Error(error?.message ?? `HTTP ${response.status}`), { status: response.status })
	}
	const reader = response.body.getReader()
	const decoder = new TextDecoder()
	let pending = ''
	for (;;) {
		const { done, value } = await reader.read()
		pending += done ? '\n' : decoder.decode(value, { stream: true })
		const lines = pending.split('\n')
		pending = lines.pop() ?? ''
		for (const line of lines.filter(Boolean)) {
			const said = JSON.parse(line)
			if (said.type === 'progress') onProgress(said)
			if (said.type === 'error') throw new Error(said.message)
			if (said.type === 'report') return said.report
		}
		if (done) throw new Error('the run was cut before its end')
	}
}
