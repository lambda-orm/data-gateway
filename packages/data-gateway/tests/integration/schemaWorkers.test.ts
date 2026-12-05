// runtime.workers (PERFORMANCE.md PF3), with real workers: a schema served by several threads (or processes), so a
// heavy request on it doesn't hold back the other requests of the same schema. The database doesn't exist: plan,
// metadata and scripts don't connect.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { startSupervisor } from '../../src/lib/infrastructure/build/main'
import { Supervisor } from '../../src/lib/application/runtime/supervisor'
import { YamlFileConfigSource } from '../../src/lib/infrastructure/output/config/yamlFileConfigSource'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { call, freePort } from '../helpers/net'

const NORTHWIND = fs.readFileSync(path.join(__dirname, '../fixtures/northwind/lambdaORM.yaml'), 'utf8')
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

describe('runtime.workers: several workers of one schema', () => {
	let supervisor: Supervisor
	let base: string

	beforeAll(async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-gateway-workers-'))
		for (const schema of ['pooled', 'single', 'processes']) {
			fs.mkdirSync(path.join(root, schema), { recursive: true })
			fs.writeFileSync(path.join(root, schema, 'lambdaORM.yaml'), NORTHWIND)
		}
		const http = await freePort()
		const file = path.join(root, 'data-gateway.config.yaml')
		fs.writeFileSync(file, `
orm:
  workspacePath: ${root}
  watch: false
  schemas:
    - path: pooled
      runtime: { workers: 2 }
    - path: single
    - path: processes
      runtime: { mode: process, workers: 2 }
scripts: { enabled: true, maxIterations: 100000000 }
logger: { level: error }
audit: { enabled: false }
rateLimit: { max: 0 }
server: { timeout: 60000 }
runtime:
  checkConnections: false
  heartbeat: { intervalMs: 200, timeoutMs: 5000 }
  restart: { initialDelayMs: 200, maxDelayMs: 1000 }
transports:
  http: { port: ${http}, host: 127.0.0.1 }
`)
		supervisor = await startSupervisor({ source: new YamlFileConfigSource(file, process.env), env: process.env, bootLogger: new ConsoleLogger('error') })
		base = `http://127.0.0.1:${http}`
		const end = Date.now() + 60000
		for (;;) {
			const schemas = await call(base, '/schemas').then(r => r.body).catch(() => [])
			if (Array.isArray(schemas) && schemas.length === 3 && schemas.every((s: any) => s.status === 'ready')) break
			if (Date.now() > end) throw new Error(`not ready: ${JSON.stringify(schemas)}`)
			await sleep(100)
		}
	}, 90000)

	afterAll(() => supervisor?.stop(), 30000)

	const heavy = (schema: string) => call(base, `/${schema}/script`, { body: { script: 'i = 0; while (i < n) { i = i + 1 }; i', data: { n: 1500000 } } })

	const whileHeavy = async (schema: string) => {
		const running = heavy(schema)
		await sleep(300)
		const started = Date.now()
		const plan = await call(base, `/${schema}/plan`, { body: { query: 'Products' } })
		const ms = Date.now() - started
		const done = await running
		return { plan, ms, done, heavyStillRunning: done.status === 200 }
	}

	test('a heavy request on one worker: the next request of the same schema goes to the other and answers at once', async () => {
		const { plan, ms, done } = await whileHeavy('pooled')
		expect(plan.status).toBe(200)
		expect(done).toMatchObject({ status: 200, body: 1500000 })
		expect(ms).toBeLessThan(500)
	}, 60000)

	test('with one worker the same request waits for the heavy one (what workers avoids)', async () => {
		const started = Date.now()
		const running = heavy('single')
		await sleep(300)
		const before = Date.now()
		await call(base, '/single/plan', { body: { query: 'Products' } })
		const waited = Date.now() - before
		const total = Date.now() - started
		await running
		// it answered only after the script: most of the script's time
		expect(waited).toBeGreaterThan((total - 300) / 2)
	}, 60000)

	test('also in process mode', async () => {
		const { plan, ms } = await whileHeavy('processes')
		expect(plan.status).toBe(200)
		expect(ms).toBeLessThan(500)
	}, 60000)

	test('/metrics: the samples of both workers of the schema, as one', async () => {
		await call(base, '/pooled/plan', { body: { query: 'Products' } })
		const all = String((await call(base, '/metrics')).body)
		expect(all).toMatch(/node_nodejs_eventloop_lag_seconds\{worker="schema:pooled"\}/)
	})
})
