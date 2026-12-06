// The queries of core's docs/roadmap/PERFORMANCE.md §0 against a gateway, from a client: the two large pages, the
// small one with 1, 10 and 50 at a time, and the small ones while the page of 50 000 runs. Without credential (a gateway
// with authentication none). node bench.mjs <base> <label> [accept-encoding]
import http from 'node:http'
const [base, label, encoding = 'identity'] = process.argv.slice(2)
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 })
const post = (path, body) => new Promise((resolve, reject) => {
	const started = performance.now()
	const req = http.request(base + path, { method: 'POST', agent, headers: { 'content-type': 'application/json', 'accept-encoding': encoding } }, res => {
		let bytes = 0
		res.on('data', c => { bytes += c.length })
		res.on('end', () => resolve({ status: res.statusCode, ms: performance.now() - started, bytes }))
	})
	req.on('error', reject)
	req.end(JSON.stringify(body))
})
const big = n => ({ query: `Employees.include(p => [p.salaries, p.managedDepartments, p.titles, p.departments]).page(1, ${n})` })
const small = id => ({ query: 'Employees.filter(p => p.id == id).include(p => p.titles)', data: { id } })
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))] }
const median = a => pct(a, 50)
const out = { label, encoding }
// warm-up
await post('/employees/execute', big(100)); for (let i = 0; i < 50; i++) await post('/employees/execute', small(10001 + i))
for (const n of [10000, 50000]) {
	const runs = []
	for (let i = 0; i < 3; i++) runs.push(await post('/employees/execute', big(n)))
	if (runs.some(r => r.status !== 200)) throw new Error(`big ${n}: ${runs.map(r => r.status)}`)
	out[`big${n}`] = { ms: Math.round(median(runs.map(r => r.ms))), MB: +(runs[0].bytes / 1e6).toFixed(1) }
}
for (const c of [1, 10, 50]) {
	const lat = []; let next = 0; const total = c === 1 ? 500 : 2000
	const started = performance.now()
	await Promise.all(Array.from({ length: c }, async () => { while (next < total) { const i = next++; const r = await post('/employees/execute', small(10001 + (i % 1000))); if (r.status !== 200) throw new Error(`small ${r.status}`); lat.push(r.ms) } }))
	const secs = (performance.now() - started) / 1000
	out[`small_c${c}`] = { rps: Math.round(total / secs), p50: +pct(lat, 50).toFixed(1), p99: +pct(lat, 99).toFixed(1) }
}
// the small ones, one at a time, while the 50 000 runs
{
	let running = true; const lat = []
	const heavy = post('/employees/execute', big(50000)).then(r => { running = false; return r })
	let i = 0
	while (running) { const r = await post('/employees/execute', small(10001 + (i++ % 1000))); lat.push(r.ms) }
	const h = await heavy
	out.smallDuringBig = { done: lat.length, p50: +pct(lat, 50).toFixed(1), max: +Math.max(...lat).toFixed(0), bigMs: Math.round(h.ms) }
}
console.log(JSON.stringify(out))
agent.destroy()
