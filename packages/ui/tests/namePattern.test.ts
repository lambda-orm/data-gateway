import { describe, expect, test } from 'vitest'
import { namePattern } from '../src/domain/namePattern'

describe('a name typed to find or filter', () => {
	test('case*: start; *case*: contain; *case: end; without *: contain; no case minded', () => {
		const names = ['Cases', 'CaseTypes', 'OrderCases', 'Orders', 'ShowCase']
		expect(names.filter(namePattern('case*'))).toEqual(['Cases', 'CaseTypes'])
		expect(names.filter(namePattern('*case*'))).toEqual(['Cases', 'CaseTypes', 'OrderCases', 'ShowCase'])
		expect(names.filter(namePattern('*case'))).toEqual(['ShowCase'])
		expect(names.filter(namePattern('order'))).toEqual(['OrderCases', 'Orders'])
		expect(names.filter(namePattern(''))).toEqual(names)
		expect(names.filter(namePattern('o*s'))).toEqual(['OrderCases', 'Orders'])
		// + : any of them (an OR)
		expect(names.filter(namePattern('case*+orders'))).toEqual(['Cases', 'CaseTypes', 'Orders'])
		expect(names.filter(namePattern('*types + show*'))).toEqual(['CaseTypes', 'ShowCase'])
		expect(names.filter(namePattern('+'))).toEqual(names)
	})
})
