import { describe, expect, test } from 'vitest'
import { queryTokens } from '../src/domain/queryTokens'

const of = (query: string, entities = ['Products', 'Orders.details']) => queryTokens(query, entities).map(t => [t.kind, query.split('\n')[t.line - 1].slice(t.startColumn - 1, t.endColumn - 1)])

describe('the functions and the parameters of a query, in colors', () => {
	test('a function called (not a clause after a dot), a parameter: a free name of its data', () => {
		expect(of('Products.filter(p => p.price > minPrice && upper(p.name) == name).map(p => ({ n: count(1) }))')).toEqual([
			['parameter', 'minPrice'], ['function', 'upper'], ['parameter', 'name'], ['function', 'count']
		])
	})
	test('not the entities, the parameters of the arrows, the keys of an object, the strings, the keywords', () => {
		expect(of('Orders.details.filter((d, i) => d.qty > 0 && d.note == "minPrice").map(d => ({ total: d.qty, ok: true }))')).toEqual([])
		expect(of('Products\n  .filter(p => between(p.price, low, high))')).toEqual([['function', 'between'], ['parameter', 'low'], ['parameter', 'high']])
	})
})
