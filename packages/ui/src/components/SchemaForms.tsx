import { DIALECT_NAMES } from '../domain/dialects'
import { changedByText } from '../domain/changedBy'
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { connectionMessagesOf } from '../domain/connectionI18n'
import { AdminApiPort, QueryApiPort, SchemaPatch, SchemaVariable, SourceRelated, SourceRemoval } from '../application/ports'
import { RoleEditor } from './RoleEditor'
import { informationMessagesOf } from '../domain/informationI18n'
import { Fact, Facts, Information, InformationTab, namesFact, namesIn } from './Information'
import { ViewEditor } from './ViewEditor'
import { MappingEditor, MappingTab } from './MappingEditor'
import { helpUrl } from '../domain/wikiHelp'
import { adminMessagesOf, format } from '../domain/adminI18n'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { fromYaml, toYaml } from '../domain/results'
import { ExpressionDialog } from './ExpressionDialog'
import { ExpressionInput } from './ExpressionInput'
import { ExpressionView } from './ExpressionView'
import { basesOf, EXPRESSION_HELP, PROPERTY_EXPRESSIONS, propertiesIn } from '../domain/diagram'
import { Icons } from './dialogs'
import { RemoveSourceDialog } from './RemoveSourceDialog'
import { CodeEditor } from './CodeEditor'
import { TabActions } from '../domain/tabActions'
import { BarFilter, rowHas, BarPlaceContext } from './BarPlace'
import { FormPlaceContext } from './FormPlace'
import { saveText, useBarExports } from './Exports'
import { useTabActions } from './TabActionsContext'
import { ConnectionEditor } from './ConnectionEditor'
import { useRecentTab } from './useRecentTab'
import { inheritanceOf, inheritedByBase } from '../domain/inheritance'

export interface SchemaFormsProps {
	admin: AdminApiPort
	theme?: 'light' | 'dark'
	schema: string
	/** the credential may change it (schemaWrite) */
	writable: boolean
	/** changes when the gateway serves another version: read again */
	revision?: string
	locale?: string
	/** the credential may set the variables of the connections (schemaAdmin) */
	canAdmin?: boolean
	/** one element only (a tab of the explorer): without the tree of sections, read first and Edit to change it */
	focus?: FormFocus
	/** an element renamed or removed: the explorer follows it */
	onChanged?: (focus: FormFocus | undefined) => void
	/** When it was asked to edit (Edit): it opens in edit, and goes to edit when this changes */
	editRequest?: number
	/** Opened by Edit, its Cancel or its Save is done with it: back to what was being viewed */
	onDone?: () => void
	/** When its removal was asked (Remove in the view of the element): what uses it, and its confirmation */
	removeRequest?: number
	/** The schema itself removed (its Remove, next to Edit in what it is) */
	onRemoveSchema?: () => void
	/** With focus: another element it names (the abstract an entity extends), opened in a tab of its own */
	onOpenElement?: (focus: FormFocus) => void
	/** the domain as the gateway gives it (the diagram of a role) */
	api?: QueryApiPort
	/** A query of what the diagram of a view or a role shows, in a tab of its own */
	onQueryText?: (schema: string, query: string) => void
}

/** The variables of the connections (.env): defined or not, and where used; a value is set, never shown */
/** Help: the page of the wiki of a form, in another tab */
/** Its page of the wiki; with the bar over the tabs, the Help there has it */
const Help: React.FC<{ section: string, locale?: string, label: string }> = ({ section, locale, label }) => useContext(BarPlaceContext)
	? null
	: <button type="button" className="lw-help" title={helpUrl(section, locale)} onClick={() => window.open(helpUrl(section, locale), '_blank', 'noopener,noreferrer')}>{label}</button>

const Variables: React.FC<{ admin: AdminApiPort, schema: string, canAdmin: boolean, locale?: string, revision?: string }> = ({ admin, schema, canAdmin, locale, revision }) => {
	const m = adminMessagesOf(locale)
	const t = informationMessagesOf(locale)
	const [tab, setTab] = useRecentTab(['information', 'list'], 'information')
	const [variables, setVariables] = useState<SchemaVariable[]>()
	const [values, setValues] = useState<Record<string, string>>({})
	const [added, setAdded] = useState('')
	const [error, setError] = useState<string>()
	const load = useCallback(() => { admin.variables(schema).then(r => setVariables(r.variables), e => setError(e?.message ?? String(e))) }, [admin, schema])
	useEffect(load, [load, revision])
	const change = async (change: { set?: Record<string, string>, remove?: string[] }) => {
		setError(undefined)
		try {
			setVariables((await admin.setVariables(schema, change)).variables)
			setValues({})
			setAdded('')
		} catch (e: any) { setError(e?.message ?? String(e)) }
	}
	const rows = [...(variables ?? []), ...(added && !(variables ?? []).some(v => v.name === added) ? [{ name: added, defined: false, usedBy: [], used: false }] : [])]
	return (
		<div>
			<div className="lw-toolbar"><strong>{m.variables}</strong><span className="lw-spacer" /><Help section="variables" locale={locale} label={m.help} /></div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-toolbar" role="tablist" aria-label={`${m.variables} — ${schema || '/'}`}>
				<InformationTab selected={tab === 'information'} onSelect={() => setTab('information')} locale={locale} />
				<button type="button" role="tab" aria-selected={tab === 'list'} className={tab === 'list' ? 'lw-active' : ''} onClick={() => setTab('list')}><Icons.list size={14} />{m.viewList} ({rows.length})</button>
			</div>
			{tab === 'information' && <Information name=".env" noDescription locale={locale} facts={[[t.schema, `/${schema}`], [t.defined, namesFact(rows.filter(v => v.defined).map(v => v.name)) ?? 0], [t.notDefined, namesFact(rows.filter(v => !v.defined).map(v => v.name)) ?? 0]]} />}
			{tab === 'list' && <><table className="lw-table lw-form-rows" aria-label={m.variables}>
				<thead>
					<tr>
						<th>{m.varName}</th><th>{m.varState}</th><th>{m.varUsedIn}</th>
						{canAdmin && <><th>{m.varValue}</th><th /></>}
					</tr>
				</thead>
				<tbody>
					{rows.map(v => (
						<tr key={v.name}>
							<td><code>{v.name}</code></td>
							<td className={v.defined ? undefined : 'lw-warning-text'}>{v.given ? connectionMessagesOf(locale).variableGiven : v.defined ? m.defined : m.notDefined}</td>
							<td className="lw-type">{v.usedBy.join(', ')}</td>
							{canAdmin && v.given && <><td /><td /></>}
							{canAdmin && !v.given && (
								<>
									<td><input type="password" autoComplete="off" aria-label={`${v.name} ${m.newValue}`} placeholder={m.newValue} value={values[v.name] ?? ''} onChange={e => setValues({ ...values, [v.name]: e.target.value })} /></td>
									<td>
										<button type="button" disabled={!values[v.name]} onClick={() => change({ set: { [v.name]: values[v.name] } })}>{m.setValue}</button>
										{v.defined && <button type="button" onClick={() => change({ remove: [v.name] })}>{m.remove}</button>}
									</td>
								</>
							)}
						</tr>
					))}
				</tbody>
			</table>
			{canAdmin && <label className="lw-form-field"><span>{m.addRow}</span><input aria-label="new variable" placeholder="MY_CONNECTION" value={added} onChange={e => setAdded(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))} /></label>}</>}
		</div>
	)
}

type Json = any
type Section = 'entities' | 'abstracts' | 'enums' | 'sources' | 'mappings' | 'stages' | 'views' | 'roles'
/** What a tab of one element shows: an element of a section, the application section as YAML, or the variables */
/** abstract: a new entity that starts abstract (Abstracts of the explorer); view: of a role, the view it is of */
export type FormFocus = { section: Section, name?: string, abstract?: boolean, view?: string, /** a mapping: the tab its editor opens in */ tab?: MappingTab } | { section: 'application' } | { section: 'variables' } | { section: 'about' }

const SECTIONS: { key: Section, at: string[] }[] = [
	{ key: 'entities', at: ['domain', 'entities'] },
	// the abstract entities (λORM ≥ 5, L52): what others extend, never queried
	{ key: 'abstracts', at: ['domain', 'abstracts'] },
	{ key: 'enums', at: ['domain', 'enums'] },
	{ key: 'sources', at: ['infrastructure', 'sources'] },
	{ key: 'mappings', at: ['infrastructure', 'mappings'] },
	{ key: 'stages', at: ['infrastructure', 'stages'] },
	{ key: 'views', at: ['infrastructure', 'views'] }
]

const TYPES = ['string', 'text', 'integer', 'decimal', 'number', 'boolean', 'date', 'dateTime', 'time', 'uuid', 'json', 'vector', 'point']
/** the kinds of an index of the engine (docs/VECTOR_POINT_SQLJS.md §1): vectors (hnsw, ivfflat) and points (spatial) */
const INDEX_TYPES = ['hnsw', 'ivfflat', 'spatial']
const INDEX_DISTANCES = ['cosine', 'l2', 'ip']
const RELATION_TYPES = ['oneToMany', 'manyToOne', 'oneToOne']

/** The list at a path of names: a segment after a list is the name of an item of it (views, crm, roles) */
const listAt = (doc: Json, at: string[]): Json[] => {
	const value = at.reduce((v, k) => Array.isArray(v) ? v.find((x: Json) => x?.name === k) : v?.[k], doc)
	return Array.isArray(value) ? value : []
}

/** "a, b" ↔ ['a', 'b'] (one field: a string, as λORM writes it) */
const fieldsText = (value: unknown): string => Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : ''
const textFields = (text: string, single = true): string | string[] | undefined => {
	const fields = text.split(',').map(s => s.trim()).filter(Boolean)
	if (fields.length === 0) return undefined
	return single && fields.length === 1 ? fields[0] : fields
}

/** Without the keys left empty (a form leaves "" where the schema had nothing) */
const clean = (value: Json): Json => {
	if (Array.isArray(value)) return value.map(clean)
	if (value && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, clean(v)]))
	}
	return value
}

/** A column of Rows: a field of each row; `expressions` is a button that shows, under the table, the expressions of the row */
type RowColumn = { key: string, kind?: 'text' | 'number' | 'check' | 'select' | 'fields' | 'expressions', options?: string[], placeholder?: string, keys?: readonly string[] }

/** A table of rows of an element (properties, relations, values…): each cell a field */
const Rows: React.FC<{
	rows: Json[]
	columns: RowColumn[]
	readOnly: boolean
	addLabel: string
	onChange: (rows: Json[]) => void
	label: string
	/** the button of a column of kind expressions */
	expressionLabel?: string
	/** what is shown under the table for the row whose expressions are open */
	detail?: (row: Json, set: (key: string, value: unknown) => void) => React.ReactNode
	/** a note after the first cell of a row (an own property that redefines an inherited one) */
	rowNote?: (row: Json) => string | undefined
	/** the search box of the bar looks in these rows: its label */
	searchable?: string
}> = ({ rows, columns, readOnly, addLabel, onChange, label, expressionLabel = 'ƒ', detail, rowNote, searchable }) => {
	const [open, setOpen] = useState<number>()
	// looked for in the bar: the rows it finds as they were when it was typed (what is written in one doesn't take it away)
	const [filter, setFilter] = useState('')
	const found = useMemo(() => filter ? new Set(rows.flatMap((row, i) => rowHas(filter, ...Object.values(row ?? {})) ? [i] : [])) : undefined, [filter, rows.length])
	const set = (i: number, key: string, value: unknown) => onChange(rows.map((row, k) => k === i ? { ...row, [key]: value } : row))
	// what a row has of keys: an expression written, or a list with items (the properties of an entity of a role)
	const has = (row: Json, keys: readonly string[] = []) => keys.filter(k => (typeof row[k] === 'string' && row[k].trim() !== '') || (Array.isArray(row[k]) && row[k].length > 0))
	return (
		<>
			{searchable && <BarFilter barOnly value={filter} onChange={setFilter} label={searchable} />}
			<table className="lw-table lw-form-rows" aria-label={label}>
				<thead><tr>{columns.map(c => <th key={c.key} className={`lw-col-${c.kind ?? 'text'}`}>{c.key}</th>)}{!readOnly && <th className="lw-col-remove" />}</tr></thead>
				<tbody>
					{rows.map((row, i) => (!found || found.has(i)) && (
						<tr key={i} className={open === i ? 'lw-active' : undefined}>
							{columns.map((c, ci) => (
								<td key={c.key} className={`lw-col-${c.kind ?? 'text'}`}>
									{ci === 0 && rowNote?.(row) && <span className="lw-badge lw-row-note">{rowNote(row)}</span>}
									{c.kind === 'check'
										? <input type="checkbox" aria-label={`${row.name ?? i} ${c.key}`} disabled={readOnly} checked={row[c.key] === true} onChange={e => set(i, c.key, e.target.checked ? true : undefined)} />
										: c.kind === 'expressions'
											? (
												<button type="button" className={`lw-expression-toggle${has(row, c.keys).length ? ' lw-has' : ''}`} aria-pressed={open === i}
													aria-label={`${row.name ?? i} ${c.key}`} title={has(row, c.keys).join(', ') || c.key}
													disabled={readOnly && !has(row, c.keys).length} onClick={() => setOpen(open === i ? undefined : i)}>
													ƒ{has(row, c.keys).length ? ` ${has(row, c.keys).length}` : ''}{expressionLabel !== 'ƒ' && <span className="lw-sr-only"> {expressionLabel}</span>}
												</button>
												)
											: c.kind === 'select'
												? (
													<select aria-label={`${row.name ?? i} ${c.key}`} disabled={readOnly} value={row[c.key] ?? ''} onChange={e => set(i, c.key, e.target.value || undefined)}>
														<option value="">{c.placeholder ?? ''}</option>
														{(c.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
													</select>
													)
												: (
													<input aria-label={`${row.name ?? i} ${c.key}`} readOnly={readOnly} placeholder={c.placeholder}
														value={c.kind === 'fields' ? fieldsText(row[c.key]) : row[c.key] ?? ''}
														onChange={e => set(i, c.key, c.kind === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : c.kind === 'fields' ? textFields(e.target.value) : e.target.value)} />
													)}
								</td>
							))}
							{!readOnly && <td className="lw-col-remove"><button type="button" aria-label={`remove ${row.name ?? i}`} onClick={() => { onChange(rows.filter((_, k) => k !== i)); setOpen(undefined) }}>×</button></td>}
						</tr>
					))}
				</tbody>
				{!readOnly && <tfoot><tr><td colSpan={columns.length + 1}><button type="button" onClick={() => onChange([...rows, {}])}>{addLabel}</button></td></tr></tfoot>}
			</table>
			{detail && open !== undefined && rows[open] && detail(rows[open], (key, value) => set(open, key, value))}
		</>
	)
}

type EntityTab = 'information' | 'properties' | 'relations' | 'indexes' | 'constraints'

const ABOUT = ['name', 'description', 'version'] as const
type About = Record<typeof ABOUT[number], string>

/**
 * The schema as forms (docs/DATA_GATEWAY_ADMIN_PLAN.md §3.3): each section of the lambdaORM.yaml and each of its
 * elements, to create, change, rename and remove without writing YAML. Each save is one change of one element, sent
 * with the element as it was read: someone else's change to another element doesn't collide; to the same one, the
 * form shows what it has now. The gateway writes it keeping the comments and the rest of the file.
 */
export const SchemaForms: React.FC<SchemaFormsProps> = ({ admin, theme, schema, writable, revision, locale, canAdmin = false, focus, onChanged, editRequest, onDone, removeRequest, onRemoveSchema, onOpenElement, api, onQueryText }) => {
	const place = useContext(FormPlaceContext)
	const [showVariables, setShowVariables] = useState(focus?.section === 'variables')
	const [showApplication] = useState(focus?.section === 'application')
	// a focused element is read first: Edit to change it; the forms of the whole schema edit at once
	// a new element (focused on a section without a name) starts blank, in edit
	const creating = !!focus && focus.section !== 'application' && focus.section !== 'variables' && focus.section !== 'about' && (focus as any).name === undefined
	const [editingAll, setEditingAll] = useState(!focus || creating || editRequest !== undefined)
	// a source in its view: each of its tabs (its information, its connection) is edited, saved and cancelled on its own; a
	// stage, all of them at once (its Config has everything)
	const shownPart = place?.part
	const part = focus?.section === 'stages' ? undefined : shownPart
	const [editingParts, setEditingParts] = useState<string[]>(part && editRequest !== undefined ? [part] : [])
	const editing = part ? editingParts.includes(part) : editingAll
	const setEditing = (on: boolean) => part ? setEditingParts(all => [...all.filter(x => x !== part), ...(on ? [part] : [])]) : setEditingAll(on)
	/** an element with what this tab edits taken from another one: the connection, or all the rest */
	const withPart = (base: Json, from: Json): Json => {
		if (!part) return from
		const ofPart = (key: string) => (key === 'connection') === (part === 'connection')
		return Object.fromEntries([...new Set([...Object.keys(base ?? {}), ...Object.keys(from ?? {})])].map(key => [key, (ofPart(key) ? from : base)?.[key]]))
	}
	useEffect(() => { if (editRequest !== undefined) setEditing(true) }, [editRequest])
	const m = adminMessagesOf(locale)
	const e = explorerMessagesOf(locale)
	// the tab of the form of an entity: its properties, relations, indexes or constraints
	const [entityTab, setEntityTab] = useRecentTab<EntityTab>(['information', 'properties', 'relations', 'indexes', 'constraints'], 'information', creating ? 'information' : undefined)
	// an enum: Information (its description), Config (its YAML) and List (its values), as a view
	const [enumTab, setEnumTab] = useRecentTab<'information' | 'config' | 'list'>(['information', 'config', 'list'], 'information', creating ? 'information' : undefined)
	const [yamlText, setYamlText] = useState<string>()
	const [yamlError, setYamlError] = useState<string>()
	const [doc, setDoc] = useState<Json>()
	const [selected, setSelected] = useState<{ section: Section, name?: string, view?: string } | undefined>(
		focus && focus.section !== 'application' && focus.section !== 'variables' && focus.section !== 'about'
			// a new abstract one goes to domain.abstracts (λORM ≥ 5)
			? { section: focus.section === 'entities' && (focus as any).abstract && (focus as any).name === undefined ? 'abstracts' : focus.section, name: (focus as any).name, view: (focus as any).view }
			: undefined)
	const [draft, setDraft] = useState<Json>(creating ? {} : undefined)
	const [read, setRead] = useState<Json>()
	const [error, setError] = useState<string>()
	const [notice, setNotice] = useState<string>()
	const [busy, setBusy] = useState(false)
	const [removing, setRemoving] = useState<string[]>()
	// a source to remove: what is only its own, to choose what goes with it
	const [removingSource, setRemovingSource] = useState<SourceRelated>()
	const [renaming, setRenaming] = useState<string>()
	// the name of a stage, changed in its information: it is renamed when it is saved
	const [newName, setNewName] = useState<string>()
	// the source of the stage whose condition is being written (its form)
	const [conditionOf, setConditionOf] = useState<number>()

	const load = useCallback(async () => {
		try {
			const file = await admin.readSchema(schema, true)
			setDoc(fromYaml(file.text) ?? {})
			setError(undefined)
		} catch (e: any) { setError(e?.message ?? String(e)) }
	}, [admin, schema])
	useEffect(() => { load() }, [load, revision])
	useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(undefined), 4000); return () => clearTimeout(t) }, [notice])

	// the roles of a view are in it (docs/VIEWS_AUTHORIZATION.md): infrastructure.views[view].roles
	const sectionAt = (section: Section, view = selected?.view) => section === 'roles'
		? ['infrastructure', 'views', view ?? '', 'roles']
		: SECTIONS.find(s => s.key === section)!.at
	// the element chosen, as it is in the file now; what is being edited stays (a change of someone else to the same
	// element is shown when it is saved)
	useEffect(() => {
		if (!doc || !selected?.name) return
		const element = listAt(doc, sectionAt(selected.section)).find((e: Json) => e?.name === selected.name)
		setRead(element)
		setDraft((d: Json) => d !== undefined && d.name === selected.name ? d : element ? JSON.parse(JSON.stringify(element)) : undefined)
	}, [doc, selected])

	// an entity asked by its name (the view of an entity, an extends) that is one of domain.abstracts: its form there
	useEffect(() => {
		if (!doc || selected?.section !== 'entities' || !selected.name) return
		if (!listAt(doc, ['domain', 'entities']).some((x: Json) => x?.name === selected.name) && listAt(doc, ['domain', 'abstracts']).some((x: Json) => x?.name === selected.name)) {
			setSelected({ ...selected, section: 'abstracts' })
		}
	}, [doc, selected])

	// what the entity being shown inherits (docs: λORM's extends), from the draft: a change of extends shows it at once
	const inheritance = useMemo(() => {
		if ((selected?.section !== 'entities' && selected?.section !== 'abstracts') || !draft) return inheritanceOf([], undefined)
		const name = typeof draft.name === 'string' && draft.name ? draft.name : selected.name ?? '\u0000'
		// the others: the abstract ones (domain.abstracts) and the entities
		const others = [...listAt(doc, ['domain', 'abstracts']).map((x: Json) => ({ ...x, abstract: true })), ...listAt(doc, ['domain', 'entities'])]
			.filter((x: Json) => x?.name !== selected.name && x?.name !== name)
		return inheritanceOf([...others, { ...draft, name }], name)
	}, [doc, draft, selected])

	const names = useMemo(() => ({
		...Object.fromEntries(SECTIONS.map(s => [s.key, listAt(doc, s.at).map((e: Json) => e?.name).filter(Boolean)])),
		roles: listAt(doc, sectionAt('roles')).map((e: Json) => e?.name).filter(Boolean)
	}) as Record<Section, string[]>, [doc, selected?.view])

	const attempt = async (action: () => Promise<void>): Promise<boolean> => {
		setBusy(true)
		setError(undefined)
		try { await action(); return true } catch (e: any) {
			if (e?.status === 412 && e.details?.current) {
				setRead(e.details.current)
				setDraft(JSON.parse(JSON.stringify(e.details.current)))
				setError(changedByText(e.details.changedBy, locale, m.changedMeanwhile))
				await load()
			} else if (e?.status === 403) setError(`${m.forbidden}: ${e?.message ?? String(e)}`)
			else setError(e?.details?.issues ? e.details.issues.map((i: Json) => i.message).join('; ') : e?.message ?? String(e))
			return false
		} finally { setBusy(false) }
	}

	/** everything: all its tabs (Save All), not only the one shown; the form stays, read only */
	const save = (everything = false) => attempt(async () => {
		if (!selected || !draft) return
		const at = sectionAt(selected.section)
		if (selected.name === undefined) {
			await admin.patchSchema(schema, { op: 'add', at, value: clean(draft) })
			setSelected({ section: selected.section, name: draft.name, view: selected.view })
			onChanged?.({ section: selected.section, name: draft.name, ...(selected.view ? { view: selected.view } : {}) })
		} else {
			const to = newName?.trim()
			const value = clean(everything ? draft : withPart(read, draft))
			if (to && to !== selected.name) {
				const rename: SchemaPatch = { op: 'rename', at: [...at, selected.name], to, expected: read }
				const set: SchemaPatch = { op: 'set', at: [...at, to], value: { ...value, name: to } }
				const same = JSON.stringify(value) === JSON.stringify(clean(read))
				if (same) await admin.patchSchema(schema, rename)
				else if (admin.patchSchemaAll) await admin.patchSchemaAll(schema, [rename, set])
				else { await admin.patchSchema(schema, rename); await admin.patchSchema(schema, set) }
				setNewName(undefined)
				setDraft(undefined)
				setSelected({ ...selected, name: to })
				onChanged?.({ section: selected.section, name: to })
			} else {
				await admin.patchSchema(schema, { op: 'set', at: [...at, selected.name], value, expected: read })
			}
		}
		setNotice(m.saved)
		if (focus) setEditing(false)
		if (everything) { setEditingAll(false); setEditingParts([]) }
		await load()
		// opened by Edit: saved, back to the view
		if (!everything && editRequest !== undefined && selected.name !== undefined && !part) onDone?.()
	})

	// what the schema is: its name, description and version (keys of the top of the lambdaORM.yaml)
	const showAbout = focus?.section === 'about'
	const aboutRead = useMemo(() => Object.fromEntries(ABOUT.map(k => [k, doc?.[k] === undefined || doc?.[k] === null ? '' : String(doc[k])])) as About, [doc])
	const [about, setAbout] = useState<About>()
	useEffect(() => { if (showAbout && doc && !editing) setAbout(aboutRead) }, [doc, showAbout, editing])
	const saveAbout = () => attempt(async () => {
		if (!about) return
		for (const key of ABOUT) {
			const value = about[key].trim()
			if (value === aboutRead[key]) continue
			const expected = doc?.[key]
			await admin.patchSchema(schema, value ? { op: 'set', at: [key], value, expected } : { op: 'remove', at: [key], expected })
		}
		setNotice(m.saved)
		setEditing(false)
		await load()
	})

	// the application section, as YAML: its projects (λORM ≥ 6), each in its file or written here
	const [appText, setAppText] = useState<string>()
	const [appTab, setAppTab, showAppTab] = useRecentTab(['information', 'config'], 'information')
	const appRead = doc?.application
	useEffect(() => { if (showApplication && appText === undefined && doc) setAppText(appRead == null ? '' : toYaml(appRead)) }, [doc, showApplication])
	const saveApplication = () => attempt(async () => {
		const value = appText?.trim() ? fromYaml(appText) : undefined
		if (value !== undefined && (typeof value !== 'object' || Array.isArray(value))) throw new Error('application is an object (projects)')
		await admin.patchSchema(schema, value === undefined ? { op: 'remove', at: ['application'], expected: appRead } : { op: 'set', at: ['application'], value, expected: appRead })
		setNotice(m.saved)
		setEditing(false)
		setAppText(undefined)
		await load()
	})

	const rename = () => attempt(async () => {
		const to = renaming?.trim()
		if (!selected?.name || !to || to === selected.name) return
		await admin.patchSchema(schema, { op: 'rename', at: [...sectionAt(selected.section), selected.name], to, expected: read })
		setRenaming(undefined)
		setDraft(undefined)
		setSelected({ section: selected.section, name: to, view: selected.view })
		onChanged?.({ section: selected.section, name: to, ...(selected.view ? { view: selected.view } : {}) })
		await load()
	})

	const askRemove = () => attempt(async () => {
		if (!selected?.name) return
		// a source: what is only its own, to choose what goes with it (a gateway that doesn't say it, or a role that can't read
		// all of it: as any other element)
		if (selected.section === 'sources' && admin.sourceRelated && admin.removeSource) {
			const related = await admin.sourceRelated(schema, selected.name).catch(e => { if ([403, 404, 501].includes(e?.status)) return undefined; throw e })
			if (related) { setRemovingSource(related); return }
		}
		setRemoving((await admin.references(schema, [...sectionAt(selected.section), selected.name])).references)
	})

	// asked by Remove in the view of the element: once it is read, what uses it and the confirmation
	const removeAsked = useRef<number>()
	useEffect(() => {
		if (removeRequest === undefined || removeRequest === removeAsked.current || !read || !selected?.name) return
		removeAsked.current = removeRequest
		askRemove()
	}, [removeRequest, read])

	const remove = () => attempt(async () => {
		if (!selected?.name) return
		await admin.patchSchema(schema, { op: 'remove', at: [...sectionAt(selected.section), selected.name], expected: read })
		setRemoving(undefined)
		setSelected(undefined)
		setDraft(undefined)
		onChanged?.(undefined)
		await load()
	})

	const removeSource = async (chosen: SourceRemoval) => {
		await admin.removeSource!(schema, selected!.name!, chosen)
		setRemovingSource(undefined)
		setSelected(undefined)
		setDraft(undefined)
		onChanged?.(undefined)
		await load()
	}

	const editable = writable && editing
	const field = (key: string, input: React.ReactNode) => <label className="lw-form-field"><span>{key === 'name' ? informationMessagesOf(locale).name : key}</span>{input}</label>
	const text = (key: string, opts: { fields?: boolean } = {}) => field(key, (
		<input aria-label={key} readOnly={!editable} value={opts.fields ? fieldsText(draft?.[key]) : draft?.[key] ?? ''}
			onChange={e => setDraft({ ...draft, [key]: opts.fields ? textFields(e.target.value, false) : e.target.value || undefined })} />
	))
	const description = (
		<label className="lw-form-field lw-form-wide">
			<span>{m.schemaDescription}</span>
			<textarea aria-label={m.schemaDescription} rows={4} readOnly={!editable} value={draft?.description ?? ''} onChange={x => setDraft({ ...draft, description: x.target.value || undefined })} />
		</label>
	)
	const check = (key: string) => field(key, <input type="checkbox" aria-label={key} disabled={!editable} checked={draft?.[key] === true} onChange={e => setDraft({ ...draft, [key]: e.target.checked ? true : undefined })} />)
	const select = (key: string, options: string[]) => field(key, (
		<select aria-label={key} disabled={!editable} value={draft?.[key] ?? ''} onChange={e => setDraft({ ...draft, [key]: e.target.value || undefined })}>
			<option value="" />
			{options.map(o => <option key={o} value={o}>{o}</option>)}
		</select>
	))
	/** extends: one name, or several separated by commas (a list), with the names it can be as suggestions */
	const bases = (options: string[]) => field('extends', (
		<>
			<input aria-label="extends" list="lw-extends-options" readOnly={!editable} value={basesOf(draft?.extends).join(', ')}
				onChange={x => { const list = x.target.value.split(',').map(t => t.trim()).filter(Boolean); setDraft({ ...draft, extends: list.length === 0 ? undefined : list.length === 1 ? list[0] : list }) }} />
			<datalist id="lw-extends-options">{options.map(n => <option key={n} value={n} />)}</datalist>
		</>
	))
	const rows = (key: string, columns: RowColumn[], detail?: Parameters<typeof Rows>[0]['detail'], legend = true, rowNote?: (row: Json) => string | undefined) => (
		<fieldset className="lw-form-group">{legend && <legend>{key}</legend>}
			<Rows key={key} searchable={legend ? undefined : e.searchRows} label={key} rows={Array.isArray(draft?.[key]) ? draft[key] : []} columns={columns} readOnly={!editable} addLabel={m.addRow}
				expressionLabel={m.expression} detail={detail} rowNote={rowNote} onChange={value => setDraft({ ...draft, [key]: value })} />
		</fieldset>
	)
	// an own property or relation with the name of an inherited one redefines it
	const redefinedNote = (key: 'properties' | 'relations') => (row: Json) => {
		const of = inheritance[key].find(i => i.row.name === row.name && i.redefines)
		return of ? format(e.redefines, { name: of.redefines! }) : undefined
	}
	const openBase = (base: string) => { setSelected({ section: listAt(doc, ['domain', 'abstracts']).some((x: Json) => x?.name === base) ? 'abstracts' : 'entities', name: base }); setDraft(undefined); setRenaming(undefined); setRemoving(undefined); setError(undefined) }
	// what it inherits, by the base that declares it: read only, it is changed in that base
	const inheritedRows = (key: 'properties' | 'relations', columns: RowColumn[], detail?: Parameters<typeof Rows>[0]['detail']) => inheritedByBase(inheritance, key).map(([base, list]) => (
		<fieldset key={base} className="lw-form-group lw-inherited" aria-label={`${key} ${format(e.inheritedFrom, { name: base })}`}>
			<legend>
				{format(e.inheritedFrom, { name: base })}
				{(!focus || onOpenElement) && (
					<button type="button" className="lw-link" disabled={!focus && changed}
						onClick={() => focus ? onOpenElement!({ section: 'entities', name: base }) : openBase(base)}>{format(e.openNamed, { name: base })}</button>
				)}
			</legend>
			<p className="lw-type">{format(e.inheritedHint, { name: base })}</p>
			<Rows label={`${key} ${base}`} rows={list} columns={columns} readOnly addLabel="" expressionLabel={m.expression} detail={detail} onChange={() => undefined} />
		</fieldset>
	))
	// the variables of its expressions: its properties, the inherited ones too
	const propertyNames = () => inheritance.properties.length
		? inheritance.properties.map(i => i.row.name)
		: (Array.isArray(draft?.properties) ? draft.properties : []).map((p: Json) => p?.name).filter(Boolean)

	// the expressions of a property, under the table: editors while editing, the colored expressions otherwise
	const propertyExpressions = (row: Json, set: (key: string, value: unknown) => void, readOnly = false) => {
		const canEdit = editable && !readOnly
		const variables = propertyNames()
		const title = format(m.expressionsOf, { name: row.name ?? '' })
		return (
			<section className="lw-expression-detail" aria-label={title}>
				<h4>{title}</h4>
				{PROPERTY_EXPRESSIONS.filter(k => canEdit || (typeof row[k] === 'string' && row[k].trim())).map(k => (
					<div key={k} className="lw-expression-item">
						<p className="lw-expression-label"><code>{k}</code>: {m[EXPRESSION_HELP[k]]}</p>
						{canEdit
							? <ExpressionInput admin={admin} value={typeof row[k] === 'string' ? row[k] : ''} onChange={value => set(k, value.trim() ? value : undefined)}
								variables={variables} height={52} ariaLabel={`${row.name ?? ''} ${k}`} theme={theme} locale={locale} />
							: <ExpressionView expression={row[k]} variables={variables} />}
					</div>
				))}
				{(() => {
					const uses = (Array.isArray(draft?.constraints) ? draft.constraints : [])
						.filter((c: Json) => typeof c?.condition === 'string' && row.name && propertiesIn(c.condition, variables).includes(row.name))
					return uses.length > 0 && (
						<div className="lw-validations">
							<p className="lw-expression-label"><code>constraints</code>: {m.validationsHint}</p>
							{uses.map((c: Json, i: number) => (
								<div key={i} className="lw-expression-item">
									<p className="lw-constraint-message">{c.message}</p>
									<ExpressionView expression={c.condition} variables={variables} />
								</div>
							))}
						</div>
					)
				})()}
			</section>
		)
	}

	// the condition of a validation (constraint), under its table: an editor while editing
	const constraintCondition = (row: Json, set: (key: string, value: unknown) => void) => {
		const variables = propertyNames()
		const title = row.message || m.condition
		return (
			<section className="lw-expression-detail" aria-label={title}>
				<h4>{title}</h4>
				<div className="lw-expression-item">
					<p className="lw-expression-label"><code>condition</code>: {m.validationsHint}</p>
					{editable
						? <ExpressionInput admin={admin} value={typeof row.condition === 'string' ? row.condition : ''} onChange={value => set('condition', value.trim() ? value : undefined)}
							variables={variables} height={52} ariaLabel={`${row.message ?? ''} condition`} theme={theme} locale={locale} />
						: <ExpressionView expression={row.condition ?? ''} variables={variables} />}
				</div>
			</section>
		)
	}

	// the YAML of an enum follows the draft while it isn't being written there (reading, another tab, a cancel)
	useEffect(() => { if (!editable || !(selected?.section === 'enums' ? enumTab === 'config' : shownPart === 'config')) { setYamlText(undefined); setYamlError(undefined) } }, [selected?.section, selected?.name, editable, enumTab, shownPart, draft])
	const changeYaml = (value: string) => {
		setYamlText(value)
		let parsed: any
		try { parsed = fromYaml(value) } catch (x: any) { setYamlError(x?.message ?? String(x)); return }
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { setYamlError(m.viewConfigObject); return }
		// its name is changed with Rename
		// a stage: another name renames it, as in its information
		if (selected?.section === 'stages' && selected.name !== undefined) {
			setYamlError(undefined)
			setNewName(String(parsed.name ?? ''))
			setDraft({ ...parsed, name: selected.name })
			return
		}
		if (selected?.name !== undefined && parsed.name !== selected.name) { setYamlError(format(m.viewConfigName, { name: selected.name })); return }
		setYamlError(undefined)
		setDraft(parsed)
	}
	const yamlEditor = (element: Json) => (
		<div className="lw-view-config">
			{yamlError && <div className="lw-notice" role="alert">{yamlError}</div>}
			<CodeEditor searchable exportable={false} key={editable ? 'editing' : 'reading'} value={yamlText ?? toYaml(element ?? {})} onChange={changeYaml} language="yaml" locale={locale} readOnly={!editable}
				height="fill" theme={theme} ariaLabel={`${m.viewConfig} ${element?.name ?? ''}`} />
		</div>
	)
	const t = informationMessagesOf(locale)
	const count = (value: unknown) => Array.isArray(value) ? value.length : 0
	/** the tab Information of an element: its name (of a new one, asked), its description, its own fields and what is relevant */
	const information = (facts: Fact[], fields?: React.ReactNode) => (
		<div className="lw-information">
			{selected?.name === undefined ? text('name') : field('name', <input aria-label="name" readOnly value={draft?.name ?? ''} />)}
			{description}
			{fields}
			<Facts facts={facts} />
		</div>
	)
	const enumForm = () => {
		const values: Json[] = Array.isArray(draft?.values) ? draft.values : []
		// the properties of it: Entity.property
		const uses = [...listAt(doc, ['domain', 'abstracts']), ...listAt(doc, ['domain', 'entities'])]
			.flatMap((x: Json) => (Array.isArray(x?.properties) ? x.properties : []).filter((p: Json) => p?.enum && p.enum === draft?.name).map((p: Json) => `${x.name}.${p.name}`))
		return (
			<>
				<div className="lw-toolbar lw-entity-tabs" role="tablist" aria-label={draft?.name ?? ''}>
					<InformationTab selected={enumTab === 'information'} onSelect={() => setEnumTab('information')} locale={locale} />
					<button type="button" role="tab" aria-selected={enumTab === 'config'} className={enumTab === 'config' ? 'lw-active' : ''} onClick={() => setEnumTab('config')}><Icons.config size={14} />{m.viewConfig}</button>
					<button type="button" role="tab" aria-selected={enumTab === 'list'} className={enumTab === 'list' ? 'lw-active' : ''} onClick={() => setEnumTab('list')}><Icons.list size={14} />{m.viewList} ({values.length})</button>
				</div>
				{enumTab === 'information' && information([[t.values, namesFact(namesIn(values)) ?? 0], [t.usedBy, namesFact(uses)]])}
				{enumTab === 'config' && (
					yamlEditor(draft)
				)}
				{enumTab === 'list' && rows('values', [{ key: 'name' }, { key: 'value' }, { key: 'description' }], undefined, false)}
			</>
		)
	}

	const form = () => {
		if (!selected || !draft) return <p className="lw-type">{m.nothingSelected}</p>
		const isNew = selected.name === undefined
		switch (selected.section) {
		case 'entities':
		case 'abstracts':
			return (
				<>
					{(() => {
						const own = (key: string) => Array.isArray(draft?.[key]) ? draft[key].length : 0
						const inheritedCount = (key: string) => key === 'properties' || key === 'relations' ? inheritedByBase(inheritance, key).reduce((n, [, list]) => n + list.length, 0) : 0
						const counted = (key: string) => inheritedCount(key) ? `${own(key)} + ${inheritedCount(key)}` : String(own(key))
						const propertyColumns: RowColumn[] = [{ key: 'name' }, { key: 'type', kind: 'select', options: TYPES, placeholder: 'string' }, { key: 'length', kind: 'number' }, { key: 'required', kind: 'check' }, { key: 'autoIncrement', kind: 'check' }, { key: 'default' }, { key: 'enum', kind: 'select', options: names.enums }, { key: 'expressions', kind: 'expressions', keys: PROPERTY_EXPRESSIONS }]
						const relationColumns: RowColumn[] = [{ key: 'name' }, { key: 'type', kind: 'select', options: RELATION_TYPES, placeholder: 'oneToMany' }, { key: 'from', kind: 'fields' }, { key: 'entity', kind: 'select', options: names.entities }, { key: 'to', kind: 'fields' }, { key: 'target' }, { key: 'weak', kind: 'check' }]
						// as the view of the entity: its keys and its indexes in one tab, which counts nothing (as there)
						const mapped = listAt(doc, ['infrastructure', 'mappings']).filter((x: Json) => count(x?.entities) && x.entities.some((y: Json) => y?.name === draft.name)).map((x: Json) => x.name)
						const extending = [...listAt(doc, ['domain', 'abstracts']), ...listAt(doc, ['domain', 'entities'])].filter((x: Json) => draft.name && basesOf(x?.extends).includes(draft.name)).map((x: Json) => x.name)
						const facts: Fact[] = [
							[t.primaryKey, fieldsText(draft.primaryKey)], [t.uniqueKey, fieldsText(draft.uniqueKey)],
							[t.properties, counted('properties')], [t.relations, counted('relations')], [t.indexes, own('indexes')], [t.constraints, own('constraints')],
							[t.extendedBy, namesFact(extending)], ['mappings', namesFact(mapped)]
						]
						const tabs: [EntityTab, string][] = [['properties', e.properties], ['relations', e.relations], ['indexes', e.keysIndexes], ['constraints', e.constraints]]
						return (
							<>
								<div className="lw-toolbar lw-entity-tabs" role="tablist" aria-label={draft.name ?? ''}>
									<InformationTab selected={entityTab === 'information'} onSelect={() => setEntityTab('information')} locale={locale} />
									{tabs.map(([key, label]) => (
										<button key={key} type="button" role="tab" aria-selected={entityTab === key} className={entityTab === key ? 'lw-active' : ''} onClick={() => setEntityTab(key)}>{label}{key === 'indexes' ? '' : ` (${counted(key)})`}</button>
									))}
								</div>
								{entityTab === 'information' && information(facts, (
									<>
										{/* what it extends: one, or several separated by commas (λORM ≥ 5), among the abstract ones and the entities */}
										{bases([...names.abstracts, ...names.entities].filter(n => n !== draft.name))}
										<div className="lw-form-inline">{selected.section === 'entities' && check('abstract')}{check('view')}</div>
									</>
								))}
								{entityTab === 'properties' && rows('properties', propertyColumns, propertyExpressions, false, redefinedNote('properties'))}
								{entityTab === 'properties' && inheritedRows('properties', propertyColumns, (row, set) => propertyExpressions(row, set, true))}
								{entityTab === 'relations' && rows('relations', relationColumns, undefined, false, redefinedNote('relations'))}
								{entityTab === 'relations' && inheritedRows('relations', relationColumns)}
								{entityTab === 'indexes' && (
									<>
										{text('primaryKey', { fields: true })}
										{text('uniqueKey', { fields: true })}
										{rows('indexes', [{ key: 'name' }, { key: 'fields', kind: 'fields' }, { key: 'type', kind: 'select', options: INDEX_TYPES }, { key: 'distance', kind: 'select', options: INDEX_DISTANCES }], undefined, false)}
									</>
								)}
								{entityTab === 'constraints' && rows('constraints', [{ key: 'message' }, { key: 'condition', kind: 'expressions', keys: ['condition'] }], constraintCondition, false)}
							</>
						)
					})()}
				</>
			)
		case 'roles': {
			// the entities the view lists (names and patterns), offered first
			const view = listAt(doc, ['infrastructure', 'views']).find((v: Json) => v?.name === selected.view)
			const viewEntities = (Array.isArray(view?.entities) ? view.entities : []).map((x: Json) => x?.name).filter((n: unknown): n is string => typeof n === 'string' && n !== '*')
			return (
				<>
					<RoleEditor role={draft} onChange={setDraft} editable={editable}
						information={information([['view', selected.view], [t.entities, namesFact(namesIn(draft.entities)) ?? 0]],
							select('extends', names.roles.filter(n => n !== draft.name && n !== selected.name)))}
						domainEntities={listAt(doc, ['domain', 'entities'])} viewEntities={viewEntities}
						api={api} admin={admin} schema={schema} m={m} theme={theme} locale={locale} onQueryText={onQueryText} />
				</>
			)
		}
		case 'views':
			// what the view includes of the domain (docs/VIEWS.md): its roles are in it, each one with its own form
			return (
				<>
					<ViewEditor kind="view" information={information([
						[t.entities, namesFact(namesIn(draft.entities)) ?? 0],
						[t.roles, namesFact(namesIn(draft.roles))]
					], (
						<>
							{select('pii', ['mask', 'hash', 'exclude'])}
							{/* where it is written: a file of its own (it moves there with its roles), or the lambdaORM.yaml */}
							{(editable || draft.file) && (
								<label className="lw-form-field" title={m.viewFileHint}>
									<span>{m.viewFile}</span>
									<input aria-label={m.viewFile} readOnly={!editable} value={draft.file ?? ''} placeholder={`views/${draft.name || 'name'}.yaml`}
										onChange={e => setDraft({ ...draft, file: e.target.value.trim() || undefined })} />
								</label>
							)}
						</>
					))}
						element={draft} onChange={setDraft} editable={editable} domainEntities={listAt(doc, ['domain', 'entities'])}
						api={api} admin={admin} schema={schema} m={m} theme={theme} locale={locale} onQueryText={onQueryText} />
				</>
			)
		case 'enums':
			return enumForm()
		case 'sources': {
			const connects = part !== 'information'
			const describes = part !== 'connection'
			return (
				<>
					{describes && (isNew ? text('name') : shownPart && field('name', <input aria-label="name" readOnly value={draft.name ?? ''} />))}
					{describes && select('dialect', DIALECT_NAMES)}
					{describes && select('mapping', names.mappings)}
					{describes && description}
					{/* the connection like DBeaver's: a form by dialect, a variable or its JSON, and Test (docs/SOURCE.md §10) */}
					{connects && (
						<ConnectionEditor framed={!part} admin={admin} schema={schema} source={draft.name ?? selected?.name} dialect={draft.dialect} value={draft.connection}
							onChange={connection => setDraft((d: Json) => ({ ...d, connection: connection === '' ? undefined : connection }))}
							editable={editable} canAdmin={canAdmin} locale={locale}
							saved={!isNew && !!read && read.dialect === draft.dialect && JSON.stringify(read.connection) === JSON.stringify(draft.connection)} />
					)}
				</>
			)
		}
		case 'mappings':
			// a mapping extends one mapping or several (λORM ≥ 5): the entities of each, in order
			// its tables, each with its columns in their order: a list, a diagram, the YAML
			return (
				<>
					<MappingEditor information={information([
						[t.entities, namesFact(namesIn(draft.entities)) ?? 0],
						['sources', namesFact(listAt(doc, ['infrastructure', 'sources']).filter((x: Json) => x?.mapping && x.mapping === draft.name).map((x: Json) => x.name))]
					], (editable || basesOf(draft.extends).length > 0) && bases(names.mappings.filter(n => n !== draft.name)))}
						element={draft} onChange={setDraft} editable={editable} mappings={listAt(doc, ['infrastructure', 'mappings'])}
						domainEntities={[...listAt(doc, ['domain', 'abstracts']).map((x: Json) => ({ ...x, abstract: true })), ...listAt(doc, ['domain', 'entities'])]}
						initialTab={(focus as { tab?: MappingTab } | undefined)?.tab} api={api} schema={schema} m={m} theme={theme} locale={locale}
						onOpenEntity={onOpenElement && (entity => onOpenElement({ section: 'entities', name: entity }))} />
				</>
			)
		case 'stages': {
			const list: Json[] = Array.isArray(draft.sources) ? draft.sources : []
			const setList = (next: Json[]) => setDraft({ ...draft, sources: next })
			const at = (i: number, patch: Json) => setList(list.map((x, j) => j === i ? { ...x, ...patch } : x))
			const move = (i: number, to: number) => { const next = [...list]; const [x] = next.splice(i, 1); next.splice(to, 0, x); setList(next) }
			const used = new Set(list.map(s => s?.name))
			const rules = (
				<fieldset className="lw-form-group"><legend>sources</legend>
					<ol className="lw-stage-sources">
						{list.map((item, i) => (
							<li key={i} className="lw-stage-source">
								{editable
									? (
										<select aria-label={`source ${i + 1}`} value={item?.name ?? ''} onChange={e => at(i, { name: e.target.value })}>
											<option value="" disabled>—</option>
											{[...new Set([...names.sources, ...(item?.name ? [item.name] : [])])].map(s => <option key={s} value={s} disabled={s !== item?.name && used.has(s)}>{s}</option>)}
										</select>
										)
									: <strong aria-label={`source ${i + 1}`}>{item?.name}</strong>}
								<span className="lw-stage-condition" aria-label={`${m.condition} ${i + 1}`}>
									<ExpressionView expression={typeof item?.condition === 'string' ? item.condition : ''} empty={m.theRest} />
								</span>
								<span className="lw-row-actions">
									{writable && (
										<button type="button" className="lw-icon-button" aria-label={format(m.editCondition, { name: item?.name ?? i + 1 })} title={format(m.editCondition, { name: item?.name ?? i + 1 })}
											onClick={() => { if (!editing) setEditing(true); setConditionOf(i) }}><Icons.edit /></button>
									)}
									{editable && (
										<>
											<button type="button" className="lw-icon-button" aria-label={`${m.moveUp} ${i + 1}`} title={m.moveUp} disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
											<button type="button" className="lw-icon-button" aria-label={`${m.moveDown} ${i + 1}`} title={m.moveDown} disabled={i === list.length - 1} onClick={() => move(i, i + 1)}>↓</button>
											<button type="button" className="lw-icon-button" aria-label={`${m.remove} ${i + 1}`} title={m.remove} onClick={() => setList(list.filter((_x, j) => j !== i))}><Icons.close /></button>
										</>
									)}
								</span>
							</li>
						))}
					</ol>
					{conditionOf !== undefined && list[conditionOf] && (
						<ExpressionDialog admin={admin} locale={locale} theme={theme} title={format(m.conditionOf, { name: list[conditionOf]?.name ?? '' })}
							value={typeof list[conditionOf]?.condition === 'string' ? list[conditionOf].condition : ''} entities={names.entities}
							onApply={value => at(conditionOf, { condition: value || undefined })} onClose={() => setConditionOf(undefined)} />
					)}
					{editable && (
						<button type="button" disabled={names.sources.every(s => used.has(s))}
							onClick={() => setList([...list, { name: names.sources.find(s => !used.has(s)) }])}>{m.addSource}</button>
					)}
				</fieldset>
			)
			return (
				<>
					{isNew && text('name')}
					{shownPart === 'information' && !isNew && field('name', (
						<input aria-label="name" readOnly={!editable} value={newName ?? draft.name ?? ''} onChange={x => setNewName(x.target.value)} />
					))}
					{(!shownPart || shownPart === 'information') && description}
					{shownPart === 'information' && <Facts facts={[['sources', namesFact(namesIn(list))]]} />}
					{(!shownPart || shownPart === 'rules') && rules}
					{shownPart === 'config' && yamlEditor({ ...draft, name: newName ?? draft.name })}
				</>
			)
		}
		}
	}

	const renamed = newName !== undefined && newName.trim() !== selected?.name
	const changed = draft !== undefined && JSON.stringify(clean(withPart(read, draft))) !== JSON.stringify(clean(read ?? {}))

	// its buttons: in the header of the view it is in, at the level of its tabs (edited, only Cancel and Save, so that
	// they fit); alone, in a bar of its own
	const bar = (title: string, buttons: React.ReactNode) => place
		? place.bar && createPortal(buttons, place.bar)
		: <div className="lw-toolbar"><strong>{title}</strong><span className="lw-spacer" />{buttons}</div>
	const cancelAbout = () => { setEditing(false); setAbout(aboutRead); setError(undefined) }
	const cancelApplication = () => { setEditing(false); setAppText(appRead == null ? '' : toYaml(appRead)) }
	const cancel = () => { setEditing(false); setNewName(undefined); setDraft(read ? JSON.parse(JSON.stringify(withPart(draft, read))) : undefined); setError(undefined); if (editRequest !== undefined && !part) onDone?.() }
	const savable = !(renamed && !newName?.trim()) && yamlError === undefined && (selected?.name !== undefined || !!draft?.name)
	const edit = () => {
		if (place?.edit) { place.edit(); return }
		place?.show()
		if (showApplication) showAppTab('config')
		setEditing(true)
	}

	// the bar over the tabs: what its own buttons do, when they would be shown (a view may have its own there now); its
	// changes, in all its tabs
	const free = !(place && (editing || editingParts.length > 0))
	const shownActions = (): TabActions => {
		if (place && !place.bar) return {}
		if (showAbout) {
			return {
				...(writable && !editing ? { edit: { run: edit } } : {}),
				...(writable && editing ? { save: { run: () => { saveAbout() }, disabled: busy }, cancel: { run: cancelAbout } } : {}),
				...(onRemoveSchema && !editing ? { remove: { run: onRemoveSchema } } : {})
			}
		}
		if (showApplication) {
			return {
				...(writable && !editing ? { edit: { run: edit } } : {}),
				...(writable && editing ? { save: { run: () => { saveApplication() }, disabled: busy }, cancel: { run: cancelApplication } } : {})
			}
		}
		if (!selected || !writable) return {}
		return {
			...(!editing ? { edit: { run: edit } } : { save: { run: () => { save() }, disabled: busy || (!changed && !renamed) || !savable } }),
			...(editing && focus && selected.name ? { cancel: { run: cancel } } : {}),
			...(selected.name && free ? { rename: { run: () => setRenaming(selected.name), disabled: busy || renaming !== undefined }, remove: { run: () => { place?.show(); askRemove() }, disabled: busy } } : {})
		}
	}
	const pending = !writable
		? undefined
		: showAbout
			? editing && about && ABOUT.some(k => about[k].trim() !== aboutRead[k]) ? saveAbout : undefined
			: showApplication
				? editing && appText !== undefined && appText !== (appRead == null ? '' : toYaml(appRead)) ? saveApplication : undefined
				: selected && (editingAll || editingParts.length > 0) && (renamed || yamlError !== undefined || (draft !== undefined && JSON.stringify(clean(draft)) !== JSON.stringify(clean(read ?? {}))))
					? async () => savable && !busy ? save(true) : false
					: undefined
	const barred = useTabActions({ ...shownActions(), ...(pending ? { pending } : {}) })
	// an element, whichever of its tabs is shown: its YAML, as it is now
	const definition = selected && !showAbout && !showApplication && !showVariables && draft ? clean(withPart(read, draft)) : undefined
	useBarExports(definition ? [{ of: 'definition', label: 'YAML', run: name => saveText(toYaml(definition), selected?.name ?? name ?? 'element', 'yaml') }] : [])

	return (
		<section className={focus ? 'lw-schema-forms lw-focused' : 'lw-schema-forms'} aria-label={`${m.forms} — ${schema || '/'}`}>
			{!focus && <nav className="lw-forms-tree" aria-label={m.forms}>
				{SECTIONS.map(s => (
					<div key={s.key}>
						<div className="lw-forms-section">
							<strong>{m[s.key]}</strong>
							{writable && <button type="button" aria-label={format(m.newNamed, { name: m[s.key] })} title={format(m.newNamed, { name: m[s.key] })}
								onClick={() => { setShowVariables(false); setSelected({ section: s.key }); setRead(undefined); setDraft({}); setEditing(true) }}>+</button>}
						</div>
						<ul>
							{names[s.key].map(name => (
								<li key={name}>
									<button type="button" className={selected?.section === s.key && selected.name === name ? 'lw-active' : undefined}
										onClick={() => { setShowVariables(false); setSelected({ section: s.key, name }); setDraft(undefined); setRenaming(undefined); setRemoving(undefined); setError(undefined) }}>{name}</button>
								</li>
							))}
						</ul>
					</div>
				))}
				<div className="lw-forms-section">
					<button type="button" className={showVariables ? 'lw-active' : undefined} onClick={() => { setShowVariables(true); setSelected(undefined) }}><strong>{m.variables}</strong></button>
				</div>
			</nav>}
			<div className="lw-forms-element">
				{showVariables && <Variables admin={admin} schema={schema} canAdmin={canAdmin} locale={locale} revision={revision} />}
				{showAbout && about && (
					<>
						{bar(m.about, (
							<>
							<Help section="about" locale={locale} label={m.help} />
							{!barred && onRemoveSchema && !editing && <button type="button" className="lw-danger" onClick={onRemoveSchema}>{m.remove}</button>}
							{!barred && writable && !editing && <button type="button" className="lw-primary" onClick={edit}>{m.edit}</button>}
							{!barred && writable && editing && (
								<>
									<button type="button" onClick={cancelAbout}>{m.cancel}</button>
									<button type="button" className="lw-primary" disabled={busy} onClick={saveAbout}>{m.save}</button>
								</>
							)}
							</>
						))}
						<div className="lw-information">
							<label className="lw-form-field"><span>{m.schemaName}</span><input aria-label={m.schemaName} value={about.name} readOnly={!editable} onChange={e => setAbout({ ...about, name: e.target.value })} /></label>
							<label className="lw-form-field lw-form-wide"><span>{m.schemaDescription}</span><textarea aria-label={m.schemaDescription} rows={4} value={about.description} readOnly={!editable} onChange={e => setAbout({ ...about, description: e.target.value })} /></label>
							<label className="lw-form-field"><span>{m.schemaVersion}</span><input aria-label={m.schemaVersion} value={about.version} readOnly={!editable} onChange={e => setAbout({ ...about, version: e.target.value })} /></label>
							{place?.works}
						</div>
						<Facts facts={[
							[t.entities, names.entities.length], [t.abstracts, names.abstracts.length], [t.enums, names.enums.length], ['mappings', namesFact(names.mappings)], ['sources', namesFact(names.sources)],
							['stages', namesFact(names.stages)], ['views', namesFact(names.views)], [t.projects, namesFact(namesIn(listAt(doc, ['application', 'projects'])))]
						]} />
					</>
				)}
				{showApplication && (
					<>
						<div className="lw-toolbar">
							<strong>{m.application}</strong>
							<span className="lw-spacer" />
							<Help section="application" locale={locale} label={m.help} />
							{!barred && writable && !editing && <button type="button" className="lw-primary" onClick={() => setEditing(true)}>{m.edit}</button>}
							{!barred && writable && editing && (
								<>
									<button type="button" onClick={cancelApplication}>{m.cancel}</button>
									<button type="button" className="lw-primary" disabled={busy} onClick={saveApplication}>{m.save}</button>
								</>
							)}
						</div>
						<div className="lw-toolbar" role="tablist" aria-label={`${m.application} — ${schema || '/'}`}>
							<InformationTab selected={appTab === 'information'} onSelect={() => setAppTab('information')} locale={locale} />
							<button type="button" role="tab" aria-selected={appTab === 'config'} className={appTab === 'config' ? 'lw-active' : ''} onClick={() => setAppTab('config')}><Icons.config size={14} />{m.viewConfig}</button>
						</div>
						{appTab === 'information' && <Information name="application" noDescription locale={locale} facts={[[t.schema, `/${schema}`], [t.projects, namesFact(namesIn(appRead?.projects)) ?? 0]]} />}
						{appTab === 'config' && appText !== undefined && (
							<CodeEditor searchable key={editing ? 'editing' : 'reading'} value={appText} onChange={setAppText} language="yaml" locale={locale} readOnly={!editable} height="fill" theme={theme} ariaLabel={m.application} />
						)}
						{appTab === 'config' && appText === '' && !editing && <p className="lw-type">{m.empty}</p>}
					</>
				)}
				{selected && bar(`${m[selected.section]}${selected.view ? ` / ${selected.view}` : ''}${selected.name ? ` / ${selected.name}` : ''}`, (
					<>
						<Help section={selected.section} locale={locale} label={m.help} />
						{!barred && writable && selected.name && renaming === undefined && !(place && (editing || editingParts.length > 0)) && <button type="button" disabled={busy} onClick={() => setRenaming(selected.name)}>{m.rename}</button>}
						{renaming !== undefined && (
							<>
								<input aria-label={m.rename} value={renaming} onChange={e => setRenaming(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(undefined) }} />
								<button type="button" disabled={busy || !renaming.trim() || renaming.trim() === selected.name} onClick={rename}>{m.rename}</button>
								<button type="button" onClick={() => setRenaming(undefined)}>{m.cancel}</button>
							</>
						)}
						{!barred && writable && selected.name && !(place && (editing || editingParts.length > 0)) && <button type="button" className="lw-danger" disabled={busy} onClick={() => { place?.show(); askRemove() }}>{m.remove}</button>}
						{!barred && writable && !editing && <button type="button" className="lw-primary" onClick={edit}>{m.edit}</button>}
						{!barred && writable && editing && focus && selected.name && (
							<button type="button" onClick={cancel}>{m.cancel}</button>
						)}
						{!barred && writable && editing && <button type="button" className="lw-primary" disabled={busy || (!changed && !renamed) || !savable} onClick={() => save()}>{m.save}</button>}
					</>
				))}
				{error && <div className="lw-notice" role="alert">{error}</div>}
				{notice && <div className="lw-notice lw-toast" role="status">{notice}</div>}
				{removingSource && (
					<RemoveSourceDialog related={removingSource} locale={locale} theme={theme} onRemove={removeSource} onClose={() => setRemovingSource(undefined)} />
				)}
				{removing && selected?.name && (
					<div className="lw-preview" role="alert">
						{removing.length > 0 && <><p>{format(m.usedBy, { name: selected.name })}</p><ul>{removing.map(r => <li key={r}><code>{r}</code></li>)}</ul></>}
						<div className="lw-actions">
							<button type="button" onClick={() => setRemoving(undefined)}>{m.cancel}</button>
							<button type="button" className="lw-danger" disabled={busy} onClick={remove}>{m.remove}</button>
						</div>
					</div>
				)}
				{!showAbout && !showApplication && !showVariables && <div className="lw-element-form">{form()}</div>}
			</div>
		</section>
	)
}
