import React, { useEffect, useMemo, useState } from 'react'
import { MappingInfo, QueryApiPort } from '../application/ports'
import { DomainInfo, EntityInfo } from '../domain/diagram'
import { format } from '../domain/i18n'
import { mappingMessagesOf } from '../domain/mappingI18n'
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
	/** Edit: the form of the mapping (with infrastructure.write) */
	onEdit?: () => void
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
				// where the diagram says the type of a property: its column
				type: p.mapping || p.name,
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
 * A mapping (docs: infrastructure.mappings of lambdaORM.yaml) as λORM completes it: a tab with its entities, each with
 * its table and, unfolded, its properties with their columns; another with the diagram of its tables
 */
export const MappingView: React.FC<MappingViewProps> = ({ api, schema, name, theme = 'light', locale, revision, onOpenEntity, onEdit }) => {
	const m = mappingMessagesOf(locale)
	const [mapping, setMapping] = useState<MappingInfo>()
	const [error, setError] = useState<string>()
	const [tab, setTab] = useState<'entities' | 'diagram'>('entities')
	const [open, setOpen] = useState<Set<string>>(() => new Set())
	const [filter, setFilter] = useState('')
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
					<button type="button" role="tab" aria-selected={tab === 'entities'} className={tab === 'entities' ? 'lw-active' : ''} onClick={() => setTab('entities')}>{m.entities} ({entities.length})</button>
					<button type="button" role="tab" aria-selected={tab === 'diagram'} className={tab === 'diagram' ? 'lw-active' : ''} onClick={() => setTab('diagram')}>{m.diagram}</button>
				</div>
				<span className="lw-spacer" />
				{onEdit && <button type="button" onClick={onEdit}>{m.edit}</button>}
			</div>
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{mapping && tab === 'entities' && (
				<div className="lw-mapping-entities">
					<input type="search" className="lw-mapping-filter" value={filter} placeholder={m.filter} aria-label={m.filter} spellCheck={false}
						onChange={e => setFilter(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setFilter('') }} />
					{shown.length === 0 && <p className="lw-muted">{m.none}</p>}
					<table className="lw-table lw-mapping-table" aria-label={m.entities}>
						<thead><tr><th>{m.entity}</th><th>{m.table}</th><th>{m.properties.replace('{n} ', '')}</th></tr></thead>
						<tbody>
							{shown.flatMap(e => {
								const unfolded = open.has(e.name) || (!!text && (e.properties ?? []).some(p => matches(p.name) || matches(p.mapping)))
								// with a filter that is not of the entity itself, the properties that match it
								const properties = (e.properties ?? []).filter(p => !text || matches(e.name) || matches(e.mapping) || matches(p.name) || matches(p.mapping))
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
					<DomainDiagram key={`${name}:${revision ?? ''}`} api={diagramApi} schema={schema} theme={theme} locale={locale as any} entities={entities.map(titleOf)}
						onOpenEntity={onOpenEntity ? (_schema, table) => onOpenEntity(entityOfTable(table)) : undefined} />
				</>
			)}
		</div>
	)
}
