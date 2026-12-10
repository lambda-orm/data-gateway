// The scenarios of the lab (spec §4.2), as a list of jobs: each one is a measure in a process of its own (worker.ts).
// Two profiles: `full` is the spec, on SF=10 (15 M orders, 60 M line items); `quick` the same shapes with small sizes,
// to try the lab on SF=1 or SF=0.1 in minutes.

export type Scenario = 's1' | 's2' | 's3' | 's4'

export interface Job {
	id: string
	scenario: Scenario
	/** what the report shows of it */
	label: string
	sf: number
	source: 'lambdaorm' | 'pg'
	/** one query per stream, all at the same time (S3: N; the others: 1) */
	queries: string[]
	/** the rows (S1) or the orders (S2, S3, S4) of each stream */
	size: number
	batchSize: number
	sink: string
	poolMax: number
	/** the source with textDates (lib 7.2.0, PF20): a DATE as its text YYYY-MM-DD */
	textDates?: boolean
	sampleMs: number
	/** what the job varies: the report groups by it */
	vary: Record<string, string | number>
}

/** S1: line items alone. `.page()` orders by the key (λORM): an index scan, the same plan at every size */
const flat = (rows: number): string => `LineItems.page(1, ${rows})`
/** S2–S4: orders with their customer (and its nation) and their line items (and their part) */
const nested = (orders: number, page = 1): string =>
	`Orders.include(p => [p.customer.include(c => c.nation), p.lineItems.include(l => l.part)]).page(${page}, ${orders})`

interface Profile {
	s1: { sizes: number[], ablationSize: number, baselineSizes: number[], datesRounds: number }
	s2: { sizes: number[] }
	s3: { streams: number[], size: number }
	s4: { size: number, bytesPerSecond: number }
}

const PROFILES: Record<string, Profile> = {
	full: {
		s1: { sizes: [500_000, 1_000_000, 5_000_000, 15_000_000, 59_986_052], ablationSize: 5_000_000, baselineSizes: [5_000_000, 59_986_052], datesRounds: 3 },
		s2: { sizes: [100_000, 500_000, 1_500_000, 5_000_000] },
		s3: { streams: [1, 2, 4, 8, 16], size: 300_000 },
		s4: { size: 100_000, bytesPerSecond: 5 * 1024 * 1024 }
	},
	quick: {
		s1: { sizes: [50_000, 100_000, 500_000], ablationSize: 500_000, baselineSizes: [500_000], datesRounds: 2 },
		s2: { sizes: [10_000, 50_000] },
		s3: { streams: [1, 2, 4], size: 20_000 },
		s4: { size: 10_000, bytesPerSecond: 5 * 1024 * 1024 }
	}
}

export const PROFILE_NAMES = Object.keys(PROFILES)

export function jobs (profileName: string, sf: number): Job[] {
	const profile = PROFILES[profileName]
	if (!profile) throw new Error(`unknown profile ${profileName}: ${PROFILE_NAMES.join(', ')}`)
	const list: Job[] = []
	const base = { sf, source: 'lambdaorm' as const, batchSize: 1000, poolMax: 10, sampleMs: 200 }
	const add = (job: Omit<Job, 'id' | 'sf' | 'source' | 'batchSize' | 'poolMax' | 'sampleMs'> & Partial<Job>): void => {
		list.push({ ...base, ...job, id: `${String(list.length + 1).padStart(2, '0')}-${job.scenario}` })
	}

	// S1: the curve (to /dev/null and gzip 1), the stages by ablation and the batch, and pg alone as the ceiling
	for (const size of profile.s1.sizes) {
		add({ scenario: 's1', label: `${size} rows, jsonl`, queries: [flat(size)], size, sink: 'jsonl', vary: { part: 'curve', size, sink: 'jsonl' } })
		add({ scenario: 's1', label: `${size} rows, gzip 1`, queries: [flat(size)], size, sink: 'gzip:1', vary: { part: 'curve', size, sink: 'gzip:1' } })
	}
	const a = profile.s1.ablationSize
	for (const sink of ['count', 'gzip:4', 'gzip:6']) {
		add({ scenario: 's1', label: `${a} rows, ${sink}`, queries: [flat(a)], size: a, sink, vary: { part: 'stages', size: a, sink } })
	}
	add({ scenario: 's1', label: `${a} rows, jsonl, batch 10 000`, queries: [flat(a)], size: a, sink: 'jsonl', batchSize: 10_000, vary: { part: 'batch', size: a, batchSize: 10_000 } })
	for (const size of profile.s1.baselineSizes) {
		for (const sink of ['count', 'jsonl']) {
			add({ scenario: 's1', label: `pg alone, ${size} rows, ${sink}`, source: 'pg', queries: [flat(size)], size, sink, vary: { part: 'baseline', size, sink } })
		}
	}

	// S1, the dates (PF20): count and jsonl without and with textDates, alternated in rounds (the machine moves ±10 %
	// between runs). LineItems has three DATE (shipDate, commitDate, receiptDate)
	for (let round = 1; round <= profile.s1.datesRounds; round++) {
		for (const sink of ['count', 'jsonl']) {
			for (const textDates of [false, true]) {
				add({ scenario: 's1', label: `${a} rows, ${sink}, ${textDates ? 'textDates' : 'Date'} (round ${round})`, queries: [flat(a)], size: a, sink, textDates, vary: { part: 'dates', size: a, sink, textDates: textDates ? 'yes' : 'no', round } })
			}
		}
	}

	// S2: the graph, to gzip 1
	for (const size of profile.s2.sizes) {
		add({ scenario: 's2', label: `${size} orders with includes, gzip 1`, queries: [nested(size)], size, sink: 'gzip:1', vary: { size } })
	}

	// S3: N streams at the same time, each one its own page of orders; the pool of λORM with 10 clients (the default),
	// and with 3·N when N streams need more than 10: each stream keeps a connection while its cursor lives, and the
	// includes of a batch run in parallel on others (PF6: customer and lineItems, two more)
	for (const n of profile.s3.streams) {
		const queries = Array.from({ length: n }, (_, i) => nested(profile.s3.size, i + 1))
		add({ scenario: 's3', label: `${n} streams, pool 10`, queries, size: profile.s3.size, sink: 'gzip:1', vary: { streams: n, poolMax: 10 } })
		const max = Math.min(3 * n, 90)
		if (max > 10) {
			add({ scenario: 's3', label: `${n} streams, pool ${max}`, queries, size: profile.s3.size, sink: 'gzip:1', poolMax: max, vary: { streams: n, poolMax: max } })
		}
	}

	// S4: a slow consumer with backpressure, and the control without it
	const { size, bytesPerSecond } = profile.s4
	const rate = `${Math.round(bytesPerSecond / 1024 / 1024)} MB/s`
	add({ scenario: 's4', label: `${size} orders to ${rate}, backpressure`, queries: [nested(size)], size, sink: `throttle:${bytesPerSecond}`, vary: { backpressure: 'yes' } })
	add({ scenario: 's4', label: `${size} orders to ${rate}, without backpressure (control)`, queries: [nested(size)], size, sink: `nobackpressure:${bytesPerSecond}`, vary: { backpressure: 'no' } })
	return list
}
