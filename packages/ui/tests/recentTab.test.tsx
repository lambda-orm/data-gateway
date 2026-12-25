// A view opens in the last tab chosen, in whatever view it was, among those it has
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EntityView } from '../src/components/EntityView'
import { ProjectFileView } from '../src/components/ProjectFileView'
import { recentTab, rememberTab, useRecentTab } from '../src/components/useRecentTab'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))
afterEach(cleanup)

const Tabs: React.FC<{ of: string, tabs: string[], initial?: string }> = ({ of, tabs, initial }) => {
	const [tab, choose, show] = useRecentTab(tabs, tabs[0], initial)
	return <div><output aria-label={of}>{tab}</output>{tabs.map(t => <button key={t} onClick={() => choose(t)}>{`${of} ${t}`}</button>)}<button onClick={() => show(tabs[1])}>{`${of} go`}</button></div>
}
const shown = (of: string) => screen.getByLabelText(of).textContent

describe('the last tab chosen', () => {
	test('the next one opens in it; what is open stays', () => {
		const { rerender } = render(<Tabs key="a" of="a" tabs={['information', 'config', 'diagram']} />)
		expect(shown('a')).toBe('information')
		fireEvent.click(screen.getByText('a diagram'))
		rerender(<><Tabs key="a" of="a" tabs={['information', 'config', 'diagram']} /><Tabs key="b" of="b" tabs={['information', 'diagram']} /></>)
		expect(shown('b')).toBe('diagram')
		cleanup()
		render(<><Tabs of="c" tabs={['information', 'config', 'diagram']} /><Tabs of="d" tabs={['information', 'diagram']} /></>)
		fireEvent.click(screen.getByText('c config'))
		expect(shown('d')).toBe('diagram')
	})

	test('one without it, in the last chosen of those it has; without any, in its first', () => {
		rememberTab('query')
		rememberTab('diagram')
		expect(recentTab(['information', 'query'])).toBe('query')
		expect(recentTab(['information', 'panel'])).toBeUndefined()
		// the list of a view is that of a source
		rememberTab('entities')
		expect(recentTab(['information', 'list', 'diagram'])).toBe('list')
	})

	test('one asked wins, and going to a tab for another reason is not a choice', () => {
		rememberTab('config')
		render(<Tabs of="a" tabs={['information', 'definition', 'config']} initial="information" />)
		expect(shown('a')).toBe('information')
		fireEvent.click(screen.getByText('a go'))
		expect(shown('a')).toBe('definition')
		expect(recentTab(['definition', 'config'])).toBe('config')
	})

	test('from an entity to another, and to a file', async () => {
		const entity = (name: string) => ({ name, properties: [{ name: 'id', type: 'integer' }], primaryKey: ['id'], relations: [], indexes: [], uniqueKey: [], constraints: [] })
		const domain: any = { entities: [entity('Orders'), entity('Customers')], enums: [] }
		const view = (name: string) => <EntityView api={{} as any} schema="s" entity={name} domain={async () => domain} locale="en" onOpenEntity={() => undefined} onQuery={() => undefined} />
		render(view('Orders'))
		expect((await screen.findByRole('tab', { name: 'Information' })).getAttribute('aria-selected')).toBe('true')
		fireEvent.click(screen.getByRole('tab', { name: /^Properties/ }))
		cleanup()
		render(view('Customers'))
		expect((await screen.findByRole('tab', { name: /^Properties/ })).getAttribute('aria-selected')).toBe('true')
		cleanup()
		const admin: any = { viewFile: async () => ({ path: 'views/crm.yaml', view: 'crm', text: 'name: crm\n', version: 'v1' }) }
		render(<ProjectFileView of="view" admin={admin} schema="s" file="views/crm.yaml" writable locale="en" />)
		expect((await screen.findByRole('tab', { name: 'Information' })).getAttribute('aria-selected')).toBe('true')
	})
})
