import { callNameOf } from './functionSignature'
/** The kinds of element of a project of the application (λORM ≥ 6, its docs/info/APPLICATION.md) */
export type AppElementKind = 'folder' | 'query' | 'script' | 'dashboard' | 'listener' | 'task' | 'expressionFunction' | 'dialectFunction' | 'transformationFunction'

/** in the order the + of a project offers them: a folder, then the elements, a function by its kind */
export const APP_ELEMENT_KINDS: AppElementKind[] = ['folder', 'query', 'script', 'dashboard', 'listener', 'task', 'expressionFunction', 'dialectFunction', 'transformationFunction']

export const isFunctionKind = (kind: AppElementKind): boolean => kind.endsWith('Function')

/** a function or a script (λORM ≥ 7): a signature, tests, and blocked until they pass */
export const isTestedKind = (kind: AppElementKind): boolean => kind === 'script' || isFunctionKind(kind)

/** an element of a project as the tree shows it: its name, its kind, and the elements of a folder */
export interface AppTreeElement {
	name: string
	type: AppElementKind | string
	/** a query, a script or a function: the name it is called by, as its signature says it ([namespace.]name, λORM ≥ 7) */
	callName?: string
	content?: AppTreeElement[]
}

/** the elements of a project (its content, as its file or the lambdaORM.yaml has it) */
export const appContentOf = (content: unknown): AppTreeElement[] =>
	(Array.isArray(content) ? content : []).filter((e: any) => typeof e?.name === 'string').map((e: any) => ({
		name: e.name,
		type: typeof e.type === 'string' ? e.type : '?',
		...(e.type === 'query' || e.type === 'script' || (typeof e.type === 'string' && e.type.endsWith('Function')) ? { callName: callNameOf(typeof e.signature === 'string' ? e.signature : undefined, e.name) } : {}),
		...(e.type === 'folder' ? { content: appContentOf(e.content) } : {})
	}))

/** An element of a project as the IDE opens its form: where it is, its name and kind; a new one with its description */
export interface AppElementRef {
	project: string
	folders: string[]
	name: string
	kind: AppElementKind
	isNew?: boolean
	description?: string
}
