import { describe, expect, test } from 'vitest'
import { fileStamp, FIRST_ROWS, firstRows, partFileName, partsFileName, rootEntityOf, saveBaseName, splitLines } from '../src/domain/resultFiles'

describe('the files of a save and the first rows of a result', () => {
	test('rootEntityOf: the first identifier of the query, past spaces and comments', () => {
		expect(rootEntityOf('Orders.filter(p => p.id > 1)')).toBe('Orders')
		expect(rootEntityOf('  \n// all of them\n/* the orders */ Orders\n  .include(p => p.details)')).toBe('Orders')
		expect(rootEntityOf('crm.byName(name)')).toBe('crm')
		expect(rootEntityOf('')).toBeUndefined()
		expect(rootEntityOf('[1, 2]')).toBeUndefined()
	})

	test('saveBaseName: <entity>_<yyyyMMdd-HHmmss>; else the schema, else result', () => {
		const at = new Date(2026, 11, 3, 9, 5, 7)
		expect(fileStamp(at)).toBe('20261203-090507')
		expect(saveBaseName('Orders.filter(o => o.id > 1)', at, 'northwind/v1')).toBe('Orders_20261203-090507')
		expect(saveBaseName('', at, 'northwind/v1')).toBe('northwind-v1_20261203-090507')
		expect(saveBaseName('', at)).toBe('result_20261203-090507')
		expect(partFileName('Orders_20261203-090507', false)).toBe('Orders_20261203-090507.jsonl')
		expect(partFileName('Orders_20261203-090507', true, 2)).toBe('Orders_20261203-090507_2.jsonl.gz')
		expect(partsFileName('Orders_x', false, 3)).toBe('Orders_x_[1-3].jsonl')
		expect(partsFileName('Orders_x', false, 1)).toBe('Orders_x_1.jsonl')
	})

	test('splitLines by rows: a new part when the open one has its rows, across batches', () => {
		const first = splitLines(['a', 'b', 'c'], { by: 'rows', rows: 2 }, { rows: 0, bytes: 0 })
		expect(first.groups).toEqual([{ newPart: false, lines: ['a', 'b'] }, { newPart: true, lines: ['c'] }])
		expect(first.fill).toEqual({ rows: 1, bytes: 2 })
		const next = splitLines(['d', 'e', 'f'], { by: 'rows', rows: 2 }, first.fill)
		expect(next.groups).toEqual([{ newPart: false, lines: ['d'] }, { newPart: true, lines: ['e', 'f'] }])
		expect(splitLines(['a', 'b', 'c'], { by: 'none' }, { rows: 5, bytes: 50 }).groups).toEqual([{ newPart: false, lines: ['a', 'b', 'c'] }])
		// maxRows bounds every part too
		expect(splitLines(['a', 'b', 'c'], { by: 'none' }, { rows: 0, bytes: 0 }, 2).groups.map(g => g.lines)).toEqual([['a', 'b'], ['c']])
	})

	test('splitLines by size: a line that would pass the bytes starts a part (UTF-8 bytes, with its line break); a part takes one line at least', () => {
		// 'abcd' + \n: 5 bytes; 'ñ' is 2 bytes
		const { groups, fill } = splitLines(['abcd', 'abcd', 'abcd'], { by: 'size', bytes: 10 }, { rows: 0, bytes: 0 })
		expect(groups.map(g => g.lines.length)).toEqual([2, 1])
		expect(fill).toEqual({ rows: 1, bytes: 5 })
		expect(splitLines(['ññ', 'a'], { by: 'size', bytes: 5 }, { rows: 0, bytes: 0 }).groups.map(g => g.lines)).toEqual([['ññ'], ['a']])
		expect(splitLines(['a very long line'], { by: 'size', bytes: 3 }, { rows: 0, bytes: 0 }).groups).toEqual([{ newPart: false, lines: ['a very long line'] }])
	})

	test('firstRows: the first of a larger list, with its total; a value not a list as it is', () => {
		const rows = Array.from({ length: 2500 }, (_, id) => ({ id }))
		const first = firstRows(rows, 1000)
		expect(FIRST_ROWS).toBe(20)
		expect(firstRows(rows).shown).toHaveLength(20)
		expect(firstRows(rows, Number.POSITIVE_INFINITY)).toEqual({ shown: rows, total: 2500, cut: false })
		expect(first.cut).toBe(true)
		expect(first.total).toBe(2500)
		expect(first.shown).toHaveLength(1000)
		expect(firstRows(rows.slice(0, 10))).toEqual({ shown: rows.slice(0, 10), total: 10, cut: false })
		expect(firstRows({ a: 1 })).toEqual({ shown: { a: 1 }, cut: false })
	})
})
