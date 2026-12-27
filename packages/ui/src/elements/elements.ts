import { createElement } from 'react'
import { DomainDiagram } from '../components/DomainDiagram'
import { QueryTabs } from '../components/QueryTabs'
import { QueryWorkbench } from '../components/QueryWorkbench'
import { Workspace } from '../components/Workspace'
import type { Operation } from '../domain/operations'
import type { QueryResult } from '../domain/results'
import { DgElement, listOf, numberOf } from './host'

type Common = Parameters<DgElement['content']>[0]

/** Written and not inferred: the declaration would take its types from the index of the package, with every React component */
type Querying = Common & { showWho: boolean, operations?: Operation[], onResult: (result: QueryResult) => void, history?: false }

/** What the elements that run queries have */
abstract class QueryingElement extends DgElement {
	/** The actions offered (plan, execute…): all by default */
	get operations (): Operation[] | undefined { return listOf(this.getAttribute('operations')) as Operation[] | undefined }
	set operations (value: Operation[] | undefined) { this.write('operations', value?.join(',')) }
	/** No history of the executions is kept in the browser */
	get noHistory (): boolean { return this.hasAttribute('no-history') }
	set noHistory (value: boolean) { this.write('no-history', value) }

	#onResult = (result: QueryResult) => this.tell('dg-result', result)

	protected querying (common: Common): Querying {
		// who the credential is and what it may, the portal knows
		return { ...common, showWho: false, operations: this.operations, onResult: this.#onResult, ...this.noHistory ? { history: false } : {} }
	}
}

/** <dg-workspace>: the explorer of the schemas and its tabs: entities, queries, diagrams and the administration */
export class DgWorkspace extends QueryingElement {
	static readonly attributes = ['operations', 'no-history', 'no-admin', 'workspace-key', 'max-tabs']
	/** Without the administration of the schemas, also for who may */
	get noAdmin (): boolean { return this.hasAttribute('no-admin') }
	set noAdmin (value: boolean) { this.write('no-admin', value) }
	/** Separates what is kept in the browser (the gateway and the user) */
	get workspaceKey (): string | undefined { return this.getAttribute('workspace-key') || undefined }
	set workspaceKey (value: string | undefined) { this.write('workspace-key', value) }
	get maxTabs (): number | undefined { return numberOf(this.getAttribute('max-tabs')) }
	set maxTabs (value: number | undefined) { this.write('max-tabs', value) }

	protected content (common: Common): unknown {
		return createElement(Workspace, { ...this.querying(common), workspaceKey: this.workspaceKey, maxTabs: this.maxTabs, ...this.noAdmin ? { admin: false as const } : {} })
	}
}

/** <dg-query>: one query editor with its actions and its result */
export class DgQuery extends QueryingElement {
	static readonly attributes = ['operations', 'no-history', 'query']
	/** The first text of the editor */
	get query (): string | undefined { return this.getAttribute('query') ?? undefined }
	set query (value: string | undefined) { this.write('query', value) }

	protected content (common: Common): unknown {
		return createElement(QueryWorkbench, { ...this.querying(common), schema: this.schema, initialQuery: this.query })
	}
}

/** <dg-query-tabs>: several query editors in tabs and, with `diagram`, the diagram of the domain in a first one */
export class DgQueryTabs extends QueryingElement {
	static readonly attributes = ['operations', 'no-history', 'diagram', 'max-tabs']
	get diagram (): boolean { return this.hasAttribute('diagram') }
	set diagram (value: boolean) { this.write('diagram', value) }
	get maxTabs (): number | undefined { return numberOf(this.getAttribute('max-tabs')) }
	set maxTabs (value: number | undefined) { this.write('max-tabs', value) }

	protected content (common: Common): unknown {
		return createElement(QueryTabs, { ...this.querying(common), schema: this.schema, diagram: this.diagram, maxTabs: this.maxTabs })
	}
}

/** <dg-diagram>: the domain of a schema, drawn */
export class DgDiagram extends DgElement {
	static readonly attributes = ['entities', 'focus-entity']
	/** Only these ones, always; without it, an entity and its neighbours, or the whole model */
	get entities (): string[] | undefined { return listOf(this.getAttribute('entities')) }
	set entities (value: string[] | undefined) { this.write('entities', value?.join(',')) }
	/** The entity it starts on: the most connected one by default */
	get focusEntity (): string | undefined { return this.getAttribute('focus-entity') || undefined }
	set focusEntity (value: string | undefined) { this.write('focus-entity', value) }

	#onOpen = (schema: string, entity: string) => this.tell('dg-entity', { schema, entity })
	/** the same list while it is the same text: another one draws it all again */
	#list?: { text: string | null, entities?: string[] }

	protected content ({ baseUrl, headers, theme, locale }: Common): unknown {
		const text = this.getAttribute('entities')
		if (this.#list?.text !== text) this.#list = { text, entities: listOf(text) }
		return createElement(DomainDiagram, { baseUrl, headers, theme, locale, schema: this.schema, entities: this.#list?.entities, focus: this.focusEntity, onOpenEntity: this.#onOpen })
	}
}

export const ELEMENTS = { 'dg-workspace': DgWorkspace, 'dg-query': DgQuery, 'dg-query-tabs': DgQueryTabs, 'dg-diagram': DgDiagram }

declare global {
	interface HTMLElementTagNameMap {
		'dg-workspace': DgWorkspace
		'dg-query': DgQuery
		'dg-query-tabs': DgQueryTabs
		'dg-diagram': DgDiagram
	}
}
