import React, { useContext, useEffect, useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icons } from './dialogs'
import { QueryApiPort } from '../application/ports'
import { AdminMessages, format } from '../domain/adminI18n'
import { DomainInfo } from '../domain/diagram'
import { Locale } from '../domain/i18n'
import { MappedEntity, MappedProperty, mappedEntities, withTable } from '../domain/mappingEditing'
import { mappingMessagesOf } from '../domain/mappingI18n'
import { modelEditMessagesOf } from '../domain/modelEditI18n'
import { fromYaml, toYaml } from '../domain/results'
import { CodeEditor } from './CodeEditor'
import { DomainDiagram } from './DomainDiagram'
import { FormPlaceContext } from './FormPlace'
import { MappingColumns } from './MappingColumns'
import type { LayoutPort } from '../infrastructure/elkLayout'

type Json = any

export type MappingTab = 'config' | 'entities' | 'diagram'

export interface MappingEditorProps {
	/** the mapping (infrastructure.mappings[]) as it is being edited */
	element: Json
	onChange: (element: Json) => void
	/** Edit: its tables, their columns and their order can be changed */
	editable: boolean
	/** the mappings of the schema (the ones it extends give it their entities) */
	mappings: Json[]
	/** the entities of the domain as the lambdaORM.yaml says them, the abstract ones with abstract: true */
	domainEntities: Json[]
	/** the tab it opens in (Edit on the diagram of a mapping: its diagram) */
	initialTab?: MappingTab
	api?: QueryApiPort
	schema: string
	m: AdminMessages
	theme?: 'light' | 'dark'
	locale?: string
	layout?: LayoutPort
	/** a double click on an entity (its row or its box) */
	onOpenEntity?: (entity: string) => void
}

/**
 * The tables of a mapping, three ways: Config, its YAML; List, a row by table that unfolds its columns, both edited in
 * their cells (MappingColumns); Diagram, the boxes of its tables over the whole view, the chosen one on its right with
 * the same grid. A column mapped for the first time stays where it was. Read only until Edit. In the view of a mapping,
 * its tabs go in the header (FormPlace).
 */
export const MappingEditor: React.FC<MappingEditorProps> = ({ element, onChange, editable, mappings, domainEntities, initialTab, api, schema, m, theme, locale, layout, onOpenEntity }) => {
	const place = useContext(FormPlaceContext)
	const t = mappingMessagesOf(locale)
	const [tab, setTab] = useState<MappingTab>(initialTab ?? 'config')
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
	const [chosen, setChosen] = useState<string>()
	const [open, setOpen] = useState<Set<string>>(() => new Set())
	const [filter, setFilter] = useState('')
	// the mappings it extends as they are in the schema, this one as it is being edited
	const others = useMemo(() => mappings.filter(x => x?.name !== element?.name), [mappings, element?.name])
	const tables = useMemo(() => mappedEntities(element, [element, ...others], domainEntities), [element, others, domainEntities])
	const selected = chosen ? tables.find(x => x.name === chosen) : undefined

	// the diagram: a box by table (entity : table), a row by column (property, its column and its dbType instead of its type)
	const names = useMemo(() => tables.map(t => t.name), [tables])
	const drawn = useMemo<DomainInfo>(() => {
		const known = new Set(names)
		return {
			entities: tables.map(t => ({
				name: t.name,
				primaryKey: t.primaryKey,
				properties: t.properties.map(p => ({ name: p.name, type: p.type ?? 'string' })),
				relations: t.relations.filter((r: Json) => known.has(r?.entity)).map((r: Json) => ({ name: r.name, type: r.type ?? 'oneToMany', from: r.from, entity: r.entity, to: r.to }))
			})),
			enums: []
		}
	}, [tables, names])
	const labels = useMemo(() => ({ entities: Object.fromEntries(tables.map(t => [t.name, `${t.name} : ${t.table}`])) }), [tables])
	const notes = useMemo(() => Object.fromEntries(tables.map(t => [t.name, Object.fromEntries(t.properties.map(p => [p.name, [p.column, p.row?.dbType].filter(Boolean).join(' ')]))])), [tables])

	// the types of the database already written, offered in the others
	const typesList = useId()
	const dbTypes = useMemo(() => [...new Set(tables.flatMap(x => x.properties.map(p => p.row?.dbType)).filter((x): x is string => typeof x === 'string'))].sort(), [tables])
	const text = filter.trim().toLowerCase()
	const has = (value: string) => value.toLowerCase().includes(text)
	const ofTable = (x: MappedEntity) => has(x.name) || has(x.table)
	const ofColumn = (p: MappedProperty) => has(p.name) || has(p.column)
	const shown = text ? tables.filter(x => ofTable(x) || x.properties.some(ofColumn)) : tables
	const toggle = (name: string) => setOpen(now => { const next = new Set(now); if (next.has(name)) next.delete(name); else next.add(name); return next })
	const tableCell = (x: MappedEntity) => editable
		? (
			<input className="lw-cell" aria-label={`${x.name} ${m.mappingTable}`} placeholder={x.table} value={x.row?.mapping ?? ''} spellCheck={false}
				onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onChange={e => onChange(withTable(element, x.name, e.target.value))} />
			)
		: <code>{x.table}</code>
	const panel = selected && (
		<aside className="lw-model-panel lw-mapping-panel" aria-label={m.roleSelection}>
			<header>
				<strong>{selected.name}</strong>
				<button type="button" className="lw-icon-button" aria-label={modelEditMessagesOf(locale).close} title={modelEditMessagesOf(locale).close} onClick={() => setChosen(undefined)}><Icons.close size={16} /></button>
			</header>
			<label className="lw-mapping-table-field"><span>{t.table}</span>{tableCell(selected)}</label>
			<MappingColumns key={selected.name} m={t} element={element} onChange={onChange} table={selected} moveUp={m.moveUp} moveDown={m.moveDown} editable={editable} narrow typesList={typesList} />
		</aside>
	)
	const tabs = (
		<>
			<button type="button" role="tab" aria-selected={tab === 'config'} className={tab === 'config' ? 'lw-active' : ''} onClick={openConfig}><Icons.config size={14} />{m.viewConfig}</button>
			<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => setTab('entities')}><Icons.list size={14} />{m.viewList} ({tables.length})</button>
			<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => setTab('diagram')}><Icons.diagram size={14} />{m.roleDiagram}</button>
		</>
	)

	return (
		<div className="lw-role-editor lw-mapping-editor">
			{place ? place.tabs && createPortal(tabs, place.tabs) : <div className="lw-toolbar lw-entity-tabs" role="tablist" aria-label={element?.name ?? ''}>{tabs}</div>}
			<datalist id={typesList}>{dbTypes.map(x => <option key={x} value={x} />)}</datalist>
			{tab === 'config' && (
				<div className="lw-view-config">
					{configError && <div className="lw-notice" role="alert">{configError}</div>}
					<CodeEditor key={editable ? 'editing' : 'reading'} value={configText} onChange={changeConfig} language="yaml" locale={locale} readOnly={!editable}
						height="fill" theme={theme} ariaLabel={`${m.viewConfig} ${element?.name ?? ''}`} />
				</div>
			)}
			{tab === 'entities' && (
				<>
					<div className="lw-mapping-bar">
						<input type="search" className="lw-mapping-filter" value={filter} placeholder={t.filter} aria-label={t.filter} spellCheck={false}
							onChange={e => setFilter(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setFilter('') }} />
						<span className="lw-muted">{format(t.summary, { tables: shown.length, columns: shown.reduce((n, x) => n + x.properties.length, 0) })}</span>
					</div>
					{shown.length === 0 && <p className="lw-muted">{t.none}</p>}
					{shown.length > 0 && (
						<table className="lw-table lw-mapping-table" aria-label="tables">
							<thead><tr><th>{t.entity}</th><th>{t.table}</th><th className="lw-cell-number">{t.columns}</th></tr></thead>
							<tbody>
								{shown.map(x => {
									// a search that finds a column unfolds its table, with the columns it finds
									const found = !!text && !ofTable(x)
									const unfolded = open.has(x.name) || found
									return (
										<React.Fragment key={x.name}>
											<tr className="lw-mapping-entity" onClick={() => toggle(x.name)} onDoubleClick={() => onOpenEntity?.(x.name)}>
												<td>
													<button type="button" className="lw-mapping-unfold" aria-expanded={unfolded} onClick={e => { e.stopPropagation(); toggle(x.name) }}>
														<span className={`lw-chevron ${unfolded ? 'lw-open' : ''}`}><Icons.chevron /></span> <strong>{x.name}</strong>
													</button>
												</td>
												<td>{tableCell(x)}</td>
												<td className="lw-cell-number lw-muted">{x.properties.length}</td>
											</tr>
											{unfolded && (
												<tr className="lw-mapping-properties">
													<td colSpan={3}>
														<MappingColumns m={t} element={element} onChange={onChange} table={x} moveUp={m.moveUp} moveDown={m.moveDown} editable={editable} keep={found ? ofColumn : undefined} typesList={typesList} />
													</td>
												</tr>
											)}
										</React.Fragment>
									)
								})}
							</tbody>
						</table>
					)}
				</>
			)}
			{tab === 'diagram' && api && (
				<DomainDiagram key="mapping" api={api} schema={schema} domain={drawn} theme={theme} locale={locale as Locale | undefined} entities={names} detail="all" height="fill" layout={layout} steady={editable}
					labels={labels} fieldNotes={notes} onSelectEntity={setChosen} selection={selected && { entity: selected.name }} hint={t.diagramHint} panelName="mapping" panel={panel}
					onOpenEntity={onOpenEntity ? (_schema, entity) => onOpenEntity(entity) : undefined} />
			)}
		</div>
	)
}
