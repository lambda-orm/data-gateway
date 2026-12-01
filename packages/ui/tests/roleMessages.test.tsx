// What the role of who calls doesn't allow is said plainly: a query refused (403) with its role and what it couldn't,
// the entities of a diagram its role doesn't see, an entity its role doesn't see.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { ResultViewer } from '../src/components/ResultViewer'
import { DomainDiagram } from '../src/components/DomainDiagram'
import { EntityView } from '../src/components/EntityView'
import { failure } from '../src/domain/results'
import { DomainInfo } from '../src/domain/diagram'
import type { LayoutPort } from '../src/infrastructure/elkLayout'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const DOMAIN: DomainInfo = { entities: [{ name: 'Orders', primaryKey: ['id'], properties: [{ name: 'id', type: 'integer' }], relations: [] }] }
class RoleApi extends FakeApi {
	constructor () { super(); this.who = { ...this.who, view: 'catalog.admin' } }
	async domain () { return DOMAIN }
}
const layout: LayoutPort = async ({ nodes }) => ({ nodes: new Map(nodes.map((n, i) => [n.id, { x: i * 300, y: 0 }])), edges: new Map(), width: 600, height: 200 })

describe('what the role does not allow, said plainly', () => {
	test('a query refused: its role, what it could not, and how to go on', () => {
		const result = failure('execute', { name: 'AuthorizationError', status: 403, message: 'can\'t write that row of Customers', details: { view: 'shop', role: 'tenant', action: 'write', entity: 'Customers' } }, 12)
		render(<ResultViewer result={result} locale="en" />)
		expect(screen.getByRole('note').textContent).toBe('Not allowed for your role — the role shop.tenant can\'t write Customers. Choose another role in the tab of the schema, or ask for one that allows it.')
		expect(screen.getByRole('alert').textContent).toContain('can\'t write that row of Customers')
	})

	test('a saved diagram: the entities its role does not see, with its role', async () => {
		render(<DomainDiagram api={new RoleApi()} schema="ilusor" entities={['Orders', 'Companies', 'CompanyBranches']} layout={layout} locale="en" />)
		await waitFor(() => expect(screen.getByRole('note').textContent).toBe('Not allowed for your role. Not in what your role catalog.admin sees: Companies, CompanyBranches. Choose another role in the tab of the schema, or ask for one that has them.'))
	})

	test('an entity its role does not see', async () => {
		render(<EntityView api={new RoleApi()} schema="ilusor" entity="Companies" domain={async () => DOMAIN} locale="en" onOpenEntity={() => undefined} onQuery={() => undefined} />)
		await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Not allowed for your role. Not in what your role catalog.admin sees: Companies. Choose another role in the tab of the schema, or ask for one that has them.'))
	})
})
