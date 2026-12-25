// The repositories of the Node client: the queries of λORM each method sends to the gateway (a fake transport).
import { DataGatewayClient, ReadRepository, Repository, WriteRepository, parseConnection } from '../../src/lib'
import { Args, Operation } from '../../src/lib/operations'
import { Transport } from '../../src/lib/transports/transport'

interface Customer { id?: number, name?: string, country?: string }
interface QryCustomer { id: number, name: string, country: string, orders: any }

/** a client whose transport keeps what it is asked and answers the rows given */
const clientOf = (rows: unknown = []) => {
	const calls: { operation: Operation, args: Args }[] = []
	const transport: Transport = {
		name: 'http',
		open: async () => undefined,
		close: async () => undefined,
		call: async (operation, args) => { calls.push({ operation, args }); return rows }
	}
	return { client: new DataGatewayClient(transport, parseConnection('http://gw/shop', {}, {})), calls }
}

describe('Repository', () => {
	test('list, with its filter and include as clauses of the query of the entity', async () => {
		const { client, calls } = clientOf([{ id: 1 }])
		const customers = new Repository<Customer, QryCustomer>('Customers', client)
		const country = 'ES'
		expect(await customers.list({ country }, p => p.country === country, p => p.orders)).toEqual([{ id: 1 }])
		expect(calls[0].operation).toBe('execute')
		expect(calls[0].args.query).toMatch(/^Customers\.filter\(.+country.+\)\.include\(.+orders\)$/)
		expect(calls[0].args.data).toEqual({ country: 'ES' })
	})

	test('the writes send the entity as the data of insert, update, merge, upsert, delete', async () => {
		const { client, calls } = clientOf(1)
		const customers = new Repository<Customer, QryCustomer>('Customers', client)
		await customers.insert({ name: 'Ana' })
		await customers.update({ id: 1, name: 'Ana' })
		await customers.merge({ id: 1 })
		await customers.upsert({ id: 1 })
		await customers.delete({ id: 1 })
		await customers.bulkInsert([{ name: 'A' }, { name: 'B' }])
		const deleted: number = await customers.bulkDelete([{ id: 1 }, { id: 2 }])
		expect(deleted).toBe(1)
		expect(calls.map(c => c.args.query)).toEqual(['Customers.insert()', 'Customers.update()', 'Customers.merge()', 'Customers.upsert()', 'Customers.delete()', 'Customers.bulkInsert()', 'Customers.bulkDelete()'])
		expect(calls[0].args.data).toEqual({ name: 'Ana' })
		expect(calls[5].args.data).toEqual([{ name: 'A' }, { name: 'B' }])
		expect(calls[6].args.data).toEqual([{ id: 1 }, { id: 2 }])
	})

	test('first and last: a row or null', async () => {
		expect(await new Repository('Customers', clientOf([{ id: 7 }]).client).first({})).toEqual({ id: 7 })
		expect(await new Repository('Customers', clientOf([]).client).last({})).toBeNull()
	})

	test('its stage and its view go in the options of every query', async () => {
		const { client, calls } = clientOf([])
		await new Repository('Customers', client, { stage: 'test', view: 'crm.sales' }).list({})
		expect(calls[0].args.options).toEqual({ stage: 'test', view: 'crm.sales' })
	})

	test('query(): the clauses of a Queryable, run on the gateway', async () => {
		const { client, calls } = clientOf([{ name: 'Ana' }])
		const customers = new Repository<Customer, QryCustomer>('Customers', client, { stage: 'test' })
		expect(await customers.query().filter(p => p.id === 1).map(p => p.name).execute({})).toEqual([{ name: 'Ana' }])
		expect(calls[0].args.query).toMatch(/^Customers\.filter\(.+\)\.map\(.+name\)$/)
		expect(calls[0].args.options).toEqual({ stage: 'test' })
		await customers.query().filter(p => p.id === 1).sentence()
		expect(calls[1]).toMatchObject({ operation: 'plan', args: { options: { stage: 'test' } } })
	})
})

describe('ReadRepository and WriteRepository', () => {
	test('a role that only reads has the methods that read; one that only writes, those that write', async () => {
		const { client, calls } = clientOf([])
		const read = new ReadRepository<Customer, QryCustomer>('Customers', client)
		const write = new WriteRepository<Customer, QryCustomer>('Customers', client)
		await read.list({})
		await write.insert({ name: 'Ana' })
		expect(calls.map(c => c.args.query)).toEqual(['Customers', 'Customers.insert()'])
		expect((read as any).insert).toBeUndefined()
		expect((write as any).list).toBeUndefined()
	})
})
