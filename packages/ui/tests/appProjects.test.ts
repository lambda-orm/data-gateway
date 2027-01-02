// The elements of a project of the application (λORM ≥ 6): the kinds the + offers, and the content of a project in the tree.
import { describe, expect, test } from 'vitest'
import { APP_ELEMENT_KINDS, appContentOf } from '../src/domain/appProjects'

describe('a new element of a project', () => {
	test('the + offers a folder and each kind of element, a function by its kind', () => {
		expect(APP_ELEMENT_KINDS).toEqual(['folder', 'query', 'script', 'dashboard', 'listener', 'task', 'expressionFunction', 'dialectFunction', 'transformationFunction'])
	})

	test('the content of a project in the tree: its elements, the ones of a folder inside it', () => {
		expect(appContentOf([{ name: 'Customers', type: 'folder', content: [{ name: 'byName', type: 'query', body: 'x' }] }, { name: 'warm', type: 'task' }]))
			.toEqual([{ name: 'Customers', type: 'folder', content: [{ name: 'byName', type: 'query', callName: 'byName' }] }, { name: 'warm', type: 'task' }])
	})

describe('the tree of a project', () => {
	test('a query, a script or a function by the name it is called (its namespace, when its signature has one); the others by their name', () => {
		expect(appContentOf([
			{ name: 'distance', type: 'expressionFunction', signature: 'geo.distance(a:number, b:number):number' },
			{ name: 'fullname', type: 'dialectFunction', signature: 'fullname(p:Person):string' },
			{ name: 'byName', type: 'query', body: 'Customers' },
			{ name: 'move', type: 'script', signature: 'crm.move(a:string)' },
			{ name: 'sync', type: 'listener', on: ['insert'] }
		]).map(e => e.callName ?? e.name)).toEqual(['geo.distance', 'fullname', 'byName', 'crm.move', 'sync'])
	})
})
})
