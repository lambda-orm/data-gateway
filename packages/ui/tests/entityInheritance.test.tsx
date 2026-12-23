// The view of an entity says what it inherits from the completed domain (λORM ≥ 5: extends, inheritedFrom,
// domain.abstracts), without the lambdaORM.yaml (a credential without schemaRead): its base, where each property comes
// from, and an abstract one as an entity of its own.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EntityView } from '../src/components/EntityView'
import { DomainInfo } from '../src/domain/diagram'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const DOMAIN: DomainInfo = {
	abstracts: [{ name: 'Audited', primaryKey: [], properties: [{ name: 'createdAt', type: 'dateTime' }], relations: [] }],
	entities: [{
		name: 'Customers', extends: 'Audited', primaryKey: ['id'],
		properties: [{ name: 'createdAt', type: 'dateTime', inheritedFrom: 'Audited' }, { name: 'id', type: 'integer' }, { name: 'name', type: 'string' }],
		relations: []
	}]
}

const view = (entity: string) => render(<EntityView api={new FakeApi()} schema="shop" entity={entity} domain={async () => DOMAIN} locale="en"
	onOpenEntity={() => undefined} onQuery={() => undefined} />)

describe('the inheritance from /domain', () => {
	test('an entity: extends Audited, and where each property comes from; without the lambdaORM.yaml', async () => {
		view('Customers')
		await screen.findByText('extends Audited')
		fireEvent.click(await screen.findByRole('tab', { name: /^Properties/ }))
		const table = document.querySelector('.lw-form-table') as HTMLElement
		const origin = (name: string) => [...table.querySelectorAll('tbody tr')].find(tr => tr.children[1]?.textContent === name)?.lastElementChild?.textContent
		await waitFor(() => expect(origin('createdAt')).toBe('Audited'))
		expect(origin('id')).toBe('')
	})

	test('an abstract one, of domain.abstracts: its view, abstract, not to query', async () => {
		view('Audited')
		await waitFor(() => expect(screen.getByRole('heading', { name: 'Audited' })).toBeTruthy())
		expect(within(document.querySelector('.lw-header') as HTMLElement).getByText('abstract')).toBeTruthy()
		expect(screen.queryByRole('button', { name: /query/i })).toBeNull()
	})
})
