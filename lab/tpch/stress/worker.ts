// One measure in a process of its own (run.ts forks it, so that nothing of a measure stays in the next one): reads the
// job (a JSON file), runs its streams at the same time with the telemetry on, and writes the result next to the job
// (<id>.result.json, with the time series).
//   node --import tsx --expose-gc stress/worker.ts results/<run>/<id>.job.json
import fs from 'fs'
import path from 'path'
import { Client } from 'pg'
import type { Orm as OrmType } from '@lambdaorm/lib'
import { APPLICATION_NAME, LAB, PG, database, ormConnection } from '../data/scripts/db'
import { Telemetry } from './harness/telemetry'
import { SinkResult, consume } from './harness/sinks'
import { Job } from './scenarios'

/**
 * λORM of npm (the version of the gateway), or the package of a checkout of core when TPCH_LAMBDAORM_PATH says
 * (core/packages/lib after `pnpm build`): the same scenarios before and after a change of λORM, before it is published
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Orm } = require(process.env.TPCH_LAMBDAORM_PATH ?? '@lambdaorm/lib') as { Orm: typeof OrmType }

/**
 * The read of pg alone, the ceiling of the driver: the same SQL that λORM builds, with a cursor as λORM does (PF9), and
 * every value as the text Postgres sends (no parser: dates and numerics stay strings). What λORM adds over this is its
 * parsers, its result and its includes
 */
const RAW_TYPES = { getTypeParser: () => (value: string) => value }

async function * pgStream (client: Client, sql: string, batchSize: number): AsyncGenerator<any[]> {
	await client.query('BEGIN')
	try {
		await client.query(`DECLARE lab_cursor NO SCROLL CURSOR FOR ${sql}`)
		while (true) {
			const result = await client.query(`FETCH ${batchSize} FROM lab_cursor`)
			if (result.rows.length > 0) yield result.rows
			if (result.rows.length < batchSize) break
		}
	} finally {
		await client.query('COMMIT').catch(() => undefined)
	}
}

async function main (): Promise<void> {
	const jobFile = process.argv[2]
	const job: Job = JSON.parse(fs.readFileSync(jobFile, 'utf8'))
	process.env.ORM_TPCH_CNX = ormConnection(job.sf, job.poolMax, job.textDates === true)
	const orm = new Orm()
	await orm.init(path.join(LAB, 'workspace', 'tpch', 'lambdaORM.yaml'))
	const clients: Client[] = []
	try {
		// warm up: the compilation of the query and the first connection, out of the measure
		for await (const rows of orm.executeStream(job.queries[0], {}, { batchSize: 10 })) { void rows; break }
		if (job.source === 'pg') {
			for (let i = 0; i < job.queries.length; i++) {
				const client = new Client({ ...PG, database: database(job.sf), application_name: APPLICATION_NAME, types: RAW_TYPES as any })
				await client.connect()
				clients.push(client)
			}
		}
		global.gc?.()
		const telemetry = new Telemetry(job.sampleMs, true)
		await telemetry.begin()
		const outDir = path.join(LAB, 'out')
		const streams = await Promise.allSettled(job.queries.map((query, i) => {
			const batches = job.source === 'pg'
				? pgStream(clients[i], (orm.plan(query) as any).sentence, job.batchSize)
				: orm.executeStream(query, {}, { batchSize: job.batchSize })
			return consume(batches, job.sink, telemetry, path.join(outDir, `${job.id}-${i}.jsonl.gz`))
		}))
		const summary = await telemetry.end()
		const results = streams.map(p => p.status === 'fulfilled' ? p.value : { error: String((p.reason as any)?.message ?? p.reason) })
		const ok = results.filter((p): p is SinkResult => !('error' in p))
		const result = {
			job,
			summary,
			streams: results,
			errors: results.length - ok.length,
			rows: ok.reduce((sum, p) => sum + p.rows, 0),
			// the throughput of all the streams together: rows (and MB of JSONL) by second of the whole measure
			rowsPerSecond: Math.round(ok.reduce((sum, p) => sum + p.rows, 0) / (summary.durationMs / 1000)),
			jsonMbPerSecond: Math.round(ok.reduce((sum, p) => sum + p.jsonBytes, 0) / 1024 / 1024 / (summary.durationMs / 1000) * 10) / 10,
			timeseries: telemetry.samples,
			pg: telemetry.pg
		}
		fs.writeFileSync(jobFile.replace(/\.job\.json$/, '.result.json'), JSON.stringify(result))
	} finally {
		for (const client of clients) await client.end().catch(() => undefined)
		await orm.end()
	}
}

main().catch(error => {
	console.error(error.stack ?? error)
	process.exitCode = 1
})
