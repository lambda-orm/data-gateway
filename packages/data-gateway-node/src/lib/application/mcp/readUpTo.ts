import { ExecuteRequest, DataGatewayPort, RequestContext } from '../ports/input/dataGatewayPort'
import { TruncatedRows } from './resultSerializer'

const decoder = new TextDecoder()

/**
 * A query of an agent with the most rows it gets (mcp.maxRows, PERFORMANCE.md PF8 and PF9): a read goes in streaming,
 * in batches of maxRows + 1, and stops as soon as it has more than maxRows (λORM closes its cursor): the cut of
 * limitRows ({ rows, truncated, … }, what the clients know) without reading the rest. What can't be read in streaming
 * (a write, a query across sources) runs with execute, and limitRows cuts it after.
 */
export const readUpTo = async (gateway: DataGatewayPort, ctx: RequestContext, request: ExecuteRequest, maxRows: number): Promise<unknown> => {
	const options = typeof request.options === 'string' ? JSON.parse(request.options) : { ...(request.options ?? {}) }
	let stream
	try {
		stream = await gateway.stream(ctx, { ...request, options: { ...options, batchSize: maxRows + 1 } })
	} catch (error: any) {
		if (error?.name === 'StreamNotSupportedError') return gateway.execute(ctx, request)
		throw error
	}
	const rows: unknown[] = []
	let ended = false
	try {
		while (rows.length <= maxRows) {
			const batch = await stream.next()
			if (!batch) {
				ended = true
				break
			}
			const text = decoder.decode(batch.json)
			for (const line of text.split('\n')) if (line) rows.push(JSON.parse(line))
		}
	} catch (error: any) {
		// λORM refuses it at its first batch (across sources, a transformation): as execute
		if (error?.name === 'StreamNotSupportedError' && rows.length === 0) return gateway.execute(ctx, request)
		throw error
	} finally {
		if (!ended) await stream.cancel().catch(() => undefined)
	}
	if (rows.length <= maxRows) return rows
	const truncated: TruncatedRows = {
		rows: rows.slice(0, maxRows),
		truncated: true,
		returned: maxRows,
		total: maxRows + 1,
		atLeast: true,
		hint: `The result has more than ${maxRows} rows and was cut to ${maxRows}. Use .page(1, ${maxRows}) (or a smaller page), aggregate with map/count, or filter the query more.`
	}
	return truncated
}
