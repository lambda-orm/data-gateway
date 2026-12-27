import { explorerMessagesOf } from '../domain/explorerI18n'
import { BarFilter, rowHas } from './BarPlace'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Icons } from './dialogs'
import { InformationTab } from './Information'
import { AdminApiPort, QueryApiPort } from '../application/ports'
import { AdminMessages, format } from '../domain/adminI18n'
import { inheritanceOf } from '../domain/inheritance'
import { Locale } from '../domain/i18n'
import { modelEditMessagesOf } from '../domain/modelEditI18n'
import { DomainDiagram } from './DomainDiagram'
import type { LayoutPort } from '../infrastructure/elkLayout'
import { ExpressionInput } from './ExpressionInput'
import { ExpressionView } from './ExpressionView'
import { CodeEditor } from './CodeEditor'
import { useRecentTab } from './useRecentTab'
import { fromYaml, toYaml } from '../domain/results'

type Json = any

/** A property of an entity of a view or of a role (λORM's PropertyView, docs/VIEWS.md §4, VIEWS_AUTHORIZATION.md §6) */
export interface ViewProperty {
	name: string
	/** a role: it reads / writes it (by default, those of its entity) */
	read?: boolean
	write?: boolean
	/** a view: it doesn't exist in the view (a pattern can include it); with default, an insert writes it */
	exclude?: boolean
	default?: string
	/**
	 * a view: it is read transformed (a mask), or it is a new one (not of the domain) computed from the others; a role
	 * (λORM ≥ 5): the mask of that role (implies read)
	 */
	readExp?: string
	/** a role (λORM ≥ 5): the rows in which the role writes it (implies write) */
	writeExp?: string
	/** a view, a new property: its type, length and description */
	type?: string
	length?: number
	description?: string
}

/** An entity of a view or of a role (λORM's EntityView, docs/VIEWS.md §3, VIEWS_AUTHORIZATION.md §4) */
export interface ViewEntity {
	name: string
	/** a view: its child entities too; the rows of the entity for every role */
	childs?: boolean
	filter?: string
	/** a role: what it reads and writes, of which rows */
	read?: boolean
	write?: boolean
	readExp?: string
	writeExp?: string
	/** none: every property of the entity; else only these (and, in a view, the ones a pattern includes) */
	properties?: ViewProperty[]
}

export interface ViewEditorProps {
	/** a view (infrastructure.views[]) or a role of a view (views[].roles[]): what each entity of it can hold */
	kind: 'view' | 'role'
	/** the view or the role as it is being edited: its entities change it */
	element: Json
	onChange: (element: Json) => void
	/** its tab Information, the first one: its name, its description and what is relevant of it */
	information?: React.ReactNode
	/** Edit: its entities, their properties and their expressions can be changed */
	editable: boolean
	/** the entities of the domain as the lambdaORM.yaml says them (their properties and relations, inherited ones too) */
	domainEntities: Json[]
	/** what is offered to add first (a role: the entities its view lists) */
	offered?: string[]
	/** the domain as the gateway gives it: the diagram reads it */
	api?: QueryApiPort
	admin: AdminApiPort
	schema: string
	m: AdminMessages
	theme?: 'light' | 'dark'
	locale?: string
	/** A query of what the diagram shows, in a tab of its own (without it, the diagram doesn't offer it) */
	onQueryText?: (schema: string, query: string) => void
	/** where the boxes of the diagram go (ELK by default) */
	layout?: LayoutPort
}

type Selection = { entity: string, field?: string }

const TYPES = ['string', 'text', 'integer', 'decimal', 'number', 'boolean', 'date', 'dateTime', 'time', 'uuid', 'json']
const isPattern = (name: unknown): boolean => typeof name === 'string' && name.includes('*')
const matches = (pattern: string, name: string) => new RegExp(`^${pattern.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(name)

/** the width and the state of the property grid, kept in this browser (a convenience: nothing breaks without it) */
const GRID_KEY = 'lambdaorm-ui:property-grid'
const MIN_WIDTH = 220
const MAX_WIDTH = 720
const readGrid = (): { width: number, collapsed: boolean } => {
	try {
		const raw = JSON.parse(localStorage.getItem(GRID_KEY) ?? '{}')
		return { width: typeof raw.width === 'number' ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, raw.width)) : 340, collapsed: raw.collapsed === true }
	} catch { return { width: 340, collapsed: false } }
}
const writeGrid = (grid: { width: number, collapsed: boolean }) => { try { localStorage.setItem(GRID_KEY, JSON.stringify(grid)) } catch { /* only a convenience */ } }

/** the child entities of an entity (docs/VIEWS.md §3): its manyToOne (the collections); by a composite one, its own composite children too */
export const childsOf = (domainEntities: Json[], entity: string): string[] => {
	const out = new Set<string>()
	const walk = (name: string, onlyComposite: boolean) => {
		for (const { row } of inheritanceOf(domainEntities, name).relations) {
			if (row?.type !== 'manyToOne' || typeof row.entity !== 'string' || row.entity === entity || out.has(row.entity)) continue
			if (onlyComposite && row.composite !== true) continue
			out.add(row.entity)
			if (row.composite === true) walk(row.entity, true)
		}
	}
	walk(entity, false)
	return [...out]
}

/**
 * The entities of a view or of a role of a view, two ways: Entities, a list; Diagram, the boxes of the entities with a
 * check on each property (the ones it has), a + that adds the related ones (or its childs) and an × that takes one out.
 * A click on an entity (its header, its row) or on a property shows it on the right, in a property grid that folds and
 * is resized: a view, its childs and filter, and of a property, its mask (readExp), exclude and default, or a new one;
 * a role, its read, write, readExp and writeExp, and of a property its read and write. Read only until Edit.
 */
export const ViewEditor: React.FC<ViewEditorProps> = ({ kind, information, element, onChange, editable, domainEntities, offered = [], api, admin, schema, m, theme, locale, onQueryText, layout }) => {
	const view = kind === 'view'
	// the last tab chosen; a new one, in the first: its name is there
	const first = information ? 'information' : 'config'
	const [tab, setTab] = useRecentTab<'information' | 'entities' | 'diagram' | 'config'>([...(information ? ['information' as const] : []), 'config', 'entities', 'diagram'], first, element?.name === undefined ? first : undefined)
	// Config: the view or the role in YAML, as it is being edited; a text that isn't one of the same name changes nothing
	const [configText, setConfigText] = useState(() => toYaml(element))
	const [configError, setConfigError] = useState<string>()
	useEffect(() => { if (tab === 'config' && !editable) { setConfigText(toYaml(element)); setConfigError(undefined) } }, [tab, element, editable])
	const openConfig = () => { setConfigText(toYaml(element)); setConfigError(undefined); setTab('config') }
	const changeConfig = (text: string) => {
		setConfigText(text)
		let value: any
		try { value = fromYaml(text) } catch (e: any) { setConfigError(e?.message ?? String(e)); return }
		if (!value || typeof value !== 'object' || Array.isArray(value)) { setConfigError(m.viewConfigObject); return }
		if (value.name !== element?.name) { setConfigError(format(m.viewConfigName, { name: element?.name ?? '' })); return }
		setConfigError(undefined)
		onChange(value)
	}
	const [selection, setSelection] = useState<Selection>()
	const [adding, setAdding] = useState('')
	const [newProperty, setNewProperty] = useState('')
	const [grid, setGrid] = useState(readGrid)
	useEffect(() => writeGrid(grid), [grid])
	const entities: ViewEntity[] = Array.isArray(element?.entities) ? element.entities : []
	const [filter, setFilter] = useState('')
	const known = useMemo(() => new Set(domainEntities.map((e: Json) => e?.name).filter(Boolean)), [domainEntities])
	const fieldsOf = (entity: string): string[] => inheritanceOf(domainEntities, entity).properties.map(i => i.row?.name).filter(Boolean)
	const childs = (entity: string) => childsOf(domainEntities, entity)
	const setEntities = (next: ViewEntity[]) => onChange({ ...element, entities: next })
	const setEntity = (name: string, change: (e: ViewEntity) => ViewEntity | undefined) =>
		setEntities(entities.map(e => e.name === name ? change(e) : e).filter((e): e is ViewEntity => e !== undefined))
	const add = (names: string[]) => {
		const missing = names.filter(n => n && !entities.some(e => e.name === n))
		if (missing.length) setEntities([...entities, ...missing.map(name => view ? { name } : { name, read: true })])
	}
	const remove = (name: string) => {
		setEntities(entities.filter(e => e.name !== name))
		if (selection?.entity === name) setSelection(undefined)
	}

	// the properties it has: in a view, by name or by a pattern, less the excluded ones; in a role, the ones it lists
	const props = (e: ViewEntity): ViewProperty[] => Array.isArray(e.properties) ? e.properties : []
	const has = (e: ViewEntity, field: string): boolean => {
		const list = props(e)
		if (!list.length) return true
		const own = list.find(p => p.name === field)
		if (own) return !own.exclude
		return view && list.some(p => !p.exclude && isPattern(p.name) && matches(p.name, field))
	}
	// none: every one (the diagram and the list say "all")
	const chosenOf = (e: ViewEntity): string[] => {
		if (!props(e).length) return []
		const fields = fieldsOf(e.name)
		const on = fields.filter(f => has(e, f))
		return on.length === fields.length && fields.length ? [] : on
	}
	const virtualsOf = (e: ViewEntity): ViewProperty[] => props(e).filter(p => !isPattern(p.name) && !fieldsOf(e.name).includes(p.name))
	// a view with only "*" has every property: as none listed
	const tidy = (list: ViewProperty[]): ViewProperty[] | undefined => list.length === 0 || (list.length === 1 && list[0].name === '*' && Object.keys(list[0]).length === 1) ? undefined : list
	const toggleField = (entity: string, field: string) => {
		if (!editable) return
		setEntity(entity, e => {
			const all = fieldsOf(entity)
			if (view) {
				const list = props(e)
				const own = list.find(p => p.name === field)
				if (has(e, field)) {
					const byPattern = list.some(p => p.name !== field && !p.exclude && isPattern(p.name) && matches(p.name, field))
					// out: excluded (it keeps its default), or not listed any more
					const next = !list.length
						? [{ name: '*' }, { name: field, exclude: true }]
						: byPattern || own?.default !== undefined
							? [...list.filter(p => p.name !== field), { name: field, exclude: true, ...(own?.default !== undefined ? { default: own.default } : {}) }]
							: list.filter(p => p.name !== field)
					return { ...e, properties: tidy(next) }
				}
				// in: a pattern of the list already includes it, else by its name
				const rest = list.filter(p => p.name !== field)
				const covered = rest.some(p => !p.exclude && isPattern(p.name) && matches(p.name, field))
				const next = covered ? rest : [...rest, { name: field }]
				return { ...e, properties: tidy(all.every(f => next.some(p => p.name === f && !p.exclude)) && next.every(p => Object.keys(p).length === 1) ? [] : next) }
			}
			const current = chosenOf(e).length ? chosenOf(e) : all
			const on = current.includes(field)
			const names = on ? current.filter(f => f !== field) : [...current, field]
			const kept = props(e).filter(p => names.includes(p.name))
			const properties = names.map(n => kept.find(p => p.name === n) ?? { name: n })
			// every field, as none listed (unless one says its own read / write)
			const every = all.every(f => names.includes(f)) && properties.every(p => p.read === undefined && p.write === undefined)
			return { ...e, properties: every ? undefined : properties }
		})
	}
	const toggleAll = (entity: string) => {
		if (!editable) return
		setEntity(entity, e => {
			if (chosenOf(e).length || props(e).some(p => p.exclude)) {
				// every one: in a view, its masks and its new ones stay
				const kept = view ? props(e).filter(p => !p.exclude && (p.readExp !== undefined || p.type !== undefined)) : []
				return { ...e, properties: kept.length ? [{ name: '*' }, ...kept] : undefined }
			}
			return { ...e, properties: fieldsOf(entity).slice(0, 1).map(name => ({ name })) }
		})
	}
	const setProperty = (entity: string, field: string, change: (p: ViewProperty) => ViewProperty) => setEntity(entity, e => {
		const list = props(e).length ? props(e) : view ? [{ name: '*' }] : fieldsOf(entity).map(name => ({ name }))
		const next = list.some(p => p.name === field) ? list.map(p => p.name === field ? change(p) : p) : [...list, change({ name: field })]
		return { ...e, properties: tidy(next.map(p => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== '')) as ViewProperty)) }
	})
	const addVirtual = (entity: string) => {
		const name = newProperty.trim()
		if (!name) return
		setProperty(entity, name, () => ({ name, type: 'string', readExp: '' }))
		setNewProperty('')
		setSelection({ entity, field: name })
	}

	const candidates = [...new Set([...offered, ...known])].filter(n => !entities.some(e => e.name === n)).sort()
	// in the diagram: the entities it names and, not named, the ones a pattern brings (not an abstract one) and, in a
	// view, the childs of one; each says what brings it
	const brought = useMemo(() => {
		const map = new Map<string, { via: string, of: string, kind: 'pattern' | 'childs' }>()
		const named = new Set(entities.map(e => e.name))
		const concrete = domainEntities.filter((d: Json) => typeof d?.name === 'string' && d.abstract !== true).map((d: Json) => d.name as string)
		for (const e of entities) {
			if (isPattern(e.name) && !(e as Json).exclude) for (const n of concrete) if (!named.has(n) && !map.has(n) && matches(e.name, n)) map.set(n, { via: e.name, of: e.name, kind: 'pattern' })
		}
		if (view) {
			for (const e of entities) {
				if (!e.childs) continue
				// childs on a pattern (λORM ≥ 5): the children of each entity it finds
				const parents = isPattern(e.name) ? concrete.filter(n => matches(e.name, n)) : known.has(e.name) ? [e.name] : []
				for (const parent of parents) {
					for (const c of childsOf(domainEntities, parent)) if (!named.has(c) && !map.has(c)) map.set(c, { via: `childs: ${parent}`, of: parent, kind: 'childs' })
				}
			}
		}
		return map
	}, [entities, domainEntities, view])
	const drawn = [...entities.map(e => e.name).filter(n => known.has(n)), ...brought.keys()]
	// in the rows of the boxes, no type: readExp, only on a property that has one (a pattern's, to the ones it brings)
	const notesOf = (e: ViewEntity, entity: string) => Object.fromEntries(props(e)
		.filter(p => (p.readExp || p.writeExp) && !isPattern(p.name) && fieldsOf(entity).includes(p.name))
		.map(p => [p.name, [p.readExp && 'readExp', p.writeExp && 'writeExp'].filter(Boolean).join(' · ')]))
	const fieldNotes = Object.fromEntries([
		...[...brought].flatMap(([n, b]) => { const of = b.kind === 'pattern' ? entities.find(e => e.name === b.of) : undefined; return [[n, of ? notesOf(of, n) : {}]] }),
		...entities.filter(e => !isPattern(e.name)).map(e => [e.name, notesOf(e, e.name)])
	])
	// what it says of an entity, in the header of its box: a role, write, readExp, writeExp; a view, filter (a pattern's, to the ones it brings)
	const tagsOf = (e: ViewEntity) => (view ? [e.filter && 'filter'] : [e.write && 'write', e.readExp && 'readExp', e.writeExp && 'writeExp']).filter(Boolean).join(' · ')
	const entityTags = Object.fromEntries([
		...[...brought].flatMap(([n, b]) => { const of = b.kind === 'pattern' ? entities.find(e => e.name === b.of) : undefined; return of ? [[n, tagsOf(of)]] : [] }),
		...entities.map(e => [e.name, tagsOf(e)])
	])
	const empties = entities.map(e => e.name).filter(n => isPattern(n) && ![...brought.values()].some(b => b.kind === 'pattern' && b.of === n))
	// a brought one has what its pattern says of its properties (a childs one, every one)
	const chosenAll = Object.fromEntries([
		...[...brought].map(([n, b]) => { const of = b.kind === 'pattern' ? entities.find(e => e.name === b.of) : undefined; return [n, of && props(of).length ? fieldsOf(n).filter(f => has(of, f)) : []] }),
		...entities.map(e => [e.name, chosenOf(e)])
	])
	const selected = selection ? entities.find(e => e.name === selection.entity) : undefined
	const expressionVariables = (entity: string) => [...fieldsOf(entity), 'context']

	// a row of the property grid: its key and its value
	// (its help, on its key)
	const row = (key: string, value: React.ReactNode, help?: string) => <tr key={key}><th scope="row" title={help}>{key}{help && <span className="lw-type" aria-hidden> ⓘ</span>}</th><td>{value}</td></tr>
	const checkRow = (key: string, label: string, checked: boolean, onToggle: (on: boolean) => void, disabled = !editable) =>
		row(key, <input type="checkbox" aria-label={label} disabled={disabled} checked={checked} onChange={e => onToggle(e.target.checked)} />)
	// an expression, checked as it is written (its variables: the properties of the entity and the context)
	const expressionRow = (key: string, label: string, value: string | undefined, variables: string[], onSet: (value: string | undefined) => void, help?: string) => row(key, editable
		? <ExpressionInput admin={admin} value={value ?? ''} onChange={v => onSet(v.trim() ? v : undefined)} variables={variables} height={52} ariaLabel={label} theme={theme} locale={locale} />
		: value ? <ExpressionView expression={value} variables={variables} /> : <span className="lw-type">—</span>, help)

	const fieldsList = (e: ViewEntity) => (
		<fieldset className="lw-form-group"><legend>{m.roleFields}</legend>
			<label className="lw-check"><input type="checkbox" aria-label={`${e.name}: ${m.roleAllFields}`} disabled={!editable} checked={!chosenOf(e).length && !props(e).some(p => p.exclude)}
				onChange={() => toggleAll(e.name)} /> {m.roleAllFields}</label>
			<ul className="lw-role-fields">
				{fieldsOf(e.name).map(f => (
					<li key={f}>
						<label className="lw-check"><input type="checkbox" aria-label={`${e.name}.${f}`} disabled={!editable} checked={has(e, f)} onChange={() => toggleField(e.name, f)} /></label>
						<button type="button" className="lw-link" onClick={() => setSelection({ entity: e.name, field: f })}>{f}</button>
						{view && props(e).find(p => p.name === f)?.readExp && <span className="lw-type">readExp</span>}
					</li>
				))}
				{view && virtualsOf(e).map(p => (
					<li key={`+${p.name}`}>
						<span className="lw-type">+</span>
						<button type="button" className="lw-link" onClick={() => setSelection({ entity: e.name, field: p.name })}>{p.name}</button>
						<span className="lw-type">{p.type ?? 'string'}</span>
					</li>
				))}
			</ul>
			{view && editable && (
				<div className="lw-form-inline">
					<input aria-label={`${e.name}: ${m.viewNewProperty}`} placeholder={m.viewNewProperty} value={newProperty} onChange={x => setNewProperty(x.target.value)}
						onKeyDown={x => { if (x.key === 'Enter') addVirtual(e.name) }} />
					<button type="button" disabled={!newProperty.trim() || fieldsOf(e.name).includes(newProperty.trim())} onClick={() => addVirtual(e.name)}>+</button>
				</div>
			)}
		</fieldset>
	)

	const entityGrid = (e: ViewEntity) => (
		<>
			<h4>{e.name}</h4>
			<table className="lw-property-grid" aria-label={`${e.name}: ${m.roleSelection}`}>
				<tbody>
					{view && checkRow('childs', `${e.name} childs`, e.childs === true, on => setEntity(e.name, x => ({ ...x, childs: on || undefined })))}
					{view && expressionRow('filter', `${e.name} filter`, e.filter, expressionVariables(e.name), v => setEntity(e.name, x => ({ ...x, filter: v })))}
					{!view && checkRow('read', `${e.name} read`, e.read === true, on => setEntity(e.name, x => ({ ...x, read: on || undefined })))}
					{!view && checkRow('write', `${e.name} write`, e.write === true, on => setEntity(e.name, x => ({ ...x, write: on || undefined })))}
					{!view && expressionRow('readExp', `${e.name} readExp`, e.readExp, expressionVariables(e.name), v => setEntity(e.name, x => ({ ...x, readExp: v })))}
					{!view && expressionRow('writeExp', `${e.name} writeExp`, e.writeExp, expressionVariables(e.name), v => setEntity(e.name, x => ({ ...x, writeExp: v })))}
				</tbody>
			</table>
			{!isPattern(e.name) && fieldsList(e)}
			{editable && !isPattern(e.name) && childs(e.name).some(c => !entities.some(x => x.name === c)) && (
				<button type="button" onClick={() => add(childs(e.name))}>+ childs ({childs(e.name).filter(c => !entities.some(x => x.name === c)).length})</button>
			)}
			{editable && <button type="button" className="lw-danger" onClick={() => remove(e.name)}>{view ? m.viewRemoveEntity : m.roleRemoveEntity}</button>}
		</>
	)

	const fieldGrid = (e: ViewEntity, field: string) => {
		const own = props(e).find(p => p.name === field)
		const domain = fieldsOf(e.name).includes(field)
		const on = domain ? has(e, field) : true
		const set = (change: (p: ViewProperty) => ViewProperty) => setProperty(e.name, field, change)
		return (
			<>
				<button type="button" className="lw-link" onClick={() => setSelection({ entity: e.name })}>← {e.name}</button>
				<h4>{e.name}.{field}</h4>
				<table className="lw-property-grid" aria-label={`${e.name}.${field}: ${m.roleSelection}`}>
					<tbody>
						{domain && checkRow(view ? m.viewIncluded : m.roleSeen, `${e.name}.${field} ${view ? m.viewIncluded : m.roleSeen}`, on, () => toggleField(e.name, field))}
						{/* a role: read and write; its mask (readExp) implies read, the rows where it writes it (writeExp) write */}
						{!view && checkRow('read', `${e.name}.${field} read`, (own?.read ?? e.read) === true || !!own?.readExp, v => set(p => ({ ...p, read: v, ...(v ? {} : { readExp: undefined }) })), !editable || !on)}
						{!view && checkRow('write', `${e.name}.${field} write`, (own?.write ?? e.write) === true || !!own?.writeExp, v => set(p => ({ ...p, write: v, ...(v ? {} : { writeExp: undefined }) })), !editable || !on)}
						{!view && on && expressionRow('readExp', `${e.name}.${field} readExp`, own?.readExp, expressionVariables(e.name),
							v => set(p => ({ ...p, readExp: v, ...(v && (p.read ?? e.read) !== true ? { read: true } : {}) })), m.roleReadExpHelp)}
						{!view && on && expressionRow('writeExp', `${e.name}.${field} writeExp`, own?.writeExp, expressionVariables(e.name),
							v => set(p => ({ ...p, writeExp: v, ...(v && (p.write ?? e.write) !== true ? { write: true } : {}) })), m.roleWriteExpHelp)}
						{view && !domain && row('type', (
							<select aria-label={`${e.name}.${field} type`} disabled={!editable} value={own?.type ?? 'string'} onChange={x => set(p => ({ ...p, type: x.target.value }))}>
								{TYPES.map(t => <option key={t} value={t}>{t}</option>)}
							</select>
						))}
						{view && !domain && row('length', <input type="number" aria-label={`${e.name}.${field} length`} readOnly={!editable} value={own?.length ?? ''}
							onChange={x => set(p => ({ ...p, length: x.target.value ? Number(x.target.value) : undefined }))} />)}
						{view && !domain && row('description', <input aria-label={`${e.name}.${field} description`} readOnly={!editable} value={own?.description ?? ''}
							onChange={x => set(p => ({ ...p, description: x.target.value || undefined }))} />)}
						{view && on && expressionRow('readExp', `${e.name}.${field} readExp`, own?.readExp, expressionVariables(e.name), v => set(p => ({ ...p, readExp: v })))}
						{view && domain && !on && expressionRow('default', `${e.name}.${field} default`, own?.default, ['context'], v => set(p => ({ ...p, default: v })))}
					</tbody>
				</table>
				{view && !domain && editable && <button type="button" className="lw-danger" onClick={() => { setEntity(e.name, x => ({ ...x, properties: tidy(props(x).filter(p => p.name !== field)) })); setSelection({ entity: e.name }) }}>{m.remove}</button>}
			</>
		)
	}

	// the property grid: folds to a strip, and its left edge is dragged to resize it
	const dragging = useRef<{ x: number, width: number }>()
	const startResize = (ev: React.PointerEvent) => {
		ev.preventDefault()
		dragging.current = { x: ev.clientX, width: grid.width }
		const move = (e: PointerEvent) => { if (dragging.current && Number.isFinite(e.clientX) && Number.isFinite(dragging.current.x)) setGrid(g => ({ ...g, width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, dragging.current!.width + dragging.current!.x - e.clientX)) })) }
		const up = () => { dragging.current = undefined; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', up)
	}
	const resizeByKey = (ev: React.KeyboardEvent) => {
		const step = ev.key === 'ArrowLeft' ? 20 : ev.key === 'ArrowRight' ? -20 : 0
		if (step) { ev.preventDefault(); setGrid(g => ({ ...g, width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, g.width + step)) })) }
	}
	/** what is chosen: its properties, or how to take it when a pattern or a parent brings it */
	const chosen = (
		<>
			{selection && !selected && brought.has(selection.entity) && (
				<>
					<h4>{selection.entity}</h4>
					<p className="lw-type">{format(brought.get(selection.entity)!.kind === 'pattern' ? m.viewByPattern : m.viewByChilds, { name: brought.get(selection.entity)!.of })}</p>
					{editable && <button type="button" onClick={() => add([selection.entity])}>{m.roleAddEntity}</button>}
				</>
			)}
			{selected && !selection?.field && entityGrid(selected)}
			{selected && selection?.field && fieldGrid(selected, selection.field)}
		</>
	)
	// List: beside the table, always
	const side = grid.collapsed
		? (
			<aside className="lw-role-side lw-grid-collapsed" aria-label={m.roleSelection}>
				<button type="button" className="lw-icon" aria-label={m.gridExpand} title={m.gridExpand} aria-expanded={false} onClick={() => setGrid(g => ({ ...g, collapsed: false }))}>«</button>
			</aside>
		)
		: (
			<aside className="lw-role-side" aria-label={m.roleSelection}>
				<div role="separator" aria-orientation="vertical" aria-label={m.gridResize} title={m.gridResize} tabIndex={0} aria-valuenow={grid.width} aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH}
					className="lw-grid-resize" onPointerDown={startResize} onKeyDown={resizeByKey} />
				<div className="lw-grid-head">
					<strong>{m.roleSelection}</strong>
					<span className="lw-spacer" />
					<button type="button" className="lw-icon" aria-label={m.gridCollapse} title={m.gridCollapse} aria-expanded onClick={() => setGrid(g => ({ ...g, collapsed: true }))}>»</button>
				</div>
				{!selection && <p className="lw-type">{view ? m.viewChooseHint : m.roleChooseHint}</p>}
				{chosen}
			</aside>
		)
	// Diagram: over the drawing, which has the whole tab, and only while something of it is chosen
	const over = selection && (selected || brought.has(selection.entity)) && (
		<aside className="lw-model-panel" aria-label={m.roleSelection}>
			<header>
				<strong>{m.roleSelection}</strong>
				<button type="button" className="lw-icon-button" aria-label={modelEditMessagesOf(locale).close} title={modelEditMessagesOf(locale).close} onClick={() => setSelection(undefined)}><Icons.close size={16} /></button>
			</header>
			{chosen}
		</aside>
	)

	return (
		<div className="lw-role-editor">
			<div className="lw-toolbar lw-entity-tabs" role="tablist" aria-label={element?.name ?? ''}>
				{information && <InformationTab selected={tab === 'information'} onSelect={() => setTab('information')} locale={locale} />}
				<button type="button" role="tab" aria-selected={tab === 'config'} className={tab === 'config' ? 'lw-active' : ''} onClick={openConfig}><Icons.config size={14} />{m.viewConfig}</button>
				<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => setTab('entities')}><Icons.list size={14} />{m.viewList} ({entities.length})</button>
				<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => setTab('diagram')}><Icons.diagram size={14} />{m.roleDiagram}</button>
			</div>
			{tab === 'information' && information}
			{tab === 'config' && (
				<div className="lw-view-config">
					{configError && <div className="lw-notice" role="alert">{configError}</div>}
					<CodeEditor key={editable ? 'editing' : 'reading'} searchable exportable={false} value={configText} onChange={changeConfig} language="yaml" locale={locale} readOnly={!editable}
						height="fill" theme={theme} ariaLabel={`${m.viewConfig} ${element?.name ?? ''}`} />
				</div>
			)}
			{tab === 'entities' && <div className="lw-role-body" style={{ ['--lw-grid-width' as string]: `${grid.collapsed ? 36 : grid.width}px` } as React.CSSProperties}>
				<div className="lw-role-main">
					<BarFilter barOnly value={filter} onChange={setFilter} label={explorerMessagesOf(locale).searchRows} />
					<table className="lw-table" aria-label="entities">
						<thead>
							<tr>
								<th>name</th>
								{view ? <><th>childs</th><th>filter</th></> : <><th>read</th><th>write</th><th>readExp</th><th>writeExp</th></>}
								<th>{m.roleFields}</th>{editable && <th />}
							</tr>
						</thead>
						<tbody>
							{entities.filter(e => rowHas(filter, e.name)).map(e => (
								<tr key={e.name} className={selection?.entity === e.name ? 'lw-active' : undefined} onClick={() => setSelection({ entity: e.name })}>
									<td><button type="button" className="lw-link">{e.name}</button></td>
									{view
										? (
											<>
												<td><input type="checkbox" aria-label={`${e.name} childs`} disabled={!editable} checked={e.childs === true} onClick={ev => ev.stopPropagation()}
													onChange={ev => setEntity(e.name, x => ({ ...x, childs: ev.target.checked || undefined }))} /></td>
												<td className="lw-type"><code>{e.filter ?? ''}</code></td>
											</>
										)
										: (
											<>
												<td><input type="checkbox" aria-label={`${e.name} read`} disabled={!editable} checked={e.read === true} onClick={ev => ev.stopPropagation()}
													onChange={ev => setEntity(e.name, x => ({ ...x, read: ev.target.checked || undefined }))} /></td>
												<td><input type="checkbox" aria-label={`${e.name} write`} disabled={!editable} checked={e.write === true} onClick={ev => ev.stopPropagation()}
													onChange={ev => setEntity(e.name, x => ({ ...x, write: ev.target.checked || undefined }))} /></td>
												<td className="lw-type"><code>{e.readExp ?? ''}</code></td>
												<td className="lw-type"><code>{e.writeExp ?? ''}</code></td>
											</>
										)}
									<td className="lw-type">{chosenOf(e).length || props(e).some(p => p.exclude) ? [...fieldsOf(e.name).filter(f => has(e, f)), ...(view ? virtualsOf(e).map(p => `+${p.name}`) : [])].join(', ') : m.roleAllFields}</td>
									{editable && <td><button type="button" className="lw-icon" aria-label={`${view ? m.viewRemoveEntity : m.roleRemoveEntity} ${e.name}`} title={view ? m.viewRemoveEntity : m.roleRemoveEntity} onClick={ev => { ev.stopPropagation(); remove(e.name) }}>×</button></td>}
								</tr>
							))}
						</tbody>
					</table>
					{entities.length === 0 && <p className="lw-type">{m.empty}</p>}
					{editable && (
						<div className="lw-form-inline">
							<select aria-label={m.roleAddEntity} value={adding} onChange={e => setAdding(e.target.value)}>
								<option value="" />
								{candidates.map(n => <option key={n} value={n}>{n}</option>)}
							</select>
							<input aria-label={`${m.roleAddEntity}: *`} placeholder="Customer*" value={isPattern(adding) || (adding && !candidates.includes(adding)) ? adding : ''}
								onChange={e => setAdding(e.target.value)} />
							<button type="button" disabled={!adding.trim()} onClick={() => { add([adding.trim()]); setSelection({ entity: adding.trim() }); setAdding('') }}>{m.roleAddEntity}</button>
						</div>
					)}
				</div>
				{side}
			</div>}
			{tab === 'diagram' && (
				<>
					{empties.length > 0 && <p className="lw-type">{format(m.rolePatterns, { names: empties.join(', ') })}</p>}
					{api && drawn.length > 0 && (
						<DomainDiagram key="drawn" api={api} schema={schema} theme={theme} locale={locale as Locale | undefined} entities={drawn} detail="all" height="fill" layout={layout}
							fieldSelection={{ chosen: chosenAll, onToggle: toggleField, onToggleAll: toggleAll }} via={Object.fromEntries([...brought].map(([n, b]) => [n, b.via]))}
							entityTags={entityTags}
							fieldNotes={fieldNotes}
							onAddEntities={editable ? names => add(names) : undefined} childsOf={childs}
							onRemoveEntity={editable ? name => { if (entities.some(e => e.name === name)) remove(name) } : undefined}
							onQueryText={onQueryText} panelName="view" panel={over}
							onSelectEntity={entity => setSelection({ entity })} onSelectField={(entity, field) => setSelection({ entity, field })} selection={selection} />
					)}
					{drawn.length === 0 && <p className="lw-type">{m.roleNoDiagram}</p>}
					{editable && drawn.length === 0 && candidates.filter(n => known.has(n)).length > 0 && (
						<div className="lw-form-inline">
							<select aria-label={m.roleAddEntity} value={adding} onChange={e => setAdding(e.target.value)}>
								<option value="" />
								{candidates.filter(n => known.has(n)).map(n => <option key={n} value={n}>{n}</option>)}
							</select>
							<button type="button" disabled={!adding} onClick={() => { add([adding]); setAdding('') }}>{m.roleAddEntity}</button>
						</div>
					)}
				</>
			)}
		</div>
	)
}
