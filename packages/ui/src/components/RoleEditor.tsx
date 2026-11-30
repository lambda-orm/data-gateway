import React, { useMemo, useState } from 'react'
import { AdminApiPort, QueryApiPort } from '../application/ports'
import { AdminMessages, format } from '../domain/adminI18n'
import { inheritanceOf } from '../domain/inheritance'
import { Locale } from '../domain/i18n'
import { DomainDiagram } from './DomainDiagram'
import type { LayoutPort } from '../infrastructure/elkLayout'
import { ExpressionInput } from './ExpressionInput'
import { ExpressionView } from './ExpressionView'

type Json = any

/** An entity of a role of a view (docs/VIEWS_AUTHORIZATION.md §4, §6): what it reads and writes, of which rows and fields */
export interface RoleEntity {
	name: string
	read?: boolean
	write?: boolean
	readExp?: string
	writeExp?: string
	/** none: every field of the entity, with the read and write of the entity; else only these */
	properties?: { name: string, read?: boolean, write?: boolean }[]
}

export interface RoleEditorProps {
	/** the role as it is being edited: its entities change it */
	role: Json
	onChange: (role: Json) => void
	/** Edit: its entities, their fields and their expressions can be changed */
	editable: boolean
	/** the entities of the domain as the lambdaORM.yaml says them (their fields, inherited ones too) */
	domainEntities: Json[]
	/** the entities the view lists (names and patterns): what is offered to add first */
	viewEntities: string[]
	/** the domain as the gateway gives it: the diagram reads it */
	api?: QueryApiPort
	admin: AdminApiPort
	schema: string
	m: AdminMessages
	theme?: 'light' | 'dark'
	locale?: string
	/** where the boxes of the diagram go (ELK by default) */
	layout?: LayoutPort
}

type Selection = { entity: string, field?: string }

const isPattern = (name: string) => name.includes('*')

/**
 * The entities of a role of a view, two ways (the form of a role): Entities, a list; Diagram, the boxes of the entities
 * with a check on each field (the ones it sees), a + that adds the related ones and an × that takes one out. A click on
 * an entity (its header, its row) or on a field shows it on the right: read, write, readExp and writeExp of the entity;
 * read and write of the field. Read only until Edit.
 */
export const RoleEditor: React.FC<RoleEditorProps> = ({ role, onChange, editable, domainEntities, viewEntities, api, admin, schema, m, theme, locale, layout }) => {
	const [tab, setTab] = useState<'entities' | 'diagram'>('entities')
	const [selection, setSelection] = useState<Selection>()
	const [adding, setAdding] = useState('')
	const entities: RoleEntity[] = Array.isArray(role?.entities) ? role.entities : []
	const known = useMemo(() => new Set(domainEntities.map((e: Json) => e?.name).filter(Boolean)), [domainEntities])
	const fieldsOf = (entity: string): string[] => inheritanceOf(domainEntities, entity).properties.map(i => i.row?.name).filter(Boolean)
	const setEntities = (next: RoleEntity[]) => onChange({ ...role, entities: next })
	const setEntity = (name: string, change: (e: RoleEntity) => RoleEntity | undefined) => {
		const next = entities.map(e => e.name === name ? change(e) : e).filter((e): e is RoleEntity => e !== undefined)
		setEntities(next)
	}
	const add = (names: string[]) => {
		const missing = names.filter(n => n && !entities.some(e => e.name === n))
		if (missing.length) setEntities([...entities, ...missing.map(name => ({ name, read: true }))])
	}
	const remove = (name: string) => {
		setEntities(entities.filter(e => e.name !== name))
		if (selection?.entity === name) setSelection(undefined)
	}
	// the fields it sees: none listed, every one
	const chosenOf = (e: RoleEntity): string[] => Array.isArray(e.properties) && e.properties.length ? e.properties.map(p => p.name) : []
	const toggleField = (entity: string, field: string) => {
		if (!editable) return
		setEntity(entity, e => {
			const all = fieldsOf(entity)
			const current = chosenOf(e).length ? chosenOf(e) : all
			const on = current.includes(field)
			const names = on ? current.filter(f => f !== field) : [...current, field]
			const kept = (e.properties ?? []).filter(p => names.includes(p.name))
			const properties = names.map(n => kept.find(p => p.name === n) ?? { name: n })
			// every field, as none listed (unless one says its own read / write)
			const every = all.every(f => names.includes(f)) && properties.every(p => p.read === undefined && p.write === undefined)
			return { ...e, properties: every ? undefined : properties }
		})
	}
	const toggleAll = (entity: string) => {
		if (!editable) return
		setEntity(entity, e => ({ ...e, properties: chosenOf(e).length ? undefined : fieldsOf(entity).slice(0, 1).map(name => ({ name })) }))
	}

	const candidates = [...new Set([...viewEntities, ...known])].filter(n => !entities.some(e => e.name === n)).sort()
	const drawn = entities.map(e => e.name).filter(n => known.has(n))
	const patterns = entities.map(e => e.name).filter(isPattern)
	const selected = selection ? entities.find(e => e.name === selection.entity) : undefined

	const side = (
		<aside className="lw-role-side" aria-label={m.roleSelection}>
			{!selected && <p className="lw-type">{m.roleChooseHint}</p>}
			{selected && !selection?.field && (
				<>
					<h4>{selected.name}</h4>
					<div className="lw-form-inline">
						<label className="lw-check"><input type="checkbox" aria-label={`${selected.name} read`} disabled={!editable} checked={selected.read === true}
							onChange={e => setEntity(selected.name, x => ({ ...x, read: e.target.checked || undefined }))} /> read</label>
						<label className="lw-check"><input type="checkbox" aria-label={`${selected.name} write`} disabled={!editable} checked={selected.write === true}
							onChange={e => setEntity(selected.name, x => ({ ...x, write: e.target.checked || undefined }))} /> write</label>
					</div>
					{(['readExp', 'writeExp'] as const).map(k => (
						<div key={k} className="lw-expression-item">
							<p className="lw-expression-label"><code>{k}</code></p>
							{editable
								? <ExpressionInput admin={admin} value={selected[k] ?? ''} onChange={value => setEntity(selected.name, x => ({ ...x, [k]: value.trim() ? value : undefined }))}
									variables={[...fieldsOf(selected.name), 'context']} height={52} ariaLabel={`${selected.name} ${k}`} theme={theme} locale={locale} />
								: selected[k] ? <ExpressionView expression={selected[k]!} variables={[...fieldsOf(selected.name), 'context']} /> : <span className="lw-type">—</span>}
						</div>
					))}
					{!isPattern(selected.name) && (
						<fieldset className="lw-form-group"><legend>{m.roleFields}</legend>
							<label className="lw-check"><input type="checkbox" aria-label={`${selected.name}: ${m.roleAllFields}`} disabled={!editable} checked={!chosenOf(selected).length}
								onChange={() => toggleAll(selected.name)} /> {m.roleAllFields}</label>
							<ul className="lw-role-fields">
								{fieldsOf(selected.name).map(f => {
									const on = !chosenOf(selected).length || chosenOf(selected).includes(f)
									return (
										<li key={f}>
											<label className="lw-check"><input type="checkbox" aria-label={`${selected.name}.${f}`} disabled={!editable} checked={on} onChange={() => toggleField(selected.name, f)} /></label>
											<button type="button" className="lw-link" onClick={() => setSelection({ entity: selected.name, field: f })}>{f}</button>
										</li>
									)
								})}
							</ul>
						</fieldset>
					)}
					{editable && <button type="button" className="lw-danger" onClick={() => remove(selected.name)}>{m.roleRemoveEntity}</button>}
				</>
			)}
			{selected && selection?.field && (() => {
				const field = selection.field!
				const own = (selected.properties ?? []).find(p => p.name === field)
				const seen = !chosenOf(selected).length || chosenOf(selected).includes(field)
				const setField = (key: 'read' | 'write', on: boolean) => setEntity(selected.name, x => {
					const list = x.properties?.length ? x.properties : fieldsOf(selected.name).map(name => ({ name }))
					return { ...x, properties: list.map(p => p.name === field ? { ...p, [key]: on } : p) }
				})
				return (
					<>
						<button type="button" className="lw-link" onClick={() => setSelection({ entity: selected.name })}>← {selected.name}</button>
						<h4>{selected.name}.{field}</h4>
						<label className="lw-check"><input type="checkbox" aria-label={`${selected.name}.${field} ${m.roleSeen}`} disabled={!editable} checked={seen} onChange={() => toggleField(selected.name, field)} /> {m.roleSeen}</label>
						<div className="lw-form-inline">
							<label className="lw-check"><input type="checkbox" aria-label={`${selected.name}.${field} read`} disabled={!editable || !seen} checked={(own?.read ?? selected.read) === true}
								onChange={e => setField('read', e.target.checked)} /> read</label>
							<label className="lw-check"><input type="checkbox" aria-label={`${selected.name}.${field} write`} disabled={!editable || !seen} checked={(own?.write ?? selected.write) === true}
								onChange={e => setField('write', e.target.checked)} /> write</label>
						</div>
						<p className="lw-type">{m.roleFieldHint}</p>
					</>
				)
			})()}
		</aside>
	)

	return (
		<div className="lw-role-editor">
			<div className="lw-toolbar lw-entity-tabs" role="tablist" aria-label={role?.name ?? ''}>
				<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => setTab('entities')}>{m.entities} ({entities.length})</button>
				<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => setTab('diagram')}>{m.roleDiagram}</button>
			</div>
			<div className="lw-role-body">
				<div className="lw-role-main">
					{tab === 'entities' && (
						<>
							<table className="lw-table" aria-label="entities">
								<thead><tr><th>name</th><th>read</th><th>write</th><th>readExp</th><th>writeExp</th><th>{m.roleFields}</th>{editable && <th />}</tr></thead>
								<tbody>
									{entities.map(e => (
										<tr key={e.name} className={selection?.entity === e.name ? 'lw-active' : undefined} onClick={() => setSelection({ entity: e.name })}>
											<td><button type="button" className="lw-link">{e.name}</button></td>
											<td><input type="checkbox" aria-label={`${e.name} read`} disabled={!editable} checked={e.read === true} onClick={ev => ev.stopPropagation()}
												onChange={ev => setEntity(e.name, x => ({ ...x, read: ev.target.checked || undefined }))} /></td>
											<td><input type="checkbox" aria-label={`${e.name} write`} disabled={!editable} checked={e.write === true} onClick={ev => ev.stopPropagation()}
												onChange={ev => setEntity(e.name, x => ({ ...x, write: ev.target.checked || undefined }))} /></td>
											<td className="lw-type"><code>{e.readExp ?? ''}</code></td>
											<td className="lw-type"><code>{e.writeExp ?? ''}</code></td>
											<td className="lw-type">{chosenOf(e).length ? chosenOf(e).join(', ') : m.roleAllFields}</td>
											{editable && <td><button type="button" className="lw-icon" aria-label={`${m.roleRemoveEntity} ${e.name}`} title={m.roleRemoveEntity} onClick={ev => { ev.stopPropagation(); remove(e.name) }}>×</button></td>}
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
						</>
					)}
					{tab === 'diagram' && (
						<>
							{patterns.length > 0 && <p className="lw-type">{format(m.rolePatterns, { names: patterns.join(', ') })}</p>}
							{api && drawn.length > 0 && (
								<DomainDiagram key={drawn.length ? 'drawn' : 'empty'} api={api} schema={schema} theme={theme} locale={locale as Locale | undefined} entities={drawn} detail="all" height={480} layout={layout}
									fieldSelection={{ chosen: Object.fromEntries(entities.map(e => [e.name, chosenOf(e)])), onToggle: toggleField, onToggleAll: toggleAll }}
									onAddEntities={editable ? names => add(names) : undefined} onRemoveEntity={editable ? remove : undefined}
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
				{side}
			</div>
		</div>
	)
}
