import { describe, expect, test } from 'vitest'
import { mappedEntities, withProperty, withPropertyMoved, withTable, withoutPropertyMapping } from '../src/domain/mappingEditing'

const DOMAIN = [
	{ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', type: 'dateTime' }] },
	{ name: 'Customers', extends: 'Audited', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'name' }, { name: 'email' }],
		relations: [{ name: 'orders', type: 'manyToOne', from: 'id', entity: 'Orders', to: 'customerId' }] },
	{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }, { name: 'customerId', type: 'integer' }] }
]

const names = (mapping: any, mappings: any[] = [mapping]) => mappedEntities(mapping, mappings, DOMAIN).map(t => `${t.name}:${t.table}(${t.properties.map(p => p.column).join(',')})`)

describe('the tables of a mapping', () => {
	test('as λORM completes it: what it writes first, then the rest of the domain; never an abstract one', () => {
		expect(names({ name: 'm' })).toEqual(['Customers:Customers(createdAt,id,name,email)', 'Orders:Orders(id,customerId)'])
		expect(names({ name: 'm', entities: [{ name: 'Orders', mapping: 'ORDERS', properties: [{ name: 'customerId', mapping: 'CUSTOMER_ID' }] }] }))
			.toEqual(['Orders:ORDERS(CUSTOMER_ID,id)', 'Customers:Customers(createdAt,id,name,email)'])
	})

	test('with the entities of the mappings it extends: its own win', () => {
		const base = { name: 'base', entities: [{ name: 'Orders', mapping: 'T_ORDERS', properties: [{ name: 'id', mapping: 'ORDER_ID', dbType: 'bigint' }] }] }
		const child = { name: 'child', extends: 'base', entities: [{ name: 'Orders', properties: [{ name: 'id', mapping: 'ID' }] }] }
		const [orders] = mappedEntities(child, [child, base], DOMAIN)
		expect(orders.table).toBe('T_ORDERS')
		expect(orders.properties[0]).toMatchObject({ name: 'id', column: 'ID', row: { mapping: 'ID', dbType: 'bigint' } })
		// what it writes itself is its row; the one of the base is not
		expect(orders.row).toEqual({ name: 'Orders', properties: [{ name: 'id', mapping: 'ID' }] })
	})
})

describe('editing a mapping', () => {
	const table = (mapping: any, name: string) => mappedEntities(mapping, [mapping], DOMAIN).find(t => t.name === name)!

	test('its table: another name, or its own again (nothing written)', () => {
		const mapping = withTable({ name: 'm' }, 'Orders', 'ORDERS')
		expect(mapping.entities).toEqual([{ name: 'Orders', mapping: 'ORDERS' }])
		expect(withTable(mapping, 'Orders', 'Orders').entities).toEqual([])
	})

	test('a column mapped for the first time stays where it was: the ones before it are written by their name', () => {
		const mapping = withProperty({ name: 'm' }, table({ name: 'm' }, 'Customers'), 'name', r => ({ ...r, mapping: 'FULL_NAME' }))
		expect(mapping.entities).toEqual([{ name: 'Customers', properties: [{ name: 'createdAt' }, { name: 'id' }, { name: 'name', mapping: 'FULL_NAME' }] }])
		expect(names(mapping)[0]).toBe('Customers:Customers(createdAt,id,FULL_NAME,email)')
		// its mapping removed: it keeps its place, by its name
		const cleared = withoutPropertyMapping(mapping, table(mapping, 'Customers'), 'name')
		expect(cleared.entities[0].properties[2]).toEqual({ name: 'name' })
	})

	test('a column moved: every column written in the new order, what it had kept', () => {
		const start = { name: 'm', entities: [{ name: 'Customers', mapping: 'CUSTOMERS', properties: [{ name: 'email', mapping: 'MAIL' }] }] }
		const moved = withPropertyMoved(start, table(start, 'Customers'), 'id', -1)
		expect(names(moved)[0]).toBe('Customers:CUSTOMERS(MAIL,id,createdAt,name)')
		expect(moved.entities[0]).toEqual({ name: 'Customers', mapping: 'CUSTOMERS', properties: [{ name: 'email', mapping: 'MAIL' }, { name: 'id' }, { name: 'createdAt' }, { name: 'name' }] })
		const first = withPropertyMoved(moved, table(moved, 'Customers'), 'email', -1)
		expect(first).toBe(moved)
	})
})
