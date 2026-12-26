// The spans of the IDE (packages/ide/README.md, Traces): one of kind CLIENT for each request its backend takes to a
// gateway, sent by OTLP (http/json), without dependencies. The page starts the trace: it gives each request a
// `traceparent` with the id of its span, that nobody sent. It is that span, so the one of the gateway is its child.
//
// Configured as the gateway, by the standard OTEL_* variables; without an endpoint, nothing is sent nor changed:
// OTEL_EXPORTER_OTLP_ENDPOINT (http://collector:4318) or OTEL_EXPORTER_OTLP_TRACES_ENDPOINT (whole),
// OTEL_EXPORTER_OTLP_HEADERS or OTEL_EXPORTER_OTLP_TRACES_HEADERS, OTEL_SERVICE_NAME (data-gateway-ide),
// OTEL_RESOURCE_ATTRIBUTES, OTEL_TRACES_SAMPLER, OTEL_TRACES_SAMPLER_ARG, OTEL_TRACES_EXPORTER=none, OTEL_SDK_DISABLED=true.
//
// A span has the method, the gateway, the path and the status: never the query, the headers nor the body.
import { randomBytes } from 'node:crypto'

const CLIENT = 3
const ERROR = 2
const BATCH = { size: 512, queue: 2048, every: 5000, timeout: 10000 }

/** `a=1,b=2`, with its values encoded as in a URL */
const pairsOf = (text = '') => Object.fromEntries(text.split(',').flatMap(pair => {
	const at = pair.indexOf('=')
	if (at < 1) return []
	const value = pair.slice(at + 1).trim()
	try { return [[pair.slice(0, at).trim(), decodeURIComponent(value)]] } catch { return [[pair.slice(0, at).trim(), value]] }
}))

/** What the variables say, or undefined: nothing is sent */
export const settingsOf = (env) => {
	const base = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()
	const url = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim() || (base && `${base.replace(/\/+$/, '')}/v1/traces`)
	if (!url || env.OTEL_SDK_DISABLED?.toLowerCase() === 'true' || env.OTEL_TRACES_EXPORTER?.trim() === 'none') return undefined
	const sampler = env.OTEL_TRACES_SAMPLER?.trim() || 'parentbased_always_on'
	const arg = Number(env.OTEL_TRACES_SAMPLER_ARG?.trim() || 1)
	const ratio = sampler.endsWith('always_off') ? 0 : sampler.endsWith('traceidratio') && arg >= 0 && arg <= 1 ? arg : 1
	const resource = { ...pairsOf(env.OTEL_RESOURCE_ATTRIBUTES) }
	resource['service.name'] = env.OTEL_SERVICE_NAME?.trim() || resource['service.name'] || 'data-gateway-ide'
	return { url, headers: pairsOf(env.OTEL_EXPORTER_OTLP_TRACES_HEADERS ?? env.OTEL_EXPORTER_OTLP_HEADERS), resource, ratio, parentBased: sampler.startsWith('parentbased_') }
}

/** By the id of the trace, as the SDK of the gateway: with the same ratio, both keep the same traces */
export const keeps = (traceId, ratio) => ratio >= 1 || (BigInt(`0x${traceId.slice(16)}`) >> 1n) < BigInt(Math.floor(ratio * 2 ** 63))

const parentOf = (text) => {
	const match = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})/.exec(text ?? '')
	if (!match || /^0+$/.test(match[1]) || /^0+$/.test(match[2])) return undefined
	return { traceId: match[1], spanId: match[2], sampled: (parseInt(match[3], 16) & 1) === 1 }
}

/** The path as the name of a span: an id in it would make a name for each one */
export const nameOf = (method, pathname) => `${method} ${pathname.split('/').map(part => /^\d+$|^[0-9a-f-]{16,}$/i.test(part) ? '{id}' : part).join('/')}`

const attributesOf = (values) => Object.entries(values).filter(([, value]) => value !== undefined)
	.map(([key, value]) => ({ key, value: Number.isInteger(value) ? { intValue: String(value) } : { stringValue: String(value) } }))

const nano = (ms) => String(BigInt(Math.round(ms * 1000)) * 1000n)

/** Sends the spans in groups. The collector down never stops the IDE: they are dropped, and it is said once */
const exporterOf = ({ url, headers, resource }, version) => {
	let queue = []
	let timer
	let failing = false
	const post = async (spans) => {
		const body = { resourceSpans: [{ resource: { attributes: attributesOf(resource) }, scopeSpans: [{ scope: { name: 'data-gateway-ide', version }, spans }] }] }
		try {
			const answer = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(BATCH.timeout) })
			await answer.arrayBuffer()
			if (!answer.ok) throw new Error(`it answers ${answer.status}`)
			failing = false
		} catch (error) {
			if (!failing) console.warn(`[data-gateway-ide] the traces can't be sent to ${new URL(url).origin}: ${error.cause?.code ?? error.message}`)
			failing = true
		}
	}
	const flush = async () => {
		clearTimeout(timer)
		timer = undefined
		const spans = queue
		queue = []
		for (let i = 0; i < spans.length; i += BATCH.size) await post(spans.slice(i, i + BATCH.size))
	}
	const add = (span) => {
		if (queue.length >= BATCH.queue) return
		queue.push(span)
		if (queue.length === BATCH.size) flush()
		else timer ??= setTimeout(flush, BATCH.every).unref()
	}
	return { add, flush }
}

const NONE = { start: ({ traceparent }) => ({ traceparent, end: () => undefined }), flush: async () => undefined }

/**
 * The tracer of the backend. `start` gives the `traceparent` for the gateway and `end`, once, with the status it
 * answered or the error of not reaching it.
 */
export const tracerOf = (env, version = '') => {
	const settings = settingsOf(env)
	if (!settings) return NONE
	try { new URL(settings.url) } catch {
		console.warn('[data-gateway-ide] the endpoint of the traces (OTEL_EXPORTER_OTLP_ENDPOINT) is not a URL: none are sent')
		return NONE
	}
	const exporter = exporterOf(settings, version)
	const start = ({ method, url, traceparent }) => {
		const given = parentOf(traceparent)
		const traceId = given?.traceId ?? randomBytes(16).toString('hex')
		const spanId = given?.spanId ?? randomBytes(8).toString('hex')
		const sampled = keeps(traceId, settings.ratio) && (!settings.parentBased || given?.sampled !== false)
		const at = performance.timeOrigin + performance.now()
		let ended = false
		const end = ({ status, error } = {}) => {
			if (ended || !sampled) return
			ended = true
			exporter.add({
				traceId,
				spanId,
				name: nameOf(method, url.pathname),
				kind: CLIENT,
				startTimeUnixNano: nano(at),
				endTimeUnixNano: nano(performance.timeOrigin + performance.now()),
				attributes: attributesOf({
					'http.request.method': method,
					'http.response.status_code': status,
					'server.address': url.hostname,
					'server.port': Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
					'url.scheme': url.protocol.slice(0, -1),
					'url.path': url.pathname,
					'error.type': error ?? (status >= 400 ? String(status) : undefined)
				}),
				status: error || status >= 400 ? { code: ERROR, ...(error ? { message: error } : {}) } : {}
			})
		}
		return { traceparent: `00-${traceId}-${spanId}-${sampled ? '01' : '00'}`, end }
	}
	return { start, flush: exporter.flush }
}
