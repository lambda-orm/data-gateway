// The rows of each table of a loaded database against those of TPC-H, and its size.
//   npx tsx data/scripts/verify.ts --sf 10
import { Client } from 'pg'
import { PG, TABLES, database, expectedRows, scaleFactor } from './db'

export interface Verification { ok: boolean, tables: Record<string, { rows: number, expected: number, ok: boolean }>, sizeMb: number }

export async function verify (sf: number): Promise<Verification> {
	const client = new Client({ ...PG, database: database(sf) })
	await client.connect()
	try {
		const expected = expectedRows(sf)
		const tables: Verification['tables'] = {}
		for (const table of TABLES) {
			const rows = Number((await client.query(`select count(*) as count from ${table}`)).rows[0].count)
			const { rows: want, tolerance } = expected[table]
			tables[table] = { rows, expected: want, ok: Math.abs(rows - want) <= want * tolerance }
		}
		const size = Number((await client.query('select pg_database_size(current_database()) as size')).rows[0].size)
		return { ok: Object.values(tables).every(p => p.ok), tables, sizeMb: Math.round(size / 1024 / 1024) }
	} finally {
		await client.end()
	}
}

if (require.main === module) {
	const sf = scaleFactor()
	verify(sf).then(result => {
		console.table(result.tables)
		console.log(`${database(sf)}: ${result.sizeMb} MB, ${result.ok ? 'ok' : 'NOT what TPC-H gives'}`)
		if (!result.ok) process.exitCode = 1
	}).catch(error => {
		console.error(error.message)
		process.exitCode = 1
	})
}
