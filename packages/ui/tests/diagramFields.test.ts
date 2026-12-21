import { describe, expect, test } from 'vitest'
import { typeKind } from '../src/domain/typeKind'
import { fieldOrderOf, hiddenFieldsIn, hiddenFieldsOf, orderedProperties, showAllFields, showField, shownProperties } from '../src/domain/diagramFields'
import { parseExport, toExport } from '../src/domain/savedItems'
import { boxSize } from '../src/domain/diagram'

describe('the kind of a type (its icon)', () => {
	test('by the type of λORM, its length aside; an enum and a key when said; an unknown one, a string', () => {
		expect(['string', 'text(80)', 'uuid', 'char', undefined].map(t => typeKind(t))).toEqual(['string', 'string', 'string', 'string', 'string'])
		expect(['integer', 'decimal(10,2)', 'number', 'bigint', 'Float'].map(t => typeKind(t))).toEqual(['number', 'number', 'number', 'number', 'number'])
		expect(['boolean', 'bool'].map(t => typeKind(t))).toEqual(['boolean', 'boolean'])
		// a column of the query wizard: an expression of its own
		expect(typeKind('expression')).toBe('expression')
		expect(['date', 'dateTime', 'time', 'timestamp'].map(t => typeKind(t))).toEqual(['date', 'date', 'date', 'date'])
		expect(['json', 'object', 'string[]', 'integer[]'].map(t => typeKind(t))).toEqual(['json', 'json', 'json', 'json'])
		expect(typeKind('string', { enum: 'Status' })).toBe('enum')
		expect(typeKind('integer', { key: true })).toBe('key')
		expect(typeKind('integer', { enum: 'Status', key: true })).toBe('key')
		expect(typeKind('whatever')).toBe('string')
	})

	test('a box is as wide as its names, not as its types: an icon at the right of each row', () => {
		const long = boxSize({ name: 'A', properties: [{ name: 'id', type: 'string', length: 123456789 }] }, false)
		const short = boxSize({ name: 'A', properties: [{ name: 'id', type: 'string' }] }, false)
		expect(long.width).toBe(short.width)
		// what a view or a role says of a row is still text
		expect(boxSize({ name: 'A', properties: [{ name: 'id', note: 'a long note of a role' }] }, false).width).toBeGreaterThan(short.width)
	})
})

describe('the fields each box of a saved diagram hides', () => {
	test('shown or hidden, one or all; an entity with none hidden leaves the map, and an empty map is none', () => {
		const one = showField(undefined, 'Orders', 'customerId', false)
		expect(one).toEqual({ Orders: ['customerId'] })
		expect(showField(one, 'Orders', 'customerId', false)).toEqual({ Orders: ['customerId'] })
		const two = showField(one, 'Customers', 'name', false)
		expect(two).toEqual({ Orders: ['customerId'], Customers: ['name'] })
		expect(showField(two, 'Orders', 'customerId', true)).toEqual({ Customers: ['name'] })
		expect(showField(one, 'Orders', 'customerId', true)).toBeUndefined()
		expect(showAllFields(one, 'Orders', ['id', 'customerId'], false)).toEqual({ Orders: ['id', 'customerId'] })
		expect(showAllFields(two, 'Orders', ['id', 'customerId'], true)).toEqual({ Customers: ['name'] })
	})

	test('the properties a box shows: all of them but the hidden ones (a property added later is shown)', () => {
		const properties = [{ name: 'id' }, { name: 'name' }, { name: 'added' }]
		expect(shownProperties(properties, undefined)).toBe(properties)
		expect(shownProperties(properties, ['name']).map(p => p.name)).toEqual(['id', 'added'])
		expect(shownProperties(undefined, ['name'])).toEqual([])
	})

	test('only the entities still in the diagram', () => {
		expect(hiddenFieldsIn({ Orders: ['a'], Customers: ['b'] }, ['Orders'])).toEqual({ Orders: ['a'] })
		expect(hiddenFieldsIn({ Customers: ['b'] }, ['Orders'])).toBeUndefined()
		expect(hiddenFieldsIn(undefined, ['Orders'])).toBeUndefined()
	})

	test('read from a file: lists of names, else none; an older diagram without them still loads', () => {
		expect(hiddenFieldsOf({ Orders: ['a', 3, 'b'], Bad: 'x', Empty: [] })).toEqual({ Orders: ['a', 'b'] })
		expect(hiddenFieldsOf(['a'])).toBeUndefined()
		expect(hiddenFieldsOf(null)).toBeUndefined()
		const base = { schema: 's', name: 'D', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }
		const text = JSON.stringify(toExport([
			{ ...base, id: 'old', kind: 'diagram', entities: ['Orders'], compact: false, relationNames: false },
			{ ...base, id: 'new', name: 'E', kind: 'diagram', entities: ['Orders'], compact: false, relationNames: false, hiddenFields: { Orders: ['customerId'] } }
		] as any))
		const items = parseExport(text)!
		expect(items).toHaveLength(2)
		expect((items[0] as any).hiddenFields).toBeUndefined()
		expect((items[1] as any).hiddenFields).toEqual({ Orders: ['customerId'] })
	})
})

describe('orderedProperties', () => {
	const props = [{ name: 'id' }, { name: 'name' }, { name: 'Code' }, { name: 'amount2' }, { name: 'amount10' }]
	test('by name by default, without case, numbers as numbers', () => {
		expect(orderedProperties(props, undefined).map(p => p.name)).toEqual(['amount2', 'amount10', 'Code', 'id', 'name'])
		expect(orderedProperties(props, 'alphabetical').map(p => p.name)).toEqual(['amount2', 'amount10', 'Code', 'id', 'name'])
	})
	test('as declared', () => {
		expect(orderedProperties(props, 'declared')).toBe(props)
	})
	test('the rows of the wizard that are not properties stay after them, as they were', () => {
		const rows = [{ name: 'z' }, { name: '=total' }, { name: 'a' }, { name: '·filter' }, { name: '·sort' }]
		expect(orderedProperties(rows, 'alphabetical').map(p => p.name)).toEqual(['a', 'z', '=total', '·filter', '·sort'])
	})
	test('none', () => expect(orderedProperties(undefined, 'alphabetical')).toEqual([]))
})

describe('fieldOrderOf', () => {
	test('reads only the known orders', () => {
		expect(fieldOrderOf('declared')).toBe('declared')
		expect(fieldOrderOf('alphabetical')).toBe('alphabetical')
		expect(fieldOrderOf('other')).toBeUndefined()
		expect(fieldOrderOf(undefined)).toBeUndefined()
	})
})
