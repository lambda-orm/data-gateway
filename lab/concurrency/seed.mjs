// The data of the concurrency lab (README.md), through the gateway's REST: categories, suppliers, products with their
// tags, features and images, customers and orders with their lines. Always the same data for the same scale.
//   node seed.mjs [--url http://127.0.0.1:19490/shop] [--scale 1]
// --scale 1: 20 categories, 50 suppliers, 2 000 products, 1 000 customers, 5 000 orders (3 lines each).
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:19490/shop' }, scale: { type: 'string', default: '1' } } })
const KEY = 'concurrency-lab-key'
const scale = Number(args.scale)
const sizes = { categories: 20, suppliers: 50, products: Math.round(2000 * scale), customers: Math.round(1000 * scale), orders: Math.round(5000 * scale) }

// a pseudo-random sequence of its own: the same data every time
let seed = 42
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = n => 1 + Math.floor(random() * n)
const words = ['alpha', 'bravo', 'delta', 'echo', 'kilo', 'lima', 'nova', 'orbit', 'pixel', 'quartz', 'river', 'solar', 'terra', 'umbra', 'vector', 'zenith']
const name = (parts = 2) => Array.from({ length: parts }, () => words[pick(words.length) - 1]).join(' ')
const countries = ['ESP', 'ARG', 'PER', 'GTM', 'MEX', 'CHL']

async function execute (query, data) {
	const res = await fetch(`${args.url}/execute`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-api-key': KEY },
		body: JSON.stringify({ query, data })
	})
	if (!res.ok) throw new Error(`${query}: ${res.status} ${(await res.text()).slice(0, 500)}`)
	return res.json()
}

async function insert (query, rows, label) {
	for (let i = 0; i < rows.length; i += 500) await execute(query, rows.slice(i, i + 500))
	console.log(`${label}: ${rows.length}`)
}

const range = n => Array.from({ length: n }, (_, i) => i + 1)
await insert('Categories.bulkInsert()', range(sizes.categories).map(id => ({ id, name: `${name(1)} ${id}` })), 'categories')
await insert('Suppliers.bulkInsert()', range(sizes.suppliers).map(id => ({ id, name: `${name()} ${id}`, country: countries[id % countries.length] })), 'suppliers')
const products = range(sizes.products).map(id => ({
	id,
	name: `${name()} ${id}`,
	categoryId: pick(sizes.categories),
	supplierId: pick(sizes.suppliers),
	price: Math.round(random() * 100000) / 100,
	stock: pick(500),
	tags: [...new Set(range(3).map(() => words[pick(words.length) - 1]))].map(tag => ({ productId: id, tag })),
	features: range(4).map(n => ({ productId: id, name: `feature${n}`, value: name(3) })),
	images: range(2).map(position => ({ productId: id, position, url: `https://img.example/${id}/${position}.jpg` }))
}))
await insert('Products.bulkInsert().include(p => [p.tags, p.features, p.images])', products, 'products')
await insert('Customers.bulkInsert()', range(sizes.customers).map(id => ({ id, name: `${name()} ${id}`, country: countries[id % countries.length] })), 'customers')
const day = 24 * 3600 * 1000
const orders = range(sizes.orders).map(id => {
	const lines = range(3).map(position => {
		const product = products[pick(sizes.products) - 1]
		return { orderId: id, position, productId: product.id, quantity: pick(5), price: product.price }
	})
	const total = Math.round(lines.reduce((s, l) => s + l.quantity * l.price, 0) * 100) / 100
	return { id, customerId: pick(sizes.customers), orderedAt: new Date(Date.UTC(2026, 0, 1) + pick(365) * day).toISOString(), total, lines }
})
await insert('Orders.bulkInsert().include(p => p.lines)', orders, 'orders')
