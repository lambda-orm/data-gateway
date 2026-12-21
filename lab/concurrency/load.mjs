// The load of the concurrency lab (README.md): different queries at once against the gateway, more of them at each step,
// until it no longer answers well. Each worker sends one query after another (the next one when the last answered), each
// time another scenario of the mix with other values. A step fails when more than --max-errors of its calls fail or
// its p95 passes --max-p95; the lab stops at the first that fails, or at the last step.
//   node load.mjs [--url http://127.0.0.1:19490/shop] [--mix all] [--steps 1,2,5,10,20,50,100,200,400,800]
//                 [--seconds 15] [--timeout 10] [--max-errors 0.01] [--max-p95 2000] [--label …] [--out results]
// --mix: one of the mixes of scenarios.mjs (all, reads, includes, writes) or scenarios separated by commas.
// --queries: a JSON file of queries of your own (queries.example.json), added to those of scenarios.mjs; its names go in
//            --mix, or every one of its queries when --mix is not given.
// Prints a line per step, and with --out the whole run as <out>/<date>_<label>.json.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { scenarios, mixes } from './scenarios.mjs'

const { values: args } = parseArgs({
	options: {
		url: { type: 'string', default: 'http://127.0.0.1:19490/shop' },
		mix: { type: 'string' },
		steps: { type: 'string', default: '1,2,5,10,20,50,100,200,400,800' },
		seconds: { type: 'string', default: '15' },
		timeout: { type: 'string', default: '10' },
		'max-errors': { type: 'string', default: '0.01' },
		'max-p95': { type: 'string', default: '2000' },
		label: { type: 'string', default: '' },
		queries: { type: 'string' },
		out: { type: 'string' }
	}
})
const KEY = 'concurrency-lab-key'
const base = new URL(args.url)
// the queries of a file: { "<name>": { "query": "…", "data": { "<param>": <value> } } }, a value "{{int:1..2000}}" is a
// whole number of that range, "{{one:a,b,c}}" one of those words, each call another
const own = args.queries ? JSON.parse(fs.readFileSync(args.queries, 'utf8')) : {}
const fill = value => {
	if (typeof value !== 'string') return Array.isArray(value) ? value.map(fill) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)])) : value
	const int = value.match(/^\{\{int:(-?\d+)\.\.(-?\d+)\}\}$/)
	if (int) return Number(int[1]) + Math.floor(Math.random() * (Number(int[2]) - Number(int[1]) + 1))
	const one = value.match(/^\{\{one:(.*)\}\}$/)
	if (one) { const words = one[1].split(','); return words[Math.floor(Math.random() * words.length)] }
	return value
}
for (const [name, q] of Object.entries(own)) {
	if (name.startsWith('_')) continue
	if (typeof q.query !== 'string') throw new Error(`${args.queries}: the query "${name}" has no "query"`)
	scenarios[name] = () => [q.query, fill(q.data ?? {})]
}
const mix = args.mix ?? (args.queries ? Object.keys(own).filter(n => !n.startsWith('_')).join(',') : 'all')
const names = mixes[mix] ?? mix.split(',')
for (const name of names) if (!scenarios[name]) throw new Error(`no scenario "${name}" in scenarios.mjs`)
const seconds = Number(args.seconds)
const timeoutMs = Number(args.timeout) * 1000
const maxErrors = Number(args['max-errors'])
const maxP95 = Number(args['max-p95'])

// the rows of the seed, for the values of the scenarios
async function count (entity) {
	const res = await fetch(`${base.href.replace(/\/$/, '')}/execute`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-api-key': KEY },
		body: JSON.stringify({ query: `${entity}.map(p => ({ n: count(p.id) }))` })
	})
	if (!res.ok) throw new Error(`the gateway at ${base.href} answered ${res.status}: is the lab up and seeded (./lab.sh up)?`)
	const rows = await res.json()
	return Number((Array.isArray(rows) ? rows[0] : rows.data?.[0])?.n ?? 0)
}
const sizes = { categories: await count('Categories'), products: await count('Products'), customers: await count('Customers') }

const call = (agent, name) => new Promise(resolve => {
	const [query, data] = scenarios[name](sizes)
	const started = process.hrtime.bigint()
	let bytes = 0
	let settled = false
	const done = (status, error) => {
		if (settled) return
		settled = true
		resolve({ name, status, error, bytes, ms: Number(process.hrtime.bigint() - started) / 1e6 })
	}
	const req = http.request(new URL(`${base.pathname.replace(/\/$/, '')}/execute`, base), {
		method: 'POST', agent, timeout: timeoutMs,
		headers: { 'content-type': 'application/json', 'x-api-key': KEY }
	}, res => {
		let body = ''
		res.on('data', chunk => { bytes += chunk.length; if (res.statusCode !== 200 && body.length < 300) body += chunk })
		res.on('end', () => done(res.statusCode, res.statusCode === 200 ? undefined : body.slice(0, 300)))
		res.on('error', error => done(0, error.message))
	})
	req.on('timeout', () => { req.destroy(); done(0, `no answer in ${args.timeout} s`) })
	req.on('error', error => done(0, error.message))
	req.end(JSON.stringify({ query, data }))
})

const round = n => Math.round(n * 10) / 10
const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p / 100 * sorted.length) - 1)] : 0
function summary (results, ms) {
	const ok = results.filter(r => r.status === 200)
	const times = ok.map(r => r.ms).sort((a, b) => a - b)
	const failed = results.filter(r => r.status !== 200)
	const errors = {}
	for (const r of failed) {
		const key = `${r.status} ${r.error ?? ''}`.slice(0, 120)
		errors[key] = (errors[key] ?? 0) + 1
	}
	return {
		calls: results.length,
		errors: failed.length,
		errorRate: results.length ? round(failed.length / results.length * 1000) / 1000 : 0,
		rps: round(ok.length / (ms / 1000)),
		p50: round(percentile(times, 50)), p95: round(percentile(times, 95)), p99: round(percentile(times, 99)), max: round(times.at(-1) ?? 0),
		...(failed.length ? { errorKinds: errors } : {})
	}
}

// one step: c workers for the seconds, each one query after another, each time the next scenario of the mix
async function step (c) {
	const agent = new http.Agent({ keepAlive: true, maxSockets: c })
	const end = Date.now() + seconds * 1000
	const results = []
	const started = Date.now()
	await Promise.all(Array.from({ length: c }, async (_, k) => {
		for (let i = k; Date.now() < end; i++) results.push(await call(agent, names[i % names.length]))
	}))
	const ms = Date.now() - started
	agent.destroy()
	const byScenario = Object.fromEntries(names.map(n => [n, summary(results.filter(r => r.name === n), ms)]))
	return { concurrency: c, ...summary(results, ms), byScenario }
}

const run = { at: new Date().toISOString(), url: base.href, label: args.label, mix: names, sizes, seconds, timeout: Number(args.timeout), maxErrors, maxP95, steps: [] }
console.log(`mix ${names.join(', ')} · rows ${JSON.stringify(sizes)} · ${seconds} s per step`)
for (const c of args.steps.split(',').map(Number)) {
	const result = await step(c)
	run.steps.push(result)
	const ok = result.errorRate <= maxErrors && result.p95 <= maxP95
	result.ok = ok
	const slowest = Object.entries(result.byScenario).sort((a, b) => b[1].p95 - a[1].p95)[0]
	console.log(`${String(c).padStart(4)} at once: ${String(result.rps).padStart(7)} calls/s · p50 ${result.p50} ms · p95 ${result.p95} ms · p99 ${result.p99} ms · max ${result.max} ms · errors ${result.errors}/${result.calls}` +
		` · slowest ${slowest[0]} (p95 ${slowest[1].p95} ms)${ok ? '' : ' · FAILS'}`)
	if (result.errorKinds) for (const [kind, n] of Object.entries(result.errorKinds)) console.log(`       ${n} × ${kind}`)
	if (!ok) break
}
const good = run.steps.filter(s => s.ok)
run.verdict = good.length
	? { concurrency: good.at(-1).concurrency, rps: Math.max(...good.map(s => s.rps)), failsAt: run.steps.find(s => !s.ok)?.concurrency ?? null }
	: { concurrency: 0, rps: 0, failsAt: run.steps[0]?.concurrency ?? null }
console.log(`answers well up to ${run.verdict.concurrency} at once (best ${run.verdict.rps} calls/s)` +
	(run.verdict.failsAt ? `; fails at ${run.verdict.failsAt}` : '; every step answered well'))
if (args.out) {
	fs.mkdirSync(args.out, { recursive: true })
	const file = path.join(args.out, `${run.at.slice(0, 19).replace(/:/g, '-')}${args.label ? `_${args.label.replace(/\W+/g, '-')}` : ''}.json`)
	fs.writeFileSync(file, JSON.stringify(run, null, 2))
	console.log(`written ${file}`)
}
