import { describe, expect, test } from 'vitest'
import { inheritanceOf, inheritedByBase, sourceOfDomain } from '../src/domain/inheritance'

// as Ilusor's Cloud: LocatedCatalog → Located → Audited
const entities = [
	{ name: 'Audited', abstract: true, properties: [{ name: 'createdAt', type: 'dateTime' }, { name: 'updatedAt', type: 'dateTime' }] },
	{ name: 'Located', abstract: true, extends: 'Audited', properties: [{ name: 'locationId', length: 36, required: true }], relations: [{ name: 'location', from: 'locationId', entity: 'Locations', to: 'id', weak: true }] },
	{ name: 'LocatedCatalog', abstract: true, extends: 'Located', properties: [{ name: 'code', type: 'text', required: true }, { name: 'name', type: 'text' }] },
	{ name: 'Areas', extends: 'LocatedCatalog', properties: [{ name: 'areaTypeId', type: 'text' }, { name: 'name', type: 'text', required: true }], relations: [{ name: 'location', weak: true, target: 'areas' }] },
	{ name: 'Countries', properties: [{ name: 'code' }] },
	{ name: 'A', extends: 'B', properties: [{ name: 'a' }] },
	{ name: 'B', extends: 'A', properties: [{ name: 'b' }] },
	{ name: 'Orphan', extends: 'Missing', properties: [{ name: 'x' }] }
]

describe('inheritanceOf', () => {
	test('the chain, the nearest first; the inherited ones first (λORM ≥ 5, L51), by where they come from, then the own ones', () => {
		const inheritance = inheritanceOf(entities, 'Areas')
		expect(inheritance.bases).toEqual(['LocatedCatalog', 'Located', 'Audited'])
		expect(inheritance.properties.map(i => [i.row.name, i.from])).toEqual([
			['createdAt', 'Audited'], ['updatedAt', 'Audited'], ['locationId', 'Located'], ['code', 'LocatedCatalog'], ['areaTypeId', 'Areas'], ['name', 'Areas']
		])
	})
	test('an own one with the name of an inherited one redefines it, taking from it what it does not say', () => {
		const inheritance = inheritanceOf(entities, 'Areas')
		expect(inheritance.properties.find(i => i.row.name === 'name')).toEqual({ row: { name: 'name', type: 'text', required: true }, from: 'Areas', redefines: 'LocatedCatalog' })
		expect(inheritance.relations).toEqual([{ row: { name: 'location', from: 'locationId', entity: 'Locations', to: 'id', weak: true, target: 'areas' }, from: 'Areas', redefines: 'Located' }])
	})
	test('the inherited ones, by base: not the own ones nor the redefined ones', () => {
		const inheritance = inheritanceOf(entities, 'Areas')
		expect(inheritedByBase(inheritance, 'properties')).toEqual([
			['LocatedCatalog', [{ name: 'code', type: 'text', required: true }]],
			['Located', [{ name: 'locationId', length: 36, required: true }]],
			['Audited', [{ name: 'createdAt', type: 'dateTime' }, { name: 'updatedAt', type: 'dateTime' }]]
		])
		expect(inheritedByBase(inheritance, 'relations')).toEqual([])
	})
	test('without extends, a cycle, a base that does not exist or no entity: nothing inherited', () => {
		expect(inheritanceOf(entities, 'Countries').bases).toEqual([])
		expect(inheritanceOf(entities, 'A').bases).toEqual(['B'])
		expect(inheritanceOf(entities, 'A').properties.map(i => i.row.name)).toEqual(['b', 'a'])
		expect(inheritanceOf(entities, 'Orphan')).toEqual({ bases: [], properties: [{ row: { name: 'x' }, from: 'Orphan' }], relations: [] })
		expect(inheritanceOf(entities, 'Nope').bases).toEqual([])
		expect(inheritanceOf(undefined, 'Areas').bases).toEqual([])
	})

	test('several bases (λORM ≥ 5): what each gives, the first one first', () => {
		const list = [...entities, { name: 'Tagged', abstract: true, properties: [{ name: 'tags' }] }, { name: 'Devices', extends: ['Located', 'Tagged'], properties: [{ name: 'serial' }] }]
		const inheritance = inheritanceOf(list, 'Devices')
		expect(inheritance.bases).toEqual(['Located', 'Audited', 'Tagged'])
		expect(inheritance.properties.map(i => [i.row.name, i.from])).toEqual([['createdAt', 'Audited'], ['updatedAt', 'Audited'], ['locationId', 'Located'], ['tags', 'Tagged'], ['serial', 'Devices']])
	})
})

describe('the inheritance from the completed domain (λORM ≥ 5: extends, inheritedFrom, domain.abstracts)', () => {
	const domain = {
		abstracts: [
			{ name: 'Audited', properties: [{ name: 'createdAt', type: 'dateTime' }] },
			{ name: 'Located', extends: 'Audited', properties: [{ name: 'createdAt', type: 'dateTime', inheritedFrom: 'Audited' }, { name: 'locationId' }] }
		],
		entities: [{ name: 'Areas', extends: 'Located', properties: [{ name: 'createdAt', type: 'dateTime', inheritedFrom: 'Audited' }, { name: 'locationId', inheritedFrom: 'Located' }, { name: 'code' }] }]
	}
	test('the entities as written: their extends, their own properties, the abstract ones as abstract', () => {
		const source = sourceOfDomain(domain)!
		expect(source.map(e => [e.name, e.abstract === true, e.properties.map((p: any) => p.name)])).toEqual([
			['Audited', true, ['createdAt']], ['Located', true, ['locationId']], ['Areas', false, ['code']]
		])
		expect(inheritanceOf(source, 'Areas').properties.map(i => [i.row.name, i.from])).toEqual([['createdAt', 'Audited'], ['locationId', 'Located'], ['code', 'Areas']])
	})
	test('a domain of an older λORM says nothing of it: the lambdaORM.yaml then', () => {
		expect(sourceOfDomain({ entities: [{ name: 'Areas', properties: [{ name: 'code' }] }] })).toBeUndefined()
		expect(sourceOfDomain(undefined)).toBeUndefined()
	})
})
