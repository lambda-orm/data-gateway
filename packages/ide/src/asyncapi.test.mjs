import test from 'node:test'
import assert from 'node:assert/strict'
import { readyAsyncApi } from './asyncapi.ts'

const document = {
	asyncapi: '3.0.0',
	channels: { schema: { address: '/{schema}', messages: { request: { $ref: '#/components/messages/request' } } } },
	operations: { call: { action: 'receive', channel: { $ref: '#/channels/schema' }, messages: [{ $ref: '#/channels/schema/messages/request' }] } },
	components: {
		messages: { request: { payload: { $ref: '#/components/schemas/node' } } },
		schemas: { node: { type: 'object', properties: { next: { $ref: '#/components/schemas/node' } } } }
	}
}

test('an AsyncAPI document for its viewer: its references resolved and its objects named', () => {
	const before = structuredClone(document)
	const ready = readyAsyncApi(document)
	assert.deepEqual(document, before)
	assert.equal(ready['x-parser-spec-parsed'], true)
	assert.equal(ready.operations.call.channel.address, '/{schema}')
	assert.equal(ready.operations.call.channel['x-parser-unique-object-id'], 'schema')
	// a reference to another one
	assert.equal(ready.operations.call.messages[0]['x-parser-unique-object-id'], 'request')
	assert.equal(ready.operations.call.messages[0].payload['x-parser-schema-id'], 'node')
})

test('a schema that has itself does not go round for ever', () => {
	assert.doesNotThrow(() => JSON.stringify(readyAsyncApi(document)))
})
