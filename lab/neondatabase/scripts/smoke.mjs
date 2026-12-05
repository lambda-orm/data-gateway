#!/usr/bin/env node
// The smoke test of the lab (PLAN.md §4, F1): the gateway answers, the schema employees reads its tables and
// relations, and the views do what they say (the reader of the directory doesn't see the salaries). The same in Docker
// (make local-test) and in Kubernetes (make status, through a port-forward). Node ≥ 18, no dependencies.
//   node scripts/smoke.mjs <url of the http transport>    with LAB_ADMIN_KEY and LAB_READER_KEY in the environment
const url = process.argv[2]
const { LAB_ADMIN_KEY: admin, LAB_READER_KEY: reader } = process.env
if (!url || !admin || !reader) {
	console.error('usage: LAB_ADMIN_KEY=… LAB_READER_KEY=… node smoke.mjs <url>')
	process.exit(2)
}

const execute = async (key, query) => {
	const res = await fetch(`${url}/employees/execute`, {
		method: 'POST',
		headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' },
		body: JSON.stringify({ query })
	})
	const text = await res.text()
	let body
	try { body = JSON.parse(text) } catch { body = text }
	return { status: res.status, body }
}

let failed = 0
const check = async (name, key, query, expect) => {
	const { status, body } = await execute(key, query)
	let ok = false
	try { ok = expect(status, body) } catch { ok = false }
	if (ok) console.log(`ok   ${name}`)
	else {
		failed++
		console.log(`FAIL ${name} (status ${status}): ${JSON.stringify(body).slice(0, 400)}`)
	}
}

for (let i = 0; ; i++) {
	try {
		const res = await fetch(`${url}/health`)
		if (res.ok) { console.log(`health: ${(await res.text()).slice(0, 200)}`); break }
	} catch { /* not yet */ }
	if (i === 60) { console.log(`FAIL ${url}/health doesn't answer`); process.exit(1) }
	await new Promise(resolve => setTimeout(resolve, 2000))
}

await check('a page of employees', admin, 'Employees.page(1,10)',
	(s, b) => s === 200 && b.length === 10 && b[0].id === 10001)
await check('all the employees', admin, 'Employees.map(p => { count: count(p.id) })',
	(s, b) => s === 200 && Number(b[0].count) === 300024)
await check('the departments and their managers', admin, 'Departments.include(p => p.managers).sort(p => p.id)',
	(s, b) => s === 200 && b.length === 9 && b.reduce((n, d) => n + d.managers.length, 0) === 24)
await check('an employee with its salaries, titles and departments', admin,
	'Employees.filter(p => p.id == 10001).include(p => [p.salaries, p.titles, p.departments.include(q => q.department)])',
	(s, b) => s === 200 && b[0].salaries.length === 17 && b[0].departments[0].department.name === 'Development')
await check('employees by department', admin,
	'DepartmentEmployees.map(p => { department: p.department.name, employees: count(p.employeeId) }).sort(p => desc(p.employees))',
	(s, b) => s === 200 && b.length === 9 && b[0].department === 'Development')
await check('the reader reads the directory', reader, 'Titles.filter(p => p.employeeId == 10001)',
	(s, b) => s === 200 && b.length >= 1)
await check('the reader doesn\'t read the salaries', reader, 'Salaries.page(1,1)',
	s => s === 403)

process.exit(failed ? 1 : 0)
