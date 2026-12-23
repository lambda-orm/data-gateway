import { describe, expect, test } from 'vitest'
import { pageCount, pageOf, pagesShown } from '../src/domain/pages'

describe('the pages of a list', () => {
	test('how many, and the one of an item', () => {
		expect([0, 1, 24, 25, 389].map(n => pageCount(n, 24))).toEqual([1, 1, 1, 2, 17])
		expect([-1, 0, 23, 24].map(i => pageOf(i, 24))).toEqual([1, 1, 1, 2])
	})

	test('the first, the last and those around the current one', () => {
		expect(pagesShown(2, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
		expect(pagesShown(1, 17)).toEqual([1, 2, 3, 4, 5, undefined, 17])
		expect(pagesShown(9, 17)).toEqual([1, undefined, 8, 9, 10, undefined, 17])
		expect(pagesShown(14, 17)).toEqual([1, undefined, 13, 14, 15, 16, 17])
	})
})
