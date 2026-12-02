// What the source view (docs/SOURCE.md) needs of λORM on a database made outside it, with a sparse mapping: found missing
// in @lambdaorm/lib 5.1 (C1–C7) and 5.3 (C8, C9), fixed in core and released in 5.2 and 5.4 (core docs/info/FEATURES.md
// §25 and §28). Kept as the gateway's own check of what it relies on. On a real PostgreSQL: DATA_GATEWAY_TEST_POSTGRES (see commands.test.ts);
// skipped without it.
import { Orm } from '@lambdaorm/lib'
import { Client } from 'pg'
import fs from 'fs'
import os from 'os'
import path from 'path'

const POSTGRES = process.env.DATA_GATEWAY_TEST_POSTGRES

;(POSTGRES ? describe : describe.skip)('λORM for the source view (PostgreSQL)', () => {
	const connection = { ...JSON.parse(POSTGRES ?? '{}'), database: 'lambdaorm_pending' }
	let orm: Orm

	const schema = () => ({
		domain: {
			entities: [
				{ name: 'Customers', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer', required: true, autoIncrement: true }, { name: 'name', type: 'string', length: 80, required: true }, { name: 'phone', type: 'string', length: 20 }] },
				{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer', required: true, autoIncrement: true }, { name: 'customerId', type: 'integer' }], relations: [{ name: 'customer', from: 'customerId', entity: 'Customers', to: 'id' }] },
				// its table is not in the database, and its mapping is sparse (no entry: the table is the entity's name)
				{ name: 'Invoices', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer', required: true }] }
			]
		},
		infrastructure: {
			mappings: [{ name: 'main', entities: [{ name: 'Customers', mapping: 'customers' }, { name: 'Orders', mapping: 'orders', properties: [{ name: 'customerId', mapping: 'customer_id' }] }] }],
			sources: [{ name: 'main', dialect: 'PostgreSQL', mapping: 'main', connection }],
			stages: [{ name: 'default', sources: [{ name: 'main' }] }]
		}
	})

	beforeAll(async () => {
		const server = new Client(JSON.parse(POSTGRES!))
		await server.connect()
		try {
			await server.query('DROP DATABASE IF EXISTS lambdaorm_pending WITH (FORCE)')
			await server.query('CREATE DATABASE lambdaorm_pending')
		} finally { await server.end() }
		// a database made outside λORM (another tool, its own names for the constraints)
		const db = new Client(connection)
		await db.connect()
		try {
			await db.query(`CREATE TABLE customers (id SERIAL PRIMARY KEY, name VARCHAR(80) NOT NULL, tax_id VARCHAR(20));
				CREATE TABLE orders (id SERIAL PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), placed_at TIMESTAMPTZ(3))`)
		} finally { await db.end() }
		orm = new Orm()
		await orm.init(schema() as any, true)
	}, 60000)
	afterAll(() => orm?.end())

	const pulled = async (options: object = {}) => {
		const s: any = await orm.stage.pull({ stage: 'default', dryRun: true, ...options } as any)
		return { entity: (name: string) => s.domain.entities.find((e: any) => e.name === name), mapping: (name: string) => s.infrastructure.mappings[0].entities.find((e: any) => e.name === name), schema: s }
	}

	// C1: the new property taxId (column tax_id) comes without its mapping when the entity's mapping lists no properties
	// (match.ts upsertProperties: currentEntityMapping.properties?.push on undefined): the model would read a column taxId
	test('C1 pull: a new column of an entity whose mapping lists no properties keeps its column name', async () => {
		const { entity, mapping } = await pulled({ removeProperties: true })
		expect(entity('Customers').properties.map((p: any) => p.name)).toContain('taxId')
		expect(mapping('Customers').properties).toEqual(expect.arrayContaining([{ name: 'taxId', mapping: 'tax_id' }]))
	})

	// C2: fetch says Invoices is "missing in the database"; pull with removeEntities leaves it, because it only removes
	// entities listed in the mapping (a sparse mapping has no entry for it)
	test('C2 pull with removeEntities: an entity of a sparse mapping whose table is not in the database goes away', async () => {
		const differences = (await orm.stage.fetch({ stage: 'default' }) as any)[0].entities.find((e: any) => e.name === 'Invoices')?.differences
		expect(differences).toEqual(['missing in the database'])
		const { entity } = await pulled({ removeEntities: true })
		expect(entity('Invoices')).toBeUndefined()
	})

	// C3: LAMBDAORM_FEATURES.md §24 (S2) says dbType is as the database names it, "varchar, int4, timestamptz"; PostgreSQL
	// gives information_schema's data_type: "character varying", "integer", "timestamp with time zone" (the IDE shows
	// varchar(80), timestamptz(3): udt_name, and the precision of a time)
	test('C3 read: the native type of PostgreSQL is its short name (udt_name)', async () => {
		const customers = (await orm.stage.read({ stage: 'default' }))[0].entities!.find(e => e.mapping === 'customers')!
		expect(customers.properties!.find(p => p.mapping === 'name')).toMatchObject({ dbType: 'varchar', length: 80 })
	})

	// C4: the diagram of a source marks each property (missing, extra, differs) and shows both values: fetch answers each
	// difference as data in `diff`, next to the texts of `differences`
	test('C4 fetch: each difference as data (what, which column or property, the database and the model)', async () => {
		const customers = (await orm.stage.fetch({ stage: 'default' }) as any)[0].entities.find((e: any) => e.name === 'Customers')
		expect(customers.diff).toEqual(expect.arrayContaining([
			expect.objectContaining({ kind: 'column', name: 'tax_id', state: 'missing in the model' }),
			expect.objectContaining({ kind: 'column', property: 'phone', state: 'missing in the database' })
		]))
		expect(customers.differences).toContain('column tax_id missing in the model')
	})

	// C5: S9 says drop plans from the database, with only the FKs it has; here the FK of orders is orders_customer_id_fkey
	// (not λORM's), and drop still names orders_customer_FK (IF EXISTS: harmless) and first sets customer_id to null in
	// every row of a table it then drops
	test('C5 drop: the constraints the database has, by their names; no update of a table it drops', async () => {
		const sentences = await orm.stage.drop({ stage: 'default', entities: ['Orders'] }).sentence() as unknown as string[]
		expect(sentences.join('\n')).not.toMatch(/orders_customer_FK/)
		expect(sentences.join('\n')).not.toMatch(/^UPDATE orders/m)
	})

	// C6: pull's default (removeEntities, removeProperties, removeRelations: true) is the default of the whole options
	// argument: pull({ stage }) (the CLI, the gateway before) removes nothing, so the "pull fixes" of §24 never happen
	test('C6 pull({ stage }): what the database doesn\'t have any more goes away by default', async () => {
		const { entity } = await pulled()
		expect(entity('Customers').properties.map((p: any) => p.name)).not.toContain('phone')
	})

	// C7: the properties step of Pull: some columns of a table, the names of new entities and properties, a prefix left
	// out, by the names the database has
	test('C7 pull: some columns, given names, a table prefix', async () => {
		const db = new Client(connection)
		await db.connect()
		try {
			await db.query('CREATE TABLE IF NOT EXISTS cmn_regions (id SERIAL PRIMARY KEY, label VARCHAR(40)); CREATE TABLE IF NOT EXISTS legacy_notes (id SERIAL PRIMARY KEY, body TEXT)')
		} finally { await db.end() }
		const { entity, mapping } = await pulled({
			entities: ['customers', 'legacy_notes', 'cmn_regions'],
			columns: { customers: ['tax_id'] },
			names: { legacy_notes: 'Notes', 'legacy_notes.body': 'text' },
			tablePrefix: 'cmn_'
		})
		// only tax_id: phone (gone from the database) stays
		expect(entity('Customers').properties.map((p: any) => p.name)).toEqual(expect.arrayContaining(['taxId', 'phone']))
		expect(entity('Notes').properties.map((p: any) => p.name)).toContain('text')
		expect(mapping('Notes')).toMatchObject({ mapping: 'legacy_notes' })
		expect(entity('Regions')).toBeDefined()
	})

	// C8: the gateway writes the lambdaORM.yaml itself (keeping its comments and order): pull with write: false updates
	// the model and orm_state and leaves the file to the caller (lambdaOrmAdapter.pull); dryRun writes neither
	test('C8 pull without writing the schema file: the model and orm_state updated, the file untouched', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lambdaorm-c8-'))
		const file = path.join(dir, 'lambdaORM.yaml')
		fs.writeFileSync(file, JSON.stringify(schema()))
		const before = fs.readFileSync(file, 'utf8')
		const own = new Orm()
		await own.init(file, true)
		try {
			await own.stage.pull({ stage: 'default', write: false })
			expect(fs.readFileSync(file, 'utf8')).toBe(before)
			expect(own.state.originalSchema.domain!.entities.find(e => e.name === 'Customers')!.properties!.map(p => p.name)).toContain('taxId')
		} finally { await own.end() }
	})

	// C9: the properties step of Pull chooses, among the differences of an entity, which to take: a new column, a changed
	// one, and a property whose column is gone (listed in columns: removed; not listed: kept)
	test('C9 pull with columns: a listed column that is gone removes its property, one not listed stays', async () => {
		const { entity } = await pulled({ columns: { customers: ['phone'] } })
		expect(entity('Customers').properties.map((p: any) => p.name)).not.toContain('phone')
		const kept = await pulled({ columns: { customers: ['tax_id'] } })
		expect(kept.entity('Customers').properties.map((p: any) => p.name)).toEqual(expect.arrayContaining(['phone', 'taxId']))
	})

	// C10 (open in core, docs/pending/GATEWAY_PENDINGS.md): the structure of a source says which schema of the database it
	// read (P21 of docs/SOURCE.md: the schema is part of the connection of the source; the gateway answers dbSchema).
	// read() doesn't say it, so the IDE can't show it. Expected: each mapping read with its schema (the name is core's;
	// `dbSchema` here)
	test.failing('C10 read: which schema of the database it read', async () => {
		const [mapping] = await orm.stage.read({ stage: 'default' }) as any[]
		expect(mapping.dbSchema).toBe('public')
	})
})
