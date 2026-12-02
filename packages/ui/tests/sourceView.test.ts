// The source view (docs/SOURCE.md): what is pure of it. The entities of a source in a stage and their physical names,
// the comparison of λORM's fetch as marks, the sentences of push by entity, and the rule of a stage that takes new
// entities.
import { describe, expect, test } from 'vitest'
import { MappingInfo, StageRouting } from '../src/application/ports'
import { comparisonOf, entitiesByStatus, pushByEntity, ruleWith, sourceDiagramOf, stagesOfSource, pullColumnsOf, pullRequestOf } from '../src/domain/sourceView'

const MAPPING: MappingInfo = {
	name: 'main',
	entities: [
		{ name: 'Customers', mapping: 'customers', primaryKey: ['id'], properties: [{ name: 'id', mapping: 'id', type: 'integer' }, { name: 'name', mapping: 'name', type: 'string', length: 80, dbType: 'varchar' }, { name: 'balance', mapping: 'balance', type: 'decimal', dbType: 'numeric', precision: 10, scale: 2 }, { name: 'seen', mapping: 'seen', type: 'dateTime', dbType: 'timestamptz', precision: 3 }] },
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
		expect(diagram.notes.Customers).toEqual({ id: 'integer', name: 'varchar(80)', balance: 'numeric(10,2)', seen: 'timestamptz(3)' })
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
	// as λORM ≥ 5.2 answers it: the texts in differences, each one as data in diff
	const NAME = { kind: 'column', name: 'name', property: 'name', state: 'differs', database: 'string(80)', model: 'string(60)', text: 'column name: string(80) in the database, string(60) in the model' }
	const PHONE = { kind: 'column', name: 'phone', property: 'phone', state: 'missing in the database', text: 'column phone missing in the database' }
	const TAX = { kind: 'column', name: 'tax_id', state: 'missing in the model', text: 'column tax_id missing in the model' }
	const UK = { kind: 'uniqueKey', name: 'unique key', state: 'differs', database: '(code)', model: '(email)', text: 'unique key: (code) in the database, (email) in the model' }
	const ORDERS = { kind: 'entity', name: 'Orders', state: 'missing in the database', text: 'missing in the database' }
	const NOTES = { kind: 'entity', name: 'legacy_notes', state: 'missing in the model', text: 'missing in the model' }
	const withDiff = (diff: any[]) => ({ differences: diff.map(d => d.text), diff })
	const fetched = [{
		name: 'main',
		entities: [
			{ name: 'Customers', mapping: 'customers', ...withDiff([NAME, PHONE, TAX, UK]) },
			{ name: 'Orders', mapping: 'orders', ...withDiff([ORDERS]) },
			{ name: 'LegacyNotes', mapping: 'legacy_notes', ...withDiff([NOTES]) }
		]
	}]

	test('a mark by entity and by property: missing in the database, differs with both values; the columns and tables only in the database', () => {
		const comparison = comparisonOf(fetched, ['Customers', 'Orders'], '2026-12-01T10:00:00Z')
		expect(comparison.marks.Customers).toMatchObject({
			mark: 'differs',
			table: 'customers',
			differences: fetched[0].entities[0].differences,
			fields: {
				name: { mark: 'differs', text: NAME.text, database: 'string(80)', model: 'string(60)' },
				phone: { mark: 'missing', text: PHONE.text }
			},
			extraColumns: ['tax_id']
		})
		expect(comparison.marks.Orders).toMatchObject({ mark: 'missing', table: 'orders', fields: {}, extraColumns: [] })
		expect(comparison.onlyInDatabase).toEqual([{ name: 'LegacyNotes', table: 'legacy_notes', differences: ['missing in the model'], diff: [NOTES] }])
		expect(comparison.counts).toEqual({ missing: 1, extra: 1, differs: 1 })
		expect(comparison.inStep).toBe(false)
	})

	test('a gateway on λORM < 5.2 (differences without diff): marks by entity', () => {
		const old = [{ name: 'main', entities: [{ name: 'Customers', differences: [NAME.text] }, { name: 'Orders', differences: ['missing in the database'] }] }]
		const comparison = comparisonOf(old, ['Customers', 'Orders'], 'now')
		expect(comparison.marks.Customers).toMatchObject({ mark: 'differs', fields: {} })
		expect(comparison.marks.Orders.mark).toBe('missing')
	})

	test('nothing that differs: in step', () => {
		const comparison = comparisonOf([{ name: 'main', entities: [] }], ['Customers'], 'now')
		expect(comparison.inStep).toBe(true)
		expect(comparison.counts).toEqual({ missing: 0, extra: 0, differs: 0 })
	})

	test('the entities of the source by status, for the steps of pull: new, differs, only in the schema, equal', () => {
		const comparison = comparisonOf(fetched, ['Customers', 'Orders', 'Products'], 'now')
		expect(entitiesByStatus(comparison, ['Customers', 'Orders', 'Products']).map(({ diff, ...r }) => r)).toEqual([
			{ name: 'LegacyNotes', table: 'legacy_notes', status: 'new', differences: ['missing in the model'] },
			{ name: 'Customers', table: 'customers', status: 'differs', differences: fetched[0].entities[0].differences },
			{ name: 'Orders', table: 'orders', status: 'onlyInSchema', differences: ['missing in the database'] },
			{ name: 'Products', status: 'equal', differences: [] }
		])
	})
})

describe('the properties step of pull', () => {
	const customers = {
		name: 'Customers', table: 'customers', status: 'differs' as const,
		diff: [
			{ kind: 'column' as const, name: 'name', property: 'name', state: 'differs' as const, text: 'column name: string(80) in the database, string(60) in the model' },
			{ kind: 'column' as const, name: 'phone', property: 'phone', state: 'missing in the database' as const, text: 'column phone missing in the database' },
			{ kind: 'column' as const, name: 'tax_id', state: 'missing in the model' as const, text: 'column tax_id missing in the model' },
			{ kind: 'uniqueKey' as const, name: 'unique key', state: 'differs' as const, text: 'unique key: (code) in the database, (email) in the model' }
		]
	}
	const notes = { name: 'LegacyNotes', table: 'legacy_notes', status: 'new' as const, diff: [] }
	const structure = { entities: [{ name: 'LegacyNotes', mapping: 'legacy_notes', properties: [{ name: 'code', mapping: 'code' }, { name: 'body', mapping: 'body' }] }] }
	const none = { columns: {}, names: {}, tablePrefix: '' }

	test('the columns of an entity: of one that differs, its diff; of a new one, its table in the structure', () => {
		expect(pullColumnsOf(customers).map(c => [c.column, c.status])).toEqual([['name', 'differs'], ['phone', 'gone'], ['tax_id', 'new']])
		expect(pullColumnsOf(notes, structure).map(c => [c.column, c.status])).toEqual([['code', 'new'], ['body', 'new']])
		expect(pullColumnsOf(notes)).toEqual([])
	})

	test('everything chosen: only the entities (λORM does all of each one)', () => {
		expect(pullRequestOf([customers, notes], ['Customers', 'LegacyNotes'], none, structure)).toEqual({ entities: ['Customers', 'LegacyNotes'] })
		// the gone column chosen with the others: still all of them
		expect(pullRequestOf([customers], ['Customers'], { ...none, columns: { Customers: ['name', 'phone', 'tax_id'] } })).toEqual({ entities: ['Customers'] })
	})

	test('some columns left out: the chosen ones by the table; a gone one chosen takes out its property, left out keeps it', () => {
		const some = { columns: { Customers: ['tax_id'] }, names: { 'customers.tax_id': ' vat ', legacy_notes: '' }, tablePrefix: ' cmn_ ' }
		expect(pullRequestOf([customers, notes], ['Customers'], some, structure)).toEqual({ entities: ['Customers'], columns: { customers: ['tax_id'] }, names: { 'customers.tax_id': 'vat' }, tablePrefix: 'cmn_' })
		// only phone out of the model: the type of name and tax_id left as they are
		expect(pullRequestOf([customers], ['Customers'], { ...none, columns: { Customers: ['phone'] } })).toEqual({ entities: ['Customers'], columns: { customers: ['phone'] } })
		// everything but phone: its property stays
		expect(pullRequestOf([customers], ['Customers'], { ...none, columns: { Customers: ['name', 'tax_id'] } })).toEqual({ entities: ['Customers'], columns: { customers: ['name', 'tax_id'] } })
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
