import { WizardState, wizardOf } from './queryWizard'
import { PanelCard, PANEL_FORMS } from './panels'
import { FieldOrder, fieldOrderOf, HiddenFields, hiddenFieldsOf } from './diagramFields'
/** What a person keeps in a schema: folders to organise, queries (and diagrams) with a name and a description */
export type SavedKind = 'folder' | 'query' | 'diagram' | 'panel' | 'performanceTest'

interface SavedBase {
	id: string
	kind: SavedKind
	/** Path of the schema it belongs to ('' is the schema at the root) */
	schema: string
	/** The folder it is in; undefined at the top of the schema */
	parentId?: string
	name: string
	description?: string
	createdAt: string
	updatedAt: string
}

export interface SavedFolder extends SavedBase { kind: 'folder' }

export interface SavedQueryContent {
	mode: 'query' | 'script'
	query: string
	script: string
	/** JSON texts, as the editors have them */
	data: string
	options: string
	/** the query wizard that wrote the query (QueryWizard): it can be opened again on it */
	wizard?: WizardState
}

export interface SavedQuery extends SavedBase, SavedQueryContent { kind: 'query' }

export type DiagramDetail = 'all' | 'keys' | 'pk' | 'name'
export const DIAGRAM_DETAILS: DiagramDetail[] = ['all', 'keys', 'pk', 'name']

export interface SavedDiagram extends SavedBase {
	kind: 'diagram'
	entities: string[]
	/** Where each box was left; without them, the layout places them */
	positions?: Record<string, { x: number, y: number }>
	/** Where each line moved by hand has its vertical stretch (x), by the id of the line */
	bends?: Record<string, number>
	compact?: boolean
	/** What each box shows: all its properties, the keys (PK and FK), the primary key, or its name (compact) */
	detail?: DiagramDetail
	/** The names of the relations on their lines */
	relationNames?: boolean
	/** The descriptions of the entities, properties and relations (the panel of a box, on hover) */
	descriptions?: boolean
	/** The order of the fields in the boxes: by name (none, the default), or as the entity declares them */
	fieldOrder?: FieldOrder
	/** The fields each box hides, by entity (chosen in the panel of the box); none: every field */
	hiddenFields?: HiddenFields
	/** A diagram of a stage (its sources and where each entity goes), not of entities: the stage, and how it is shown */
	stage?: string
	stageView?: { orientation?: 'top' | 'left', detail?: 'tables' | 'names', positions?: Record<string, { x: number, y: number }> }
}

/** A panel: cards of queries shown as a number, a table or a chart (docs/FILES_AND_PANELS.md §2) */
export interface SavedPanel extends SavedBase {
	kind: 'panel'
	cards: PanelCard[]
	/** seconds between two refreshes; none, by hand */
	refresh?: number
}

/** A performance test (performanceTest.ts): its text, a YAML, as it was written */
export interface SavedPerformanceTest extends SavedBase {
	kind: 'performanceTest'
	definition: string
}

export type SavedItem = SavedFolder | SavedQuery | SavedDiagram | SavedPanel | SavedPerformanceTest

/** The cards of a panel as they come (an export, a file written by hand), checked */
export const cardsOf = (raw: unknown): PanelCard[] => (Array.isArray(raw) ? raw : []).filter(c => c && typeof c === 'object' && isString(c.id) && isString(c.query)).map((c: any) => ({
	id: c.id,
	title: isString(c.title) ? c.title : '',
	query: c.query,
	...(isString(c.data) ? { data: c.data } : {}),
	form: PANEL_FORMS.includes(c.form) ? c.form : 'table',
	...(isString(c.label) ? { label: c.label } : {}),
	...(Array.isArray(c.values) ? { values: c.values.filter(isString) } : {}),
	...(c.width === 2 ? { width: 2 as const } : {})
}))

function isString (value: unknown): value is string { return typeof value === 'string' }

export const newId = (): string => {
	const crypto = (globalThis as any).crypto
	// randomUUID needs a secure context (https, localhost); a gateway served over plain http has none
	if (crypto?.randomUUID) return crypto.randomUUID()
	return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`
}

/** The items directly in a folder (or at the top of a schema): folders first, then by name */
export const childrenOf = (items: SavedItem[], schema: string, parentId: string | undefined): SavedItem[] =>
	items.filter(i => i.schema === schema && i.parentId === parentId)
		.sort((a, b) => (a.kind === 'folder' ? 0 : 1) - (b.kind === 'folder' ? 0 : 1) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))

/** The ids of an item and everything under it */
export const subtreeOf = (items: SavedItem[], id: string): string[] => {
	const ids = [id]
	for (let i = 0; i < ids.length; i++) for (const item of items) if (item.parentId === ids[i]) ids.push(item.id)
	return ids
}

/** The folders of a schema with their path ("Reports / 2026"), to choose one */
export const folderPaths = (items: SavedItem[], schema: string): { id: string, path: string }[] => {
	const byId = new Map(items.map(i => [i.id, i]))
	const pathOf = (item: SavedItem): string => {
		const parent = item.parentId ? byId.get(item.parentId) : undefined
		return parent ? `${pathOf(parent)} / ${item.name}` : item.name
	}
	return items.filter(i => i.schema === schema && i.kind === 'folder').map(f => ({ id: f.id, path: pathOf(f) })).sort((a, b) => a.path.localeCompare(b.path))
}

/** Whether an item can go into a folder (or the top of its schema): the same schema, never into itself or under itself */
export const canMove = (items: SavedItem[], id: string, parentId: string | undefined): boolean => {
	const item = items.find(i => i.id === id)
	if (!item) return false
	if (parentId === undefined) return true
	const parent = items.find(i => i.id === parentId)
	if (!parent || parent.kind !== 'folder' || parent.schema !== item.schema) return false
	return !subtreeOf(items, id).includes(parentId)
}

/**
 * Whether an item can be dragged into a folder: into a project or a folder of any project; a project is not dragged,
 * and nothing goes out of the projects or into itself
 */
export const canDropIn = (items: SavedItem[], id: string, folderId: string): boolean => {
	const item = items.find(i => i.id === id)
	if (!item?.parentId || item.parentId === folderId) return false
	return canMove(items, id, folderId)
}

export type NameProblem = 'required' | 'taken'

/** A name is required, and two of the same kind in the same folder don't share it */
export const nameProblem = (items: SavedItem[], candidate: { id?: string, kind: SavedKind, schema: string, parentId?: string, name: string }): NameProblem | undefined => {
	const name = candidate.name.trim()
	if (!name) return 'required'
	const taken = items.some(i => i.id !== candidate.id && i.kind === candidate.kind && i.schema === candidate.schema && i.parentId === candidate.parentId &&
		i.name.trim().localeCompare(name, undefined, { sensitivity: 'base' }) === 0)
	return taken ? 'taken' : undefined
}

export const EXPORT_FORMAT = 'lambdaorm-workspace'

export interface WorkspaceExport {
	format: typeof EXPORT_FORMAT
	version: 1
	exportedAt: string
	items: SavedItem[]
}


/** The items of an export file, checked; undefined when the file isn't one */
export const parseExport = (text: string): SavedItem[] | undefined => {
	let file: any
	try { file = JSON.parse(text) } catch { return undefined }
	if (!file || file.format !== EXPORT_FORMAT || !Array.isArray(file.items)) return undefined
	const items: SavedItem[] = []
	for (const raw of file.items) {
		if (!raw || !isString(raw.id) || !isString(raw.schema) || !isString(raw.name) || !['folder', 'query', 'diagram', 'panel', 'performanceTest'].includes(raw.kind)) return undefined
		if (raw.parentId !== undefined && !isString(raw.parentId)) return undefined
		const base = {
			id: raw.id,
			schema: raw.schema,
			parentId: raw.parentId,
			name: raw.name,
			description: isString(raw.description) ? raw.description : undefined,
			createdAt: isString(raw.createdAt) ? raw.createdAt : new Date().toISOString(),
			updatedAt: isString(raw.updatedAt) ? raw.updatedAt : new Date().toISOString()
		}
		if (raw.kind === 'folder') items.push({ ...base, kind: 'folder' })
		else if (raw.kind === 'panel') items.push({ ...base, kind: 'panel', cards: cardsOf(raw.cards), ...(typeof raw.refresh === 'number' && raw.refresh > 0 ? { refresh: raw.refresh } : {}) })
		else if (raw.kind === 'performanceTest') items.push({ ...base, kind: 'performanceTest', definition: isString(raw.definition) ? raw.definition : '' })
		else if (raw.kind === 'query') {
			items.push({
				...base,
				kind: 'query',
				mode: raw.mode === 'script' ? 'script' : 'query',
				query: isString(raw.query) ? raw.query : '',
				script: isString(raw.script) ? raw.script : '',
				data: isString(raw.data) ? raw.data : '{}',
				options: isString(raw.options) ? raw.options : '{}',
				...(wizardOf(raw.wizard) ? { wizard: wizardOf(raw.wizard) } : {})
			})
		} else {
			if (!Array.isArray(raw.entities) || !raw.entities.every(isString)) return undefined
			items.push({ ...base, kind: 'diagram', entities: raw.entities, positions: raw.positions && typeof raw.positions === 'object' ? raw.positions : undefined, bends: raw.bends && typeof raw.bends === 'object' ? raw.bends : undefined, compact: raw.compact === true, detail: DIAGRAM_DETAILS.includes(raw.detail) ? raw.detail : undefined, relationNames: raw.relationNames === true, ...(raw.descriptions === true ? { descriptions: true } : {}), ...(fieldOrderOf(raw.fieldOrder) ? { fieldOrder: fieldOrderOf(raw.fieldOrder) } : {}), ...(hiddenFieldsOf(raw.hiddenFields) ? { hiddenFields: hiddenFieldsOf(raw.hiddenFields) } : {}), ...(isString(raw.stage) && raw.stage ? { stage: raw.stage, stageView: raw.stageView && typeof raw.stageView === 'object' && !Array.isArray(raw.stageView) ? raw.stageView : {} } : {}) })
		}
	}
	// an item whose folder isn't in the file goes to the top of its schema
	const ids = new Set(items.map(i => i.id))
	return items.map(i => i.parentId && !ids.has(i.parentId) ? { ...i, parentId: undefined } : i)
}

export const toExport = (items: SavedItem[], now = new Date()): WorkspaceExport => ({ format: EXPORT_FORMAT, version: 1, exportedAt: now.toISOString(), items })
