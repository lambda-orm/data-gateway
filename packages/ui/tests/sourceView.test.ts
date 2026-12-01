// The source view (docs/SOURCE.md): what is pure of it. The entities of a source in a stage and their physical names,
// the comparison of λORM's fetch as marks, the sentences of push by entity, and the rule of a stage that takes new
// entities.
import { describe, expect, test } from 'vitest'
import { MappingInfo, StageRouting } from '../src/application/ports'
import { comparisonOf, entitiesByStatus, pushByEntity, ruleWith, sourceDiagramOf, stagesOfSource } from '../src/domain/sourceView'

const MAPPING: MappingInfo = {
	name: 'main',
	entities: [
		{ name: 'Customers', mapping: 'customers', primaryKey: ['id'], properties: [{ name: 'id', mapping: 'id', type: 'integer' }, { name: 'name', mapping: 'name', type: 'string', length: 80, dbType: 'varchar' }] },
		{ name: 'Orders', mapping: 'orders', properties: [{ name: 'id', mapping: 'id', type: 'integer' }, { name: 'customerId', mapping: 'customer_id', type: 'integer' }] },
		{ name: 'Products', mapping: 'products', properties: [{ name: 'id', mapping: 'id', type: 'integer' }] },
		{ name: 'Audited', abstract: true, properties: [] }
	]
}

const routing = (condition?: string): StageRouting => ({
	stage: 'default',
	sources: [
		{ name: 'catalog', mapping: 'catalog', condition: 'entity == "Products"', entities: [{ entity: 'Products', table: 'Products' }] },
		{ name: 'main', mapping: 'main', condition, entities: [{ entity: 'Customers', table: 'customers' }, { entity: 'Orders', table: 'orders' }] }
	],
	unrouted: []
})

describe('the entities of a source', () => {
	test('in a stage: the ones its rules take, with their tables and columns, and the native type when the mapping has it', () => {
		const diagram = sourceDiagramOf('main', MAPPING, routing())
		expect(diagram.entities).toEqual(['Customers', 'Orders'])
		expect(diagram.routed).toBe(true)
		expect(diagram.labels.entities).toEqual({ Customers: 'customers', Orders: 'orders' })
		expect(diagram.labels.fields.Orders).toEqual({ id: 'id', customerId: 'customer_id' })
		expect(diagram.notes.Customers).toEqual({ id: 'integer', name: 'varchar(80)' })
	})

	test('in no stage: every entity of its mapping (not the abstract ones), said unrouted', () => {
		const diagram = sourceDiagramOf('main', MAPPING, undefined)
		expect(diagram.entities).toEqual(['Customers', 'Orders', 'Products'])
		expect(diagram.routed).toBe(false)
	})

	test('the stages where a source is, with its condition and how many entities it takes', () => {
		expect(stagesOfSource('main', [routing('entity.in(["Customers","Orders"])'), { stage: 'insights', sources: [{ name: 'other', entities: [] }], unrouted: [] }]))
			.toEqual([{ stage: 'default', condition: 'entity.in(["Customers","Orders"])', entities: 2 }])
	})
})

describe('the comparison of a source (fetch)', () => {
	const fetched = [{
		name: 'main',
		entities: [
			{ name: 'Customers', mapping: 'customers', differences: ['column name: string(80) in the database, string(60) in the model', 'column tax_id missing in the model'] },
			{ name: 'Orders', mapping: 'orders', differences: ['missing in the database'] },
			{ name: 'LegacyNotes', mapping: 'legacy_notes', differences: ['missing in the model'] }
		]
	}]

	test('a mark by entity: missing in the database, differs (with its differences), and the tables only in the database', () => {
		const comparison = comparisonOf(fetched, ['Customers', 'Orders'], '2026-12-01T10:00:00Z')
		expect(comparison.marks).toEqual({
			Customers: { mark: 'differs', table: 'customers', differences: fetched[0].entities[0].differences },
			Orders: { mark: 'missing', table: 'orders', differences: ['missing in the database'] }
		})
		expect(comparison.onlyInDatabase).toEqual([{ name: 'LegacyNotes', table: 'legacy_notes', differences: ['missing in the model'] }])
		expect(comparison.counts).toEqual({ missing: 1, extra: 1, differs: 1 })
		expect(comparison.inStep).toBe(false)
	})

	test('nothing that differs: in step', () => {
		const comparison = comparisonOf([{ name: 'main', entities: [] }], ['Customers'], 'now')
		expect(comparison.inStep).toBe(true)
		expect(comparison.counts).toEqual({ missing: 0, extra: 0, differs: 0 })
	})

	test('the entities of the source by status, for the steps of pull: new, differs, only in the schema, equal', () => {
		const comparison = comparisonOf(fetched, ['Customers', 'Orders', 'Products'], 'now')
		expect(entitiesByStatus(comparison, ['Customers', 'Orders', 'Products'])).toEqual([
			{ name: 'LegacyNotes', table: 'legacy_notes', status: 'new', differences: ['missing in the model'] },
			{ name: 'Customers', table: 'customers', status: 'differs', differences: fetched[0].entities[0].differences },
			{ name: 'Orders', table: 'orders', status: 'onlyInSchema', differences: ['missing in the database'] },
			{ name: 'Products', status: 'equal', differences: [] }
		])
	})
})

describe('push of a source by entity', () => {
	test('the sentences of each entity, the destructive ones marked', () => {
		const groups = pushByEntity({
			sentences: [{ source: 'main', sentences: ['ALTER TABLE customers ALTER COLUMN name TYPE VARCHAR(60)', 'ALTER TABLE customers ADD phone VARCHAR(20)', 'CREATE TABLE orders (id INT)'], entities: ['Customers', 'Customers', 'Orders'] }],
			destructive: [{ source: 'main', sentence: 'ALTER TABLE customers ALTER COLUMN name TYPE VARCHAR(60)', reason: 'Customers.name: string(80) to string(60)' }]
		} as any)
		expect(groups).toEqual([
			{ entity: 'Customers', sentences: [{ sentence: 'ALTER TABLE customers ALTER COLUMN name TYPE VARCHAR(60)', destructive: 'Customers.name: string(80) to string(60)' }, { sentence: 'ALTER TABLE customers ADD phone VARCHAR(20)' }] },
			{ entity: 'Orders', sentences: [{ sentence: 'CREATE TABLE orders (id INT)' }] }
		])
	})
})

describe('the rule of a stage that takes the new entities of a source (P6)', () => {
	test('entity.in([...]) takes them; no condition already takes everything; another form can\'t be changed', () => {
		expect(ruleWith('entity.in(["Customers","Orders"])', ['LegacyNotes', 'Orders'])).toEqual({ condition: 'entity.in(["Customers","Orders","LegacyNotes"])' })
		expect(ruleWith("entity.in(['A'])", ['B'])).toEqual({ condition: "entity.in(['A','B'])" })
		expect(ruleWith(undefined, ['B'])).toEqual({ takesAll: true })
		expect(ruleWith('entity == "Products"', ['B'])).toEqual({ other: true })
	})
})
