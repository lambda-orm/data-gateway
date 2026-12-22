import React, { useState } from 'react'
import { SourceColumn } from '../application/ports'
import { EntityInfo } from '../domain/diagram'
import { format } from '../domain/i18n'
import { AddedProperty, ModelEdits } from '../domain/modelEditing'
import { ModelEditMessages } from '../domain/modelEditI18n'
import { Icons } from './dialogs'

const TYPES = ['string', 'text', 'integer', 'decimal', 'number', 'boolean', 'date', 'dateTime', 'time', 'uuid', 'json', 'vector', 'point']

export interface ModelPanelProps {
	m: ModelEditMessages
	/** several chosen in the diagram: listed, to take them all out at once */
	several?: string[]
	/** the entity chosen in the diagram, as it will be; none: how to choose one */
	entity?: EntityInfo
	editable: boolean
	edits: ModelEdits
	/** what goes along with what was taken out */
	effects: string[]
	/** the last thing asked that can't be done */
	refused?: string
	/** the columns of its table without a property; undefined: not read (yet) */
	columns?: SourceColumn[]
	reading: boolean
	/** the entity can go: it is not the only one of the diagram */
	removable: boolean
	onAsk: () => void
	onRemoveSelected: () => void
	onUnselect: (entity: string) => void
	onRemoveEntity: (entity: string) => void
	onRemoveProperty: (entity: string, property: string) => void
	onAdd: (entity: string, property: AddedProperty) => void
	onEntityBack: (entity: string) => void
	onPropertyBack: (entity: string, property: string) => void
	onClose: () => void
	/** the mapping has changes (made in the list): its name */
	mapping?: string
	onMappingBack: () => void
}

/** A property to add to an entity: from a column of its table that no property has, or by hand */
export const AddProperty: React.FC<{ m: ModelEditMessages, entity: { name: string, properties?: { name: string }[] }, columns?: SourceColumn[], reading: boolean, onAdd: (property: AddedProperty) => void, onClose: () => void }> = ({ m, entity, columns, reading, onAdd, onClose }) => {
	const [draft, setDraft] = useState<AddedProperty>({ name: '', type: 'string' })
	const name = draft.name.trim()
	const taken = !!name && !!entity.properties?.some(p => p.name === name)
	const change = (patch: Partial<AddedProperty>) => setDraft(d => ({ ...d, ...patch }))
	const choose = (column: string) => {
		const found = columns?.find(c => (c.mapping ?? c.name) === column)
		if (found) setDraft({ name: found.name, type: found.type ?? 'string', length: found.length, required: found.required || undefined, column })
		else change({ column: undefined })
	}
	const add = () => {
		if (!name || taken) return
		onAdd({
			name, type: draft.type, ...(draft.length ? { length: draft.length } : {}), ...(draft.required ? { required: true } : {}), ...(draft.column?.trim() ? { column: draft.column.trim() } : {})
		})
	}
	return (
		<form className="lw-model-add" aria-label={m.addProperty} onSubmit={e => { e.preventDefault(); add() }}>
			{(reading || columns) && (
				<label><span>{m.fromTable}</span>
					<select aria-label={m.fromTable} disabled={!columns?.length} value={columns?.some(c => (c.mapping ?? c.name) === draft.column) ? draft.column : ''} onChange={e => choose(e.target.value)}>
						<option value="">{reading ? m.reading : columns?.length ? '' : m.none}</option>
						{columns?.map(c => <option key={c.name} value={c.mapping ?? c.name}>{c.mapping ?? c.name}{c.type ? ` : ${c.type}` : ''}</option>)}
					</select>
				</label>
			)}
			<label><span>{m.name}</span><input aria-label={m.name} value={draft.name} onChange={e => change({ name: e.target.value.replace(/[^\p{L}\p{N}_]/gu, '') })} /></label>
			<label><span>{m.type}</span>
				<select aria-label={m.type} value={draft.type} onChange={e => change({ type: e.target.value })}>
					{[...new Set([...TYPES, draft.type])].map(t => <option key={t}>{t}</option>)}
				</select>
			</label>
			{draft.type === 'string' && <label><span>{m.length}</span><input type="number" min={1} aria-label={m.length} value={draft.length ?? ''} onChange={e => change({ length: Number(e.target.value) || undefined })} /></label>}
			<label><span>{m.column}</span><input aria-label={m.column} placeholder={draft.name} value={draft.column ?? ''} onChange={e => change({ column: e.target.value })} /></label>
			<label className="lw-check"><input type="checkbox" checked={!!draft.required} onChange={e => change({ required: e.target.checked || undefined })} /> {m.required}</label>
			{taken && <p className="lw-error-text">{format(m.taken, { name })}</p>}
			<div className="lw-actions">
				<button type="button" onClick={() => onClose()}>{m.close}</button>
				<button type="submit" className="lw-primary" disabled={!name || taken}>{m.add}</button>
			</div>
		</form>
	)
}

export interface ModelChangesProps {
	m: ModelEditMessages
	edits: ModelEdits
	effects: string[]
	onEntityBack: (entity: string) => void
	onPropertyBack: (entity: string, property: string) => void
	onRemoveProperty: (entity: string, property: string) => void
	mapping?: string
	onMappingBack: () => void
}

/** What will be saved, each change with its undo, and what goes along with it */
export const ModelChanges: React.FC<ModelChangesProps> = ({ m, edits, effects, onEntityBack, onPropertyBack, onRemoveProperty, mapping, onMappingBack }) => {
	const line = (sign: string, text: string, back: () => void) => (
		<li key={sign + text}>
			<span className="lw-model-name">{sign} {text}</span>
			<button type="button" className="lw-icon-button" aria-label={`${m.undo} ${text}`} title={m.undo} onClick={back}><Icons.undo size={14} /></button>
		</li>
	)
	const pending = [
		...edits.entities.map(e => line('−', e, () => onEntityBack(e))),
		...Object.entries(edits.removed).flatMap(([e, list]) => list.map(p => line('−', `${e}.${p}`, () => onPropertyBack(e, p)))),
		...Object.entries(edits.added).flatMap(([e, list]) => list.map(p => line('+', `${e}.${p.name}`, () => onRemoveProperty(e, p.name)))),
		...(mapping ? [line('△', `mapping ${mapping}`, onMappingBack)] : [])
	]
	if (!pending.length) return null
	return (
			<section className="lw-model-changes" aria-label={m.changes}>
				<h4>{m.changes} ({pending.length})</h4>
				<ul>{pending}</ul>
				{effects.length > 0 && <><p className="lw-type">{m.along}</p><ul>{effects.map(e => <li key={e}><code>{e}</code></li>)}</ul></>}
				<p className="lw-type">{m.note}</p>
			</section>
	)
}

/**
 * On the right of the diagram of a source: the entity chosen in it with its properties; editing, each one can be taken
 * out, others added (from a column of its table, or by hand), and the entity taken out. Under it, what will be saved.
 */
export const ModelPanel: React.FC<ModelPanelProps> = ({ m, several, entity, editable, edits, effects, refused, columns, reading, removable, onAsk, onRemoveSelected, onUnselect, onRemoveEntity, onRemoveProperty, onAdd, onEntityBack, onPropertyBack, onClose, mapping, onMappingBack }) => {
	const [adding, setAdding] = useState(false)
	const keys = new Set(entity?.primaryKey ?? [])
	return (
		<aside className="lw-model-panel" aria-label={m.title}>
			{!entity && !several && <p className="lw-type">{m.choose}</p>}
			{several && (
				<>
					<header>
						<strong>{format(m.several, { n: several.length })}</strong>
						<button type="button" className="lw-icon-button" aria-label={m.close} title={m.close} onClick={onClose}><Icons.close size={16} /></button>
					</header>
					{editable && (
						<div className="lw-actions">
							<button type="button" className="lw-danger" disabled={!removable} onClick={onRemoveSelected}><Icons.trash size={14} /> {format(m.removeSelected, { n: several.length })}</button>
						</div>
					)}
					<ul className="lw-model-properties" aria-label={format(m.several, { n: several.length })}>
						{several.map(name => (
							<li key={name}>
								<span className="lw-model-name">{name}</span>
								<button type="button" className="lw-icon-button" aria-label={format(m.unselect, { name })} title={format(m.unselect, { name })} onClick={() => onUnselect(name)}><Icons.close size={14} /></button>
							</li>
						))}
					</ul>
				</>
			)}
			{entity && (
				<>
					<header>
						<strong>{entity.name}</strong>
						<button type="button" className="lw-icon-button" aria-label={m.close} title={m.close} onClick={onClose}><Icons.close size={16} /></button>
					</header>
					{editable && (
						<div className="lw-actions">
							<button type="button" onClick={() => { setAdding(true); onAsk() }}><Icons.plus size={14} /> {m.addProperty}</button>
							<button type="button" className="lw-danger" disabled={!removable} onClick={() => onRemoveEntity(entity.name)}><Icons.trash size={14} /> {m.removeEntity}</button>
						</div>
					)}
					{editable && adding && (
						<AddProperty key={entity.name} m={m} entity={entity} columns={columns} reading={reading} onAdd={property => { onAdd(entity.name, property); setAdding(false) }} onClose={() => setAdding(false)} />
					)}
					{refused && <div className="lw-notice" role="alert">{refused}</div>}
					<ul className="lw-model-properties" aria-label={entity.name}>
						{(entity.properties ?? []).map(p => (
							<li key={p.name}>
								<span className={`lw-model-name${keys.has(p.name) ? ' lw-pk' : ''}`}>{p.name}</span>
								<span className="lw-type">{p.type ?? 'string'}{p.length ? `(${p.length})` : ''}</span>
								{editable && (
									<button type="button" className="lw-icon-button" aria-label={format(m.removeProperty, { name: p.name })} disabled={keys.has(p.name)}
										title={keys.has(p.name) ? format(m.key, { name: p.name, of: entity.name }) : format(m.removeProperty, { name: p.name })}
										onClick={() => onRemoveProperty(entity.name, p.name)}><Icons.trash size={14} /></button>
								)}
							</li>
						))}
					</ul>
				</>
			)}
			{!entity && refused && <div className="lw-notice" role="alert">{refused}</div>}
			{editable && <ModelChanges m={m} edits={edits} effects={effects} onEntityBack={onEntityBack} onPropertyBack={onPropertyBack} onRemoveProperty={onRemoveProperty} mapping={mapping} onMappingBack={onMappingBack} />}
		</aside>
	)
}
