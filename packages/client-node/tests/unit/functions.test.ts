// The functions of λORM in the lambdas of a query: typed here, written as λORM reads them (without what the compiler
// writes for an import), and never run in the client.
import { DataGatewayClient, Repository, cleanLambda, count, desc, parseConnection, round, avg, upper } from '../../src/lib'
import { Args, Operation } from '../../src/lib/operations'
import { Transport } from '../../src/lib/transports/transport'

interface Product { id?: number, name?: string, price?: number, categoryId?: number }
interface QryProduct { id: number, name: string, price: number, categoryId: number, category: { name: string } }

const clientOf = () => {
	const calls: { operation: Operation, args: Args }[] = []
	const transport: Transport = {
		name: 'http',
		open: async () => undefined,
		close: async () => undefined,
		call: async (operation, args) => { calls.push({ operation, args }); return [] }
	}
	return { client: new DataGatewayClient(transport, parseConnection('http://gw/shop', {}, {})), calls }
}

describe('the functions of λORM', () => {
	test('cleanLambda takes away what tsc and esbuild write for an import', () => {
		expect(cleanLambda('p => (0, functions_1.count)(p.id) > (0, import_lib.round)(x, 2)')).toBe('p => count(p.id) > round(x, 2)')
		expect(cleanLambda('model_1.Countries.filter(p => p.a_1 == __model_2.x)')).toBe('Countries.filter(p => p.a_1 == x)')
		expect(cleanLambda('p => p.address_1.street')).toBe('p => p.address_1.street')
	})

	test('in the clauses of a repository query, as the gateway reads them', async () => {
		const { client, calls } = clientOf()
		const products = new Repository<Product, QryProduct>('Products', client)
		const minimum = 10
		const query = products.query()
			.having(p => count(p.id) > minimum)
			.map(p => ({ category: upper(p.category.name), products: count(p.id), average: round(avg(p.price), 2) }))
			.sort(p => desc(p.products))
		const text = query.normalize()
		expect(text).toBe('Products.having(p => count(p.id) > minimum).map(p => ({ category: upper(p.category.name), products: count(p.id), average: round(avg(p.price), 2) })).sort(p => desc(p.products))')
		await query.execute({ minimum })
		expect(calls[0].args.query).toBe(text)
	})

	test('called outside a query, they say so', () => {
		expect(() => count(1)).toThrow(/function of λORM/)
	})
})
