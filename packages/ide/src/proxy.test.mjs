import assert from 'node:assert/strict'
import test from 'node:test'
import { baseOf } from './proxy.ts'

const mcp = { port: 9293, basePath: '' }
const at = (management, publicUrl, scheme = 'http') => baseOf(new URL(management), { ...mcp, publicUrl }, scheme)

test('without a public URL: the host of the connection and the port of the transport', () => {
	assert.equal(at('http://127.0.0.1:19792'), 'http://127.0.0.1:9293')
	assert.equal(at('https://gw.acme.com', undefined, 'ws'), 'wss://gw.acme.com:9293')
})

test('the public URL on the host of the connection: its port is the published one', () => {
	assert.equal(at('http://127.0.0.1:19792', 'http://127.0.0.1:19793/'), 'http://127.0.0.1:19793')
	assert.equal(at('http://localhost:19792', 'ws://127.0.0.1:19794', 'ws'), 'ws://127.0.0.1:19794')
	assert.equal(at('https://gw.acme.com', 'https://gw.acme.com/mcp'), 'https://gw.acme.com/mcp')
})

test('the public URL on another host may be out of reach of the backend of the IDE', () => {
	assert.equal(at('http://data-gateway:9292', 'https://gw.acme.com'), 'http://data-gateway:9293')
	assert.equal(at('http://127.0.0.1:19792', 'not a url'), 'http://127.0.0.1:9293')
})
