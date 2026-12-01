import { describe, expect, test } from 'vitest'
import { queryTokens } from '../src/domain/queryTokens'

const of = (query: string, entities = ['Products', 'Orders.details'], parameters = true) => queryTokens(query, entities, parameters).map(t => [t.kind, query.split('\n')[t.line - 1].slice(t.startColumn - 1, t.endColumn - 1)])

describe('the clauses, the functions and the parameters of a query, in colors', () => {
	test('a clause (called after a dot), a function (called), a parameter (a free name of its data); a property, none', () => {
		expect(of('Products.filter(p => p.price > minPrice && upper(p.name) == name).include(p => p.category).map(p => ({ n: count(1) }))')).toEqual([
			['clause', 'filter'], ['parameter', 'minPrice'], ['function', 'upper'], ['parameter', 'name'], ['clause', 'include'], ['clause', 'map'], ['function', 'count']
		])
	})
	test('not the entities (also one a dot follows), the parameters of the arrows, the keys of an object, the strings, the keywords', () => {
		expect(of('Orders.details.filter((d, i) => d.qty > 0 && d.note == "minPrice").map(d => ({ total: d.qty, ok: true }))', [])).toEqual([['clause', 'filter'], ['clause', 'map']])
		expect(of('Products\n  .filter(p => between(p.price, low, high))\n  .page(1, 10)')).toEqual([['clause', 'filter'], ['function', 'between'], ['parameter', 'low'], ['parameter', 'high'], ['clause', 'page']])
	})
	test('a script: its clauses and functions; its names are its own variables, not parameters', () => {
		expect(of('const rows = orm.execute("Products.map(p => p.id)")\nrows.length', [], false)).toEqual([['clause', 'execute']])
	})
})
