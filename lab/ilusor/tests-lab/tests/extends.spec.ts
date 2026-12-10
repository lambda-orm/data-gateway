// Abstract entities and `extends` (docs/LAMBDAORM_PENDING.md L45–L53, and P1, P4, P5, P6 of
// docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md), as Ilusor's Cloud uses them: Audited, and Catalog / Located (extends
// Audited) / LocatedCatalog (extends Located). Checked on the completed schema (`orm.schema.complete`), without a
// database (P6: two push on SQLjs, a file): `npm run model` runs it without the lab's Postgres.
import fs from 'fs'
import os from 'os'
import path from 'path'
import yaml from 'js-yaml'
import { Orm } from '@lambdaorm/lib'

type Json = any

/** The schema completed as λORM loads it (each test its own: complete changes it in place) */
const complete = (schema: Json): Json => {
	new Orm().schema.complete(schema)
	return schema
}
const entityOf = (schema: Json, name: string): Json => schema.domain.entities.find((e: Json) => e.name === name)
const propertyOf = (schema: Json, entity: string, name: string): Json => entityOf(schema, entity)?.properties?.find((p: Json) => p.name === name)
const relationOf = (schema: Json, entity: string, name: string): Json => entityOf(schema, entity)?.relations?.find((r: Json) => r.name === name)
const names = (rows: Json[] = []): string[] => rows.map(p => p.name)

const audited = (): Json => ({
	name: 'Audited',
	abstract: true,
	properties: [
		{ name: 'createdAt', type: 'dateTime', required: true },
		{ name: 'createdBy', length: 128, required: true }
	]
})
const located = (): Json => ({
	name: 'Located',
	abstract: true,
	extends: 'Audited',
	properties: [{ name: 'locationId', length: 36, required: true }],
	relations: [{ name: 'location', from: 'locationId', entity: 'Locations', to: 'id', weak: true }]
})
const locations = (): Json => ({ name: 'Locations', primaryKey: ['id'], properties: [{ name: 'id', length: 36, required: true }] })
/** A source and its stage: without them `complete` leaves the domain as it is (no defaults, nothing to see) */
const infrastructure = (mapping: Json = { name: 'catalog' }): Json => ({
	mappings: [mapping],
	sources: [{ name: 'catalog', dialect: 'PostgreSQL', mapping: mapping.name, connection: {} }],
	stages: [{ name: 'default', sources: [{ name: 'catalog' }] }]
})
const domain = (...entities: Json[]): Json => ({ domain: { entities }, infrastructure: infrastructure() })
/** The entity of a mapping of a completed schema */
const mappingOf = (schema: Json, mapping: string, entity: string): Json =>
	schema.infrastructure.mappings.find((m: Json) => m.name === mapping)?.entities?.find((e: Json) => e.name === entity)
const columns = (schema: Json, mapping: string, entity: string): Record<string, string> =>
	Object.fromEntries((mappingOf(schema, mapping, entity)?.properties ?? []).map((p: Json) => [p.name, p.mapping]))
/** The model of the lab (workspace/ilusor/lambdaORM.yaml), completed */
const ilusor = (): Json => complete(yaml.load(fs.readFileSync(path.join(__dirname, '..', '..', 'workspace', 'ilusor', 'lambdaORM.yaml'), 'utf8')))
/** Audited of the Postgres mappings: its columns in snake_case */
const auditedColumns = (): Json => ({ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', mapping: 'created_at' }, { name: 'createdBy', mapping: 'created_by' }] })

describe('extends', () => {
	test('a chain gives the child the properties and relations of every base (as Ilusor uses it today)', () => {
		const schema = complete(domain(audited(), located(), locations(), {
			name: 'Areas',
			extends: 'Located',
			primaryKey: ['locationId', 'code'],
			properties: [{ name: 'code', length: 64, required: true }]
		}))
		expect(names(entityOf(schema, 'Areas').properties).sort()).toEqual(['code', 'createdAt', 'createdBy', 'locationId'])
		expect(relationOf(schema, 'Areas', 'location')).toMatchObject({ from: 'locationId', entity: 'Locations', to: 'id', weak: true })
		expect(entityOf(schema, 'Located')).toBeUndefined()
	})

	test('L45 a child that says only the target of an inherited relation keeps the base\'s weak', () => {
		const schema = complete(domain(audited(), located(), locations(), {
			name: 'Areas',
			extends: 'Located',
			primaryKey: ['locationId', 'code'],
			properties: [{ name: 'code', length: 64, required: true }],
			relations: [{ name: 'location', target: 'areas' }]
		}))
		expect(relationOf(schema, 'Areas', 'location')).toMatchObject({ entity: 'Locations', weak: true, target: 'areas' })
	})

	test('L45 a child that says only the length of an inherited property keeps the base\'s type and required', () => {
		const schema = complete(domain(audited(), {
			name: 'Notes',
			extends: 'Audited',
			primaryKey: ['id'],
			properties: [{ name: 'id', length: 36, required: true }, { name: 'createdBy', length: 255 }]
		}))
		expect(propertyOf(schema, 'Notes', 'createdBy')).toMatchObject({ length: 255, required: true })
	})

	test('L46 a child without primaryKey gets its base\'s', () => {
		const schema = complete(domain(audited(), {
			name: 'Catalog',
			abstract: true,
			extends: 'Audited',
			primaryKey: ['code'],
			properties: [{ name: 'code', length: 64, required: true }, { name: 'name', length: 255 }]
		}, {
			name: 'Brands',
			extends: 'Catalog',
			properties: [{ name: 'country', length: 2 }]
		}))
		expect(entityOf(schema, 'Brands').primaryKey).toEqual(['code'])
	})

	test('L47 a child gets the constraints and the uniqueKey of its base', () => {
		const schema = complete(domain({
			name: 'ThresholdBand',
			abstract: true,
			uniqueKey: ['ownerId', 'position'],
			properties: [{ name: 'ownerId', length: 36, required: true }, { name: 'position', type: 'integer', required: true }, { name: 'color', length: 7 }],
			constraints: [{ message: 'color is #rrggbb', condition: 'isNull(color) || test(color, "^#[0-9a-fA-F]{6}$")' }]
		}, {
			name: 'PropertyThresholdBands',
			extends: 'ThresholdBand',
			primaryKey: ['id'],
			properties: [{ name: 'id', length: 36, required: true }]
		}))
		const band = entityOf(schema, 'PropertyThresholdBands')
		expect(band.uniqueKey).toEqual(['ownerId', 'position'])
		expect((band.constraints || []).map((c: Json) => c.message)).toContain('color is #rrggbb')
	})

	test('L48 an entity extends two bases: the properties and relations of both', () => {
		const locatedOnly = located()
		delete locatedOnly.extends
		const schema = complete(domain(audited(), locatedOnly, locations(), {
			name: 'Areas',
			extends: ['Audited', 'Located'],
			primaryKey: ['locationId', 'code'],
			properties: [{ name: 'code', length: 64, required: true }]
		}))
		expect(names(entityOf(schema, 'Areas').properties).sort()).toEqual(['code', 'createdAt', 'createdBy', 'locationId'])
		expect(relationOf(schema, 'Areas', 'location')).toMatchObject({ entity: 'Locations', weak: true })
	})

	test('L49 `properties:` with no items (null) loads, or the error names the entity', () => {
		let error: Error | undefined
		let schema: Json
		try {
			schema = complete(domain(audited(), {
				name: 'Catalog',
				abstract: true,
				extends: 'Audited',
				properties: [{ name: 'code', length: 64, required: true }]
			}, {
				name: 'Thresholds',
				extends: 'Catalog',
				primaryKey: ['code'],
				properties: null
			}))
		} catch (e) { error = e as Error }
		if (error) expect(error.message).toMatch(/Thresholds/)
		else expect(names(entityOf(schema, 'Thresholds').properties).sort()).toEqual(['code', 'createdAt', 'createdBy'])
	})

	test('L50 today: the entity of a mapping that says extends gets the mapping of its abstract', () => {
		const schema = complete({
			...domain(audited(), {
				name: 'Brands',
				extends: 'Audited',
				primaryKey: ['code'],
				properties: [{ name: 'code', length: 64, required: true }]
			}),
			infrastructure: infrastructure({
				name: 'catalog',
				entities: [
					{ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', mapping: 'created_at', dbType: 'timestamptz(3)' }, { name: 'createdBy', mapping: 'created_by' }] },
					{ name: 'Brands', extends: 'Audited', mapping: 'cat_brands' }
				]
			})
		})
		const brands = schema.infrastructure.mappings[0].entities.find((e: Json) => e.name === 'Brands')
		expect(brands.properties.find((p: Json) => p.name === 'createdAt')).toMatchObject({ mapping: 'created_at', dbType: 'timestamptz(3)' })
	})

	test('L50 the entity of a mapping gets the mapping of the abstract it extends, without saying extends again', () => {
		const schema = complete({
			...domain(audited(), {
				name: 'Brands',
				extends: 'Audited',
				primaryKey: ['code'],
				properties: [{ name: 'code', length: 64, required: true }]
			}),
			infrastructure: infrastructure({
				name: 'catalog',
				entities: [
					{ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', mapping: 'created_at', dbType: 'timestamptz(3)' }, { name: 'createdBy', mapping: 'created_by' }] },
					{ name: 'Brands', mapping: 'cat_brands' }
				]
			})
		})
		const brands = schema.infrastructure.mappings[0].entities.find((e: Json) => e.name === 'Brands')
		expect(brands.properties.find((p: Json) => p.name === 'createdAt')).toMatchObject({ mapping: 'created_at', dbType: 'timestamptz(3)' })
	})

	test('L51 the inherited properties go before the entity\'s own (the columns of a created table)', () => {
		const schema = complete(domain(audited(), located(), locations(), {
			name: 'Areas',
			extends: 'Located',
			primaryKey: ['locationId', 'code'],
			properties: [{ name: 'code', length: 64, required: true }]
		}))
		expect(names(entityOf(schema, 'Areas').properties)).toEqual(['createdAt', 'createdBy', 'locationId', 'code'])
	})

	test('L52 an entity extends one of domain.abstracts; the abstracts don\'t reach the completed entities', () => {
		const base = audited()
		delete base.abstract
		const schema = complete({
			domain: {
				abstracts: [base],
				entities: [{ name: 'Brands', extends: 'Audited', primaryKey: ['code'], properties: [{ name: 'code', length: 64, required: true }] }]
			},
			infrastructure: infrastructure()
		})
		expect(names(entityOf(schema, 'Brands').properties).sort()).toEqual(['code', 'createdAt', 'createdBy'])
		expect(names(schema.domain.entities)).toEqual(['Brands'])
	})

	test('L53 the completed entity says what it extends and where each inherited property comes from', () => {
		const schema = complete(domain(audited(), located(), locations(), {
			name: 'Areas',
			extends: 'Located',
			primaryKey: ['locationId', 'code'],
			properties: [{ name: 'code', length: 64, required: true }]
		}))
		expect(entityOf(schema, 'Areas').extends).toBe('Located')
		expect(propertyOf(schema, 'Areas', 'createdAt').inheritedFrom).toBe('Audited')
		expect(propertyOf(schema, 'Areas', 'locationId').inheritedFrom).toBe('Located')
		expect(propertyOf(schema, 'Areas', 'code').inheritedFrom).toBeUndefined()
		expect(relationOf(schema, 'Areas', 'location').inheritedFrom).toBe('Located')
	})

	// P1–P6 of docs/pending/ILUSOR_ENTITIES_ABSTRACTS_PLAN.md §8 (base 6.2.0, lib 7.1.2)
	test('P1 the mappings that extend a mapping of abstracts get its columns', () => {
		const schema = complete({
			domain: {
				abstracts: [audited()],
				entities: [
					{ name: 'Brands', extends: 'Audited', primaryKey: ['code'], properties: [{ name: 'code', length: 64, required: true }] },
					{ name: 'Docs', extends: 'Audited', primaryKey: ['id'], properties: [{ name: 'id', length: 36, required: true }] }
				]
			},
			infrastructure: {
				// postgres has no source: only the abstracts the mappings of each Postgres schema extend
				mappings: [
					{ name: 'postgres', entities: [auditedColumns()] },
					{ name: 'iotCatalog', extends: 'postgres', entities: [{ name: 'Brands', mapping: 'brands' }] },
					{ name: 'crm', extends: 'postgres', entities: [{ name: 'Docs', mapping: 'docs' }] }
				],
				sources: [
					{ name: 'iotCatalog', dialect: 'PostgreSQL', mapping: 'iotCatalog', connection: {} },
					{ name: 'crm', dialect: 'PostgreSQL', mapping: 'crm', connection: {} }
				],
				stages: [{ name: 'default', sources: [{ name: 'iotCatalog', condition: 'entity == "Brands"' }, { name: 'crm' }] }]
			}
		})
		expect(columns(schema, 'iotCatalog', 'Brands')).toEqual({ createdAt: 'created_at', createdBy: 'created_by', code: 'code' })
		expect(columns(schema, 'crm', 'Docs')).toEqual({ createdAt: 'created_at', createdBy: 'created_by', id: 'id' })
	})

	test('P1 the model of the lab: every Postgres mapping extends postgres and gets its abstracts', () => {
		const raw: Json = yaml.load(fs.readFileSync(path.join(__dirname, '..', '..', 'workspace', 'ilusor', 'lambdaORM.yaml'), 'utf8'))
		const postgres = ['common', 'iotCatalog', 'crm', 'iam', 'sales', 'perception', 'iotLocation']
		for (const mapping of raw.infrastructure.mappings.filter((m: Json) => postgres.includes(m.name))) {
			expect({ mapping: mapping.name, extends: mapping.extends }).toEqual({ mapping: mapping.name, extends: 'postgres' })
			// no copies of the abstracts of postgres
			expect(mapping.entities.filter((e: Json) => e.abstract).map((e: Json) => e.name)).toEqual([])
		}
		expect(raw.infrastructure.sources.map((s: Json) => s.mapping)).not.toContain('postgres')
		const schema = ilusor()
		expect(columns(schema, 'crm', 'Companies')).toMatchObject({ createdAt: 'created_at', updatedBy: 'updated_by', nameNormalized: 'name_normalized' })
		expect(columns(schema, 'iotLocation', 'Areas')).toMatchObject({ createdAt: 'created_at', locationId: 'location_id' })
	})

	test('P4 the mapping follows the whole domain chain, though an abstract in between has no entity in the mapping', () => {
		// as Catalog (Named) and LocatedCatalog (Named): no empty entity in iotCatalog / iotLocation for the chain to go on
		const named = (): Json => ({ name: 'Named', abstract: true, properties: [{ name: 'name', length: 255, required: true }, { name: 'nameNormalized', length: 255 }] })
		const catalog = (): Json => ({ name: 'Catalog', abstract: true, extends: 'Named', primaryKey: ['code'], properties: [{ name: 'code', length: 255, required: true }] })
		const schema = complete({
			domain: {
				entities: [audited(), named(), catalog(), { name: 'DeviceTypes', extends: ['Audited', 'Catalog'], properties: [{ name: 'icon', length: 64 }] }]
			},
			infrastructure: infrastructure({
				name: 'catalog',
				entities: [
					auditedColumns(),
					{ name: 'Named', abstract: true, properties: [{ name: 'nameNormalized', mapping: 'name_normalized' }] },
					{ name: 'DeviceTypes', mapping: 'cat_device_types' }
				]
			})
		})
		expect(columns(schema, 'catalog', 'DeviceTypes')).toMatchObject({ createdAt: 'created_at', nameNormalized: 'name_normalized', code: 'code', icon: 'icon' })
		const lab = ilusor()
		expect(mappingOf(lab, 'iotCatalog', 'Catalog')).toBeUndefined()
		expect(columns(lab, 'iotCatalog', 'DeviceTypes')).toMatchObject({ createdAt: 'created_at', nameNormalized: 'name_normalized' })
		expect(columns(lab, 'iotLocation', 'Zones')).toMatchObject({ createdAt: 'created_at', locationId: 'location_id', nameNormalized: 'name_normalized' })
	})

	test('P5 an entity of a mapping without the abstract doesn\'t take it from another mapping (FerretDB)', () => {
		const schema = complete({
			domain: {
				abstracts: [audited()],
				entities: [{ name: 'Quotes', extends: 'Audited', primaryKey: ['id'], properties: [{ name: 'id', length: 36, required: true }] }]
			},
			infrastructure: {
				mappings: [
					{ name: 'sales', entities: [auditedColumns(), { name: 'Quotes', mapping: 'quotes' }] },
					{ name: 'salesDocuments', entities: [{ name: 'Quotes', mapping: 'quotes', properties: [{ name: 'id', mapping: '_id' }] }] }
				],
				sources: [
					{ name: 'sales', dialect: 'PostgreSQL', mapping: 'sales', connection: {} },
					{ name: 'salesDocuments', dialect: 'MongoDB', mapping: 'salesDocuments', connection: {} }
				],
				stages: [{ name: 'default', sources: [{ name: 'sales' }, { name: 'salesDocuments' }] }]
			}
		})
		expect(columns(schema, 'sales', 'Quotes')).toEqual({ createdAt: 'created_at', createdBy: 'created_by', id: 'id' })
		expect(columns(schema, 'salesDocuments', 'Quotes')).toEqual({ id: '_id', createdAt: 'createdAt', createdBy: 'createdBy' })
		// the lab: the FerretDB mappings don't declare Audited, Located or Schedule, and keep the names of the properties
		const lab = ilusor()
		expect(mappingOf(lab, 'salesDocuments', 'Audited')).toBeUndefined()
		expect(columns(lab, 'salesDocuments', 'Quotes')).toMatchObject({ createdAt: 'createdAt', updatedBy: 'updatedBy', companySnapshot: 'company' })
		expect(columns(lab, 'salesDocuments', 'InstallationReports')).toMatchObject({ locationId: 'locationId', scheduledStartDate: 'scheduledStart' })
		expect(columns(lab, 'iotLocationDocuments', 'Processes')).toMatchObject({ locationId: 'locationId' })
	})

	describe('P6 push of entities with constraints', () => {
		// constraints make no DDL: a second push failed with `key not found in constraints`. On SQLjs (a file), no database
		let dir: string
		beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ilusor-p6-')) })
		afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })
		const model = (extra: Json[] = [], constraints: Json[] = [{ message: 'color is #rrggbb', condition: 'isNull(color) || test(color, "^#[0-9a-fA-F]{6}$")' }]): Json => ({
			domain: {
				entities: [{
					name: 'ThresholdBands',
					primaryKey: ['id'],
					properties: [{ name: 'id', type: 'integer', required: true }, { name: 'color', length: 7 }, ...extra],
					constraints
				}]
			},
			infrastructure: {
				paths: { state: dir },
				mappings: [{ name: 'main' }],
				sources: [{ name: 'main', dialect: 'SQLjs', mapping: 'main', connection: JSON.stringify({ file: path.join(dir, 'p6.sqlite') }) }],
				stages: [{ name: 'default', sources: [{ name: 'main' }] }]
			}
		})
		const push = async (schema: Json, execute = true): Promise<string[]> => {
			const orm = new Orm()
			try {
				await orm.init(schema)
				const sentences: string[] = await orm.stage.push({ stage: 'default' }).sentence()
				if (execute) await orm.stage.push({ stage: 'default' }).execute()
				return sentences
			} finally { await orm.end() }
		}
		test('a second push without changes writes nothing', async () => {
			await push(model())
			expect(await push(model(), false)).toEqual([])
		})
		test('a second push adds a column; a changed constraint writes nothing', async () => {
			await push(model())
			expect((await push(model([{ name: 'label', length: 64 }]), false)).join('\n')).toMatch(/ADD.*label/i)
			expect(await push(model([], [{ message: 'color of 7', condition: 'isNull(color) || length(color) == 7' }]), false)).toEqual([])
		})
	})
})
