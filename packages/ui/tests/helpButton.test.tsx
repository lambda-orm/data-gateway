import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Workspace } from '../src/components/Workspace'
import { APP_ELEMENT_KINDS } from '../src/domain/appProjects'
import { helpLinks, helpTopicsOf } from '../src/domain/wikiHelp'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({
	loadMonaco: () => Promise.reject(new Error('no browser')),
	setSchemaTypings: () => Promise.resolve()
}))

afterEach(cleanup)

describe('the Help of the bar', () => {
	test('of what the tab shows; in its language, or the nearest one the wiki has', () => {
		expect(helpLinks(helpTopicsOf({ kind: 'mapping' }), 'es')[0]).toEqual({ title: 'Mappings', url: 'https://lambda-orm.github.io/wiki/es/ide/Administration/#mappings', of: 'IDE' })
		expect(helpLinks(helpTopicsOf({ kind: 'element', section: 'roles' }), 'eu').map(l => l.title)).toContain('Contexto y filtros de filas')
		expect(helpLinks(helpTopicsOf(), 'fr')[0]).toEqual({ title: 'Data Gateway IDE', url: 'https://lambda-orm.github.io/wiki/ide/', of: 'IDE' })
	})

	test('every kind of tab, section and element of a project has its own', () => {
		const general = helpTopicsOf()
		for (const kind of ['query', 'script', 'wizard', 'entity', 'domain', 'diagram', 'stageDiagram', 'panel', 'mapping', 'schemas', 'schema', 'schemaFile', 'projectFile', 'viewFile', 'file', 'sourceWizard']) expect(helpTopicsOf({ kind }), kind).not.toBe(general)
		for (const section of ['about', 'entities', 'abstracts', 'enums', 'sources', 'mappings', 'stages', 'views', 'roles', 'application', 'variables']) expect(helpTopicsOf({ kind: 'element', section }), section).not.toBe(general)
		for (const element of APP_ELEMENT_KINDS.filter(k => k !== 'folder')) expect(helpTopicsOf({ kind: 'appElement', element }), element).not.toBe(general)
	})

	test('the last of the bar, after the search; a page of the application says its own', () => {
		const pages = { mcp: { title: 'MCP', render: () => <p>mcp</p>, help: ['ai/Connect' as const] } }
		const { rerender } = render(<Workspace locale="en" history={false} connections={[]} pages={pages} />)
		const namesIn = (place: string) => [...document.querySelectorAll(`${place} input, ${place} button`)].map(e => e.getAttribute('aria-label'))
		// how it is seen, what is imported and exported, with the other buttons of the left
		expect(namesIn('.lw-bar-io')).toEqual(['View', 'Import', 'export'])
		const names = namesIn('.lw-bar-end')
		expect(names.at(-1)).toBe('Help')
		expect(names).toHaveLength(2)
		const items = () => {
			fireEvent.click(screen.getByRole('button', { name: 'Help' }))
			const found = within(screen.getByRole('menu', { name: 'Help' })).getAllByRole('menuitem').map(i => i.textContent)
			fireEvent.keyDown(document, { key: 'Escape' })
			return found
		}
		expect(items()).toEqual(['Data Gateway IDE', 'Explorer', 'Connections', 'Workbench', 'Query Language', 'Definition', 'Open the wiki'])
		rerender(<Workspace locale="en" history={false} connections={[]} pages={pages} openPage={{ key: 'mcp', at: 1 }} />)
		expect(items()).toEqual(['Connect an agent', 'Open the wiki'])
	})
})
