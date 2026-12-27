// @lambdaorm/ui/elements: the UI of the Data Gateway as standard elements, for a page of any framework or of none. React,
// Monaco and the styles are inside (vite.elements.config.ts).
import own from './elements.css?inline'
import library from '../styles.css?inline'
import { ELEMENTS } from './elements'
import { provideWorkers } from './workers'

if (typeof customElements !== 'undefined') {
	const sheet = new CSSStyleSheet()
	sheet.replaceSync(`${library}\n${own}`)
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
	provideWorkers()
	// loaded twice (two parts of a portal), the first one stays
	for (const [name, element] of Object.entries(ELEMENTS)) if (!customElements.get(name)) customElements.define(name, element)
}

export { DgWorkspace, DgQuery, DgQueryTabs, DgDiagram } from './elements'
export { THEME_VARIABLES } from './host'
export type { Headers, HeadersSource, TokenSource } from './host'
export type { QueryResult } from '../domain/results'
export type { Operation } from '../domain/operations'
