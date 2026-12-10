// Loads TPC-H at a scale factor into its own database (tpch_sf<N>), once:
//   1. DuckDB generates the tables (`CALL dbgen(sf = N)`) and writes them as CSV in data/csv/sf<N>/
//   2. Postgres creates the database, the bare tables (data/sql/schema.sql) and COPY reads each CSV from /tpch (the
//      folder mounted read only by compose.yaml: the server reads the files, nothing passes through Node)
//   3. the keys and the indexes (data/sql/indexes.sql), VACUUM ANALYZE, the rows against TPC-H (verify.ts)
//   4. the CSV are deleted (--keep-csv keeps them), the mark lab_tpch says the database is complete
// A database with its mark is not loaded again (--force reloads it).
//   npx tsx data/scripts/setup.ts --sf 1 | 10 | 0.1 [--force] [--keep-csv]
import fs from 'fs'
import path from 'path'
import { Client } from 'pg'
import { DuckDBInstance } from '@duckdb/node-api'
import { CSV, LAB, PG, TABLES, database, scaleFactor } from './db'
import { verify } from './verify'

const sf = scaleFactor()
const force = process.argv.includes('--force')
const keepCsv = process.argv.includes('--keep-csv')
const db = database(sf)
const folder = `sf${String(sf).replace('.', '_')}`
const csvDir = path.join(CSV, folder)

const seconds = (start: number): number => Math.round((performance.now() - start) / 100) / 10
const log = (message: string): void => console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`)

async function loaded (): Promise<boolean> {
	const admin = new Client(PG)
	await admin.connect()
	try {
		const exists = (await admin.query('select 1 from pg_database where datname = $1', [db])).rowCount! > 0
		if (!exists) return false
	} finally { await admin.end() }
	const client = new Client({ ...PG, database: db })
	await client.connect()
	try {
		const mark = await client.query("select 1 from information_schema.tables where table_name = 'lab_tpch'")
		return mark.rowCount! > 0
	} finally { await client.end() }
}

async function generate (): Promise<void> {
	const complete = TABLES.every(table => fs.existsSync(path.join(csvDir, `${table}.csv`)))
	if (complete) {
		log(`the CSV of ${folder} are there: not generated again`)
		return
	}
	fs.mkdirSync(csvDir, { recursive: true })
	// a database file, not memory: SF=10 is ~10 GB of tables; deleted at the end
	const file = path.join(csvDir, 'tpch.duckdb')
	fs.rmSync(file, { force: true })
	fs.rmSync(`${file}.wal`, { force: true })
	const instance = await DuckDBInstance.create(file, { memory_limit: '6GB', temp_directory: path.join(csvDir, 'duckdb.tmp') })
	const cnx = await instance.connect()
	try {
		let start = performance.now()
		await cnx.run('INSTALL tpch')
		await cnx.run('LOAD tpch')
		await cnx.run(`CALL dbgen(sf = ${sf})`)
		log(`DuckDB dbgen(sf = ${sf}): ${seconds(start)} s`)
		for (const table of TABLES) {
			start = performance.now()
			const target = path.join(csvDir, `${table}.csv`)
			await cnx.run(`COPY ${table} TO '${target}.part' (HEADER false, DELIMITER '|')`)
			fs.renameSync(`${target}.part`, target)
			log(`  ${table}.csv: ${(fs.statSync(target).size / 1024 / 1024).toFixed(0)} MB, ${seconds(start)} s`)
		}
	} finally {
		cnx.closeSync()
		instance.closeSync()
		fs.rmSync(file, { force: true })
		fs.rmSync(`${file}.wal`, { force: true })
		fs.rmSync(path.join(csvDir, 'duckdb.tmp'), { recursive: true, force: true })
	}
}

async function load (): Promise<void> {
	const admin = new Client(PG)
	await admin.connect()
	try {
		await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`)
		await admin.query(`CREATE DATABASE ${db}`)
	} finally { await admin.end() }
	const client = new Client({ ...PG, database: db })
	await client.connect()
	try {
		const total = performance.now()
		await client.query(fs.readFileSync(path.join(LAB, 'data', 'sql', 'schema.sql'), 'utf8'))
		for (const table of TABLES) {
			const start = performance.now()
			// the server reads the file: compose.yaml mounts data/csv at /tpch
			const result = await client.query(`COPY ${table} FROM '/tpch/${folder}/${table}.csv' WITH (FORMAT csv, DELIMITER '|')`)
			log(`  COPY ${table}: ${result.rowCount} rows, ${seconds(start)} s`)
		}
		const statements = fs.readFileSync(path.join(LAB, 'data', 'sql', 'indexes.sql'), 'utf8')
			.split('\n').filter(line => !line.startsWith('--')).join('\n')
			.split(';').map(p => p.trim()).filter(p => p.length > 0)
		for (const statement of statements) {
			const start = performance.now()
			await client.query(statement)
			log(`  ${statement.replace(/\s+/g, ' ').slice(0, 90)}: ${seconds(start)} s`)
		}
		let start = performance.now()
		await client.query('VACUUM ANALYZE')
		log(`  VACUUM ANALYZE: ${seconds(start)} s`)
		start = performance.now()
		const result = await verify(sf)
		console.table(result.tables)
		if (!result.ok) throw new Error(`${db} doesn't have the rows of TPC-H at SF=${sf}: not marked as loaded`)
		await client.query('CREATE TABLE lab_tpch (sf numeric NOT NULL, loaded_at timestamptz NOT NULL DEFAULT now(), seconds numeric NOT NULL, size_mb integer NOT NULL)')
		await client.query('INSERT INTO lab_tpch (sf, seconds, size_mb) VALUES ($1, $2, $3)', [sf, seconds(total), result.sizeMb])
		log(`${db} loaded: ${result.sizeMb} MB, ${seconds(total)} s in Postgres`)
	} finally { await client.end() }
}

(async () => {
	if (!force && await loaded()) {
		log(`${db} is loaded (lab_tpch): nothing to do (--force reloads it)`)
		return
	}
	await generate()
	await load()
	if (!keepCsv) {
		fs.rmSync(csvDir, { recursive: true, force: true })
		log(`data/csv/${folder} deleted (--keep-csv keeps it)`)
	}
})().catch(error => {
	console.error(error.stack ?? error)
	process.exitCode = 1
})
