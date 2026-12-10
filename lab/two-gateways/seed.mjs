// The data of northwind (packages/conformance/data.json), once: through the REST API of the Node gateway, when the
// database has no category yet (compose.yaml, service seed).
import fs from 'node:fs'

const api = process.env.SEED_API
const headers = { 'X-Api-Key': process.env.SEED_KEY, 'Content-Type': 'application/json' }
for (let i = 0; ; i++) {
	const schemas = await fetch(`${api}/schemas`).then(r => r.json()).catch(() => [])
	if (schemas.some?.(s => s.path === 'northwind' && s.status === 'ready')) break
	if (i === 120) throw new Error(`northwind is not ready at ${api}`)
	await new Promise(resolve => setTimeout(resolve, 1000))
}
const count = await fetch(`${api}/northwind/execute`, { method: 'POST', headers, body: JSON.stringify({ query: 'Categories.map(p => ({ n: count(1) }))' }) }).then(r => r.json())
if (count?.[0]?.n > 0) {
	console.log(`northwind has data (${count[0].n} categories): left as it is`)
	process.exit(0)
}
const answer = await fetch(`${api}/northwind/stages/default/import`, { method: 'POST', headers, body: fs.readFileSync('/data/northwind.json') })
if (answer.status !== 204) throw new Error(`the import answered ${answer.status}: ${(await answer.text()).slice(0, 600)}`)
console.log('northwind is ready')
