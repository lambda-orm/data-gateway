// The spans of the IDE, against a fake gateway and a fake collector: what is sent, what the gateway receives, what never
// leaves, and that a collector that is down doesn't stop a request.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createServer } from './server.mjs'
import { keeps, nameOf, settingsOf, tracerOf } from './tracing.mjs'

const servers = []
const listen = (server) => {
	servers.push(server)
	return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}
const seen = []
const received = []
let gatewayPort, collectorPort
const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736'
const SPAN = '00f067aa0ba902b7'
const PARENT = `00-${TRACE}-${SPAN}-01`

before(async () => {
	gatewayPort = await listen(http.createServer((req, res) => {
		seen.push(req.headers)
		if (req.url.startsWith('/events')) {
			res.writeHead(200, { 'Content-Type': 'text/event-stream' })
			return res.write('data: 1\n\n')
		}
		res.writeHead(req.url.startsWith('/bad') ? 400 : 200).end('{}')
	}))
	collectorPort = await listen(http.createServer((req, res) => {
		let body = ''
		req.on('data', chunk => { body += chunk })
		req.on('end', () => { received.push({ url: req.url, headers: req.headers, body: JSON.parse(body) }); res.end('{}') })
	}))
})

after(() => { for (const server of servers) { server.closeAllConnections(); server.close() } })

/** An IDE with these variables: `ask` a path of the gateway (or of another port), `spans` what it sent until now */
const ideWith = async (env) => {
	const tracer = tracerOf(env)
	const port = await listen(createServer({ dist: '/none', targets: '*', tracer }))
	const ask = (path, headers = {}, at = gatewayPort) => fetch(`http://127.0.0.1:${port}/gw/${Buffer.from(`http://127.0.0.1:${at}`).toString('base64url')}${path}`, { headers })
	const spans = async () => {
		received.length = 0
		await tracer.flush()
		return received.flatMap(r => r.body.resourceSpans[0].scopeSpans[0].spans)
	}
	return { ask, spans, tracer }
}
const collector = (more = {}) => ({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${collectorPort}/`, ...more })
const valuesOf = (list) => Object.fromEntries(list.map(a => [a.key, a.value.stringValue ?? Number(a.value.intValue)]))

test('a request is the span the page began, and the gateway gets it as its parent', async () => {
	const ide = await ideWith(collector({ OTEL_EXPORTER_OTLP_HEADERS: 'x-token=a%20b' }))
	await (await ide.ask('/tpch/execute?name=secret', { traceparent: PARENT, 'x-api-key': 'secret' })).text()
	assert.equal(seen.at(-1).traceparent, PARENT)
	const [span, ...more] = await ide.spans()
	assert.equal(more.length, 0)
	assert.deepEqual([span.traceId, span.spanId, span.parentSpanId, span.kind, span.name], [TRACE, SPAN, undefined, 3, 'GET /tpch/execute'])
	assert.deepEqual(valuesOf(span.attributes), { 'http.request.method': 'GET', 'http.response.status_code': 200, 'server.address': '127.0.0.1', 'server.port': gatewayPort, 'url.scheme': 'http', 'url.path': '/tpch/execute' })
	assert.ok(BigInt(span.endTimeUnixNano) >= BigInt(span.startTimeUnixNano))
	assert.ok(Math.abs(Number(BigInt(span.startTimeUnixNano) / 1000000n) - Date.now()) < 60000)
	assert.equal(received[0].url, '/v1/traces')
	assert.equal(received[0].headers['x-token'], 'a b')
	assert.deepEqual(valuesOf(received[0].body.resourceSpans[0].resource.attributes), { 'service.name': 'data-gateway-ide' })
	assert.ok(!JSON.stringify(received[0].body).includes('secret'))
})

test('without a traceparent the trace begins here; an error and a gateway that is down are told', async () => {
	const ide = await ideWith(collector())
	await (await ide.ask('/bad')).text()
	const free = http.createServer()
	const closed = await listen(free)
	await new Promise(resolve => free.close(resolve))
	assert.equal((await ide.ask('/x', {}, closed)).status, 502)
	const [bad, down] = await ide.spans()
	assert.equal(seen.at(-1).traceparent, `00-${bad.traceId}-${bad.spanId}-01`)
	assert.deepEqual([bad.status.code, down.status], [2, { code: 2, message: 'ECONNREFUSED' }])
})

test('a stream of events is sent when it begins', async () => {
	const ide = await ideWith(collector())
	const stream = await ide.ask('/events')
	assert.equal((await ide.spans())[0].name, 'GET /events')
	await stream.body.cancel()
	assert.equal((await ide.spans()).length, 0)
})

test('without an endpoint, or turned off, nothing is sent nor changed', async () => {
	for (const env of [{}, collector({ OTEL_SDK_DISABLED: 'true' }), collector({ OTEL_TRACES_EXPORTER: 'none' }), { OTEL_EXPORTER_OTLP_ENDPOINT: 'nothing' }]) {
		const ide = await ideWith(env)
		await (await ide.ask('/a')).text()
		assert.equal(seen.at(-1).traceparent, undefined)
		await (await ide.ask('/a', { traceparent: PARENT })).text()
		assert.equal(seen.at(-1).traceparent, PARENT)
		assert.equal((await ide.spans()).length, 0)
	}
})

test('a trace left out isn\'t sent, and the gateway is told', async () => {
	const ide = await ideWith(collector({ OTEL_TRACES_SAMPLER: 'always_off' }))
	await (await ide.ask('/a', { traceparent: PARENT })).text()
	assert.equal(seen.at(-1).traceparent, `00-${TRACE}-${SPAN}-00`)
	assert.equal((await ide.spans()).length, 0)
})

test('the collector down doesn\'t stop a request', async () => {
	const ide = await ideWith({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:1' })
	assert.equal((await ide.ask('/a')).status, 200)
	await ide.tracer.flush()
	assert.equal((await ide.ask('/a')).status, 200)
})

test('the variables: the endpoint of the traces wins, the name, the ratio', () => {
	const { url, resource, ratio, parentBased } = settingsOf({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://a:4318', OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://b/t', OTEL_RESOURCE_ATTRIBUTES: 'service.name=x,service.namespace=lab', OTEL_TRACES_SAMPLER: 'traceidratio', OTEL_TRACES_SAMPLER_ARG: '0.1' })
	assert.deepEqual([url, resource, ratio, parentBased], ['http://b/t', { 'service.name': 'x', 'service.namespace': 'lab' }, 0.1, false])
	assert.equal(settingsOf({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://a', OTEL_SERVICE_NAME: 'y', OTEL_RESOURCE_ATTRIBUTES: 'service.name=x' }).resource['service.name'], 'y')
})

test('the ratio is by the id of the trace', () => {
	const of = (low) => `${'f'.repeat(16)}${low}`
	assert.ok(keeps(of('0000000000000001'), 0.1))
	assert.ok(!keeps(of('ffffffffffffffff'), 0.9))
	assert.ok(keeps(of('ffffffffffffffff'), 1))
	assert.ok(!keeps(of('0000000000000000'), 0))
})

test('the ids of a path aren\'t in the name', () => {
	assert.equal(nameOf('GET', '/admin/sessions/3f2b8c1e-7a55-4c0b-9e61-0d2f8a4b1c77/queries/12'), 'GET /admin/sessions/{id}/queries/{id}')
	assert.equal(nameOf('POST', '/tpch/execute'), 'POST /tpch/execute')
})
