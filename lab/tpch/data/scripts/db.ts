// What the scripts and the scenarios of the lab share: where Postgres is, the database of each scale factor and the
// connection of λORM to it.
import path from 'path'
import { ClientConfig } from 'pg'

export const LAB = path.join(__dirname, '..', '..')
export const CSV = path.join(LAB, 'data', 'csv')

/** Postgres of compose.yaml (fixed credentials: a local lab) */
export const PG: ClientConfig = {
	host: process.env.TPCH_PG_HOST ?? '127.0.0.1',
	port: Number(process.env.TPCH_PG_PORT ?? 55440),
	user: 'tpch',
	password: 'tpch-lab-postgres',
	database: 'tpch'
}

/** The scale factor of the arguments (--sf 10) or of TPCH_SF; 1 when neither says */
export function scaleFactor (argv = process.argv): number {
	const i = argv.indexOf('--sf')
	const value = i >= 0 ? argv[i + 1] : process.env.TPCH_SF ?? '1'
	const sf = Number(value)
	if (!(sf > 0)) throw new Error(`the scale factor is a number greater than 0, not ${value}`)
	return sf
}

/** tpch_sf1, tpch_sf10, tpch_sf0_1 */
export const database = (sf: number): string => `tpch_sf${String(sf).replace('.', '_')}`

/** The name of the connections of λORM in pg_stat_activity: the scenarios watch their state there */
export const APPLICATION_NAME = 'tpch-lab-lambdaorm'

/**
 * The connection of the source of lambdaORM.yaml (ORM_TPCH_CNX): the pool of λORM with max clients; textDates (lib
 * 7.2.0, PF20), a DATE as its text YYYY-MM-DD instead of a Date
 */
export function ormConnection (sf: number, max = 10, textDates = false): string {
	return JSON.stringify({ ...PG, database: database(sf), max, application_name: APPLICATION_NAME, ...(textDates ? { textDates: true } : {}) })
}

export const TABLES = ['region', 'nation', 'part', 'supplier', 'customer', 'partsupp', 'orders', 'lineitem'] as const
export type Table = typeof TABLES[number]

/** The rows of each table of TPC-H at a scale factor: exact for SF=1 and SF=10, ±1 % for others (lineitem varies) */
export function expectedRows (sf: number): Record<Table, { rows: number, tolerance: number }> {
	const exact = sf === 1 || sf === 10
	const scaled = (n: number) => ({ rows: Math.floor(n * sf), tolerance: exact ? 0 : 0.01 })
	return {
		region: { rows: 5, tolerance: 0 },
		nation: { rows: 25, tolerance: 0 },
		supplier: scaled(10_000),
		part: scaled(200_000),
		partsupp: scaled(800_000),
		customer: scaled(150_000),
		orders: scaled(1_500_000),
		lineitem: sf === 1 ? { rows: 6_001_215, tolerance: 0 } : sf === 10 ? { rows: 59_986_052, tolerance: 0 } : { rows: Math.round(6_000_000 * sf), tolerance: 0.01 }
	}
}
