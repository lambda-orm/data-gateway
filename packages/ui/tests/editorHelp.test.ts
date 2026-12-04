// The help of an editor as VSCode gives it: the tooltip of a name and the parameters of the call being written
import { describe, expect, test } from 'vitest'
import { activeParameterOf, callAt, hoverOf, itemOf, parametersOf, wordAt } from '../src/domain/editorHelp'
import { appFunctionsOf, scriptCompletions } from '../src/domain/scriptCompletion'

const language: any = {
	functions: [
		{ name: 'sqrt', params: [{ name: 'x', type: 'number' }], returnType: 'number', description: 'the square root' },
		{ name: 'concat', params: [{ name: 'values', type: 'any', multiple: true }], returnType: 'string', description: 'the values joined' }
	],
	operators: [],
	constants: ['true'],
	contexts: {}
}

describe('the help of an editor', () => {
	test('the name under the cursor, with the dots of a namespace', () => {
		expect(wordAt('return geo.distance(a, b)', 12)).toEqual({ word: 'geo.distance', startColumn: 8, endColumn: 20 })
		expect(wordAt('x = sqrt(2)', 6)).toEqual({ word: 'sqrt', startColumn: 5, endColumn: 9 })
		expect(wordAt('a + b', 3)).toBeUndefined()
	})

	test('the call whose arguments are written: its name, where it starts and which argument (strings and closed calls skipped)', () => {
		expect(callAt('x = geo.distance(a, ')).toEqual({ name: 'geo.distance', line: 1, column: 5, argument: 1 })
		expect(callAt('concat("a,b", sqrt(4), ')).toEqual({ name: 'concat', line: 1, column: 1, argument: 2 })
		expect(callAt('y = 1\nsqrt(')).toEqual({ name: 'sqrt', line: 2, column: 1, argument: 0 })
		expect(callAt('sqrt(2) + 1')).toBeUndefined()
	})

	test('the parameters of a signature, the one of an argument (the last one when it takes many)', () => {
		const params = parametersOf('concat(...values: any): string')
		expect(params).toEqual(['...values: any'])
		expect(activeParameterOf(params, 3)).toBe(0)
		expect(parametersOf('geo.distance(a: Coordinates, b: Coordinates): number')).toEqual(['a: Coordinates', 'b: Coordinates'])
	})

	test('the tooltip: the signature as code, then what it does', () => {
		const items = scriptCompletions(language, [], [], [], 'sqrt', 1)
		expect(hoverOf(itemOf(items, 'sqrt')!)).toEqual(['```\nsqrt(x: number): number\n```', 'the square root'])
	})
})

describe('the suggestions of a body (3xpr)', () => {
	const functions = appFunctionsOf([
		{ name: 'distance', type: 'expressionFunction', signature: 'geo.distance(a:Coordinates, b:Coordinates):number', description: 'the distance in km' },
		{ name: 'Geo', type: 'folder', content: [{ name: 'fullname', type: 'dialectFunction', signature: 'fullname(p:PersonName):string' }] },
		{ name: 'byName', type: 'query', body: 'x' }
	])

	test('the functions of the application by the name they are called', () => {
		expect(functions.map(f => f.name)).toEqual(['geo.distance', 'fullname'])
	})

	test('the parameters of its signature, the functions of the application and the ones of 3xpr, each with its help', () => {
		const items = scriptCompletions(language, functions, [{ name: 'coordA', type: 'Coordinates' }], [], '', 1)
		expect(items.map(i => i.label)).toEqual(['coordA', 'geo.distance', 'fullname', 'sqrt', 'concat', 'true'])
		expect(itemOf(items, 'geo.distance')).toMatchObject({ detail: 'geo.distance(a: Coordinates, b: Coordinates): number', documentation: 'the distance in km' })
	})

	test('after namespace., the functions in it', () => {
		expect(scriptCompletions(language, functions, [], [], 'x = geo.', 9).map(i => i.label)).toEqual(['distance'])
	})

	test('after a parameter that is an entity, its properties (with their type) and its relations; through a relation too', () => {
		const domain: any = {
			entities: [
				{ name: 'Orders', properties: [{ name: 'id', type: 'integer' }], relations: [{ name: 'customer', type: 'manyToOne', from: 'customerId', entity: 'Customers', to: 'id' }] },
				{ name: 'Customers', properties: [{ name: 'name', type: 'string' }], relations: [] }
			],
			abstracts: [{ name: 'PersonName', properties: [{ name: 'firstName', type: 'string' }, { name: 'lastName' }] }]
		}
		const params = [{ name: 'person', type: 'PersonName' }, { name: 'order', type: 'Orders' }, { name: 'n', type: 'number' }]
		const at = (line: string) => scriptCompletions(language, functions, params, [], line, line.length + 1, domain)
		expect(at('concat(person.').map(i => [i.label, i.detail])).toEqual([['firstName', 'string'], ['lastName', 'string']])
		expect(at('order.').map(i => [i.label, i.detail])).toEqual([['id', 'integer'], ['customer', 'manyToOne Customers']])
		expect(at('order.customer.na').map(i => i.label)).toEqual(['name'])
		// not an entity: the functions of 3xpr as methods
		expect(at('n.').map(i => i.label)).toEqual(['sqrt', 'concat'])
	})
})
