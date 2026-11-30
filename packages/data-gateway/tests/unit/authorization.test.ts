// Permissions (docs/DATA_GATEWAY.md §6.2) and what a query does, from its metadata.
import { authorize, authorizeEntity, authorizeQuery, requiredPermissions } from '../../src/lib/domain/auth/authorizationPolicy'
import { principal } from '../../src/lib/domain/auth/principal'
import { classifyQuery } from '../../src/lib/domain/query/queryClassification'

describe('query classification (orm.metadata)', () => {
	const sentence = (name: string, entity: string, children: any[] = []): any => ({ classtype: 'Sentence', name, entity, children })

	test('a select reads', () => {
		expect(classifyQuery(sentence('select', 'Products', [{ classtype: 'Field', name: 'id', children: [] }])))
			.toEqual({ actions: ['select'], entities: ['Products'], writes: false, needs: { Products: { read: true } } })
	})

	test('a write in the root or in an include writes', () => {
		for (const action of ['insert', 'update', 'delete', 'upsert', 'merge', 'bulkInsert']) {
			expect(classifyQuery(sentence(action, 'Products')).writes).toBe(true)
		}
		const include = sentence('select', 'Orders', [{ classtype: 'Arrow', name: 'include', children: [sentence('insert', 'Orders.details')] }])
		expect(classifyQuery(include)).toEqual({ actions: ['select', 'insert'], entities: ['Orders', 'Orders.details'], writes: true, needs: { Orders: { read: true }, 'Orders.details': { write: true } } })
	})

	test('no sentence found is treated as a write, to be safe', () => {
		expect(classifyQuery({ classtype: 'Constant', name: '1', children: [] } as any).writes).toBe(true)
	})
})

describe('authorization policy', () => {
	const reader = principal('agent', ['read'])
	const writer = principal('backend', ['read', 'write'])

	test('permissions by operation', () => {
		expect(requiredPermissions('plan')).toEqual(['read'])
		expect(requiredPermissions('execute', false)).toEqual(['read'])
		expect(requiredPermissions('execute', true)).toEqual(['write'])
		expect(requiredPermissions('executeQueued', false)).toEqual(['queue'])
		expect(requiredPermissions('executeQueued', true)).toEqual(['queue', 'write'])
		expect(requiredPermissions('executeScript')).toEqual(['script'])
		expect(requiredPermissions('stageImport')).toEqual(['stage.import'])
		// an export copies every row: not a read of a role of λORM (docs/DATA_GATEWAY_AUTHORIZATION.md §6)
		expect(requiredPermissions('stageExport')).toEqual(['stage.export'])
	})

	test('a missing permission answers 403 naming the credential and the permission', () => {
		expect(() => authorize(reader, 'execute', false)).not.toThrow()
		expect(() => authorize(reader, 'execute', true)).toThrow(expect.objectContaining({
			status: 403, name: 'ForbiddenError', message: 'the credential "agent" does not have the "write" permission'
		}))
		expect(() => authorize(writer, 'execute', true)).not.toThrow()
		expect(() => authorize(writer, 'executeScript')).toThrow(expect.objectContaining({ status: 403 }))
	})
})

describe('authorization of a query, entity by entity (docs/DATA_GATEWAY_AUTHORIZATION.md §6)', () => {
	const ana = { ...principal('ana', ['read', 'write']), stage: 'default', access: { Orders: { read: true, write: true }, 'Orders.details': { read: true, write: true }, Customers: { read: true, write: false } } }

	test('every entity of the query against what its stage gives; 403 with all that is missing', () => {
		expect(() => authorizeQuery(ana, 'execute', { writes: true, needs: { Orders: { write: true }, 'Orders.details': { write: true } } })).not.toThrow()
		expect(() => authorizeQuery(ana, 'execute', { writes: false, needs: { Orders: { read: true }, Customers: { read: true } } })).not.toThrow()
		expect(() => authorizeQuery(ana, 'execute', { writes: true, needs: { Customers: { write: true }, Payments: { read: true } } })).toThrow(expect.objectContaining({
			status: 403, message: '"ana" may not write Customers, read Payments (stage default)'
		}))
	})

	test('queued: the action queue first', () => {
		expect(() => authorizeQuery(ana, 'executeQueued', { writes: false, needs: { Orders: { read: true } } })).toThrow(expect.objectContaining({ status: 403, message: expect.stringContaining('"queue"') }))
		const queuer = { ...ana, permissions: new Set([...ana.permissions, 'queue' as const]) }
		expect(() => authorizeQuery(queuer, 'executeQueued', { writes: false, needs: { Orders: { read: true } } })).not.toThrow()
	})

	test("'*': every entity; a principal without access (adapter none, a test): its permissions read and write", () => {
		const all = { ...principal('x', ['read']), access: { '*': { read: true, write: false } } }
		expect(() => authorizeQuery(all, 'execute', { writes: false, needs: { Anything: { read: true } } })).not.toThrow()
		expect(() => authorizeQuery(all, 'execute', { writes: true, needs: { Anything: { write: true } } })).toThrow(expect.objectContaining({ status: 403 }))
		expect(() => authorizeQuery(principal('r', ['read']), 'execute', { writes: true, needs: { A: { write: true } } })).toThrow(expect.objectContaining({ message: expect.stringContaining('"write"') }))
		expect(() => authorizeEntity(ana, 'Customers', 'read')).not.toThrow()
		expect(() => authorizeEntity(ana, 'Customers', 'write')).toThrow(expect.objectContaining({ message: '"ana" may not write Customers (stage default)' }))
	})
})
