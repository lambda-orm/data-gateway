// The runner of the lab: the jobs of a profile (scenarios.ts), each one in a process of its own (worker.ts), one after
// the other; results/<run>/ keeps each job and its result (with its time series) and run.json (the machine, the
// versions, what ran). Then `npm run report` writes reports/summary.md.
//   npm run stress -- [--sf 10] [--profile full|quick] [--only s1,s3] [--part dates] [--max-rows 5000000] [--label "lib 7.1.1"]
// --max-rows skips the jobs of more rows (or orders) than that: a partial run.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync, fork } from 'child_process'
import { Client } from 'pg'
import { LAB, PG, database, scaleFactor } from '../data/scripts/db'
import { verify } from '../data/scripts/verify'
import { PROFILE_NAMES, jobs } from './scenarios'

const arg = (name: string): string | undefined => {
	const i = process.argv.indexOf(`--${name}`)
	return i >= 0 ? process.argv[i + 1] : undefined
}

function version (pkg: string): string {
	let dir = path.dirname(require.resolve(pkg))
	while (!fs.existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir)
	return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version
}

function commit (cwd = LAB): string {
	try {
		const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd }).toString().trim()
		const dirty = execFileSync('git', ['status', '--porcelain', '.'], { cwd }).toString().trim().length > 0
		return dirty ? `${sha}+changes` : sha
	} catch { return 'unknown' }
}

function runJob (file: string): Promise<number> {
	return new Promise(resolve => {
		const child = fork(path.join(__dirname, 'worker.ts'), [file], {
			execArgv: ['--import', 'tsx', '--expose-gc', '--max-old-space-size=4096'],
			stdio: 'inherit'
		})
		child.on('exit', code => resolve(code ?? 1))
	})
}

async function main (): Promise<void> {
	const sf = scaleFactor(process.argv.includes('--sf') ? process.argv : ['--sf', process.env.TPCH_SF ?? '10'])
	const profile = arg('profile') ?? (sf >= 10 ? 'full' : 'quick')
	if (!PROFILE_NAMES.includes(profile)) throw new Error(`--profile is ${PROFILE_NAMES.join(' or ')}`)
	const only = arg('only')?.split(',')
	// the parts of S1 (curve, stages, batch, baseline, dates): only those jobs of S1, the other scenarios as --only says
	const parts = arg('part')?.split(',')
	const maxRows = arg('max-rows') ? Number(arg('max-rows')) : Infinity

	const loaded = await verify(sf).catch(error => { throw new Error(`${database(sf)} isn't loaded (npm run setup:tpch -- --sf ${sf}): ${error.message}`) })
	if (!loaded.ok) throw new Error(`${database(sf)} doesn't have the rows of TPC-H: npm run setup:tpch -- --sf ${sf} --force`)

	const list = jobs(profile, sf).filter(p => (!only || only.includes(p.scenario)) && p.size <= maxRows &&
		(!parts || p.scenario !== 's1' || parts.includes(String(p.vary.part))))
	const runId = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}_sf${String(sf).replace('.', '_')}_${profile}`
	const dir = path.join(LAB, 'results', runId)
	fs.mkdirSync(dir, { recursive: true })

	const client = new Client({ ...PG, database: database(sf) })
	await client.connect()
	const postgres = (await client.query('select version()')).rows[0].version as string
	const settings = (await client.query("select name, setting, unit from pg_settings where name in ('shared_buffers', 'work_mem', 'max_connections', 'effective_cache_size')")).rows
	await client.end()

	const run = {
		id: runId,
		label: arg('label') ?? '',
		sf,
		profile,
		startedAt: new Date().toISOString(),
		machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, memoryGb: Math.round(os.totalmem() / 1024 ** 3), platform: `${os.platform()} ${os.release()}` },
		node: process.version,
		lambdaorm: process.env.TPCH_LAMBDAORM_PATH
			? `${version(process.env.TPCH_LAMBDAORM_PATH)} from ${process.env.TPCH_LAMBDAORM_PATH} (${commit(process.env.TPCH_LAMBDAORM_PATH)})`
			: `${version('@lambdaorm/lib')} (npm)`,
		pg: version('pg'),
		postgres,
		postgresSettings: Object.fromEntries(settings.map((p: any) => [p.name, `${p.setting}${p.unit ?? ''}`])),
		database: { name: database(sf), sizeMb: loaded.sizeMb },
		commit: commit(),
		jobs: list.map(p => ({ id: p.id, scenario: p.scenario, label: p.label })),
		failed: [] as string[]
	}
	const write = (): void => fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run, null, 2))
	write()
	console.log(`${runId}: ${list.length} jobs, λORM ${run.lambdaorm}, ${database(sf)} (${loaded.sizeMb} MB)`)

	for (const [i, job] of list.entries()) {
		const file = path.join(dir, `${job.id}.job.json`)
		fs.writeFileSync(file, JSON.stringify(job, null, 2))
		const start = performance.now()
		process.stdout.write(`[${i + 1}/${list.length}] ${job.scenario} ${job.label} … `)
		const code = await runJob(file)
		const resultFile = file.replace(/\.job\.json$/, '.result.json')
		if (code !== 0 || !fs.existsSync(resultFile)) {
			run.failed.push(job.id)
			write()
			console.log(`failed (exit ${code})`)
			continue
		}
		const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'))
		const s = result.summary
		console.log(`${Math.round((performance.now() - start) / 100) / 10} s: ${result.rows} rows, ${result.rowsPerSecond} rows/s, ` +
			`RSS ${s.peakRssMb} MB, heap ${s.peakHeapUsedMb} MB (trend ${s.heapTrendMb})${result.errors ? `, ${result.errors} streams failed` : ''}`)
	}
	(run as any).endedAt = new Date().toISOString()
	write()
	console.log(`results/${runId}: npm run report -- ${runId}`)
}

main().catch(error => {
	console.error(error.message ?? error)
	process.exitCode = 1
})
