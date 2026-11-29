// The administration of a connection in the explorer: a tree its host gives, above the schemas.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AdministrationTree } from '../src/components/Explorer'
import { Workspace } from '../src/components/Workspace'
import { MemoryWorkspaceStore } from '../src/infrastructure/workspaceStores'
import { FakeApi } from './fakes'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

describe('the administration tree', () => {
	test('a node with children unfolds; one without opens; its actions are buttons of its row', () => {
		const opened: string[] = []
		const added = vi.fn()
		render(<AdministrationTree title="Administration" nodes={[
			{ key: 'roles', label: 'Roles', onOpen: () => opened.push('roles'), actions: [{ label: 'Add role', onClick: added }], children: [{ key: 'role:admin', label: 'admin', onOpen: () => opened.push('admin') }] },
			{ key: 'sessions', label: 'Sessions', onOpen: () => opened.push('sessions') }
		]} />)
		expect(screen.getByRole('navigation', { name: 'Administration' })).toBeTruthy()
		// a node of the tree of the connection, folded at first
		expect(screen.queryByText('Roles')).toBeNull()
		fireEvent.click(screen.getByText('Administration'))
		expect(screen.getByText('Roles').closest('[role=treeitem]')?.getAttribute('aria-level')).toBe('2')
		expect(screen.queryByText('admin')).toBeNull()
		fireEvent.click(screen.getByText('Roles'))
		expect(screen.getByText('admin')).toBeTruthy()
		fireEvent.doubleClick(screen.getByText('Roles'))
		expect(opened).toEqual(['roles'])
		fireEvent.click(screen.getByText('admin'))
		fireEvent.click(screen.getByText('Sessions'))
		expect(opened).toEqual(['roles', 'admin', 'sessions'])
		fireEvent.click(screen.getByRole('button', { name: 'Add role' }))
		expect(added).toHaveBeenCalledTimes(1)
		// the action doesn't unfold nor fold its row
		expect(screen.getByText('admin')).toBeTruthy()
	})
})

describe('what the host adds inside a schema', () => {
	test('its nodes after the projects of each schema: one with children unfolds, its children open', async () => {
		const opened: string[] = []
		const connection = {
			id: 'a', name: 'local', api: new FakeApi(), admin: false as const, store: new MemoryWorkspaceStore([], true),
			schemaAdministration: (schema: string) => [{
				key: 'security', label: 'Security',
				children: [{ key: 'roles', label: 'Roles', onOpen: () => opened.push(`${schema} roles`), children: [{ key: 'role:owner', label: 'owner', onOpen: () => opened.push(`${schema}.owner`) }] }]
			}]
		}
		render(<Workspace locale="en" refreshMs={0} history={false} connections={[connection]} />)
		await waitFor(() => expect(screen.getAllByText('Security').length).toBeGreaterThan(0))
		expect(screen.queryByText('Roles')).toBeNull()
		fireEvent.click(screen.getAllByText('Security')[0])
		fireEvent.click(screen.getByText('Roles'))
		fireEvent.click(screen.getByText('owner'))
		fireEvent.doubleClick(screen.getByText('Roles'))
		expect(opened).toEqual(['northwind/v1.owner', 'northwind/v1 roles'])
	})
})

describe('the view of the credential next to the domain', () => {
	const domainRow = async () => {
		await waitFor(() => expect(screen.getAllByText('Metadata').length).toBeGreaterThan(0))
		fireEvent.click(screen.getAllByText('Metadata')[0])
		return waitFor(() => { const row = screen.getAllByRole('treeitem').find(r => r.textContent?.startsWith('domain')); expect(row).toBeTruthy(); return row! })
	}

	test('a view that is not default: domain (its name)', async () => {
		const api = new FakeApi()
		api.who = { ...api.who, view: 'sales' }
		render(<Workspace locale="en" refreshMs={0} history={false} connections={[{ id: 'a', name: 'local', api, admin: false as const, store: new MemoryWorkspaceStore([], true) }]} />)
		await waitFor(async () => expect((await domainRow()).textContent).toContain('domain (sales)'))
	})

	test('the view default (or none): domain alone', async () => {
		const api = new FakeApi()
		api.who = { ...api.who, view: 'default' }
		render(<Workspace locale="en" refreshMs={0} history={false} connections={[{ id: 'a', name: 'local', api, admin: false as const, store: new MemoryWorkspaceStore([], true) }]} />)
		const row = await domainRow()
		await new Promise(resolve => setTimeout(resolve, 50))
		expect(row.textContent).not.toContain('(')
	})
})
