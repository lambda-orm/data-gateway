// What the gateway needs of λORM beyond the source view, as seen using it (docs/pending/PENDINGS.md §2, checked on lib 5.4.0):
// on SQLjs in memory, and on PostgreSQL with DATA_GATEWAY_TEST_POSTGRES (see commands.test.ts). A test.failing is open
// in core (G1–G7 of core docs/pending/GATEWAY_PENDINGS.md): when core fixes it, it fails here and becomes a plain
// test, and the gateway drops what it does meanwhile.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { Orm } from '@lambdaorm/lib'
import { Client } from 'pg'

const POSTGRES = process.env.DATA_GATEWAY_TEST_POSTGRES
/** orm_state (the push of each run) out of the package */
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'lambdaorm-gateway-state-'))

const schema = (dialect: string, connection: unknown) => ({
	domain: {
		entities: [
			{
				name: 'Notes',
				primaryKey: ['id'],
				properties: [
					{ name: 'id', type: 'integer', required: true },
					{ name: 'body', type: 'text' },
					{ name: 'closedAt', type: 'dateTime' },
					{ name: 'context', type: 'string', length: 40 },
					{ name: 'placedAt', type: 'dateTime' }
				]
			}
		]
	},
	infrastructure: {
		paths: { state: STATE },
		mappings: [{ name: 'main' }],
		sources: [{ name: 'main', dialect, mapping: 'main', connection }],
		stages: [{ name: 'default', sources: [{ name: 'main' }] }]
	}
})

const SOURCES: [string, () => Promise<{ dialect: string, connection: unknown }>][] = [
	['SQLjs', async () => ({ dialect: 'SQLjs', connection: ':memory:' })],
	...(POSTGRES
		? [['PostgreSQL', async () => {
				const server = new Client(JSON.parse(POSTGRES))
				await server.connect()
				try {
					await server.query('DROP DATABASE IF EXISTS lambdaorm_gateway WITH (FORCE)')
					await server.query('CREATE DATABASE lambdaorm_gateway')
				} finally { await server.end() }
				return { dialect: 'PostgreSQL', connection: { ...JSON.parse(POSTGRES), database: 'lambdaorm_gateway' } }
			}] as [string, () => Promise<{ dialect: string, connection: unknown }>]]
		: [])
]

/** open in core (docs/pending/PENDINGS.md §2, core docs/pending/GATEWAY_PENDINGS.md): test.failing on these dialects */
const open = (...dialects: string[]) => (dialect: string) => dialects.includes(dialect) ? test.failing : test

describe.each(SOURCES)('λORM for the gateway on %s', (dialect, sourceOf) => {
	let orm: Orm
	beforeAll(async () => {
		const source = await sourceOf()
		orm = new Orm()
		await orm.init(schema(source.dialect, source.connection) as any, true)
		await orm.stage.push({ stage: 'default' }).execute()
		for (const row of [
			{ id: 1, body: 'a', placedAt: '2024-03-01T10:00:00.000Z' },
			{ id: 2, body: 'b', closedAt: '2026-11-26T10:00:00.000Z', placedAt: '2024-05-01T10:00:00.000Z' },
			{ id: 3, body: 'c', placedAt: '2025-01-01T10:00:00.000Z' }
		]) await orm.execute('Notes.insert()', row)
	}, 60000)
	afterAll(() => orm?.end())

	// PostgreSQL's bulkInsert writes a text property into the sentence as it comes, without quotes: it fails, and a value
	// with SQL in it runs as SQL
	open('PostgreSQL')(dialect)('G1 bulkInsert of a text property', async () => {
		await orm.execute('Notes.bulkInsert()', [{ id: 30, body: "it's" }, { id: 31, body: 'b) --' }])
		const rows = await orm.execute('Notes.filter(p => p.id >= 30 && p.id < 40).sort(p => p.id).map(p => p.body)')
		expect(rows.map((r: any) => r.body)).toEqual(["it's", 'b) --'])
	})

	// the gateway's state keeps JSON in text properties; one with a date inside came back as "Invalid DateTime"
	open('SQLjs', 'PostgreSQL')(dialect)('G2 a text with a date inside reads back as it was written', async () => {
		const body = JSON.stringify({ at: '2026-11-26T10:00:00.000Z' })
		await orm.execute('Notes.update(p => ({ body: body })).filter(p => p.id == id)', { id: 3, body })
		const [row] = await orm.execute('Notes.filter(p => p.id == id).map(p => p.body)', { id: 3 })
		expect(row.body).toBe(body)
	})

	// the gateway writes the page of a list into the text of the query (outboxDestinations.ts)
	open('SQLjs', 'PostgreSQL')(dialect)('G3 .page() takes variables', async () => {
		const rows = await orm.execute('Notes.sort(p => p.id).page(page, size)', { page: 1, size: 2 })
		expect(rows.map((r: any) => r.id)).toEqual([1, 2])
	})

	// the gateway writes isNull(p.revokedAt) (ormState.ts)
	open('SQLjs', 'PostgreSQL')(dialect)('G4 p.x == null finds the nulls', async () => {
		const rows = await orm.execute('Notes.filter(p => p.closedAt == null).sort(p => p.id).map(p => p.id)')
		expect(rows.map((r: any) => r.id)).toEqual([1, 3])
	})

	open('SQLjs', 'PostgreSQL')(dialect)('G5 a property named context arrives in the data of an insert', async () => {
		await orm.execute('Notes.insert()', { id: 10, body: 'ctx', context: 'mine' })
		const [row] = await orm.execute('Notes.filter(p => p.id == id).map(p => p.context)', { id: 10 })
		expect(row?.context).toBe('mine')
	})

	open('SQLjs', 'PostgreSQL')(dialect)('G6 year() in a map groups by the year', async () => {
		const rows = await orm.execute('Notes.filter(p => p.id < 4).map(p => ({ year: year(p.placedAt), n: count(1) })).sort(p => p.year)')
		expect(rows.map((r: any) => [Number(r.year), Number(r.n)])).toEqual([[2024, 2], [2025, 1]])
	})

	test('merge updates a row that is there and inserts one that is not', async () => {
		await orm.execute('Notes.merge()', { id: 1, body: 'merged' })
		await orm.execute('Notes.merge()', { id: 20, body: 'new' })
		const rows = await orm.execute('Notes.filter(p => p.id == 1 || p.id == 20).sort(p => p.id).map(p => p.body)')
		expect(rows.map((r: any) => r.body)).toEqual(['merged', 'new'])
	})
})

describe('λORM for the gateway on SQLjs with a file', () => {
	// the gateway's state on SQLjs with { file }: a write must be in the file without waiting for end() (a crash lost it)
	test.failing('G7 a write is in the file before end()', async () => {
		const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lambdaorm-sqljs-')), 'state.sqlite')
		const orm = new Orm()
		await orm.init(schema('SQLjs', { file }) as any, true)
		try {
			await orm.stage.push({ stage: 'default' }).execute()
			await orm.execute('Notes.insert()', { id: 1, body: 'kept' })
			const other = new Orm()
			await other.init(schema('SQLjs', { file }) as any, true)
			try {
				expect(await other.execute('Notes.map(p => p.body)')).toEqual([{ body: 'kept' }])
			} finally { await other.end() }
		} finally { await orm.end() }
	})
})
