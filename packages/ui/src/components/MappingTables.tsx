import React, { useId, useMemo, useState } from 'react'
import { AdminMessages } from '../domain/adminI18n'
import { format } from '../domain/i18n'
import { MappedEntity, MappedProperty, withTable } from '../domain/mappingEditing'
import { MappingMessages } from '../domain/mappingI18n'
import { MappingColumns } from './MappingColumns'
import { Icons } from './dialogs'

type Json = any

/** The types of the database already written in a mapping, offered in the others */
export const TypesList: React.FC<{ id: string, tables: MappedEntity[] }> = ({ id, tables }) => {
	const types = useMemo(() => [...new Set(tables.flatMap(x => x.properties.map(p => p.row?.dbType)).filter((x): x is string => typeof x === 'string'))].sort(), [tables])
	return <datalist id={id}>{types.map(x => <option key={x} value={x} />)}</datalist>
}

/** The table of an entity: written in its cell, or (empty) its name by default */
export const TableName: React.FC<{ m: AdminMessages, element: Json, onChange: (element: Json) => void, table: MappedEntity, editable: boolean }> = ({ m, element, onChange, table, editable }) => editable
	? (
		<input className="lw-cell" aria-label={`${table.name} ${m.mappingTable}`} placeholder={table.table} value={table.row?.mapping ?? ''} spellCheck={false}
			onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onChange={e => onChange(withTable(element, table.name, e.target.value))} />
		)
	: <code>{table.table}</code>

export interface MappingTablesProps {
	m: AdminMessages
	t: MappingMessages
	/** the mapping as it is being edited */
	element: Json
	onChange: (element: Json) => void
	tables: MappedEntity[]
	editable: boolean
	onOpenEntity?: (entity: string) => void
	/** the list of a source, edited: entities and properties are taken out of the schema too */
	onRemoveEntity?: (entity: string) => void
	removeLabel?: string
	onRemoveProperty?: (entity: string, property: string) => void
	removePropertyLabel?: (property: string) => string
	/** under the columns of a table (a source: to add a property) */
	footer?: (table: MappedEntity) => React.ReactNode
}

/**
 * The tables of a mapping, a row each, that unfolds its columns; both edited in their cells. A search finds an entity,
 * its table, a property or its column.
 */
export const MappingTables: React.FC<MappingTablesProps> = ({ m, t, element, onChange, tables, editable, onOpenEntity, onRemoveEntity, removeLabel, onRemoveProperty, removePropertyLabel, footer }) => {
	const [open, setOpen] = useState<Set<string>>(() => new Set())
	const [filter, setFilter] = useState('')
	const typesList = useId()
	const removes = editable && !!onRemoveEntity
	const text = filter.trim().toLowerCase()
	const has = (value: string) => value.toLowerCase().includes(text)
	const ofTable = (x: MappedEntity) => has(x.name) || has(x.table)
	const ofColumn = (p: MappedProperty) => has(p.name) || has(p.column)
	const shown = text ? tables.filter(x => ofTable(x) || x.properties.some(ofColumn)) : tables
	const toggle = (name: string) => setOpen(now => { const next = new Set(now); if (next.has(name)) next.delete(name); else next.add(name); return next })
	return (
		<>
			<TypesList id={typesList} tables={tables} />
			<div className="lw-mapping-bar">
				<input type="search" className="lw-mapping-filter" value={filter} placeholder={t.filter} aria-label={t.filter} spellCheck={false}
					onChange={e => setFilter(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setFilter('') }} />
				<span className="lw-muted">{format(t.summary, { tables: shown.length, columns: shown.reduce((n, x) => n + x.properties.length, 0) })}</span>
			</div>
			{shown.length === 0 && <p className="lw-muted">{t.none}</p>}
			{shown.length > 0 && (
				<table className="lw-table lw-mapping-table" aria-label="tables">
					<thead><tr><th>{t.entity}</th><th>{t.table}</th><th className="lw-cell-number">{t.columns}</th>{removes && <th className="lw-cell-actions" />}</tr></thead>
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
										<td><TableName m={m} element={element} onChange={onChange} table={x} editable={editable} /></td>
										<td className="lw-cell-number lw-muted">{x.properties.length}</td>
										{removes && (
											<td className="lw-cell-actions">
												<button type="button" className="lw-icon-button" aria-label={`${removeLabel} ${x.name}`} title={removeLabel} disabled={tables.length < 2} onClick={e => { e.stopPropagation(); onRemoveEntity!(x.name) }}><Icons.trash size={14} /></button>
											</td>
										)}
									</tr>
									{unfolded && (
										<tr className="lw-mapping-properties">
											<td colSpan={removes ? 4 : 3}>
												<MappingColumns m={t} element={element} onChange={onChange} table={x} moveUp={m.moveUp} moveDown={m.moveDown} editable={editable} keep={found ? ofColumn : undefined} typesList={typesList}
													onRemoveProperty={onRemoveProperty && (property => onRemoveProperty(x.name, property))} removePropertyLabel={removePropertyLabel} />
												{footer?.(x)}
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
	)
}
