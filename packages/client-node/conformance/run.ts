// The conformance suite (packages/conformance) with this client: every case on the five transports, through
// the public API of the client. `npm run conformance` with the environment of the suite up.
import { connect, DataGatewayClient, GatewayError, Transaction } from '../src/lib'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore the runner of the suite is plain JavaScript
import { CONNECTIONS, check, collect, credentialOf, expectationOf, loadCases, resolve, rootOf, stepsOf } from '../../conformance/runner/index.mjs'

type Args = Record<string, any>
/** the transactions the cases began, by their id */
const transactions = new Map<string, Transaction>()
const tx = (id: string): Transaction => {
	const found = transactions.get(id)
	if (!found) throw new Error(`no transaction ${id} was begun`)
	return found
}
/** each operation of the cases as the public API of the client does it */
const OPERATIONS: Record<string, (c: DataGatewayClient, a: Args) => Promise<unknown>> = {
	execute: (c, a) => a.transaction ? tx(a.transaction).execute(a.query, a.data, a.options) : c.execute(a.query, a.data, a.options),
	executeScript: (c, a) => a.transaction ? tx(a.transaction).executeScript(a.script, a.data, a.options) : c.executeScript(a.script, a.data, a.options),
	transactionBegin: async c => { const begun = await c.begin(); transactions.set(begun.id, begun); return { id: begun.id } },
	transactionCommit: async (_c, a) => { await tx(a.id).commit(); return null },
	transactionRollback: async (_c, a) => { await tx(a.id).rollback(); return null },
	plan: (c, a) => c.plan(a.query, a.options),
	metadata: (c, a) => c.metadata(a.query),
	model: (c, a) => c.model(a.query),
	parameters: (c, a) => c.parameters(a.query),
	constraints: (c, a) => c.constraints(a.query),
	queries: c => c.queries(),
	query: (c, a) => c.query(a.name, a.data, a.options),
	schemaVersion: c => c.schema.version(),
	domain: c => c.schema.domain(),
	entities: c => c.schema.entities(),
	entity: (c, a) => c.schema.entity(a.entity),
	search: (c, a) => c.schema.search(a.text),
	describe: (c, a) => c.schema.describe(a.entities),
	enums: c => c.schema.enums(),
	enum: (c, a) => c.schema.enum(a.enum),
	sources: c => c.schema.sources(),
	source: (c, a) => c.schema.source(a.source),
	mappings: c => c.schema.mappings(),
	mapping: (c, a) => c.schema.mapping(a.mapping),
	stages: c => c.schema.stages(),
	stage: (c, a) => c.schema.stage(a.stage),
	views: c => c.schema.views(),
	stageExists: async (c, a) => ({ exists: await c.stage.exists(a.stage) }),
	stageExport: (c, a) => c.stage.export(a.stage),
	version: c => c.general.version(),
	health: c => c.general.health(),
	ping: c => c.general.ping(),
	schemas: c => c.general.schemas(),
	typings: c => c.schema.typings(),
	whoami: c => c.whoami(),
	files: c => c.files.list(),
	fileUpload: (c, a) => c.files.upload(a.entity, a.property, { name: a.name, type: a.type, size: a.size }),
	fileUrl: (c, a) => c.files.url(a.entity, a.property, a.key),
	// its batches in one list; take: stop once it has that many (the client stops the read in the gateway)
	stream: (c, a) => collect(c.streamBatches(a.query, a.data, a.options), a.take)
}

const main = async (): Promise<void> => {
	const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
	const transports: string[] = (arg('--transport') ?? Object.keys(CONNECTIONS).join(',')).split(',')
	const filter = arg('--case')
	const cases = loadCases().filter((c: any) => !filter || c.name.includes(filter))
	const failures: string[] = []
	let passed = 0
	for (const transport of transports) {
		const open: Record<string, DataGatewayClient> = {}
		const client = async (credential: string, root: boolean) => {
			const key = `${credential}${root ? ' /' : ''}`
			open[key] ??= await connect(root ? rootOf(CONNECTIONS[transport]) : CONNECTIONS[transport], credentialOf(credential))
			return open[key]
		}
		console.log(`\n${transport}  ${CONNECTIONS[transport]}`)
		for (const testCase of cases) {
			if (testCase.transports && !testCase.transports.includes(transport)) continue
			let problem: string | null = null
			try {
				const results: unknown[] = []
				for (const [i, step] of stepsOf(testCase).entries()) {
					const c = await client(testCase.credential ?? 'reader', testCase.root === true)
					const outcome: { result?: unknown, error?: GatewayError } = {}
					try {
						outcome.result = await OPERATIONS[step.operation](c, resolve(step.args ?? {}, results, transport))
					} catch (error) {
						if (!(error instanceof GatewayError)) throw error
						outcome.error = error
					}
					results.push(outcome.result)
					problem = check(expectationOf(step, transport, results), outcome)
					if (problem) { problem = `step ${i} (${step.operation}): ${problem}`; break }
				}
			} catch (error: any) {
				problem = `failed to run: ${error.message}`
			}
			if (problem) failures.push(`${transport} ${testCase.name}: ${problem}`)
			else passed++
			console.log(`  ${problem ? '✗' : '✓'} ${testCase.name}${problem ? `\n      ${problem}` : ''}`)
		}
		for (const c of Object.values(open)) await c.close()
	}
	// the subscriptions of the client (ws, docs/SUBSCRIPTIONS.md): a write reaches the subscription of its entity and the
	// one of a query that reads it
	if (transports.includes('ws') && !filter) {
		const problem = await subscriptions().catch((error: any) => `failed to run: ${error.message}`)
		if (problem) failures.push(`ws subscriptions: ${problem}`)
		else passed++
		console.log(`  ${problem ? '✗' : '✓'} subscriptions: an entity and a query${problem ? `\n      ${problem}` : ''}`)
	}
	console.log(`\n${passed} passed, ${failures.length} failed (${cases.length} cases × ${transports.length} transports, and the subscriptions)`)
	process.exit(failures.length ? 1 : 0)
}

const subscriptions = async (): Promise<string | undefined> => {
	const client = await connect(CONNECTIONS.ws, credentialOf('backend'))
	const name = `conformance client subscription ${Date.now()}`
	const events: any[] = []
	try {
		const entity = await client.subscribe({ entity: 'Categories' }, event => events.push(event))
		const query = await client.subscribe({ query: 'Categories.filter(p => p.name == name).map(p => p.name)', data: { name } }, event => events.push(event))
		if (!Array.isArray(query.result) || query.result.length !== 0) return `the first result of the query: ${JSON.stringify(query.result)}`
		await client.execute('Categories.insert()', { name })
		const end = Date.now() + 3000
		const arrived = () => events.some(e => e.type === 'data.changed' && e.subscription === entity.subscription) &&
			events.some(e => e.type === 'query.changed' && e.subscription === query.subscription && JSON.stringify(e.result) === JSON.stringify([{ name }]))
		while (!arrived() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50))
		await client.execute('Categories.delete().filter(p => p.name == name)', { name })
		await entity.unsubscribe()
		await query.unsubscribe()
		return arrived() ? undefined : `events: ${JSON.stringify(events)}`
	} finally {
		await client.close()
	}
}

main()
