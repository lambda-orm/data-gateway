// The performance tests: what a plan runs (in order, at once, in turns), what it measures, its limits and its ramps, and
// the route of the backend against a fake gateway
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { checkPlan, peakOf, runPlan, Stat } from './performance.mjs'
import { createServer, targetsOf } from './server.mjs'

const call = (id, more = {}) => ({ id, kind: 'call', request: { path: '/s/execute', bodies: [{ query: id }] }, ...more })
const group = (id, mode, steps, more = {}) => ({ id, kind: 'group', mode, steps, ...more })
/** a gateway that takes ms, and what was asked of it: the calls in order, and how many at once */
const fake = (ms = 2, answer = () => ({ ok: true, status: 200, bytes: 10 })) => {
	const seen = { calls: [], now: 0, peak: 0 }
	return {
		seen,
		call: async (path, body) => {
			seen.calls.push(body.query)
			seen.peak = Math.max(seen.peak, ++seen.now)
			await new Promise(resolve => setTimeout(resolve, ms))
			seen.now--
			return answer(body, seen)
		}
	}
}

test('percentiles within 2 %, in a fixed memory; merged as if they were one', () => {
	const a = new Stat()
	const b = new Stat()
	for (let i = 1; i <= 1000; i++) (i % 2 ? a : b).add(0, i, false)
	const { p50, p95, p99, min, max, count, mean } = a.merge(b).summary()
	assert.ok(Math.abs(p50 - 500) < 11 && Math.abs(p95 - 950) < 20 && Math.abs(p99 - 990) < 21, `${p50} ${p95} ${p99}`)
	assert.deepEqual([min, max, count, mean], [1, 1000, 1000, 500.5])
})

test('a sequence in order, a cycle in turns that starts again, the data of a call in turns', async () => {
	const g = fake()
	await runPlan({ steps: [group('seq', 'sequence', [call('a'), call('b')], { times: 2 }), group('cyc', 'cycle', [call('x'), call('y'), call('z')], { times: 5 })] }, g)
	assert.deepEqual(g.seen.calls, ['a', 'b', 'a', 'b', 'x', 'y', 'z', 'x', 'y'])
	const rotated = fake()
	await runPlan({ steps: [call('d', { times: 3, request: { path: '/s/execute', bodies: [{ query: 1 }, { query: 2 }] } })] }, rotated)
	assert.deepEqual(rotated.seen.calls, [1, 2, 1])
})

test('at once: the concurrency of a call, of a parallel group, and one in another multiplied', async () => {
	const g = fake(15)
	const plan = { steps: [group('out', 'sequence', [group('in', 'parallel', [call('a', { concurrency: [2] }), call('b')])], { concurrency: [3] })] }
	assert.equal(peakOf(plan.steps[0]), 9)
	await runPlan(plan, g)
	assert.equal(g.seen.peak, 9)
})

test('for a time, with sleeps; what is of a warm-up is not measured', async () => {
	const g = fake(2)
	const report = await runPlan({ steps: [call('w', { warmup: true, times: 4 }), { id: 's', kind: 'sleep', minMs: 30, maxMs: 40 }, call('a', { durationMs: 120, concurrency: [2] })] }, g)
	assert.equal(report.warmups, 4)
	assert.equal(report.totals.count, g.seen.calls.length - 4)
	assert.ok(report.totals.count > 10 && report.ms >= 145 && report.ms < 1000, JSON.stringify(report))
	assert.equal(report.status, 'done')
	assert.deepEqual(report.steps.map(s => s.id), ['a'])
	assert.equal(report.timeline.points.reduce((n, p) => n + p.count, 0), report.totals.count)
})

test('limits: it passes or it fails; the errors said once each, with how many', async () => {
	const answer = (_body, seen) => seen.calls.length % 4 === 0 ? { ok: false, status: 429, message: 'too many', bytes: 5 } : { ok: true, status: 200, bytes: 10 }
	const failed = await runPlan({ limits: { p95: 1000, errors: 0.1 }, steps: [call('a', { times: 8 })] }, fake(1, answer))
	assert.equal(failed.status, 'failed')
	assert.deepEqual(failed.limits.map(l => [l.limit, l.ok]), [['p95', true], ['errors', false]])
	assert.deepEqual(failed.failures, [{ step: 'a', status: 429, message: 'too many', count: 2 }])
	assert.equal((await runPlan({ limits: { p95: 1000, errors: 0.5 }, steps: [call('a', { times: 8 })] }, fake(1, answer))).status, 'passed')
})

test('a ramp goes up to the level that does not keep the limits: the last good one is what it gives', async () => {
	const answer = (_body, seen) => ({ ok: seen.now < 4, status: seen.now < 4 ? 200 : 503, bytes: 1 })
	const report = await runPlan({ limits: { errors: 0.01 }, steps: [call('a', { concurrency: [1, 2, 10, 20], times: 20 })] }, fake(3, answer))
	assert.equal(report.ramps[0].best, 2)
	assert.deepEqual(report.ramps[0].levels.map(l => [l.level, l.ok]), [[1, true], [2, true], [10, false]])
	assert.deepEqual(report.steps.map(s => s.level), [1, 2, 10])
	// what broke it is what was looked for: the test passes with what it held
	assert.equal(report.status, 'passed')
	assert.equal(report.totals.count, 40)
	const none = await runPlan({ limits: { errors: 0 }, steps: [call('a', { concurrency: [5, 9], times: 9 })] }, fake(3, answer))
	assert.equal(none.status, 'failed')
	assert.equal(none.ramps[0].best, undefined)
})

test('the progress says what runs: each step while it does, with how many at once, and the short ones too', async () => {
	const said = []
	const plan = { steps: [call('w', { warmup: true, concurrency: [3], times: 3 }), { id: 's', kind: 'sleep', minMs: 60, maxMs: 60 }, group('g', 'sequence', [call('a'), call('b')])] }
	await runPlan(plan, { ...fake(60), onProgress: p => said.push(p.running), progressMs: 15 })
	assert.deepEqual(said[0], { w: 3 })
	const order = said.flatMap(r => Object.keys(r)).filter((id, i, all) => all.indexOf(id) === i)
	assert.deepEqual(order, ['w', 's', 'g', 'a', 'b'])
	assert.ok(said.some(r => r.g === 1 && r.b === 1 && !r.a && !r.w && !r.s), JSON.stringify(said))
	const short = []
	await runPlan({ steps: [group('c', 'cycle', [call('x'), call('y')], { durationMs: 200 })] }, { ...fake(1), onProgress: p => short.push(p.running), progressMs: 60 })
	assert.deepEqual(short[0], { c: 1, x: 1, y: 1 })
})

test('stopped: it ends at once, with what it measured', async () => {
	const stop = new AbortController()
	setTimeout(() => stop.abort(), 60)
	const report = await runPlan({ steps: [call('a', { durationMs: 60000 }), call('b')] }, { ...fake(2), signal: stop.signal })
	assert.equal(report.status, 'stopped')
	assert.ok(report.ms < 1000 && report.totals.count > 3 && report.totals.errors === 0)
})

test('a plan is checked: its paths, its sleeps, its steps, the calls at once', () => {
	const refused = (steps, message) => assert.throws(() => checkPlan({ steps }, 10), message)
	refused([], /has steps/)
	refused([call('a', { concurrency: [11] })], /11 calls at once/)
	refused([group('g', 'cycle', [])], /a group has steps/)
	refused([{ id: 's', kind: 'sleep', minMs: 0, maxMs: 0 }], /a sleep/)
	refused([call('a'), call('a')], /two steps/)
	for (const path of ['/admin/users', '/s/../execute', 'http://x/execute', '/s/execute?x=1']) refused([call('a', { request: { path, bodies: [{}] } })], /runs a query/)
	refused([group('g', 'cycle', [call('a', { concurrency: [1, 2] })], { concurrency: [1, 2] })], /inside another/)
	for (const path of ['/s/v1/execute', '/script', '/s/queries/crm.byName']) checkPlan({ steps: [call('a', { request: { path, bodies: [{}] } })] }, 10)
})

test('the route: the credential in every call, the answer line by line; closed, the run stops; a target not allowed', async () => {
	const seen = []
	const gateway = http.createServer((req, res) => {
		seen.push({ url: req.url, headers: req.headers })
		req.resume()
		req.on('end', () => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('[]') }, 5))
	})
	const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
	const gatewayPort = await listen(gateway)
	const ide = createServer({ dist: '/nowhere', targets: targetsOf(`http://127.0.0.1:${gatewayPort}`), performance: 20 })
	const port = await listen(ide)
	const at = target => `http://127.0.0.1:${port}/perf/${Buffer.from(target).toString('base64url')}`
	const run = (plan, more = {}) => fetch(at(`http://127.0.0.1:${gatewayPort}/base`), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'k', traceparent: 'x' }, body: JSON.stringify(plan), ...more })
	try {
		const lines = (await (await run({ steps: [call('a', { times: 10, concurrency: [5] })] })).text()).trim().split('\n').map(l => JSON.parse(l))
		assert.deepEqual(lines[0], { type: 'started', peak: 5 })
		assert.equal(lines.at(-1).type, 'report')
		assert.deepEqual([lines.at(-1).report.totals.count, lines.at(-1).report.totals.errors, lines.at(-1).report.totals.bytes], [10, 0, 20])
		assert.equal(seen.length, 10)
		assert.ok(seen.every(s => s.url === '/base/s/execute' && s.headers['x-api-key'] === 'k' && !s.headers.traceparent))

		assert.equal((await run({ steps: [call('a', { concurrency: [21] })] })).status, 400)
		assert.equal((await run({ steps: [] }, { headers: { 'Content-Type': 'text/plain' } })).status, 415)
		assert.equal((await fetch(at('http://other:1'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403)

		const stop = new AbortController()
		const endless = await run({ steps: [call('a', { durationMs: 60000 })] }, { signal: stop.signal })
		await endless.body.getReader().read()
		stop.abort()
		await new Promise(resolve => setTimeout(resolve, 100))
		const then = seen.length
		await new Promise(resolve => setTimeout(resolve, 100))
		assert.equal(seen.length, then)
	} finally {
		for (const server of [ide, gateway]) { server.closeAllConnections(); server.close() }
	}
})
