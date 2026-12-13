/**
 * The functions of λORM, typed, to write them in the lambdas of a query: `p => count(p.id)`, `p => desc(p.price)`.
 * They are not run here: the text of the lambda goes to the gateway, which runs them (in its databases); called
 * outside a query, they throw. Only the functions λORM has.
 *
 * ```ts
 * import { count, desc } from '@lambdaorm/data-gateway-client-node'
 * await products.query().having(p => count(p.id) > minimum).map(p => ({ category: p.categoryId, products: count(p.id) }))
 *   .execute({ minimum: 10 })
 * ```
 */
/* eslint-disable @typescript-eslint/no-unused-vars */

const inQuery = (name: string): never => {
	throw new Error(`${name} is a function of λORM: write it in the lambda of a query, the gateway runs it`)
}

type Value = unknown
type Numeric = number | bigint
type DateLike = Date | string

// aggregates
export const count = (value: Value): number => inQuery('count')
export const sum = (value: Numeric | null | undefined): number => inQuery('sum')
export const avg = (value: Numeric | null | undefined): number => inQuery('avg')
export const max = <T>(value: T): T => inQuery('max')
export const min = <T>(value: T): T => inQuery('min')

// order of sort
export const asc = (value: Value): unknown => inQuery('asc')
export const desc = (value: Value): unknown => inQuery('desc')

// nulls and lists
export const nvl = <T>(value: T | null | undefined, otherwise: T): T => inQuery('nvl')
export const isNull = (value: Value): boolean => inQuery('isNull')
export const isNotNull = (value: Value): boolean => inQuery('isNotNull')
export const between = <T>(value: T, from: T, to: T): boolean => inQuery('between')
export const like = (value: string | null | undefined, pattern: string): boolean => inQuery('like')

// strings
export const upper = (value: string | null | undefined): string => inQuery('upper')
export const lower = (value: string | null | undefined): string => inQuery('lower')
export const concat = (...values: Value[]): string => inQuery('concat')
export const substr = (value: string | null | undefined, from: number, length?: number): string => inQuery('substr')
export const trim = (value: string | null | undefined): string => inQuery('trim')
export const replace = (value: string | null | undefined, from: string, to: string): string => inQuery('replace')
export const lpad = (value: string | null | undefined, length: number, fill: string): string => inQuery('lpad')
export const rpad = (value: string | null | undefined, length: number, fill: string): string => inQuery('rpad')
export const strCount = (value: string | null | undefined, find: string): number => inQuery('strCount')

// numbers
export const round = (value: Numeric | null | undefined, digits?: number): number => inQuery('round')
export const abs = (value: Numeric | null | undefined): number => inQuery('abs')
export const ceil = (value: Numeric | null | undefined): number => inQuery('ceil')
export const floor = (value: Numeric | null | undefined): number => inQuery('floor')
export const trunc = (value: Numeric | null | undefined, digits?: number): number => inQuery('trunc')
export const toNumber = (value: Value): number => inQuery('toNumber')

// dates
export const year = (value: DateLike | null | undefined): number => inQuery('year')
export const month = (value: DateLike | null | undefined): number => inQuery('month')
export const day = (value: DateLike | null | undefined): number => inQuery('day')
export const weekday = (value: DateLike | null | undefined): number => inQuery('weekday')
export const hour = (value: DateLike | null | undefined): number => inQuery('hour')
export const today = (): Date => inQuery('today')
export const now = (): Date => inQuery('now')
export const addDay = (value: DateLike | null | undefined, days: number): Date => inQuery('addDay')
export const addMonth = (value: DateLike | null | undefined, months: number): Date => inQuery('addMonth')
export const addYear = (value: DateLike | null | undefined, years: number): Date => inQuery('addYear')
export const dayDiff = (to: DateLike | null | undefined, from: DateLike | null | undefined): number => inQuery('dayDiff')
export const dateToString = (value: DateLike | null | undefined, format: string): string => inQuery('dateToString')
