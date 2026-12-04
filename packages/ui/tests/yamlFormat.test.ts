import { describe, expect, test } from 'vitest'
import { formatYaml } from '../src/domain/yamlFormat'

describe('a YAML formatted', () => {
	test('a long line of objects in blocks; its comments, its order and its values kept; short lists of scalars in one line', () => {
		const text = '# the base project\nname: base\ncontent: [{name: fullname, type: dialectFunction, description: get fullname from Person, signature: "fullname(person: PersonName):string", dialects: {base: "Concat(person.firstname, person.lastname)", PostgreSQL: ""}, tests: [{name: first, execute: \'fullname("Juan", "Perez")\', expected: Juan Perez, tolerance: 0}]}]\n'
		const formatted = formatYaml(text)!
		expect(formatted).toBe(`# the base project
name: base
content:
  - name: fullname
    type: dialectFunction
    description: get fullname from Person
    signature: "fullname(person: PersonName):string"
    dialects:
      base: "Concat(person.firstname, person.lastname)"
      PostgreSQL: ""
    tests:
      - name: first
        execute: 'fullname("Juan", "Perez")'
        expected: Juan Perez
        tolerance: 0
`)
		expect(formatYaml('entities:\n    - name: A\n      primaryKey: [ id ]\n      properties:   [ { name: id, type: integer } ]\n')).toBe('entities:\n  - name: A\n    primaryKey: [ id ]\n    properties:\n      - { name: id, type: integer }\n')
		expect(formatYaml('a: [1, 2\n')).toBeUndefined()
	})
})
