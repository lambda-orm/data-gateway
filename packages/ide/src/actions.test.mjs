import assert from 'node:assert/strict'
import test from 'node:test'
import { givesAction, withAction } from './actions.ts'

const every = ['roles', 'settings', 'schema.admin', 'session.admin']

test('a role has an action by its name, by * and by the wildcard of its group', () => {
	assert.deepEqual(every.filter(a => givesAction(['*'], a)), every)
	assert.deepEqual(every.filter(a => givesAction(['roles', 'schema.*'], a)), ['roles', 'schema.admin'])
	assert.deepEqual(every.filter(a => givesAction(undefined, a)), [])
})

test('an action taken from a wildcard leaves the rest by their names; the others stay as they are written', () => {
	assert.deepEqual(withAction(['*'], 'settings', false, every), ['roles', 'schema.admin', 'session.admin'])
	assert.deepEqual(withAction(['schema.*', 'roles'], 'roles', false, every), ['schema.*'])
	assert.deepEqual(withAction(['*'], 'roles', true, every), ['*'])
	assert.deepEqual(withAction(['roles'], 'settings', true, every), ['roles', 'settings'])
})
