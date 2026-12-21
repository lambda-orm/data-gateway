// The queries of the concurrency lab (README.md): each a query of λORM and the values of one call, different every time
// (another product, another page, another customer). `sizes` are the rows of the seed (seed.mjs).
let nextOrder = 10_000_000 + Math.floor(Math.random() * 1_000_000) * 100
const pick = n => 1 + Math.floor(Math.random() * n)
const words = ['alpha', 'bravo', 'delta', 'echo', 'kilo', 'lima', 'nova', 'orbit', 'pixel', 'quartz', 'river', 'solar', 'terra', 'umbra', 'vector', 'zenith']

export const scenarios = {
	// one row by its key
	point: s => ['Products.filter(p => p.id == id)', { id: pick(s.products) }],
	// a page of one table, sorted
	page: s => ['Products.sort(p => p.name).page(page, 50)', { page: pick(Math.floor(s.products / 50)) }],
	// five lists per row: what took more connections than the pool had (λORM L65)
	wide: s => ['Products.filter(p => p.categoryId == category).include(p => [p.category, p.supplier, p.tags, p.features, p.images]).page(1, 50)', { category: pick(s.categories) }],
	// lists of lists: the orders of a customer, their lines, each line's product with its category and tags
	deep: s => ['Orders.filter(p => p.customerId == customer).include(p => [p.customer, p.lines.include(l => l.product.include(x => [x.category, x.tags]))])', { customer: pick(s.customers) }],
	// a whole table grouped
	aggregate: () => ['Orders.map(p => ({ customerId: p.customerId, orders: count(p.id), total: sum(p.total) })).sort(p => desc(sum(p.total))).page(1, 20)', {}],
	// a text search
	search: () => ['Customers.filter(p => p.name.includes(term)).page(1, 20)', { term: words[pick(words.length) - 1] }],
	// a new order with its lines
	insert: s => {
		const id = nextOrder++
		const lines = [1, 2, 3].map(position => ({ orderId: id, position, productId: pick(s.products), quantity: pick(5), price: 10 }))
		return ['Orders.insert().include(p => p.lines)', { id, customerId: pick(s.customers), orderedAt: new Date().toISOString(), total: 30 * lines.length, lines }]
	},
	// one column of one row
	update: s => ['Products.update(p => ({ stock: stock })).filter(p => p.id == id)', { id: pick(s.products), stock: pick(500) }]
}

export const mixes = {
	all: Object.keys(scenarios),
	reads: ['point', 'page', 'wide', 'deep', 'aggregate', 'search'],
	includes: ['wide', 'deep'],
	writes: ['insert', 'update']
}
