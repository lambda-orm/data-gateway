// What a scenario watches while it runs (spec §4.3): every sampleMs the memory of the process, the rows read so far,
// the p99 of the event loop delay and the CPU; every GC (minor, major, …) with its pause; and every second the state of
// the connections of λORM in pg_stat_activity (application_name of db.ts): `idle in transaction` is a cursor that is
// not being read (between two FETCH, or stopped by backpressure).
import { PerformanceObserver, constants, monitorEventLoopDelay } from 'perf_hooks'
import { Client } from 'pg'
import { APPLICATION_NAME, PG } from '../../data/scripts/db'

export interface Sample {
	/** ms since the start */
	t: number
	rows: number
	rssMb: number
	heapUsedMb: number
	externalMb: number
	arrayBuffersMb: number
	eventLoopDelayP99Ms: number
	/** % of one core used since the previous sample */
	cpuPercent: number
}

export interface PgSample { t: number, states: Record<string, number> }

export interface GcStats { count: number, ms: number }

export interface TelemetrySummary {
	durationMs: number
	rows: number
	peakRssMb: number
	peakHeapUsedMb: number
	peakExternalMb: number
	/** the median heapUsed of the last quarter of the run minus that of its second quarter: ~0 when the memory is flat */
	heapTrendMb: number
	heapFlat: boolean
	maxEventLoopDelayP99Ms: number
	avgCpuPercent: number
	gc: Record<'minor' | 'major' | 'incremental' | 'weakcb', GcStats> & { pauseMs: number }
	/** the share of the samples of pg_stat_activity with a connection of λORM `idle in transaction` */
	pgIdleInTransactionShare: number | null
	maxPgConnections: number | null
}

const mb = (bytes: number): number => Math.round(bytes / 1024 / 1024 * 10) / 10
const median = (values: number[]): number => {
	if (values.length === 0) return 0
	const sorted = [...values].sort((a, b) => a - b)
	return sorted[Math.floor(sorted.length / 2)]
}

export class Telemetry {
	/** what the scenario counts: the rows read */
	public rows = 0
	public readonly samples: Sample[] = []
	public readonly pg: PgSample[] = []
	private readonly gc = { minor: { count: 0, ms: 0 }, major: { count: 0, ms: 0 }, incremental: { count: 0, ms: 0 }, weakcb: { count: 0, ms: 0 } }
	private start = 0
	private timer?: ReturnType<typeof setInterval>
	private pgTimer?: ReturnType<typeof setInterval>
	private pgClient?: Client
	private observer?: PerformanceObserver
	private readonly loop = monitorEventLoopDelay({ resolution: 10 })
	private lastCpu = process.cpuUsage()
	private lastT = 0

	constructor (private readonly sampleMs: number, private readonly watchPg: boolean) {}

	async begin (): Promise<void> {
		this.start = performance.now()
		this.observer = new PerformanceObserver(list => {
			for (const entry of list.getEntries()) {
				const kind = (entry as any).detail?.kind
				const stats = kind === constants.NODE_PERFORMANCE_GC_MAJOR
					? this.gc.major
					: kind === constants.NODE_PERFORMANCE_GC_MINOR
						? this.gc.minor
						: kind === constants.NODE_PERFORMANCE_GC_INCREMENTAL ? this.gc.incremental : this.gc.weakcb
				stats.count++
				stats.ms += entry.duration
			}
		})
		this.observer.observe({ entryTypes: ['gc'] })
		this.loop.enable()
		this.lastCpu = process.cpuUsage()
		this.sample()
		this.timer = setInterval(() => this.sample(), this.sampleMs)
		if (this.watchPg) {
			this.pgClient = new Client({ ...PG, application_name: 'tpch-lab-watch' })
			await this.pgClient.connect()
			this.pgTimer = setInterval(() => { this.samplePg().catch(() => undefined) }, 1000)
		}
	}

	private sample (): void {
		const memory = process.memoryUsage()
		const t = Math.round(performance.now() - this.start)
		const cpu = process.cpuUsage(this.lastCpu)
		const elapsed = Math.max(1, t - this.lastT)
		this.lastCpu = process.cpuUsage()
		this.lastT = t
		this.samples.push({
			t,
			rows: this.rows,
			rssMb: mb(memory.rss),
			heapUsedMb: mb(memory.heapUsed),
			externalMb: mb(memory.external),
			arrayBuffersMb: mb(memory.arrayBuffers),
			eventLoopDelayP99Ms: Math.round(this.loop.percentile(99) / 1e5) / 10,
			cpuPercent: Math.round((cpu.user + cpu.system) / 1000 / elapsed * 100)
		})
		this.loop.reset()
	}

	private async samplePg (): Promise<void> {
		const t = Math.round(performance.now() - this.start)
		const result = await this.pgClient!.query(
			'select state, count(*)::int as count from pg_stat_activity where application_name = $1 group by state', [APPLICATION_NAME])
		const states: Record<string, number> = {}
		for (const row of result.rows) states[row.state ?? 'null'] = row.count
		this.pg.push({ t, states })
	}

	async end (): Promise<TelemetrySummary> {
		this.sample()
		clearInterval(this.timer)
		clearInterval(this.pgTimer)
		this.loop.disable()
		this.observer?.disconnect()
		await this.pgClient?.end().catch(() => undefined)
		const samples = this.samples
		const quarter = Math.floor(samples.length / 4)
		const second = samples.slice(quarter, 2 * quarter).map(p => p.heapUsedMb)
		const last = samples.slice(3 * quarter).map(p => p.heapUsedMb)
		const heapTrendMb = Math.round((median(last) - median(second)) * 10) / 10
		const peak = (key: keyof Sample) => Math.max(...samples.map(p => p[key]))
		const pauseMs = Object.values(this.gc).reduce((sum, p) => sum + p.ms, 0)
		const round = (stats: GcStats): GcStats => ({ count: stats.count, ms: Math.round(stats.ms) })
		return {
			durationMs: Math.round(performance.now() - this.start),
			rows: this.rows,
			peakRssMb: peak('rssMb'),
			peakHeapUsedMb: peak('heapUsedMb'),
			peakExternalMb: peak('externalMb'),
			heapTrendMb,
			// too short to say (fewer than 8 samples) counts as flat
			heapFlat: samples.length < 8 || heapTrendMb <= Math.max(20, median(second) * 0.2),
			maxEventLoopDelayP99Ms: peak('eventLoopDelayP99Ms'),
			avgCpuPercent: Math.round(samples.reduce((sum, p) => sum + p.cpuPercent, 0) / Math.max(1, samples.length)),
			gc: { minor: round(this.gc.minor), major: round(this.gc.major), incremental: round(this.gc.incremental), weakcb: round(this.gc.weakcb), pauseMs: Math.round(pauseMs) },
			pgIdleInTransactionShare: this.watchPg && this.pg.length > 0
				? Math.round(this.pg.filter(p => (p.states['idle in transaction'] ?? 0) > 0).length / this.pg.length * 100) / 100
				: null,
			maxPgConnections: this.watchPg && this.pg.length > 0
				? Math.max(...this.pg.map(p => Object.values(p.states).reduce((sum, n) => sum + n, 0)))
				: null
		}
	}
}
