#!/usr/bin/env node
// The reference runner of the conformance suite: every case of cases/*.json on every transport of the gateway, and a
// matrix case × transport. A client's runner does the same with the client (README.md).
//
//   node runner/index.mjs [--transport http,ws,mcp+http,mcp+sse,mcp+ws] [--case <text in the name>]
//
// Environment: CONFORMANCE_HOST (default 127.0.0.1) and the ports of docker-compose.yml.
import { createHmac } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect, GatewayError } from './transports.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOST = process.env.CONFORMANCE_HOST ?? '127.0.0.1'
const SCHEMA = 'northwind'
export const CONNECTIONS = {
	http: `http://${HOST}:19080/${SCHEMA}`,
	ws: `ws://${HOST}:19083/${SCHEMA}`,
	'mcp+http': `mcp+http://${HOST}:19081/${SCHEMA}`,
	'mcp+sse': `mcp+sse://${HOST}:19081/${SCHEMA}`,
	'mcp+ws': `mcp+ws://${HOST}:19082/${SCHEMA}`
}
/** the connection to the root of the gateway (no schema): the operations of the gateway, as schemas */
export const rootOf = (connection) => connection.slice(0, connection.lastIndexOf('/'))
export const CREDENTIALS = { reader: 'conformance-reader-key', backend: 'conformance-backend-key' }

// the JWT of the suite (docs/JWT.md): HS256 with this secret, as data-gateway.config.yaml takes it; public, only for tests
export const JWT = { secret: 'conformance-jwt-secret-of-32-bytes!!', issuer: 'https://conformance.lambdaorm', audience: 'data-gateway' }
const base64url = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')
/** a token of the suite: its subject, its roles, when it ends (seconds from now; negative, already expired), its claims */
export const jwt = (sub, roles, expiresIn = 600, claims = {}) => {
	const now = Math.floor(Date.now() / 1000)
	const unsigned = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ iss: JWT.issuer, aud: JWT.audience, sub, roles, tenant: 'conformance', ...claims, iat: now, exp: now + expiresIn })}`
	return `${unsigned}.${createHmac('sha256', JWT.secret).update(unsigned).digest('base64url')}`
}
/** the tokens of the cases: a credential of a case is a key of CREDENTIALS or of TOKENS */
export const TOKENS = {
	// its role in the schema (docs/DATA_GATEWAY_AUTHORIZATION.md §3.5): <schema>.<view>.<role>, a role of λORM
	jwtReader: () => jwt('jwt-reader', ['northwind.shop.reader'], 600),
	jwtBackend: () => jwt('jwt-backend', ['northwind.shop.backend'], 600),
	jwtExpired: () => jwt('jwt-reader', ['northwind.shop.reader'], -120),
	// the view sales (docs/VIEWS_BY_IDENTITY.md): the customers of Germany
	jwtSales: () => jwt('jwt-sales', ['northwind.sales.reader'], 600, { country: 'Germany' }),
	// the roles with filters of their rows (docs/DATA_GATEWAY_AUTHORIZATION.md §12): the customers of Germany, and one of
	// them, chosen in each request (options.context.customerId)
	jwtSeller: () => jwt('jwt-seller', ['northwind.shop.seller'], 600, { country: 'Germany' }),
	jwtCustomer: () => jwt('jwt-customer', ['northwind.shop.customer'], 600, { country: 'Germany' })
}
/** the users of the cases that send their password (Authorization: Basic) */
export const USERS = {
	basicReader: { user: 'basic-reader', password: 'conformance-basic-password' },
	basicWrong: { user: 'basic-reader', password: 'not-its-password' }
}
/** how a credential of a case is sent: an API key, a token, or a user and its password */
export const credentialOf = (name) => TOKENS[name] ? { token: TOKENS[name]() } : USERS[name] ? { ...USERS[name] } : { apiKey: CREDENTIALS[name] }
/** the headers of a credential */
export const headersOf = (given) => given.token
	? { Authorization: `Bearer ${given.token}` }
	: given.user ? { Authorization: `Basic ${Buffer.from(`${given.user}:${given.password}`).toString('base64')}` } : { 'X-Api-Key': given.apiKey }

// ----------------------------------------------------------------------------------------------------------- the cases
/**
 * the features of the gateway a run skips (CONFORMANCE_SKIP=transactions,…): the cases that require one of them (their
 * `requires`) are left out, for a gateway that doesn't have it (the gateway on Node has no interactive transactions)
 */
export const SKIPPED = (process.env.CONFORMANCE_SKIP ?? '').split(',').map(s => s.trim()).filter(Boolean)
export const loadCases = () => readdirSync(join(ROOT, 'cases')).filter(f => f.endsWith('.json')).sort()
	.flatMap(file => JSON.parse(readFileSync(join(ROOT, 'cases', file), 'utf8')).map(c => ({ ...c, file })))
	.filter(c => !(c.requires ?? []).some(feature => SKIPPED.includes(feature)))

/** a case of one step can be written without steps */
export const stepsOf = (testCase) => testCase.steps ?? [{ operation: testCase.operation, args: testCase.args, expect: testCase.expect, mcp: testCase.mcp }]

/** "$0", "$1"…: the result of that step; "$transport": the name of the transport (for values that must not collide) */
export const resolve = (value, results, transport) => {
	if (typeof value === 'string') {
		if (value === '$transport') return transport
		// $0, $1…: the result of that step; $0.id: a field of it
		const ref = /^\$(\d+)((?:\.\w+)*)$/.exec(value)
		if (ref) return ref[2].split('.').slice(1).reduce((v, k) => v?.[k], results[Number(ref[1])])
		return value.replaceAll('$transport', transport)
	}
	if (Array.isArray(value)) return value.map(v => resolve(v, results, transport))
	if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, results, transport)]))
	return value
}

/** the expectation of a step on a transport: `mcp` replaces it on the three MCP transports */
export const expectationOf = (step, transport, results) =>
	resolve((transport.startsWith('mcp+') && step.mcp) ? step.mcp : step.expect, results, transport)

// ------------------------------------------------------------------------------------------------------- comparisons
const deepEqual = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : (v && typeof v === 'object') ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v
/** every key of expected is in actual with a matching value; lists have the same length and match one by one */
const matches = (actual, expected) => {
	if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => matches(actual[i], e))
	if (expected && typeof expected === 'object') return actual !== null && typeof actual === 'object' && Object.entries(expected).every(([k, e]) => matches(actual[k], e))
	return actual === expected
}
const show = (v) => { const text = JSON.stringify(v); return text === undefined ? 'undefined' : text.length > 300 ? text.slice(0, 300) + '…' : text }

/** null when the outcome is what was expected; else what went wrong */
export const check = (expect, outcome) => {
	if (expect.error) {
		if (!outcome.error) return `expected the error ${show(expect.error)}, got the result ${show(outcome.result)}`
		const e = outcome.error
		if (e.code !== expect.error.code) return `expected the error code ${expect.error.code}, got ${e.code} (${e.errorName ?? '?'} ${e.status ?? ''}: ${e.message})`
		if (expect.error.name && e.errorName !== expect.error.name) return `expected the error ${expect.error.name}, got ${e.errorName}`
		for (const key of ['category', 'entity', 'action']) {
			if (expect.error[key] && e[key] !== expect.error[key]) return `expected the error ${key} ${expect.error[key]}, got ${e[key]}`
		}
		return null
	}
	if (outcome.error) return `unexpected error ${outcome.error.code} (${outcome.error.errorName ?? '?'} ${outcome.error.status ?? ''}): ${outcome.error.message}`
	const r = outcome.result
	if ('result' in expect && !deepEqual(r, expect.result)) return `expected ${show(expect.result)}, got ${show(r)}`
	if ('match' in expect && !matches(r, expect.match)) return `expected to match ${show(expect.match)}, got ${show(r)}`
	if ('length' in expect && (!Array.isArray(r) || r.length !== expect.length)) return `expected a list of ${expect.length}, got ${Array.isArray(r) ? `a list of ${r.length}` : show(r)}`
	if ('keys' in expect && !(r && typeof r === 'object' && expect.keys.every(k => k in r))) return `expected the keys ${show(expect.keys)}, got ${show(r)}`
	if ('type' in expect && typeof r !== expect.type) return `expected a ${expect.type}, got ${show(r)}`
	return null
}

/**
 * the operation stream (README.md): every row of its batches in one list; with take, it stops the stream once it has
 * that many (the gateway stops reading) and gives the first take
 */
export const collect = async (stream, take) => {
	const rows = []
	for await (const batch of stream) {
		rows.push(...batch)
		if (take !== undefined && rows.length >= take) break
	}
	return take === undefined ? rows : rows.slice(0, take)
}

// ------------------------------------------------------------------------------------------------------------- the run
const runCase = async (testCase, transport, connections) => {
	const results = []
	for (const [i, step] of stepsOf(testCase).entries()) {
		const conn = await connections(testCase.credential ?? 'reader', testCase.root === true)
		const outcome = {}
		try {
			const args = resolve(step.args ?? {}, results, transport)
			outcome.result = step.operation === 'stream'
				? await collect(conn.stream(args), args.take)
				: await conn.call(step.operation, args)
		} catch (error) {
			if (!(error instanceof GatewayError)) throw error
			outcome.error = error
		}
		results.push(outcome.result)
		const problem = check(expectationOf(step, transport, results), outcome)
		if (problem) return `step ${i} (${step.operation}): ${problem}`
	}
	return null
}

const main = async () => {
	const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
	const transports = (arg('--transport') ?? Object.keys(CONNECTIONS).join(',')).split(',')
	const filter = arg('--case')
	const cases = loadCases().filter(c => !filter || c.name.includes(filter))
	const failures = []
	let passed = 0
	for (const transport of transports) {
		const open = {}
		const connections = async (credential, root) => {
			const given = credentialOf(credential)
			const url = root ? rootOf(CONNECTIONS[transport]) : CONNECTIONS[transport]
			open[`${credential}${root ? ' /' : ''}`] ??= await connect(url, headersOf(given))
			return open[`${credential}${root ? ' /' : ''}`]
		}
		console.log(`\n${transport}  ${CONNECTIONS[transport]}`)
		for (const testCase of cases) {
			if (testCase.transports && !testCase.transports.includes(transport)) continue
			let problem
			try {
				problem = await runCase(testCase, transport, connections)
			} catch (error) {
				problem = `failed to run: ${error.message}`
			}
			if (problem) failures.push({ transport, name: testCase.name, problem })
			else passed++
			console.log(`  ${problem ? '✗' : '✓'} ${testCase.name}${problem ? `\n      ${problem}` : ''}`)
		}
		for (const conn of Object.values(open)) await conn.close()
	}
	console.log(`\n${passed} passed, ${failures.length} failed (${cases.length} cases × ${transports.length} transports)`)
	process.exit(failures.length ? 1 : 0)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
