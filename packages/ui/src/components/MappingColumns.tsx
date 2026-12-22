import React, { useState } from 'react'
import { format } from '../domain/i18n'
import { columnsUsedTwice, isMapped, MappedEntity, MappedProperty, withoutPropertyMapping, withProperty, withPropertyAt } from '../domain/mappingEditing'
import { MappingMessages } from '../domain/mappingI18n'
import { Icons } from './dialogs'

type Json = any

/** what the mapping can say of a column, besides its name: the wide grid has them as columns, the narrow one unfolds them */
const DETAILS = ['dbType', 'length', 'precision', 'scale', 'readMappingExp'] as const
type Detail = typeof DETAILS[number]
const NUMBERS = new Set<string>(['length', 'precision', 'scale'])

export interface MappingColumnsProps {
	m: MappingMessages
	element: Json
	onChange: (element: Json) => void
	table: MappedEntity
	editable: boolean
	moveUp: string
	moveDown: string
	/** a source, edited: the property is taken out of its entity */
	onRemoveProperty?: (property: string) => void
	removePropertyLabel?: (property: string) => string
	/** in the panel of the diagram: the property and its column; the rest, unfolded */
	narrow?: boolean
	/** only the properties it keeps (a search) */
	keep?: (property: MappedProperty) => boolean
	/** the id of the datalist with the types already used in the mapping */
	typesList?: string
}

/**
 * The columns of a table of a mapping, in a grid that is edited in its cells: the column of each property, its type in
 * the database, its sizes and its read expression. An empty cell is what it is by default (in grey). ↑ ↓ move a
 * row, and in the wide grid its handle drags it to its place; ↺ takes what the mapping says of it out.
 */
export const MappingColumns: React.FC<MappingColumnsProps> = ({ m, element, onChange, table, editable, moveUp, moveDown, narrow = false, keep, typesList, onRemoveProperty, removePropertyLabel }) => {
	const [open, setOpen] = useState<string>()
	const [dragged, setDragged] = useState<string>()
	const [over, setOver] = useState<string>()
	const twice = columnsUsedTwice(table)
	const labels: Record<Detail, string> = { dbType: m.dbType, length: m.length, precision: m.precision, scale: m.scale, readMappingExp: m.readExp }
	const set = (property: string, key: string, value: string) =>
		onChange(withProperty(element, table, property, row => ({ ...row, [key]: value === '' ? undefined : NUMBERS.has(key) ? Number(value) : value })))
	const place = (property: string, index: number) => onChange(withPropertyAt(element, table, property, index))
	const cell = (p: MappedProperty, key: 'mapping' | Detail) => {
		const value = p.row?.[key]
		const label = `${table.name}.${p.name} ${key}`
		if (!editable) {
			if (key === 'mapping') return <code>{p.column}</code>
			return value === undefined ? <span className="lw-muted">—</span> : key === 'readMappingExp' || key === 'dbType' ? <code>{value}</code> : String(value)
		}
		const bad = key === 'mapping' && twice.has(p.column)
		return (
			<input className="lw-cell" aria-label={label} aria-invalid={bad || undefined} title={bad ? format(m.usedTwice, { name: p.column }) : undefined} spellCheck={false}
				type={NUMBERS.has(key) ? 'number' : undefined} min={NUMBERS.has(key) ? 0 : undefined} list={key === 'dbType' ? typesList : undefined}
				placeholder={key === 'mapping' ? p.name : ''} value={value ?? ''} onChange={e => set(p.name, key, e.target.value)} />
		)
	}
	const reset = (p: MappedProperty, named = false) => editable && isMapped(element, table.name, p.name) && (
		<button type="button" className={named ? 'lw-mapping-reset' : 'lw-icon-button'} aria-label={format(m.reset, { name: p.name })} title={format(m.reset, { name: p.name })}
			onClick={() => onChange(withoutPropertyMapping(element, table, p.name))}><Icons.undo size={14} />{named && ` ${format(m.reset, { name: p.name })}`}</button>
	)
	const shown = table.properties.filter(p => !keep || keep(p))
	
	return (
		<table className={`lw-table lw-mapping-columns-grid${narrow ? ' lw-narrow' : ''}${editable ? ' lw-editing' : ''}`} aria-label={`${table.name}: ${m.columns}`}>
			<thead>
				<tr>
					{editable && !narrow && <th className="lw-cell-handle" />}
					<th>{m.property}</th>
					{!narrow && <th>{m.type}</th>}
					<th>{m.column}</th>
					{!narrow && DETAILS.map(key => <th key={key} className={NUMBERS.has(key) ? 'lw-cell-number' : undefined}>{labels[key]}</th>)}
					{(editable || narrow) && <th className="lw-cell-actions" />}
				</tr>
			</thead>
			<tbody>
				{shown.map(p => {
					const index = table.properties.indexOf(p)
					const unfolded = narrow && open === p.name
					const says = DETAILS.some(key => p.row?.[key] !== undefined)
					return (
						<React.Fragment key={p.name}>
							<tr aria-label={`${table.name}.${p.name}`} className={over === p.name && dragged !== p.name ? 'lw-drop-here' : undefined}
								onDragOver={dragged ? e => { e.preventDefault(); setOver(p.name) } : undefined}
								onDrop={dragged ? e => { e.preventDefault(); place(dragged, index); setDragged(undefined); setOver(undefined) } : undefined}>
								{editable && !narrow && (
									<td className="lw-cell-handle">
										<button type="button" className="lw-icon-button lw-handle" draggable aria-label={format(m.move, { name: p.name })} title={m.moveHint}
											onDragStart={e => { e.dataTransfer?.setData('text/plain', p.name); setDragged(p.name) }} onDragEnd={() => { setDragged(undefined); setOver(undefined) }}
											onKeyDown={e => {
												if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
												e.preventDefault()
												place(p.name, index + (e.key === 'ArrowUp' ? -1 : 1))
											}}><Icons.grip size={14} /></button>
									</td>
								)}
								<td className={table.primaryKey.includes(p.name) ? 'lw-pk' : undefined}>{p.name}</td>
								{!narrow && <td className="lw-muted">{p.type ?? 'string'}</td>}
								<td>{cell(p, 'mapping')}</td>
								{!narrow && DETAILS.map(key => <td key={key} className={NUMBERS.has(key) ? 'lw-cell-number' : undefined}>{cell(p, key)}</td>)}
								{(editable || narrow) && (
									<td className="lw-cell-actions">
										<span className="lw-cell-buttons">
											{!narrow && reset(p)}
											{narrow && (
												<button type="button" className={`lw-icon-button${says ? ' lw-says' : ''}`} aria-expanded={unfolded} aria-label={format(m.details, { name: p.name })} title={format(m.details, { name: p.name })}
													onClick={() => setOpen(unfolded ? undefined : p.name)}>{editable ? <Icons.edit size={14} /> : <Icons.info size={14} />}</button>
											)}
											{editable && (
												<>
													<button type="button" className="lw-icon-button" aria-label={`${moveUp} ${p.name}`} title={moveUp} disabled={index === 0} onClick={() => place(p.name, index - 1)}>↑</button>
													<button type="button" className="lw-icon-button" aria-label={`${moveDown} ${p.name}`} title={moveDown} disabled={index === table.properties.length - 1} onClick={() => place(p.name, index + 1)}>↓</button>
													{onRemoveProperty && (
														<button type="button" className="lw-icon-button" aria-label={removePropertyLabel?.(p.name)} title={removePropertyLabel?.(p.name)} disabled={table.primaryKey.includes(p.name)}
															onClick={() => onRemoveProperty(p.name)}><Icons.trash size={14} /></button>
													)}
												</>
											)}
										</span>
									</td>
								)}
							</tr>
							{unfolded && (
								<tr className="lw-mapping-details">
									<td colSpan={3}>
										<dl>
											<dt>{m.type}</dt><dd>{p.type ?? 'string'}</dd>
											{DETAILS.map(key => <React.Fragment key={key}><dt>{labels[key]}</dt><dd>{cell(p, key)}</dd></React.Fragment>)}
										</dl>
										{reset(p, true)}
									</td>
								</tr>
							)}
						</React.Fragment>
					)
				})}
			</tbody>
		</table>
	)
}
