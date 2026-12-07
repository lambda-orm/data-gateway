// The load of the ilusor lab (README.md, "Pruebas de performance"): the scenarios of scenarios.json against the
// gateway's REST, as their users, with concurrency in steps. For each step: requests/s, p50, p95, p99, max, errors.
//   node perf/load.mjs [--url http://127.0.0.1:19790/ilusor] [--mix small] [--steps 1,5,10,25,50] [--seconds 20]
//                      [--during tasks-10000] [--encoding br] [--label "my change"] [--out perf/results]
// --mix: a mix of scenarios.json, or a scenario, or several separated by commas (each worker takes them in turn).
// --during: a scenario repeated by one more worker while the steps run (a big read meanwhile: does it slow the rest?).
// Writes a line JSON per step to the console, and with --out the whole run in <out>/<date>_<label>.json.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []))
const config = JSON.parse(fs.readFileSync(path.join(here, 'scenarios.json'), 'utf8'))
const base = new URL(args.url ?? process.env.LAB_URL ?? 'http://127.0.0.1:19790/ilusor')
const steps = (args.steps ?? '1,5,10,25,50').split(',').map(Number)
const seconds = Number(args.seconds ?? 20)
const encoding = args.encoding ?? 'identity'
const names = config.mixes[args.mix ?? 'small'] ?? (args.mix ?? '').split(',')
for (const name of [...names, ...(args.during ? [args.during] : [])]) if (!config.scenarios[name]) throw new Error(`no scenario "${name}" in scenarios.json`)

const request = (agent, name) => new Promise(resolve => {
	const scenario = config.scenarios[name]
	const started = process.hrtime.bigint()
	let bytes = 0
	const done = (status, error) => resolve({ name, status, error, bytes, ms: Number(process.hrtime.bigint() - started) / 1e6 })
	const req = http.request(new URL(`${base.pathname.replace(/\/$/, '')}/execute`, base), {
		method: 'POST', agent,
		headers: { 'content-type': 'application/json', 'x-api-key': config.users[scenario.user], 'accept-encoding': encoding }
	}, res => {
		res.on('data', chunk => { bytes += chunk.length })
		res.on('end', () => done(res.statusCode))
		res.on('error', error => done(0, error.message))
	})
	req.on('error', error => done(0, error.message))
	req.end(JSON.stringify(scenario.body))
})

const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p / 100 * sorted.length) - 1)] : 0
const summary = (results, ms) => {
	const ok = results.filter(r => r.status === 200)
	const times = ok.map(r => r.ms).sort((a, b) => a - b)
	const round = n => Math.round(n * 10) / 10
	return {
		requests: results.length, errors: results.length - ok.length, rps: round(ok.length / (ms / 1000)),
		p50: round(percentile(times, 50)), p95: round(percentile(times, 95)), p99: round(percentile(times, 99)), max: round(times.at(-1) ?? 0),
		mb: round(ok.reduce((s, r) => s + r.bytes, 0) / 1e6),
		...(results.length > ok.length ? { firstError: results.find(r => r.status !== 200) } : {})
	}
}

/** one step: c workers taking the scenarios in turn for the seconds; the one of --during alongside */
const step = async c => {
	const agent = new http.Agent({ keepAlive: true, maxSockets: c + 1 })
	const end = Date.now() + seconds * 1000
	const results = []
	const during = []
	const started = Date.now()
	const workers = Array.from({ length: c }, async (_, k) => {
		for (let i = k; Date.now() < end; i++) results.push(await request(agent, names[i % names.length]))
	})
	const side = args.during ? (async () => { while (Date.now() < end) during.push(await request(agent, args.during)) })() : undefined
	await Promise.all(workers)
	const ms = Date.now() - started
	await side
	agent.destroy()
	const byScenario = Object.fromEntries(names.map(n => [n, summary(results.filter(r => r.name === n), ms)]))
	return { concurrency: c, ...summary(results, ms), ...(names.length > 1 ? { byScenario } : {}), ...(side ? { during: { [args.during]: summary(during, ms) } } : {}) }
}

const run = { at: new Date().toISOString(), url: base.href, label: args.label ?? '', mix: names, during: args.during, encoding, seconds, steps: [] }
for (const c of steps) {
	const result = await step(c)
	run.steps.push(result)
	const { byScenario, ...line } = result
	console.log(JSON.stringify(line))
}
if (args.out) {
	fs.mkdirSync(args.out, { recursive: true })
	const file = path.join(args.out, `${run.at.slice(0, 19).replace(/[:T]/g, '-')}_${(run.label || 'run').replace(/[^\w.-]+/g, '-')}.json`)
	fs.writeFileSync(file, JSON.stringify(run, null, 1))
	console.log(`written ${file}`)
}
