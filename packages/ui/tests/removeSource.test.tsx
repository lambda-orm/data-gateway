import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { RemoveSourceDialog } from '../src/components/RemoveSourceDialog'
import { SchemaForms } from '../src/components/SchemaForms'
import { SourceRelated } from '../src/application/ports'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))
afterEach(cleanup)

const related: SourceRelated = {
	source: 'billing', version: 'v1', stages: ['default'], entities: ['Bills', 'Payments'], relations: ['Orders.bill'], mapping: 'billing', mappingUsedBy: [],
	views: [{ name: 'accounting', whole: true, entities: ['Bills'], roles: ['clerk'] }], projects: [{ name: 'Billing', file: 'projects/Billing.yaml' }], sharedProjects: ['Mixed']
}
const none: SourceRelated = { ...related, entities: [], relations: [], mapping: null, views: [], projects: [], sharedProjects: [] }
const check = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement

describe('a source to remove', () => {
	it('each part has its check, and what is chosen is what goes', async () => {
		const onRemove = vi.fn(async () => undefined)
		render(<RemoveSourceDialog related={related} onRemove={onRemove} onClose={() => undefined} />)
		screen.getByText('accounting: clerk')
		screen.getByText(/Orders\.bill/)
		screen.getByText(/have queries of these entities: Mixed/)
		// the entities take their views with them
		expect(check(/Views and roles/).disabled).toBe(true)
		fireEvent.click(check(/Entities/))
		expect(check(/Views and roles/).disabled).toBe(false)
		fireEvent.click(check(/Views and roles/))
		fireEvent.click(check(/Projects/))
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
		await waitFor(() => expect(onRemove).toHaveBeenCalledWith({ views: false, projects: false, entities: false, mapping: true, version: 'v1' }))
	})

	it('the entities checked again take the views', async () => {
		const onRemove = vi.fn(async () => undefined)
		render(<RemoveSourceDialog related={related} onRemove={onRemove} onClose={() => undefined} />)
		fireEvent.click(check(/Entities/))
		fireEvent.click(check(/Views and roles/))
		fireEvent.click(check(/Entities/))
		expect(check(/Views and roles/).checked).toBe(true)
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
		await waitFor(() => expect(onRemove).toHaveBeenCalledWith({ views: true, projects: true, entities: true, mapping: true, version: 'v1' }))
	})

	it('nothing of its own, and what the gateway refuses is said', async () => {
		render(<RemoveSourceDialog related={{ ...none, mappingUsedBy: ['shop'] }} locale="es" onRemove={async () => { throw new Error('refused') }} onClose={() => undefined} />)
		expect(screen.queryAllByRole('checkbox')).toEqual([])
		screen.getByText('El mapping queda: también lo usan shop')
		fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button').at(-1)!)
		expect((await screen.findByRole('alert')).textContent).toBe('refused')
	})

	const admin = (more: object): any => ({
		readSchema: async () => ({ text: 'infrastructure:\n  sources:\n    - name: billing\n      dialect: SQLjs\n', version: 'v1' }),
		references: vi.fn(async () => ({ references: ['infrastructure/stages/default'] })), patchSchema: vi.fn(async () => ({ version: 'v2', references: [], added: 0, removed: 1 })),
		variables: async () => ({ variables: [] }), ...more
	})

	it('its form asks with the dialog, and says it was removed', async () => {
		const api = admin({ sourceRelated: async () => related, removeSource: vi.fn(async () => ({ version: 'v2' })) })
		const onChanged = vi.fn()
		render(<SchemaForms admin={api} schema="shop" writable focus={{ section: 'sources', name: 'billing' }} removeRequest={1} onChanged={onChanged} />)
		fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }))
		await waitFor(() => expect(onChanged).toHaveBeenCalledWith(undefined))
		expect(api.removeSource).toHaveBeenCalledWith('shop', 'billing', { views: true, projects: true, entities: true, mapping: true, version: 'v1' })
		expect(api.patchSchema).not.toHaveBeenCalled()
	})

	it.each([403, 501])('a gateway that doesn’t have it, or a role that can’t read it all (%i): removed as any other element', async status => {
		const api = admin({ sourceRelated: async () => { throw Object.assign(new Error('no'), { status }) }, removeSource: vi.fn() })
		render(<SchemaForms admin={api} schema="shop" writable focus={{ section: 'sources', name: 'billing' }} removeRequest={1} />)
		await screen.findByText('infrastructure/stages/default')
		expect(screen.queryByRole('dialog')).toBeNull()
	})
})
