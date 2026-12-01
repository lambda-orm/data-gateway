// What the source view (docs/SOURCE.md) found missing or wrong in λORM (@lambdaorm/lib 5.1.0), to fix in core and
// release (docs/SOURCE_PLAN.md, "Pendientes de core", C1–C6). Each test says what λORM should do: test.failing while it
// doesn't, so a release that fixes it fails here, and the test becomes a plain test (and the gateway drops what it
// does meanwhile). On a real PostgreSQL: DATA_GATEWAY_TEST_POSTGRES (see commands.test.ts); skipped without it.
import { Orm } from '@lambdaorm/lib'
import { Client } from 'pg'

const POSTGRES = process.env.DATA_GATEWAY_TEST_POSTGRES

;(POSTGRES ? describe : describe.skip)('pending in λORM for the source view (PostgreSQL)', () => {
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
	test.failing('C1 pull: a new column of an entity whose mapping lists no properties keeps its column name', async () => {
		const { entity, mapping } = await pulled({ removeProperties: true })
		expect(entity('Customers').properties.map((p: any) => p.name)).toContain('taxId')
		expect(mapping('Customers').properties).toEqual(expect.arrayContaining([{ name: 'taxId', mapping: 'tax_id' }]))
	})

	// C2: fetch says Invoices is "missing in the database"; pull with removeEntities leaves it, because it only removes
	// entities listed in the mapping (a sparse mapping has no entry for it)
	test.failing('C2 pull with removeEntities: an entity of a sparse mapping whose table is not in the database goes away', async () => {
		const differences = (await orm.stage.fetch({ stage: 'default' }) as any)[0].entities.find((e: any) => e.name === 'Invoices')?.differences
		expect(differences).toEqual(['missing in the database'])
		const { entity } = await pulled({ removeEntities: true })
		expect(entity('Invoices')).toBeUndefined()
	})

	// C3: LAMBDAORM_FEATURES.md §24 (S2) says dbType is as the database names it, "varchar, int4, timestamptz"; PostgreSQL
	// gives information_schema's data_type: "character varying", "integer", "timestamp with time zone" (the IDE shows
	// varchar(80), timestamptz(3): udt_name, and the precision of a time)
	test.failing('C3 read: the native type of PostgreSQL is its short name (udt_name)', async () => {
		const customers = (await orm.stage.read({ stage: 'default' }))[0].entities!.find(e => e.mapping === 'customers')!
		expect(customers.properties!.find(p => p.mapping === 'name')).toMatchObject({ dbType: 'varchar', length: 80 })
	})

	// C4: fetch's differences are text; the diagram of a source marks each property (missing, extra, differs) and shows
	// both values: it needs them as data, e.g. { kind: 'column', name: 'tax_id', property?: 'taxId', state: 'missing in
	// the model' | 'missing in the database' | 'differs', database?: 'string(20)', model?: … }, next to the text
	test.failing('C4 fetch: each difference as data (what, which column or property, the database and the model)', async () => {
		const customers = (await orm.stage.fetch({ stage: 'default' }) as any)[0].entities.find((e: any) => e.name === 'Customers')
		expect(customers.differences).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'column', name: 'tax_id', state: 'missing in the model' })]))
	})

	// C5: S9 says drop plans from the database, with only the FKs it has; here the FK of orders is orders_customer_id_fkey
	// (not λORM's), and drop still names orders_customer_FK (IF EXISTS: harmless) and first sets customer_id to null in
	// every row of a table it then drops
	test.failing('C5 drop: the constraints the database has, by their names; no update of a table it drops', async () => {
		const sentences = await orm.stage.drop({ stage: 'default', entities: ['Orders'] }).sentence() as unknown as string[]
		expect(sentences.join('\n')).not.toMatch(/orders_customer_FK/)
		expect(sentences.join('\n')).not.toMatch(/^UPDATE orders/m)
	})

	// C6: pull's default (removeEntities, removeProperties, removeRelations: true) is the default of the whole options
	// argument: pull({ stage }) (the CLI, the gateway before) removes nothing, so the "pull fixes" of §24 never happen
	test.failing('C6 pull({ stage }): what the database doesn\'t have any more goes away by default', async () => {
		const { entity } = await pulled()
		expect(entity('Customers').properties.map((p: any) => p.name)).not.toContain('phone')
	})
})
