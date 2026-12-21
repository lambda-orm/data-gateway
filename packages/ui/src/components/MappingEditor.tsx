import React, { useEffect, useMemo, useState } from 'react'
import { Icons } from './dialogs'
import { QueryApiPort } from '../application/ports'
import { AdminMessages, format } from '../domain/adminI18n'
import { DomainInfo } from '../domain/diagram'
import { Locale } from '../domain/i18n'
import { MappedEntity, mappedEntities, withProperty, withPropertyMoved, withTable, withoutPropertyMapping } from '../domain/mappingEditing'
import { fromYaml, toYaml } from '../domain/results'
import { CodeEditor } from './CodeEditor'
import { DomainDiagram } from './DomainDiagram'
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
}

type Selection = { entity: string, field?: string }

const NUMBERS = new Set(['length', 'precision', 'scale'])

/**
 * The tables of a mapping, three ways: Config, its YAML; List, a row by table; Diagram, the boxes of its tables with their
 * columns. A table chosen (its row, the header of its box) shows its mapping on the right: its table and its columns in
 * their order (↑ ↓ move one), and a column chosen, its mapping (column, dbType, length, precision, scale, readMappingExp).
 * A column mapped for the first time stays where it was. Read only until Edit.
 */
export const MappingEditor: React.FC<MappingEditorProps> = ({ element, onChange, editable, mappings, domainEntities, initialTab, api, schema, m, theme, locale, layout }) => {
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
	const [selection, setSelection] = useState<Selection>()
	// the mappings it extends as they are in the schema, this one as it is being edited
	const others = useMemo(() => mappings.filter(x => x?.name !== element?.name), [mappings, element?.name])
	const tables = useMemo(() => mappedEntities(element, [element, ...others], domainEntities), [element, others, domainEntities])
	const selected = selection ? tables.find(t => t.name === selection.entity) : undefined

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

	const row = (key: string, value: React.ReactNode) => <tr key={key}><th scope="row">{key}</th><td>{value}</td></tr>

	const tableGrid = (t: MappedEntity) => (
		<>
			<h4>{t.name}</h4>
			<table className="lw-property-grid" aria-label={`${t.name}: ${m.roleSelection}`}>
				<tbody>
					{row(m.mappingTable, <input aria-label={`${t.name} ${m.mappingTable}`} readOnly={!editable} placeholder={t.name} value={t.row?.mapping ?? ''}
						onChange={e => onChange(withTable(element, t.name, e.target.value))} />)}
				</tbody>
			</table>
			<fieldset className="lw-form-group"><legend>{m.mappingColumns} ({t.properties.length})</legend>
				<p className="lw-type">{m.mappingOrderHint}</p>
				<ol className="lw-role-fields lw-mapping-columns" aria-label={`${t.name}: ${m.mappingColumns}`}>
					{t.properties.map((p, i) => (
						<li key={p.name}>
							<button type="button" className="lw-link" onClick={() => setSelection({ entity: t.name, field: p.name })}>{p.name}</button>
							<span className="lw-type" title={p.row ? m.mappingOwn : undefined}>{p.column}{p.row?.dbType ? ` ${p.row.dbType}` : ''}{p.row && Object.keys(p.row).length > 1 ? ' ✎' : ''}</span>
							{editable && (
								<span className="lw-row-actions">
									<button type="button" className="lw-icon-button" aria-label={`${m.moveUp} ${p.name}`} title={m.moveUp} disabled={i === 0}
										onClick={() => onChange(withPropertyMoved(element, t, p.name, -1))}>↑</button>
									<button type="button" className="lw-icon-button" aria-label={`${m.moveDown} ${p.name}`} title={m.moveDown} disabled={i === t.properties.length - 1}
										onClick={() => onChange(withPropertyMoved(element, t, p.name, 1))}>↓</button>
								</span>
							)}
						</li>
					))}
				</ol>
			</fieldset>
		</>
	)

	const fieldGrid = (t: MappedEntity, field: string) => {
		const p = t.properties.find(x => x.name === field)
		if (!p) return tableGrid(t)
		const set = (key: string, value: string) => onChange(withProperty(element, t, field, r => ({ ...r, [key]: value === '' ? undefined : NUMBERS.has(key) ? Number(value) : value })))
		const input = (key: string, placeholder = '') => row(key, (
			<input aria-label={`${t.name}.${field} ${key}`} readOnly={!editable} type={NUMBERS.has(key) ? 'number' : undefined} placeholder={placeholder}
				value={p.row?.[key] ?? ''} onChange={e => set(key, e.target.value)} />
		))
		return (
			<>
				<button type="button" className="lw-link" onClick={() => setSelection({ entity: t.name })}>← {t.name}</button>
				<h4>{t.name}.{field}</h4>
				<table className="lw-property-grid" aria-label={`${t.name}.${field}: ${m.roleSelection}`}>
					<tbody>
						{input('mapping', field)}
						{input('dbType')}
						{input('length')}
						{input('precision')}
						{input('scale')}
						{input('readMappingExp')}
					</tbody>
				</table>
				{editable && p.row && Object.keys(p.row).length > 1 && (
					<button type="button" className="lw-danger" onClick={() => onChange(withoutPropertyMapping(element, t, field))}>{m.mappingClear}</button>
				)}
			</>
		)
	}

	const side = (
		<aside className="lw-role-side" aria-label={m.roleSelection}>
			<div className="lw-grid-head"><strong>{m.roleSelection}</strong></div>
			{!selected && <p className="lw-type">{m.mappingChooseHint}</p>}
			{selected && !selection?.field && tableGrid(selected)}
			{selected && selection?.field && fieldGrid(selected, selection.field)}
		</aside>
	)

	return (
		<div className="lw-role-editor lw-mapping-editor">
			<div className="lw-toolbar lw-entity-tabs" role="tablist" aria-label={element?.name ?? ''}>
				<button type="button" role="tab" aria-selected={tab === 'config'} className={tab === 'config' ? 'lw-active' : ''} onClick={openConfig}><Icons.config size={14} />{m.viewConfig}</button>
				<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => setTab('entities')}><Icons.list size={14} />{m.viewList} ({tables.length})</button>
				<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => setTab('diagram')}><Icons.diagram size={14} />{m.roleDiagram}</button>
			</div>
			{tab === 'config' && (
				<div className="lw-view-config">
					{configError && <div className="lw-notice" role="alert">{configError}</div>}
					<CodeEditor key={editable ? 'editing' : 'reading'} value={configText} onChange={changeConfig} language="yaml" locale={locale} readOnly={!editable}
						height="fill" theme={theme} ariaLabel={`${m.viewConfig} ${element?.name ?? ''}`} />
				</div>
			)}
			{tab !== 'config' && (
				<div className="lw-role-body">
					<div className="lw-role-main">
						{tab === 'entities' && (
							<table className="lw-table" aria-label="tables">
								<thead><tr><th>entity</th><th>{m.mappingTable}</th><th>{m.mappingColumns}</th></tr></thead>
								<tbody>
									{tables.map(t => (
										<tr key={t.name} className={selection?.entity === t.name ? 'lw-active' : undefined} onClick={() => setSelection({ entity: t.name })}>
											<td><button type="button" className="lw-link">{t.name}</button></td>
											<td><code>{t.table}</code></td>
											<td className="lw-type">{t.properties.length}</td>
										</tr>
									))}
								</tbody>
							</table>
						)}
						{tab === 'diagram' && api && (
							<DomainDiagram key="mapping" api={api} schema={schema} domain={drawn} theme={theme} locale={locale as Locale | undefined} entities={names} detail="all" height="fill" layout={layout}
								labels={labels} fieldNotes={notes} onSelectEntity={entity => setSelection({ entity })} selection={selection} />
						)}
					</div>
					{side}
				</div>
			)}
		</div>
	)
}
