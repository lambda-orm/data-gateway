import { createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { OverlayPlaceContext } from '../components/OverlayPlace'
import { LOCALES, type Locale } from '../domain/i18n'

/** The colors and the font a portal gives, on the element or any ancestor */
export const THEME_VARIABLES = ['--dg-bg', '--dg-fg', '--dg-muted', '--dg-border', '--dg-accent', '--dg-on-accent', '--dg-panel', '--dg-font']

export type Headers = Record<string, string>
export type TokenSource = () => string | null | undefined | Promise<string | null | undefined>
export type HeadersSource = Headers | (() => Headers | Promise<Headers>)

/** es-AR → es; a language it doesn't have, English */
export const localeOf = (lang: string | null | undefined): Locale => {
	const code = (lang ?? '').toLowerCase().split('-')[0]
	return LOCALES.find(l => l.code === code)?.code ?? 'en'
}

/** What each request takes: the token as Bearer, and the headers given (an X-Api-Key), that win. Asked every time: nothing is kept */
export const credential = (getToken?: TokenSource, headers?: HeadersSource) => async (): Promise<Headers> => {
	const token = await getToken?.()
	const more = typeof headers === 'function' ? await headers() : headers
	return { ...token ? { Authorization: `Bearer ${token}` } : {}, ...more }
}

/** a,b or ["a","b"] */
export const listOf = (text: string | null): string[] | undefined => text === null ? undefined : text.split(',').map(x => x.trim()).filter(Boolean)
export const numberOf = (text: string | null): number | undefined => text === null || text.trim() === '' || Number.isNaN(Number(text)) ? undefined : Number(text)

// where there is no DOM (the server of a portal that renders there) it can be imported too: it defines nothing
const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement

/**
 * An element that draws a component of the library in the page. In the page and not in a shadow root: Monaco, the dialogs
 * and the menus work with the document. Its styles only reach what starts by lw- and dg-.
 */
export abstract class DgElement extends Base {
	static readonly attributes: string[] = []
	static get observedAttributes (): string[] { return ['api', 'schema', 'lang', 'theme', 'culture', ...this.attributes] }

	#root?: Root
	#overlays?: HTMLElement
	#waiting = false
	#getToken?: TokenSource
	#headers?: HeadersSource
	#credential = credential()

	/** The URL of the REST transport of the gateway, as the page reaches it (behind the portal: the gateway answers no CORS) */
	get api (): string { return this.getAttribute('api') ?? '' }
	set api (value: string) { this.write('api', value) }
	/** The schema it works with; without it, it is chosen */
	get schema (): string | undefined { return this.getAttribute('schema') || undefined }
	set schema (value: string | undefined) { this.write('schema', value) }
	get theme (): 'light' | 'dark' { return this.getAttribute('theme') === 'dark' ? 'dark' : 'light' }
	set theme (value: 'light' | 'dark') { this.write('theme', value) }
	/** The culture of the numbers and dates (es-AR); without it, as they came */
	get culture (): string | undefined { return this.getAttribute('culture') || undefined }
	set culture (value: string | undefined) { this.write('culture', value) }
	/** The token of who uses the portal, sent as Bearer: asked for every request */
	get getToken (): TokenSource | undefined { return this.#getToken }
	set getToken (value: TokenSource | undefined) { this.#getToken = value; this.#authenticate() }
	/** Other headers of every request (an X-Api-Key), or what gives them */
	get headers (): HeadersSource | undefined { return this.#headers }
	set headers (value: HeadersSource | undefined) { this.#headers = value; this.#authenticate() }

	/** The component (a ReactNode), with the properties of the element. Not said in its type: who uses the elements needs no React */
	protected abstract content (common: { baseUrl: string, headers: () => Promise<Headers>, theme: 'light' | 'dark', locale: Locale, culture?: string }): unknown

	connectedCallback (): void {
		// a property given before the element was defined hides its accessor: it is given again
		for (const name of new Set(Object.keys(this))) {
			if (!(name in Object.getPrototypeOf(this))) continue
			const own = this as unknown as Record<string, unknown>
			const value = own[name]
			delete own[name]
			own[name] = value
		}
		this.update()
	}

	disconnectedCallback (): void {
		// moved to another place of the page, it is connected again at once: it stays as it was
		queueMicrotask(() => {
			if (this.isConnected) return
			this.#root?.unmount()
			this.#overlays?.remove()
			this.#root = this.#overlays = undefined
		})
	}

	attributeChangedCallback (): void { this.update() }

	protected write (name: string, value: string | number | boolean | undefined | null): void {
		if (value === undefined || value === null || value === false) this.removeAttribute(name)
		else this.setAttribute(name, value === true ? '' : String(value))
	}

	protected tell (name: string, detail: unknown): void { this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true })) }

	/** Draws it again, once for all that changed together */
	protected update (): void {
		if (this.#waiting || !this.isConnected) return
		this.#waiting = true
		queueMicrotask(() => {
			this.#waiting = false
			if (this.isConnected) this.#draw()
		})
	}

	#authenticate (): void { this.#credential = credential(this.#getToken, this.#headers); this.update() }

	#draw (): void {
		this.#root ??= createRoot(this)
		if (!this.#overlays) {
			this.#overlays = document.createElement('div')
			this.#overlays.className = 'dg-overlays'
			// a dialog is over the page, out of the element: it takes the colors the element has when it is about to be used
			this.addEventListener('pointerdown', this.#colors, true)
			this.addEventListener('keydown', this.#colors, true)
		}
		if (!this.#overlays.isConnected) document.body.append(this.#overlays)
		this.#colors()
		const locale = localeOf(this.getAttribute('lang') ?? this.closest('[lang]')?.getAttribute('lang'))
		this.#root.render(createElement(OverlayPlaceContext.Provider, { value: this.#overlays },
			this.content({ baseUrl: this.api, headers: this.#credential, theme: this.theme, locale, culture: this.culture }) as ReactNode))
	}

	#colors = (): void => {
		const computed = getComputedStyle(this)
		for (const name of THEME_VARIABLES) {
			const value = computed.getPropertyValue(name).trim()
			if (value) this.#overlays?.style.setProperty(name, value); else this.#overlays?.style.removeProperty(name)
		}
	}
}
