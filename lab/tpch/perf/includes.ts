// The measurements of the includes (docs/pending/PERFORMANCE_PLAN.md, §3): the cases C1–C9 against a gateway (the Rust
// one of compose.yaml by default), each one several times. Per run: the time to the first byte and to the last, the
// size and the SHA-256 of the body (with the cache the bodies must be the same, byte by byte), the statements per table
// and their time in Postgres (pg_stat_statements, reset before each run) and the peak RSS of the gateway (its
// /proc/<pid>/status, read every 50 ms). The median of each case goes to reports/RESULT_<date>_includes-<label>.md,
// every run to results/<timestamp>_includes.json.
//   npm run perf:includes -- [--label baseline] [--runs 3] [--cases C1,C3] [--url http://127.0.0.1:19894]
//                            [--options '{"includeCacheSize":0}'] [--sf 1] [--container <name>]
//   a gateway out of a container: --process <pattern of its command> --log <its log file> --lambdaorm <version>
import { execFileSync, spawnSync } from 'child_process'
import { createHash } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Client } from 'pg'
import { LAB, PG, TABLES, database, scaleFactor } from '../data/scripts/db'

interface Case { id: string, title: string, shows: string, query: string, ndjson?: boolean }
interface Run {
	ms: number
	firstByteMs: number
	bytes: number
	sha256: string
	status: number
	rssPeakMb: number | null
	rssBeforeMb: number | null
	tables: Record<string, { calls: number, rows: number, ms: number }>
}

const arg = (name: string): string | undefined => {
	const i = process.argv.indexOf(`--${name}`)
	return i >= 0 ? process.argv[i + 1] : undefined
}
const label = arg('label') ?? 'baseline'
const runs = Number(arg('runs') ?? 3)
const url = (arg('url') ?? 'http://127.0.0.1:19894').replace(/\/$/, '')
const container = arg('container') ?? 'lambdaorm-tpch-data-gateway-1'
const options = arg('options') ? JSON.parse(arg('options')!) : undefined
const only = arg('cases')?.split(',')
const sf = scaleFactor()
const db = database(sf)
const KEY = 'tpch-lab-key'

const LINE = 'orderKey: r.orderKey, lineNumber: r.lineNumber, quantity: r.quantity, extendedPrice: r.extendedPrice, ' +
	'discount: r.discount, tax: r.tax, comment: r.comment'
const PART = 'r.part.map(s => ({ name: s.name, brand: s.brand, type: s.type }))'
const ORDER = 'orderKey: q.orderKey, orderStatus: q.orderStatus, totalPrice: q.totalPrice, orderDate: q.orderDate'
const CUSTOMER = 'custKey: p.custKey, name: p.name, address: p.address, phone: p.phone'
const nested = (page: number): string => 'Customers.include(p => [p.nation.map(q => ({ name: q.name })), ' +
	`p.orders.include(q => q.lineItems.include(r => ${PART}).map(r => ({ ${LINE} })).sort(r => r.lineNumber))` +
	`.map(q => ({ ${ORDER} })).sort(q => desc(q.orderDate))]).map(p => ({ ${CUSTOMER} })).page(1, ${page})`

const CASES: Case[] = [
	{ id: 'C1', title: 'Customers → nation, orders → lineItems → part, 50 000, JSON', shows: 'the case', query: nested(50000) },
	{ id: 'C2', title: 'C1 in NDJSON', shows: 'the streaming and its memory', query: nested(50000), ndjson: true },
	{
		id: 'C3',
		title: 'Orders → customer, 500 000',
		shows: 'to-one with repetitions across parts (100 000 customers)',
		query: 'Orders.include(p => p.customer.map(q => ({ name: q.name, phone: q.phone })))' +
			'.map(p => ({ orderKey: p.orderKey, totalPrice: p.totalPrice })).page(1, 500000)'
	},
	{
		id: 'C4',
		title: 'LineItems → supplier, 2 000 000',
		shows: 'to-one with very many repetitions (10 000 suppliers)',
		query: 'LineItems.include(r => r.supplier.map(s => ({ name: s.name })))' +
			'.map(r => ({ orderKey: r.orderKey, lineNumber: r.lineNumber })).page(1, 2000000)'
	},
	{
		id: 'C5',
		title: 'PartSupps → part, 800 000',
		shows: 'to-one with repetitions only inside each part (ordered by part)',
		query: 'PartSupps.include(p => p.part.map(q => ({ name: q.name })))' +
			'.map(p => ({ partKey: p.partKey, suppKey: p.suppKey, availQty: p.availQty })).page(1, 800000)'
	},
	{
		id: 'C6',
		title: 'Customers → orders → lineItems, 50 000',
		// sorted: without a sort the order of the children is the one Postgres chooses, and the bodies differ
		shows: 'to-many only',
		query: `Customers.include(p => p.orders.include(q => q.lineItems.map(r => ({ ${LINE} })).sort(r => r.lineNumber))` +
			`.map(q => ({ ${ORDER} })).sort(q => q.orderKey)).map(p => ({ ${CUSTOMER} })).page(1, 50000)`
	},
	{
		id: 'C7',
		title: 'LineItems → part, 2 000 000, NDJSON',
		shows: 'the limit of the cache: memory against time',
		query: `LineItems.include(r => ${PART}).map(r => ({ ${LINE} })).page(1, 2000000)`,
		ndjson: true
	},
	{ id: 'C8', title: 'C1 with .page(1, 100)', shows: 'a small read (one part)', query: nested(100) },
	{
		id: 'C9',
		title: 'Customers → nation, 150 000',
		shows: 'the smallest dimension (25 nations)',
		query: 'Customers.include(p => p.nation.map(q => ({ name: q.name })))' +
			'.map(p => ({ custKey: p.custKey, name: p.name })).page(1, 150000)'
	}
]

/**
 * The pid of the gateway on the host: the process of its binary inside the container (cargo runs it), or with
 * --process the newest process whose command line matches it (a gateway run out of a container)
 */
function gatewayPid (): number | null {
	const pattern = arg('process')
	if (pattern) {
		try { return Number(execFileSync('pgrep', ['-n', '-f', pattern]).toString().trim()) } catch { return null }
	}
	try {
		const root = execFileSync('docker', ['inspect', '-f', '{{.State.Pid}}', container]).toString().trim()
		const pids = execFileSync('pgrep', ['-f', '^/target/release/data-gateway']).toString().trim().split('\n')
		// the one in the container's tree: its ancestors reach the container's root process
		for (const pid of pids) {
			let current = pid
			while (current && current !== '1') {
				if (current === root) return Number(pid)
				current = fs.readFileSync(`/proc/${current}/stat`, 'utf8').split(') ')[1].split(' ')[1]
			}
		}
		return Number(root)
	} catch { return null }
}

function rssMb (pid: number | null): number | null {
	if (pid === null) return null
	try {
		const kb = /VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]
		return kb ? Math.round(Number(kb) / 1024) : null
	} catch { return null }
}

/** The statements of the run per table (the first FROM), from pg_stat_statements of the database of the lab */
async function statements (pg: Client): Promise<Run['tables']> {
	const result = await pg.query(
		`select query, calls, rows, total_exec_time from pg_stat_statements s join pg_database d on d.oid = s.dbid
		 where d.datname = $1 and query ~* '^\\s*(select|declare|fetch)'`, [db])
	const tables: Run['tables'] = {}
	for (const row of result.rows) {
		// a read in streaming: DECLARE … CURSOR FOR SELECT … FROM <table> (its statement), then FETCH (its rows)
		const table = /^\s*fetch/i.test(row.query) ? '(fetch)' : /\bFROM\s+(\w+)/i.exec(row.query)?.[1]
		if (!table || (table !== '(fetch)' && !(TABLES as readonly string[]).includes(table))) continue
		const t = tables[table] ??= { calls: 0, rows: 0, ms: 0 }
		t.calls += Number(row.calls)
		t.rows += Number(row.rows)
		t.ms += Number(row.total_exec_time)
	}
	for (const t of Object.values(tables)) t.ms = Math.round(t.ms)
	return tables
}

async function measure (pg: Client, c: Case, pid: number | null): Promise<Run> {
	await pg.query('select pg_stat_statements_reset()')
	const rssBeforeMb = rssMb(pid)
	let rssPeakMb = rssBeforeMb
	const sampler = setInterval(() => {
		const now = rssMb(pid)
		if (now !== null && (rssPeakMb === null || now > rssPeakMb)) rssPeakMb = now
	}, 50)
	const hash = createHash('sha256')
	let bytes = 0
	let firstByteMs = 0
	const start = performance.now()
	const response = await fetch(`${url}/tpch/execute`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'X-Api-Key': KEY,
			Accept: c.ndjson ? 'application/x-ndjson' : 'application/json'
		},
		body: JSON.stringify({ query: c.query, ...(options ? { options } : {}) })
	})
	for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
		if (bytes === 0) firstByteMs = performance.now() - start
		bytes += chunk.length
		hash.update(chunk)
	}
	const ms = performance.now() - start
	clearInterval(sampler)
	const after = rssMb(pid)
	if (after !== null && (rssPeakMb === null || after > rssPeakMb)) rssPeakMb = after
	// pg_stat_statements writes a statement when it ends: the last ones of a run may come a moment later
	await new Promise(resolve => setTimeout(resolve, 200))
	return {
		ms: Math.round(ms),
		firstByteMs: Math.round(firstByteMs),
		bytes,
		sha256: hash.digest('hex'),
		status: response.status,
		rssPeakMb,
		rssBeforeMb,
		tables: await statements(pg)
	}
}

const median = (values: number[]): number => {
	const sorted = [...values].sort((a, b) => a - b)
	const mid = Math.floor(sorted.length / 2)
	return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}
const s = (ms: number): string => (ms / 1000).toFixed(2).replace('.', ',') + ' s'
const mb = (bytes: number): string => (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB'
const n = (value: number): string => value.toLocaleString('es-AR').replace(/\./g, ' ')

function git (...args: string[]): string {
	try { return execFileSync('git', args, { cwd: LAB }).toString().trim() } catch { return '?' }
}

async function main (): Promise<void> {
	const pg = new Client({ ...PG, database: db })
	await pg.connect()
	await pg.query('create extension if not exists pg_stat_statements')
	const pid = gatewayPid()
	const health = await fetch(`${url}/health`).then(r => r.status, () => 0)
	if (health !== 200) throw new Error(`the gateway at ${url} does not answer /health (${health})`)
	const logs = arg('log')
		? { stdout: fs.readFileSync(arg('log')!, 'utf8'), stderr: '' }
		: spawnSync('docker', ['logs', container], { maxBuffer: 256 * 1024 * 1024 })
	const version = `${logs.stdout}${logs.stderr}`
		.match(/data-gateway (\d+\.\d+\.\d+) serving/g)?.pop()?.split(' ')[1] ?? '?'
	const lambdaorm = arg('lambdaorm') ?? /lambdaorm = "([^"]+)"/.exec(fs.readFileSync(path.join(LAB, '..', '..', 'packages', 'data-gateway', 'Cargo.toml'), 'utf8'))?.[1] ?? '?'
	const started = new Date()
	const cases = CASES.filter(c => !only || only.includes(c.id))
	const results: Array<{ case: Case, runs: Run[] }> = []
	for (const c of cases) {
		const list: Run[] = []
		for (let i = 0; i < runs; i++) {
			const run = await measure(pg, c, pid)
			list.push(run)
			console.log(`${c.id} #${i + 1}: ${s(run.ms)} (first ${s(run.firstByteMs)}), ${mb(run.bytes)}, ${run.status}, ` +
				`RSS ${run.rssBeforeMb} → ${run.rssPeakMb} MB, ` +
				Object.entries(run.tables).map(([t, v]) => `${t} ${v.calls}`).join(' '))
		}
		results.push({ case: c, runs: list })
	}
	await pg.end()

	const stamp = started.toISOString().replace(/:/g, '-').slice(0, 19)
	const date = stamp.slice(0, 10)
	fs.mkdirSync(path.join(LAB, 'results'), { recursive: true })
	fs.writeFileSync(path.join(LAB, 'results', `${stamp}_includes.json`),
		JSON.stringify({ label, url, sf, version, lambdaorm, options, started, results }, null, 2))

	const lines: string[] = [
		`# Lab TPC-H: los includes (${label})`,
		'',
		'Las medidas de [docs/pending/PERFORMANCE_PLAN.md](../../../docs/pending/PERFORMANCE_PLAN.md) (§3), con ' +
		'`npm run perf:includes`. La mediana de cada caso; cada corrida en `results/' + `${stamp}_includes.json` + '`.',
		'',
		'|  |  |',
		'| --- | --- |',
		`| Gateway | data-gateway ${version} (λORM \`lambdaorm\` ${lambdaorm}), ${url} |`,
		`| Opciones | ${options ? '`' + JSON.stringify(options) + '`' : 'ninguna'} |`,
		`| Base | ${db} (SF=${sf}) |`,
		`| Máquina | ${os.cpus()[0].model}, ${os.cpus().length} hilos, ${Math.round(os.totalmem() / 1073741824)} GB, ${os.platform()} ${os.release()} |`,
		`| Corridas | ${runs} por caso, commit ${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain') ? '+changes' : ''}, ${started.toISOString()} |`,
		'',
		'| # | Caso | Qué muestra | Tiempo | Primeras filas | Tamaño | Sentencias (filas) | En la base | RSS antes → pico |',
		'| --- | --- | --- | ---: | ---: | ---: | --- | ---: | ---: |'
	]
	for (const { case: c, runs: list } of results) {
		const tables = [...new Set(list.flatMap(r => Object.keys(r.tables)))]
		const statementsText = tables.map(t => {
			const calls = median(list.map(r => r.tables[t]?.calls ?? 0))
			const rows = median(list.map(r => r.tables[t]?.rows ?? 0))
			return `${t} ${n(calls)} (${n(rows)})`
		}).join(', ')
		const dbMs = median(list.map(r => Object.values(r.tables).reduce((sum, t) => sum + t.ms, 0)))
		const hashes = new Set(list.map(r => r.sha256))
		const statuses = [...new Set(list.map(r => r.status))].join('/')
		lines.push(`| ${c.id} | ${c.title}${statuses !== '200' ? ` (**${statuses}**)` : ''} | ${c.shows} | ` +
			`${s(median(list.map(r => r.ms)))} | ${s(median(list.map(r => r.firstByteMs)))} | ` +
			`${mb(median(list.map(r => r.bytes)))}${hashes.size > 1 ? ' (**cuerpos distintos**)' : ''} | ${statementsText} | ` +
			`${s(dbMs)} | ${median(list.map(r => r.rssBeforeMb ?? 0))} → ${median(list.map(r => r.rssPeakMb ?? 0))} MB |`)
	}
	lines.push('', '## El SHA-256 de cada cuerpo', '',
		'Con la caché (P2) tienen que ser los mismos: el resultado idéntico byte a byte.', '',
		'| # | SHA-256 |', '| --- | --- |',
		...results.map(r => `| ${r.case.id} | \`${[...new Set(r.runs.map(x => x.sha256))].join('`, `')}\` |`))
	lines.push('', '## Las consultas', '', ...results.flatMap(r => [`- **${r.case.id}**${r.case.ndjson ? ' (NDJSON)' : ''}: \`${r.case.query}\``]), '')
	fs.mkdirSync(path.join(LAB, 'reports'), { recursive: true })
	const report = path.join(LAB, 'reports', `RESULT_${date}_includes-${label}.md`)
	fs.writeFileSync(report, lines.join('\n'))
	console.log(`\n${report}`)
}

main().catch(error => { console.error(error); process.exit(1) })
