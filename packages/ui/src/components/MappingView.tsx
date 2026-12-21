import React, { useEffect, useMemo, useState } from 'react'
import { AdminApiPort, MappingInfo, QueryApiPort } from '../application/ports'
import { DomainInfo, EntityInfo } from '../domain/diagram'
import { FieldOrder, orderedProperties } from '../domain/diagramFields'
import { diagramMessagesOf } from '../domain/diagramI18n'
import { format } from '../domain/i18n'
import { mappingMessagesOf } from '../domain/mappingI18n'
import { fromYaml, toYaml } from '../domain/results'
import { CodeEditor } from './CodeEditor'
import { DomainDiagram } from './DomainDiagram'
import { Icons } from './dialogs'

export interface MappingViewProps {
	api: QueryApiPort
	schema: string
	/** the name of the mapping */
	name: string
	theme?: 'light' | 'dark'
	locale?: string
	/** read again when the schema changed */
	revision?: string
	/** a double click on an entity (its row or its table): its form */
	onOpenEntity?: (entity: string) => void
	/** Edit on List or Diagram: the form of the mapping (with infrastructure.write), in the same tab */
	onEdit?: (tab: 'entities' | 'diagram') => void
	/** the administration: the tab Config shows the mapping as the lambdaORM.yaml has it */
	admin?: AdminApiPort
	/** with infrastructure.write: Edit on Config edits its YAML there */
	writable?: boolean
}

type Entity = MappingInfo['entities'][number]

const tableOf = (entity: Entity) => entity.mapping || entity.name
/** the title of a table in the diagram: the entity first, then its table (entity : mapping) */
export const titleOf = (entity: Entity) => `${entity.name} : ${tableOf(entity)}`

/**
 * The tables of a mapping as the diagram of a domain draws them: a table by entity, titled entity : mapping, and a row by property
 * that says first the property and then its column (property : mapping), the relations between them
 */
export const tablesOf = (mapping: MappingInfo): DomainInfo => {
	const entities = mapping.entities.filter(e => !e.abstract)
	const byName = new Map(entities.map(e => [e.name, e]))
	return {
		entities: entities.map((e): EntityInfo => ({
			name: titleOf(e),
			primaryKey: [...(e.primaryKey ?? [])],
			properties: (e.properties ?? []).map(p => ({
				name: p.name,
				// what its row says instead of the icon of its type: its column
				note: p.mapping || p.name,
				...(p.required ? { required: true } : {}),
				...(p.autoIncrement ? { autoIncrement: true } : {})
			})),
			relations: (e.relations ?? [])
				.filter(r => byName.has(r.entity))
				.map(r => ({ name: r.name, type: (r.type ?? 'oneToMany') as any, from: r.from, entity: titleOf(byName.get(r.entity)!), to: r.to }))
		})),
		enums: []
	}
}

/**
 * A mapping (docs: infrastructure.mappings of lambdaORM.yaml) as λORM completes it, in three tabs: List (first), its entities,
 * each with its table and, unfolded, its properties with their columns; Config, the mapping as the
 * lambdaORM.yaml has it, in YAML; Diagram, the diagram of its tables. Edit opens its form from List or Diagram, and edits its YAML in place from Config.
 */
export const MappingView: React.FC<MappingViewProps> = ({ api, schema, name, theme = 'light', locale, revision, onOpenEntity, onEdit, admin, writable = false }) => {
	const m = mappingMessagesOf(locale)
	const [mapping, setMapping] = useState<MappingInfo>()
	const [error, setError] = useState<string>()
	// the first tab at first: Config (with the management), else List
	const [tab, setTab] = useState<'entities' | 'diagram' | 'config'>(admin ? 'config' : 'entities')
	// Config: the mapping as the lambdaORM.yaml has it (not completed), read only until Edit
	const [config, setConfig] = useState<{ element: unknown, text: string }>()
	const [configError, setConfigError] = useState<string>()
	const [draft, setDraft] = useState('')
	const [editing, setEditing] = useState(false)
	const [saving, setSaving] = useState(false)
	const [notice, setNotice] = useState<string>()
	useEffect(() => {
		if (tab !== 'config' || !admin || editing) return
		let live = true
		admin.readSchema(schema).then(file => {
			if (!live) return
			const doc: any = fromYaml(file.text)
			const element = (doc?.infrastructure?.mappings ?? []).find((x: any) => x?.name === name)
			if (element === undefined) { setConfig(undefined); setConfigError(m.notInSchema); return }
			const text = toYaml(element)
			setConfig({ element, text })
			setDraft(text)
			setConfigError(undefined)
		}, e => { if (live) setConfigError(`${e?.name ?? 'Error'}: ${e?.message ?? e}`) })
		return () => { live = false }
	}, [admin, schema, name, revision, tab, editing])
	const saveConfig = async () => {
		if (!admin || !config) return
		let value: any
		try { value = fromYaml(draft) } catch (e: any) { setConfigError(e?.message ?? String(e)); return }
		if (!value || typeof value !== 'object' || Array.isArray(value)) { setConfigError(m.notObject); return }
		if (value.name !== name) { setConfigError(format(m.sameName, { name })); return }
		setSaving(true)
		try {
			await admin.patchSchema(schema, { op: 'set', at: ['infrastructure', 'mappings', name], value, expected: config.element })
			setConfig({ element: value, text: draft })
			setEditing(false)
			setConfigError(undefined)
			setNotice(m.saved)
		} catch (e: any) {
			setConfigError(`${e?.name ?? 'Error'}: ${e?.message ?? e}`)
		} finally {
			setSaving(false)
		}
	}
	/** Edit: on Config, its YAML right there; on List or Diagram, the form */
	const edit = () => {
		if (tab === 'config') { setNotice(undefined); setEditing(true) } else onEdit?.(tab)
	}
	const canEdit = tab === 'config' ? !!admin && writable && config !== undefined : !!onEdit
	const [open, setOpen] = useState<Set<string>>(() => new Set())
	const [filter, setFilter] = useState('')
	// the order of the properties, in the list and in the diagram: by name (the default), or as the mapping declares them
	const [fieldOrder, setFieldOrder] = useState<FieldOrder>('alphabetical')
	const d = diagramMessagesOf(locale)
	useEffect(() => {
		let live = true
		if (!api.mapping) { setError('this gateway does not give its mappings'); return }
		api.mapping(schema, name).then(found => { if (live) { setMapping(found); setError(undefined) } }, e => { if (live) setError(`${e?.name ?? 'Error'}: ${e?.message ?? e}`) })
		return () => { live = false }
	}, [api, schema, name, revision])
	const entities = useMemo(() => (mapping?.entities ?? []).filter(e => !e.abstract), [mapping])
	const text = filter.trim().toLowerCase()
	const matches = (value: string | undefined) => !!value && value.toLowerCase().includes(text)
	const shown = text
		? entities.filter(e => matches(e.name) || matches(e.mapping) || (e.properties ?? []).some(p => matches(p.name) || matches(p.mapping)))
		: entities
	const diagramApi = useMemo<QueryApiPort>(() => ({ ...api, domain: async () => tablesOf(mapping ?? { name, entities: [] }) }) as QueryApiPort, [api, mapping, name])
	const entityOfTable = (title: string) => entities.find(e => titleOf(e) === title)?.name ?? title
	const toggle = (entity: string) => setOpen(o => { const n = new Set(o); if (n.has(entity)) n.delete(entity); else n.add(entity); return n })

	return (
		<div className={`lw-mapping-view lw-workbench lw-${theme}`}>
			<div className="lw-header">
				<h2 className="lw-title">{format(m.title, { name })}</h2>
				<div className="lw-toolbar" role="tablist" aria-label={name}>
					{admin && <button type="button" role="tab" aria-selected={tab === 'config'} className={tab === 'config' ? 'lw-active' : ''} onClick={() => setTab('config')}><Icons.config size={14} />{m.config}</button>}
					<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => { if (!editing) setTab('entities') }}><Icons.list size={14} />{m.list} ({entities.length})</button>
					<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => { if (!editing) setTab('diagram') }}><Icons.diagram size={14} />{m.diagram}</button>
				</div>
				<span className="lw-spacer" />
				{editing
					? (
						<>
							<button type="button" onClick={() => { setDraft(config?.text ?? ''); setEditing(false); setConfigError(undefined) }} disabled={saving}>{m.cancel}</button>
							<button type="button" className="lw-primary" onClick={saveConfig} disabled={saving || draft === config?.text}>{saving ? m.saving : m.save}</button>
						</>
						)
					: canEdit && <button type="button" onClick={edit}>{m.edit}</button>}
			</div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{tab === 'config' && (
				<div className="lw-mapping-config">
					{notice && <div className="lw-notice lw-toast" role="status">{notice}</div>}
					{configError && <div className="lw-notice" role="alert">{configError}</div>}
					{config && (
						<CodeEditor key={editing ? 'editing' : 'reading'} value={draft} onChange={setDraft} language="yaml" locale={locale} readOnly={!editing}
							height="fill" theme={theme} ariaLabel={`${m.config} ${name}`} />
					)}
				</div>
			)}
			{mapping && tab === 'entities' && (
				<div className="lw-mapping-entities">
					<div className="lw-mapping-bar">
						<input type="search" className="lw-mapping-filter" value={filter} placeholder={m.filter} aria-label={m.filter} spellCheck={false}
							onChange={e => setFilter(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setFilter('') }} />
						<label className="lw-mapping-order"><span>{d.fieldOrder}</span>
							<select aria-label={d.fieldOrder} value={fieldOrder} onChange={e => setFieldOrder(e.target.value as FieldOrder)}>
								<option value="alphabetical">{d.fieldOrderAlphabetical}</option>
								<option value="declared">{d.fieldOrderDeclared}</option>
							</select>
						</label>
					</div>
					{shown.length === 0 && <p className="lw-muted">{m.none}</p>}
					<table className="lw-table lw-mapping-table" aria-label={m.entities}>
						<thead><tr><th>{m.entity}</th><th>{m.table}</th><th>{m.properties.replace('{n} ', '')}</th></tr></thead>
						<tbody>
							{shown.flatMap(e => {
								const unfolded = open.has(e.name) || (!!text && (e.properties ?? []).some(p => matches(p.name) || matches(p.mapping)))
								// with a filter that is not of the entity itself, the properties that match it
								const properties = orderedProperties(e.properties, fieldOrder).filter(p => !text || matches(e.name) || matches(e.mapping) || matches(p.name) || matches(p.mapping))
								return [
									<tr key={e.name} className="lw-mapping-entity" aria-expanded={unfolded} onClick={() => toggle(e.name)} onDoubleClick={() => onOpenEntity?.(e.name)}>
										<td><span className={`lw-chevron ${unfolded ? 'lw-open' : ''}`}><Icons.chevron /></span> <strong>{e.name}</strong></td>
										<td><code>{tableOf(e)}</code></td>
										<td className="lw-muted">{format(m.properties, { n: e.properties?.length ?? 0 })}</td>
									</tr>,
									...(unfolded
										? [(
											<tr key={`${e.name}:properties`} className="lw-mapping-properties">
												<td colSpan={3}>
													<table className="lw-table" aria-label={`${e.name} ${m.properties.replace('{n} ', '')}`}>
														<thead><tr><th>{m.property}</th><th>{m.column}</th><th>{m.type}</th><th>{m.dbType}</th></tr></thead>
														<tbody>
															{properties.map(p => (
																<tr key={p.name} aria-label={`${e.name}.${p.name}`}>
																	<td>{(e.primaryKey ?? []).includes(p.name) ? <strong>{p.name}</strong> : p.name}</td>
																	<td><code>{p.mapping || p.name}</code></td>
																	<td>{p.type ?? 'string'}{p.length ? `(${p.length})` : ''}{p.required ? ' *' : ''}</td>
																	<td>{p.dbType ?? '—'}</td>
																</tr>
															))}
														</tbody>
													</table>
												</td>
											</tr>
											)]
										: [])
								]
							})}
						</tbody>
					</table>
				</div>
			)}
			{mapping && tab === 'diagram' && (
				<>
					<p className="lw-muted lw-mapping-note">{m.diagramNote}</p>
					<DomainDiagram key={`${name}:${revision ?? ''}`} api={diagramApi} schema={schema} theme={theme} locale={locale as any} entities={entities.map(titleOf)} fieldOrder={fieldOrder} onFieldOrderChange={setFieldOrder}
						onOpenEntity={onOpenEntity ? (_schema, table) => onOpenEntity(entityOfTable(table)) : undefined} />
				</>
			)}
		</div>
	)
}
