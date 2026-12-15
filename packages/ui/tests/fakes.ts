import { QueryApiPort } from '../src/application/ports'
import { WhoAmI } from '../src/domain/operations'

export const WHO_READS: WhoAmI = { name: 'agent', permissions: ['read'], schema: 'northwind/v1', scripts: false }
export const WHO_ALL: WhoAmI = { name: 'backend', permissions: ['read', 'write', 'script', 'queue', 'stage.import', 'metadata.read'], schema: 'northwind/v1', scripts: true }

const named = (name: string, message: string, status?: number) => Object.assign(new Error(message), { name, status })

/** A gateway in memory: Products with three rows; "Nope" doesn't exist */
export class FakeApi implements QueryApiPort {
	public calls: { operation: string, args: unknown[] }[] = []
	public who: WhoAmI = WHO_ALL
	public rows: unknown = [{ id: 1, name: 'Chai' }, { id: 2, name: 'Chang' }, { id: 3, name: 'Aniseed Syrup' }]

	private record (operation: string, ...args: unknown[]) { this.calls.push({ operation, args }) }

	async schemas () { return [{ path: 'northwind/v1', status: 'ready' }, { path: 'northwind/v2', status: 'error', reason: 'down' }] }
	async whoami (schema: string) { this.record('whoami', schema); return { ...this.who, schema } }
	async typings () { return 'declare const Products: Queryable<QryProduct>' }
	private check (query: string) {
		if (query.includes('Nope')) throw named('SchemaError', 'Entity Nope not found', 400)
		// a property with a typo, and the suggestion of the gateway as data
		if (query.includes('p.nme')) throw Object.assign(named('SchemaError', 'nme is neither a property nor a relation of Products; did you mean name?', 400), { suggestions: [{ name: 'nme', didYouMean: ['name'] }] })
	}
	async plan (schema: string, query: string, options?: unknown) { this.record('plan', schema, query, options); this.check(query); return { entity: 'Products', sentence: 'SELECT 1' } }
	async metadata (schema: string, query: string, options?: unknown) {
		this.record('metadata', schema, query, options)
		this.check(query)
		if (!this.who.permissions.includes('metadata.read')) throw named('ForbiddenError', `"${this.who.name}" lacks the permission metadata.read`, 403)
		return {
			name: 'select', entity: 'Products', alias: 'p', clause: 'select', stage: 'default', view: 'default.owner',
			source: { name: 'Northwind', dialect: 'PostgreSQL', mapping: 'default' },
			mapping: { name: 'default', entity: 'Products', table: 'Products' },
			sentence: 'SELECT p.ProductName AS "name" FROM Products p',
			clauses: [{ name: 'map', expression: 'p => { name: p.name }', resolved: 'p => { name: upper(p.name) }' }],
			fields: [{ name: 'name', type: 'string', property: 'Products.name', column: 'ProductName', expression: 'p.name', readExp: 'upper(name)', resolved: 'upper(p.name)' }],
			children: []
		}
	}
	async model (schema: string, query: string) { this.record('model', schema, query); return [{ name: 'id', type: 'integer' }] }
	async parameters (schema: string, query: string) { this.record('parameters', schema, query); this.check(query); return [{ name: 'minPrice', type: 'decimal' }, { name: 'entity.name', type: 'string' }] }
	async constraints (schema: string, query: string) { this.record('constraints', schema, query); return { entity: 'Products', constraints: [] } }
	async execute (schema: string, query: string, data?: unknown, options?: unknown) { this.record('execute', schema, query, data, options); this.check(query); return this.rows }
	async executeQueued (schema: string, request: unknown) { this.record('executeQueued', schema, request); return 'queue-1' }
	async executeScript (schema: string, script: string, data?: unknown) { this.record('executeScript', schema, script, data); return 7 }
}
