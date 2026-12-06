// node load.mjs <concurrency> <seconds>: small queries, prints requests done
import http from 'node:http'
const [c, secs] = process.argv.slice(2).map(Number)
const agent = new http.Agent({ keepAlive: true, maxSockets: c })
const end = Date.now() + secs * 1000; let done = 0, errors = 0
const post = id => new Promise(resolve => { const req = http.request('http://127.0.0.1:18080/employees/execute', { method: 'POST', agent, headers: { 'content-type': 'application/json' } }, res => { res.resume(); res.on('end', () => { if (res.statusCode === 200) done++; else errors++; resolve() }) }); req.on('error', () => { errors++; resolve() }); req.end(JSON.stringify({ query: 'Employees.filter(p => p.id == id).include(p => p.titles)', data: { id } })) })
await Promise.all(Array.from({ length: c }, async (_, k) => { let i = k; while (Date.now() < end) await post(10001 + (i++ % 1000)) }))
console.log(JSON.stringify({ done, errors })); agent.destroy()
