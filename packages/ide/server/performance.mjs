// The performance tests of the IDE: it runs a plan (its steps already resolved to requests by the page) against a
// gateway, from here and not from the browser, which allows only a few requests at once and would falsify the times.
// Nothing is kept: a run lives as long as the request that asked for it, and its report goes in its answer (NDJSON).
//
// A step is a call (one of its requests, in turn), a sleep, or a group of steps: sequence (one after another), parallel
// (all at once) or cycle (each turn takes the next one, and after the last the first again). A call or a group is
// repeated `times` or for `durationMs`, by `concurrency` workers at once; several values of concurrency are a ramp, one
// level after another, that stops at the first that does not keep the limits.
import http from 'node:http'
import https from 'node:https'

export const MAX_STEPS = 500
export const MAX_DEPTH = 12
const MAX_RUN_MS = 60 * 60 * 1000
const MAX_SLEEP_MS = 10 * 60 * 1000
const MAX_POINTS = 240
const DEFAULT_TIMEOUT_MS = 30000

/** The times in buckets 2 % wide: percentiles of any number of calls in a fixed memory */
const STEP = Math.log(1.02)
const bucketOf = (ms) => ms <= 0.01 ? 0 : 1 + Math.floor(Math.log(ms / 0.01) / STEP)
const valueOf = (bucket) => bucket === 0 ? 0.01 : 0.01 * Math.exp((bucket - 0.5) * STEP)
const round = (n) => Math.round(n * 100) / 100

export class Stat {
	constructor () {
		this.count = 0
		this.errors = 0
		this.bytes = 0
		this.sum = 0
		this.min = Infinity
		this.max = 0
		this.first = Infinity
		this.last = 0
		this.buckets = new Map()
	}

	add (start, end, failed, bytes = 0) {
		const ms = end - start
		const bucket = bucketOf(ms)
		this.count++
		if (failed) this.errors++
		this.bytes += bytes
		this.sum += ms
		this.min = Math.min(this.min, ms)
		this.max = Math.max(this.max, ms)
		this.first = Math.min(this.first, start)
		this.last = Math.max(this.last, end)
		this.buckets.set(bucket, (this.buckets.get(bucket) ?? 0) + 1)
	}

	merge (other) {
		for (const key of ['count', 'errors', 'bytes', 'sum']) this[key] += other[key]
		this.min = Math.min(this.min, other.min)
		this.max = Math.max(this.max, other.max)
		this.first = Math.min(this.first, other.first)
		this.last = Math.max(this.last, other.last)
		for (const [bucket, n] of other.buckets) this.buckets.set(bucket, (this.buckets.get(bucket) ?? 0) + n)
		return this
	}

	percentile (p) {
		if (!this.count) return 0
		let left = Math.ceil(this.count * p)
		for (const bucket of [...this.buckets.keys()].sort((a, b) => a - b)) {
			left -= this.buckets.get(bucket)
			if (left <= 0) return Math.min(this.max, Math.max(this.min, valueOf(bucket)))
		}
		return this.max
	}

	summary () {
		const elapsed = this.count ? this.last - this.first : 0
		return {
			count: this.count,
			errors: this.errors,
			bytes: this.bytes,
			perSecond: elapsed > 0 ? round(this.count / (elapsed / 1000)) : 0,
			min: this.count ? round(this.min) : 0,
			mean: this.count ? round(this.sum / this.count) : 0,
			p50: round(this.percentile(0.5)),
			p95: round(this.percentile(0.95)),
			p99: round(this.percentile(0.99)),
			max: round(this.max)
		}
	}
}

const bad = (message) => Object.assign(new Error(message), { status: 400 })
const isPositive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0
const isCount = (n) => Number.isInteger(n) && n > 0

/** How many calls a step may have at once: a group multiplies what is in it */
export const peakOf = (step) => {
	if (step.kind === 'sleep') return 0
	const own = Math.max(...(step.concurrency ?? [1]))
	if (step.kind === 'call') return own
	const inner = step.steps.map(peakOf)
	return own * (step.mode === 'parallel' ? inner.reduce((a, b) => a + b, 0) : Math.max(0, ...inner))
}

/** A plan as it came, checked: only the paths that run a query or a script, and never more than what is allowed */
export const checkPlan = (plan, maxConcurrency) => {
	if (!plan || typeof plan !== 'object' || !Array.isArray(plan.steps) || !plan.steps.length) throw bad('a plan has steps')
	let steps = 0
	const ids = new Set()
	const check = (step, depth, ramp) => {
		if (!step || typeof step !== 'object' || typeof step.id !== 'string') throw bad('a step has an id')
		if (ids.has(step.id)) throw bad(`two steps have the id ${step.id}`)
		ids.add(step.id)
		if (++steps > MAX_STEPS) throw bad(`more than ${MAX_STEPS} steps`)
		if (depth > MAX_DEPTH) throw bad(`more than ${MAX_DEPTH} levels of steps`)
		if (step.kind === 'sleep') {
			if (!isPositive(step.minMs) || step.minMs < 1 || !isPositive(step.maxMs) || step.maxMs < step.minMs || step.maxMs > MAX_SLEEP_MS) throw bad(`${step.id}: a sleep is from 1 ms to 10 minutes`)
			return
		}
		if (step.concurrency !== undefined && (!Array.isArray(step.concurrency) || !step.concurrency.length || !step.concurrency.every(isCount))) throw bad(`${step.id}: concurrency is a list of whole numbers`)
		if (step.times !== undefined && !isCount(step.times)) throw bad(`${step.id}: times is a whole number`)
		if (step.durationMs !== undefined && (!isPositive(step.durationMs) || step.durationMs > MAX_RUN_MS)) throw bad(`${step.id}: a duration is up to an hour`)
		const ramps = (step.concurrency?.length ?? 1) > 1
		if (ramps && ramp) throw bad(`${step.id}: a ramp of concurrency can't be inside another`)
		if (step.kind === 'call') {
			if (!step.request || !/^(\/[^/?#]+)*\/(execute|script|queries\/[^/?#]+)$/.test(step.request.path ?? '') || /(^|\/)\.\.?(\/|$)/.test(step.request.path)) throw bad(`${step.id}: a call runs a query or a script`)
			if (!Array.isArray(step.request.bodies) || !step.request.bodies.length) throw bad(`${step.id}: a call has at least one body`)
			return
		}
		if (step.kind !== 'group' || !['sequence', 'parallel', 'cycle'].includes(step.mode)) throw bad(`${step.id}: not a call, a sleep nor a group`)
		if (!Array.isArray(step.steps) || !step.steps.length) throw bad(`${step.id}: a group has steps`)
		for (const child of step.steps) check(child, depth + 1, ramp || ramps)
	}
	for (const step of plan.steps) check(step, 1, false)
	const peak = Math.max(...plan.steps.map(peakOf))
	if (peak > maxConcurrency) throw bad(`${peak} calls at once: the IDE allows ${maxConcurrency} (DATA_GATEWAY_IDE_PERF_MAX_CONCURRENCY)`)
	return plan
}

/** Whether what was measured keeps the limits: each one with what it got */
export const judge = (limits, summary) => [
	...['p50', 'p95', 'p99'].filter(name => isPositive(limits?.[name])).map(name => ({ limit: name, wanted: limits[name], got: summary[name], ok: summary.count > 0 && summary[name] <= limits[name] })),
	...(typeof limits?.errors === 'number' ? [{ limit: 'errors', wanted: limits.errors, got: summary.count ? summary.errors / summary.count : 1, ok: summary.count > 0 && summary.errors / summary.count <= limits.errors }] : []),
	...(isPositive(limits?.perSecond) ? [{ limit: 'perSecond', wanted: limits.perSecond, got: summary.perSecond, ok: summary.perSecond >= limits.perSecond }] : [])
]

const waitFor = (ms, signal) => new Promise(resolve => {
	if (signal?.aborted) return resolve()
	const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve() }
	const timer = setTimeout(done, ms)
	signal?.addEventListener('abort', done)
})

/**
 * Runs a plan. call(path, body) gives { ok, status, bytes, message }, and never throws. onProgress gets what is measured
 * so far, and the steps that ran since the last time it was called, each with the most it had at once; the answer is the report. What is of a warm-up is not measured.
 */
export const runPlan = async (plan, { call, signal, onProgress, progressMs = 250 }) => {
	const now = () => performance.now()
	const startedAt = new Date().toISOString()
	const start = now()
	const live = new Stat()
	const rows = new Map()
	const failures = new Map()
	const turns = new Map()
	const ramps = []
	let warmups = 0
	let points = []
	let interval = 1000
	const pointAt = (at) => {
		let index = Math.floor((at - start) / interval)
		while (index >= MAX_POINTS) {
			const wider = []
			points.forEach((stat, i) => { const to = i >> 1; wider[to] = wider[to] ? wider[to].merge(stat) : stat })
			points = wider
			interval *= 2
			index = Math.floor((at - start) / interval)
		}
		return (points[index] ??= new Stat())
	}
	const rowOf = (step, level) => {
		const key = `${step.id}|${level ?? ''}`
		if (!rows.has(key)) rows.set(key, { step, level, stat: new Stat() })
		return rows.get(key).stat
	}
	const turnOf = (step, of) => {
		const turn = turns.get(step.id) ?? 0
		turns.set(step.id, turn + 1)
		return turn % of
	}
	// what runs now, and the most of each step since the last progress: a call shorter than that is seen too
	const active = new Map()
	let seen = new Map()
	const during = async (step, work) => {
		const n = (active.get(step.id) ?? 0) + 1
		active.set(step.id, n)
		seen.set(step.id, Math.max(seen.get(step.id) ?? 0, n))
		try { return await work() } finally {
			const left = active.get(step.id) - 1
			if (left) active.set(step.id, left)
			else active.delete(step.id)
		}
	}
	const runningNow = () => {
		const running = Object.fromEntries(seen)
		seen = new Map(active)
		return running
	}
	const callOnce = async (step, ctx) => {
		const { path, bodies } = step.request
		const body = bodies[turnOf(step, bodies.length)]
		const from = now()
		const answer = await during(step, () => call(path, body))
		const to = now()
		// what was cut by the stop is not an error of the gateway
		if (signal?.aborted) return
		if (ctx.warmup) { warmups++; return }
		for (const stat of [live, ctx.total, rowOf(step, ctx.level), pointAt(to)]) stat.add(from, to, !answer.ok, answer.bytes)
		if (!answer.ok) {
			const message = String(answer.message ?? '').slice(0, 300)
			const key = `${step.id}|${answer.status ?? ''}|${message}`
			const known = failures.get(key)
			if (known) known.count++
			else if (failures.size < 50) failures.set(key, { step: step.id, status: answer.status, message, count: 1 })
		}
	}
	const once = (step, ctx) => step.kind === 'call' ? callOnce(step, ctx) : during(step, () => groupOnce(step, ctx))
	const groupOnce = async (step, ctx) => {
		if (step.mode === 'cycle') return run(step.steps[turnOf(step, step.steps.length)], ctx)
		const from = now()
		if (step.mode === 'parallel') await Promise.all(step.steps.map(child => run(child, ctx)))
		else for (const child of step.steps) { if (signal?.aborted) return; await run(child, ctx) }
		if (!ctx.warmup && !signal?.aborted) rowOf(step, ctx.level).add(from, now(), false)
	}
	const repeat = async (step, workers, ctx) => {
		// neither times nor a duration: once each worker, or a whole turn of a cycle
		let left = step.times ?? (step.durationMs ? Infinity : step.kind === 'group' && step.mode === 'cycle' ? Math.max(workers, step.steps.length) : workers)
		const until = step.durationMs ? now() + step.durationMs : Infinity
		await Promise.all(Array.from({ length: Math.min(workers, left) }, async () => {
			while (left > 0 && now() < until && !signal?.aborted) {
				left--
				await once(step, ctx)
			}
		}))
	}
	const run = async (step, outer) => {
		if (signal?.aborted) return
		if (step.kind === 'sleep') return during(step, () => waitFor(step.minMs + Math.random() * (step.maxMs - step.minMs), signal))
		const ctx = { ...outer, warmup: outer.warmup || !!step.warmup }
		const levels = step.concurrency ?? [1]
		if (levels.length === 1) return repeat(step, levels[0], ctx)
		// a ramp: until the level that doesn't keep the limits, which is not counted in the total (it is what was looked for)
		const ramp = { step: step.id, levels: [] }
		if (!ctx.warmup) ramps.push(ramp)
		for (const level of levels) {
			if (signal?.aborted) return
			const total = new Stat()
			await repeat(step, level, { ...ctx, level, total })
			if (ctx.warmup) continue
			const summary = total.summary()
			const ok = judge({ ...plan.limits, perSecond: undefined }, summary).every(j => j.ok)
			ramp.levels.push({ level, ok, ...summary })
			if (ok || ramp.levels.length === 1) outer.total.merge(total)
			if (!ok) return
			ramp.best = level
		}
	}
	const stepsNow = () => [...rows.values()].map(({ step, level, stat }) => ({ id: step.id, ...(level !== undefined ? { level } : {}), ...stat.summary() }))
	const timer = onProgress ? setInterval(() => onProgress({ ms: Math.round(now() - start), warmups, totals: live.summary(), steps: stepsNow(), running: runningNow() }), progressMs) : undefined
	const total = new Stat()
	try {
		for (const step of plan.steps) await run(step, { warmup: false, total })
	} finally { clearInterval(timer) }
	const totals = total.summary()
	const limits = judge(plan.limits, totals)
	return {
		startedAt,
		ms: Math.round(now() - start),
		status: signal?.aborted ? 'stopped' : limits.length ? (limits.every(l => l.ok) ? 'passed' : 'failed') : 'done',
		totals,
		warmups,
		steps: stepsNow(),
		limits,
		ramps,
		timeline: { intervalMs: interval, points: Array.from(points, stat => { const s = (stat ?? new Stat()).summary(); return { count: s.count, errors: s.errors, p50: s.p50, p95: s.p95 } }) },
		failures: [...failures.values()].sort((a, b) => b.count - a.count).slice(0, 20)
	}
}

/** The calls of a run to a gateway: connections kept, as many as it needs, each answer read whole */
export const callerOf = (base, headers, { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) => {
	const client = base.protocol === 'https:' ? https : http
	// a free connection is closed before the gateway may: one closed there would be an error of nobody
	const agent = new client.Agent({ keepAlive: true, maxSockets: Infinity, timeout: 4000 })
	const root = base.pathname.replace(/\/+$/, '')
	const call = (path, body) => new Promise(resolve => {
		const payload = Buffer.from(JSON.stringify(body))
		const timer = setTimeout(() => request.destroy(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs)
		const stop = () => request.destroy(new Error('stopped'))
		const done = (result) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve(result) }
		const request = client.request(new URL(`${root}${path}`, base.origin), {
			method: 'POST', agent, headers: { ...headers, host: base.host, 'content-type': 'application/json', 'content-length': payload.length }
		}, answer => {
			let bytes = 0
			const failed = answer.statusCode >= 400
			const said = []
			answer.on('data', chunk => { bytes += chunk.length; if (failed && bytes < 20000) said.push(chunk) })
			answer.on('error', error => done({ ok: false, message: error.message, bytes }))
			answer.on('end', () => {
				if (!failed) return done({ ok: true, status: answer.statusCode, bytes })
				const text = Buffer.concat(said).toString('utf8')
				let message = text
				try { const parsed = JSON.parse(text); message = [parsed.error, parsed.message].filter(Boolean).join(': ') || text } catch { /* not JSON */ }
				done({ ok: false, status: answer.statusCode, message, bytes })
			})
		})
		request.on('error', error => done({ ok: false, message: error.code ? `${error.code}: ${error.message}` : error.message, bytes: 0 }))
		if (signal?.aborted) return stop()
		signal?.addEventListener('abort', stop)
		request.end(payload)
	})
	return { call, close: () => agent.destroy() }
}

const MAX_BODY = 8 * 1024 * 1024
const readBody = (req) => new Promise((resolve, reject) => {
	const chunks = []
	let size = 0
	req.on('data', chunk => {
		size += chunk.length
		if (size > MAX_BODY) { reject(Object.assign(new Error('the plan is too big (8 MB)'), { status: 413 })); req.destroy(); return }
		chunks.push(chunk)
	})
	req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(bad('the plan is not JSON')) } })
	req.on('error', reject)
})

/**
 * POST /perf/{base64url of the gateway}: the plan in the body, the credential in the headers as in any request that is
 * proxied. The answer, a JSON a line: {type:'progress',…} while it runs, then {type:'report',…} or {type:'error',…}.
 * The request closed (Stop, the page gone) stops the run.
 */
export const performanceHandler = ({ maxConcurrency = 500, maxRuns = 2 } = {}) => {
	let running = 0
	return async (req, res, base, headers, sendJson) => {
		if (req.method !== 'POST') return sendJson(res, 405, { error: 'MethodNotAllowedError', message: 'a performance test is run with POST' })
		// JSON only: a page of another origin can't send it without asking first, and nobody answers it
		if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return sendJson(res, 415, { error: 'UnsupportedMediaTypeError', message: 'the plan is application/json' })
		if (running >= maxRuns) return sendJson(res, 429, { error: 'TooManyRunsError', message: `${running} performance tests are running in this IDE: wait for one to end` })
		running++
		const stop = new AbortController()
		res.on('close', () => { if (!res.writableFinished) stop.abort() })
		const limit = setTimeout(() => stop.abort(), MAX_RUN_MS)
		let caller
		try {
			const plan = checkPlan(await readBody(req), maxConcurrency)
			caller = callerOf(base, headers, { timeoutMs: isPositive(plan.timeoutMs) ? Math.min(plan.timeoutMs, 600000) : undefined, signal: stop.signal })
			res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
			const say = (line) => { if (!res.destroyed) res.write(`${JSON.stringify(line)}\n`) }
			say({ type: 'started', peak: Math.max(...plan.steps.map(peakOf)) })
			const report = await runPlan(plan, { call: caller.call, signal: stop.signal, onProgress: progress => say({ type: 'progress', ...progress }) })
			say({ type: 'report', report })
			res.end()
		} catch (error) {
			if (res.destroyed) return
			if (!res.headersSent) return sendJson(res, error.status ?? 500, { error: error.status ? 'BadRequestError' : 'InternalError', message: error.message })
			res.end(`${JSON.stringify({ type: 'error', message: error.message })}\n`)
		} finally {
			clearTimeout(limit)
			caller?.close()
			running--
		}
	}
}
