import { describe, expect, test } from 'vitest'
import { fieldOfProblem, problemsOfElement, schemaProblemsOf } from '../src/domain/schemaProblems'

describe('the problems of a schema that did not start', () => {
	test('of the application: each one where λORM says it is (project.name, project/folder/name, the project)', () => {
		const problems = schemaProblemsOf('Invalid application: base.fullname: the PostgreSQL of the dialects is empty; Crm/Orders/latest: the type x is not one of folder; the project 1x is not an identifier; the project Sales has an empty file')
		expect(problems).toEqual([
			{ message: 'base.fullname: the PostgreSQL of the dialects is empty', project: 'base', name: 'fullname' },
			{ message: 'Crm/Orders/latest: the type x is not one of folder', project: 'Crm', folders: ['Orders'], name: 'latest' },
			{ message: 'the project 1x is not an identifier' },
			{ message: 'the project Sales has an empty file', project: 'Sales' }
		])
		expect(problemsOfElement(problems, 'base', 'fullname')).toHaveLength(1)
		expect(schemaProblemsOf('source main needs ORM_CNX')).toEqual([{ message: 'source main needs ORM_CNX' }])
		expect(schemaProblemsOf(undefined)).toEqual([])
	})

	test('the part of the form of a function a problem is about', () => {
		expect(fieldOfProblem('base.f: the PostgreSQL of the dialects is empty')).toEqual({ field: 'dialect', dialect: 'PostgreSQL' })
		expect(fieldOfProblem('base.f: the template of MySQL uses {x}, not a parameter')).toEqual({ field: 'dialect', dialect: 'MySQL' })
		expect(fieldOfProblem('base.f: the signature f(a) is not name(param:type, …):type')).toEqual({ field: 'signature' })
		expect(fieldOfProblem('base.f: a function needs at least one test')).toEqual({ field: 'tests' })
		expect(fieldOfProblem('base.f has no body')).toEqual({ field: 'body' })
	})
})
