import { promisify } from 'util'
import zlib from 'zlib'
import { CompressionConfig } from '../../../domain/config/dataGatewayConfig'

export type ContentEncoding = 'br' | 'gzip'

const brotli = promisify(zlib.brotliCompress)
const gzip = promisify(zlib.gzip)

/**
 * The encoding of an answer by the Accept-Encoding of its request: br before gzip, never one with q=0; `*` accepts
 * both. Without the header, none (the answer goes as it is).
 */
export const chooseEncoding = (accept: string | string[] | undefined): ContentEncoding | undefined => {
	const header = Array.isArray(accept) ? accept.join(',') : accept
	if (!header) return undefined
	const quality = new Map<string, number>()
	for (const part of header.split(',')) {
		const [name, ...params] = part.trim().toLowerCase().split(';')
		if (!name) continue
		const q = params.map(p => p.trim()).find(p => p.startsWith('q='))
		const value = q ? Number(q.slice(2)) : 1
		quality.set(name, Number.isNaN(value) ? 0 : value)
	}
	const accepted = (encoding: ContentEncoding) => (quality.get(encoding) ?? quality.get('*') ?? 0) > 0
	if (accepted('br')) return 'br'
	if (accepted('gzip')) return 'gzip'
	return undefined
}

/**
 * Compresses in the thread pool of libuv, not in the thread of the transport, at the fastest levels (brotli 1, gzip 1):
 * a large JSON result still shrinks several times and the CPU it costs stays far below what serializing it costs
 * (PERFORMANCE.md PF7).
 */
export const compress = (body: Buffer, encoding: ContentEncoding): Promise<Buffer> => encoding === 'br'
	? brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
	: gzip(body, { level: 1 })

/** What an answer of this body is sent with: the encoding to use, or none (disabled, small, not accepted) */
export const encodingFor = (config: CompressionConfig | undefined, accept: string | string[] | undefined, bytes: number): ContentEncoding | undefined =>
	config?.enabled && bytes >= config.threshold ? chooseEncoding(accept) : undefined
