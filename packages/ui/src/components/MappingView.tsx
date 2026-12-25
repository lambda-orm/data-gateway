import { BarFilter } from './BarPlace'
import React, { useEffect, useMemo, useState } from 'react'
import { MappingInfo, QueryApiPort } from '../application/ports'
import { DomainInfo, EntityInfo } from '../domain/diagram'
import { FieldOrder, orderedProperties } from '../domain/diagramFields'
import { diagramMessagesOf } from '../domain/diagramI18n'
import { format } from '../domain/i18n'
import { informationMessagesOf } from '../domain/informationI18n'
import { mappingMessagesOf } from '../domain/mappingI18n'
import { Information, InformationTab, namesFact } from './Information'
import { DomainDiagram } from './DomainDiagram'
import { Icons } from './dialogs'
import { FormPlaceContext } from './FormPlace'
import { useRecentTab } from './useRecentTab'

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
	/**
	 * its form (the one of SchemaForms), with the administration: its tabs and its buttons (Help, Rename, Remove, Edit) go in
	 * the header, and it is read and edited there; without it, the mapping as the gateway gives it, read only
	 */
	form?: React.ReactNode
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
 * A mapping (docs: infrastructure.mappings of lambdaORM.yaml): with its form, its tabs Config, List and Diagram
 * (MappingEditor), read and edited in place. Without the administration, as λORM completes it, read only: List, its
 * entities with their tables and, unfolded, their columns; Diagram, the diagram of its tables.
 */
export const MappingView: React.FC<MappingViewProps> = ({ form, ...props }) => {
	const [bar, setBar] = useState<HTMLElement | null>(null)
	const [tabs, setTabs] = useState<HTMLElement | null>(null)
	const place = useMemo(() => ({ bar, tabs, show: () => undefined }), [bar, tabs])
	if (form === undefined) return <MappingRead {...props} />
	return (
		<div className={`lw-mapping-view lw-workbench lw-${props.theme ?? 'light'}`}>
			<div className="lw-header">
				<div className="lw-title-row"><h2 className="lw-title">{props.name}</h2><code>/{props.schema}</code></div>
				<div className="lw-toolbar" role="tablist" aria-label={props.name} ref={setTabs} />
				<span className="lw-form-bar" ref={setBar} />
			</div>
			<FormPlaceContext.Provider value={place}>{form}</FormPlaceContext.Provider>
		</div>
	)
}

const MappingRead: React.FC<Omit<MappingViewProps, 'form'>> = ({ api, schema, name, theme = 'light', locale, revision, onOpenEntity }) => {
	const m = mappingMessagesOf(locale)
	const [mapping, setMapping] = useState<MappingInfo>()
	const [error, setError] = useState<string>()
	const [tab, setTab] = useRecentTab(['information', 'entities', 'diagram'], 'information')
	const [open, setOpen] = useState<Set<string>>(() => new Set())
	const [filter, setFilter] = useState('')
	// the order of the properties, in the list and in the diagram: by name (the default), or as the mapping declares them
	const [fieldOrder, setFieldOrder] = useState<FieldOrder>('alphabetical')
	const d = diagramMessagesOf(locale)
	const t = informationMessagesOf(locale)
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
				<div className="lw-title-row"><h2 className="lw-title">{format(m.title, { name })}</h2></div>
				<div className="lw-toolbar" role="tablist" aria-label={name}>
					<InformationTab selected={tab === 'information'} onSelect={() => setTab('information')} locale={locale} />
					<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => setTab('entities')}><Icons.list size={14} />{m.list} ({entities.length})</button>
					<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => setTab('diagram')}><Icons.diagram size={14} />{m.diagram}</button>
				</div>
			</div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{mapping && tab === 'information' && (
				<Information name={name} noDescription locale={locale} facts={[[t.schema, `/${schema}`], [t.entities, entities.length], [m.table, namesFact(entities.map(tableOf))]]} />
			)}
			{mapping && tab === 'entities' && (
				<div className="lw-mapping-entities">
					<div className="lw-mapping-bar">
						<BarFilter value={filter} onChange={setFilter} label={m.filter} />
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
					<DomainDiagram key={`${name}:${revision ?? ''}`} api={diagramApi} schema={schema} theme={theme} locale={locale as any} entities={entities.map(titleOf)} height="fill" fieldOrder={fieldOrder} onFieldOrderChange={setFieldOrder}
						onOpenEntity={onOpenEntity ? (_schema, table) => onOpenEntity(entityOfTable(table)) : undefined} />
				</>
			)}
		</div>
	)
}
