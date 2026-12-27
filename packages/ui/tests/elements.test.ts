import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { ELEMENTS, type DgDiagram, type DgQuery } from '../src/elements/elements'
import manifest from '../package.json'
import { credential, listOf, localeOf, numberOf } from '../src/elements/host'

vi.mock('../src/infrastructure/monaco/monacoSetup', () => ({ loadMonaco: () => Promise.reject(new Error('no browser')), setSchemaTypings: () => Promise.resolve() }))

const seen: { url: string, headers: Record<string, string> }[] = []

beforeAll(() => { for (const [name, element] of Object.entries(ELEMENTS)) customElements.define(name, element) })
beforeEach(() => {
	seen.length = 0
	vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
		seen.push({ url: String(url), headers: Object.fromEntries(new Headers(init?.headers)) })
		const path = String(url).split('/').at(-1)
		const answer = path === 'schemas' ? [{ route: 'shop', name: 'shop', status: 'ready' }] : path === 'whoami' ? { roles: [], permissions: ['read'] } : path === 'domain' ? { entities: [] } : []
		return new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } })
	}))
})
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals() })

const add = <T extends HTMLElement>(html: string): T => {
	document.body.insertAdjacentHTML('beforeend', html)
	return document.body.lastElementChild as T
}

describe('what the elements read of the page', () => {
	it('the language, the lists and the numbers of their attributes', () => {
		expect(['es-AR', 'PT', 'xx', '', undefined].map(localeOf)).toEqual(['es', 'pt', 'en', 'en', 'en'])
		expect([listOf('plan, execute,'), listOf(null)]).toEqual([['plan', 'execute'], undefined])
		expect([numberOf('5'), numberOf('x'), numberOf(''), numberOf(null)]).toEqual([5, undefined, undefined, undefined])
	})
	it('the token as Bearer, asked every time, and the headers given win', async () => {
		let token: string | undefined = 'one'
		const headers = credential(() => token)
		expect(await headers()).toEqual({ Authorization: 'Bearer one' })
		token = 'two'
		expect(await headers()).toEqual({ Authorization: 'Bearer two' })
		token = undefined
		expect(await headers()).toEqual({})
		expect(await credential(async () => 't', () => ({ Authorization: 'Basic x' }))()).toEqual({ Authorization: 'Basic x' })
		expect(await credential(undefined, { 'X-Api-Key': 'k' })()).toEqual({ 'X-Api-Key': 'k' })
	})
})

describe('the elements', () => {
	it('draw the component in the language and the theme of the page, against its API', async () => {
		document.body.lang = 'es-AR'
		const element = add<DgQuery>('<dg-query api="/data" theme="dark" schema="shop" no-history></dg-query>')
		element.headers = { 'X-Api-Key': 'k' }
		await waitFor(() => expect(element.querySelector('.lw-workbench.lw-dark')).toBeTruthy())
		await waitFor(() => expect(seen.some(x => x.url.startsWith('/data/') && x.headers['x-api-key'] === 'k')).toBe(true))
		document.body.removeAttribute('lang')
	})
	it('a property given before the element is in the page is taken', async () => {
		const element = document.createElement('dg-query')
		// as when it is given before it is defined
		Object.defineProperty(element, 'theme', { value: 'dark', configurable: true, writable: true, enumerable: true })
		element.api = '/data'
		document.body.append(element)
		await waitFor(() => expect(element.querySelector('.lw-dark')).toBeTruthy())
		expect(element.getAttribute('theme')).toBe('dark')
	})
	it('moved in the page it stays as it was; taken out, nothing of it is left', async () => {
		const element = add<DgQuery>('<dg-query api="/data" schema="shop"></dg-query>')
		await waitFor(() => expect(element.querySelector('.lw-workbench')).toBeTruthy())
		const drawn = element.querySelector('.lw-workbench')
		const other = add<HTMLElement>('<section></section>')
		other.append(element)
		await new Promise(resolve => setTimeout(resolve, 20))
		expect(element.querySelector('.lw-workbench')).toBe(drawn)
		expect(document.querySelectorAll('.dg-overlays')).toHaveLength(1)
		element.remove()
		await waitFor(() => expect(element.childElementCount).toBe(0))
		expect(document.querySelectorAll('.dg-overlays')).toHaveLength(0)
	})
	it('the dialogs take the colors that the portal gives to the element', async () => {
		const element = add<DgQuery>('<dg-query api="/data" schema="shop" style="--dg-accent: rgb(1, 2, 3)"></dg-query>')
		await waitFor(() => expect(document.querySelector<HTMLElement>('.dg-overlays')?.style.getPropertyValue('--dg-accent')).toBe('rgb(1, 2, 3)'))
		element.style.setProperty('--dg-accent', 'red')
		element.dispatchEvent(new Event('pointerdown'))
		expect(document.querySelector<HTMLElement>('.dg-overlays')!.style.getPropertyValue('--dg-accent')).toBe('red')
	})
	it('their properties are their attributes', () => {
		const diagram = document.createElement('dg-diagram') as DgDiagram
		diagram.entities = ['Orders', 'Customers']
		expect(diagram.getAttribute('entities')).toBe('Orders,Customers')
		diagram.entities = undefined
		expect(diagram.hasAttribute('entities')).toBe(false)
		const tabs = document.createElement('dg-query-tabs')
		tabs.diagram = true
		tabs.maxTabs = 3
		expect([tabs.hasAttribute('diagram'), tabs.maxTabs]).toEqual([true, 3])
	})
})

it('a bundler keeps every file of the elements: the one that defines them is a chunk that nobody imports by name', () => {
	expect(manifest.sideEffects).toContain('**/elements/**/*.js')
	expect(manifest.exports['./elements'].import).toBe('./build/lib/elements/index.js')
})
