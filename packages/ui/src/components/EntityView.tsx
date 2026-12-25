import { BarFilter, rowHas } from './BarPlace'
import { saveText, useBarExports } from './Exports'
import { useTabActions } from './TabActionsContext'
import React, { useEffect, useMemo, useState } from 'react'
import { DataTable } from './DataTable'
import { AdminApiPort, QueryApiPort } from '../application/ports'
import { adminMessagesOf } from '../domain/adminI18n'
import { HistoryView } from './HistoryView'
import { basesOf, cardinalityOf, constraintsOf, DomainInfo, edgesOf, EntityInfo, EXPRESSION_HELP, expressionsOf, propertiesIn, referencesTo } from '../domain/diagram'
import { explorerMessagesOf, format } from '../domain/explorerI18n'
import { format as formatText, Locale, messagesOf } from '../domain/i18n'
import { informationMessagesOf } from '../domain/informationI18n'
import { Information, InformationTab, namesFact } from './Information'
import { DomainDiagram } from './DomainDiagram'
import { FieldOrder, orderedProperties } from '../domain/diagramFields'
import { diagramMessagesOf } from '../domain/diagramI18n'
import { ExpressionView } from './ExpressionView'
import { useRecentTab } from './useRecentTab'
import { abstractEntityOf, inheritanceOf, sourceEntitiesOf, sourceOfDomain } from '../domain/inheritance'
import { fromYaml, toYaml } from '../domain/results'

export interface EntityViewProps {
	api: QueryApiPort
	schema: string
	entity: string
	/** The domain of the schema (it is read once for the explorer and the forms) */
	domain: () => Promise<DomainInfo>
	theme?: 'light' | 'dark'
	locale?: Locale
	/** Another entity of the schema (a relation, a reference) */
	onOpenEntity: (schema: string, entity: string) => void
	/** A query tab with this entity */
	onQuery: (schema: string, entity: string) => void
	/** The culture of the numbers and dates of its data */
	culture?: string
	/** The query of its diagram (the Workspace opens it in a tab) */
	onQueryText?: (schema: string, query: string) => void
	/** Its form, to change it (when the credential may write the schema) */
	onEdit?: (schema: string, entity: string) => void
	/** the text of the button of onEdit */
	editLabel?: string
	/** Its removal (what uses it, and a confirmation), when the credential may write the schema */
	onRemove?: (schema: string, entity: string) => void
	/** the text of the button of onRemove */
	removeLabel?: string
	/** Rows per page of the data (default 50) */
	pageSize?: number
	/** the administration (domain.read): the tab History, with the changes of this entity */
	admin?: AdminApiPort
	/** where to see the traces of this entity (Grafana / Tempo, filtered by lambdaorm.entity) */
	tracesUrl?: string
	/** when it changes, the history is read again */
	revision?: string | number
}

type Section = 'information' | 'properties' | 'relations' | 'keys' | 'constraints' | 'extendedBy' | 'data' | 'diagram' | 'history'

const Check: React.FC<{ on?: boolean }> = ({ on }) => <>{on ? '✓' : ''}</>

/**
 * The form of an entity, as a database IDE shows a table: its properties (type, length, required, primary key,
 * auto, default, enum, what each foreign key references, expressions), its relations and what references it, its
 * keys, indexes and constraints, its rows (a backoffice: editable with write, exported) and its diagram with its neighbours.
 */
export const EntityView: React.FC<EntityViewProps> = ({ api, schema, entity: name, domain: loadDomain, theme = 'light', locale, onOpenEntity, onQuery, onQueryText, onEdit, editLabel = 'Edit', onRemove, removeLabel = 'Remove', pageSize = 50, admin, tracesUrl, revision }) => {
	const m = explorerMessagesOf(locale)
	const a = adminMessagesOf(locale)
	const q = messagesOf(locale)
	const t = informationMessagesOf(locale)
	const [domain, setDomain] = useState<DomainInfo>()
	const [error, setError] = useState<string>()
	// the order of the properties, in the list and in the diagram: by name (the default), or as the entity declares them
	const [fieldOrder, setFieldOrder] = useState<FieldOrder>('alphabetical')
	// the credential may write: the data of the entity is editable (docs/BACKOFFICE.md)
	const [canWrite, setCanWrite] = useState(false)
	// the property whose expressions are shown under the table
	const [expressionsShown, setExpressionsShown] = useState<string>()

	// the rows of the section shown, by the search of the bar; another section, all of them
	const [filter, setFilter] = useState('')
	const barred = useTabActions({
		...(onEdit ? { edit: { run: () => onEdit(schema, name) } } : {}),
		...(onRemove ? { remove: { run: () => onRemove(schema, name) } } : {})
	})

	// as the domain has it (what it extends, included)
	const inDomain = domain?.entities.find(e => e.name === name)
	useBarExports(inDomain ? [{ of: 'definition', label: 'YAML', run: () => saveText(toYaml(inDomain), name, 'yaml') }] : [])

	useEffect(() => { loadDomain().then(setDomain, e => setError(e?.message ?? String(e))) }, [loadDomain])

	// the entities as written: from the completed domain (λORM ≥ 5: extends, inheritedFrom, domain.abstracts; without
	// schemaRead), else as the lambdaORM.yaml says them (with domain.read); null while it is read, [] without it
	const fromDomain = useMemo(() => sourceOfDomain(domain), [domain])
	const [written, setWritten] = useState<any[] | null>(admin ? null : [])
	useEffect(() => {
		if (!domain || fromDomain) return
		if (!admin) { setWritten([]); return }
		let live = true
		// (a port without readSchema, or that fails: nothing is said of the inheritance)
		Promise.resolve().then(() => admin.readSchema(schema)).then(file => {
			if (live) setWritten(sourceEntitiesOf(fromYaml(file.text)))
		}, () => { if (live) setWritten([]) })
		return () => { live = false }
	}, [admin, schema, revision, domain, fromDomain])
	const source: any[] | null = fromDomain ?? written
	const inheritance = useMemo(() => source?.length ? inheritanceOf(source, name) : undefined, [source, name])
	const inherits = !!inheritance?.bases.length
	// where a property or relation comes from: the base that declares it, or the one an own one redefines
	const originOf = (key: 'properties' | 'relations', itemName: string): React.ReactNode => {
		const item = inheritance?.[key].find(i => i.row.name === itemName)
		if (!item) return ''
		if (item.from !== name) return <span className="lw-muted" title={format(m.inheritedHint, { name: item.from })}>{item.from}</span>
		return item.redefines ? <span className="lw-muted">{format(m.redefines, { name: item.redefines })}</span> : ''
	}

	// an abstract one: in domain.abstracts (λORM ≥ 5), completed; else from the lambdaORM.yaml, with what it inherits (no
	// data, no diagram)
	const abstractServed = domain?.abstracts?.find(e => e.name === name)
	const served: EntityInfo | undefined = domain?.entities.find(e => e.name === name) ?? (abstractServed ? { ...abstractServed, abstract: true } : undefined)
	const entity: EntityInfo | undefined = useMemo(() => served ?? (source ? abstractEntityOf(source, name) : undefined), [served, source, name])
	const [section, setSection] = useRecentTab<Section>(entity
		? ['information', 'properties', 'relations', 'keys', 'constraints', entity.abstract ? 'extendedBy' : 'data', ...(served ? ['diagram' as const] : []), ...(admin?.history ? ['history' as const] : [])]
		: [], 'information')
	// another section, all of its rows
	useEffect(() => { setFilter('') }, [section])
	const references = useMemo(() => {
		const map = new Map<string, string>()
		if (!domain) return map
		// an abstract one: what its own relations say (the domain's edges don't have it)
		const of = served || !entity ? domain : { ...domain, entities: [...domain.entities, entity] }
		for (const edge of edgesOf(of)) {
			if (edge.kind === 'relation' && edge.child === name && edge.childField) map.set(edge.childField, `${edge.parent}.${edge.parentField}`)
		}
		return map
	}, [domain, name, served, entity])
	const referencedBy = useMemo(() => domain ? referencesTo(domain, name) : [], [domain, name])
	// an abstract one: the entities that extend it, also through another abstract one (Areas → Located → Audited), by name
	const extendedBy = useMemo(() => {
		if (!entity?.abstract || !source) return []
		const found: { name: string, base: string, abstract: boolean }[] = []
		const seen = new Set([name])
		const down = (base: string) => {
			for (const e of source) {
				if (!basesOf(e.extends).includes(base) || seen.has(e.name)) continue
				seen.add(e.name)
				found.push({ name: e.name, base, abstract: e.abstract === true })
				down(e.name)
			}
		}
		down(name)
		return found.sort((x, y) => x.name.localeCompare(y.name))
	}, [entity, source, name])
	// the variables of its expressions: its properties (colored apart)
	const names = useMemo(() => (entity?.properties ?? []).map(p => p.name), [entity])

	useEffect(() => {
		if (section !== 'data') return
		let live = true
		api.whoami(schema).then(who => { if (live) setCanWrite(who.permissions.includes('write')) }, () => { if (live) setCanWrite(false) })
		return () => { live = false }
	}, [section, schema, api])

	if (error) return <div className={`lw-workbench lw-${theme}`}><div className="lw-notice" role="alert">{error}</div></div>
	if (!domain) return <div className={`lw-workbench lw-${theme}`}><span className="lw-muted">{m.loading}</span></div>
	if (!entity && source === null) return <div className={`lw-workbench lw-${theme}`}><span className="lw-muted">{m.loading}</span></div>
	// not in the domain of the role of who calls: said plainly, with its role and how to go on
	if (!entity) return <NotInRole api={api} schema={schema} name={name} theme={theme} m={q} />

	const keys = new Set(entity.primaryKey ?? [])
	const unique = new Set(entity.uniqueKey ?? [])
	const link = (target: string) => <button className="lw-link" onClick={() => onOpenEntity(schema, target)}>{target}</button>
	const shown = entity.properties?.find(p => p.name === expressionsShown)

	return (
		<div className={`lw-entity-view lw-workbench lw-${theme}`}>
			<div className="lw-header">
				<h2 className="lw-entity-title">{entity.name}</h2>
				<code>/{schema}</code>
				{entity.abstract && <span className="lw-badge">{m.abstract}</span>}
				{entity.view && <span className="lw-badge">{m.viewEntity}</span>}
				{(basesOf(entity.extends)[0] ?? inheritance?.bases[0]) && (() => {
					const base: string = basesOf(entity.extends)[0] ?? inheritance!.bases[0]
					const title = inheritance?.bases.length ? [entity.name, ...inheritance.bases].join(' → ') : undefined
					// its base is shown as an entity too (from the lambdaORM.yaml), when it can be read
					return source?.length
						? <button type="button" className="lw-badge lw-badge-link" title={title} onClick={() => onOpenEntity(schema, base)}>{format(m.extendsEntity, { name: base })}</button>
						: <span className="lw-badge" title={title}>{format(m.extendsEntity, { name: base })}</span>
				})()}
				<span className="lw-spacer" />
				{tracesUrl && <a href={tracesUrl} target="_blank" rel="noopener noreferrer">{a.viewTraces}</a>}
				{!barred && onRemove && <button className="lw-danger" onClick={() => onRemove(schema, entity.name)}>{removeLabel}</button>}
				{!barred && onEdit && <button onClick={() => onEdit(schema, entity.name)}>{editLabel}</button>}
				{!entity.abstract && <button className="lw-primary" onClick={() => onQuery(schema, entity.name)}>{m.queryIt}</button>}
			</div>
			<div className="lw-toolbar" role="tablist" aria-label={entity.name}>
				<InformationTab selected={section === 'information'} onSelect={() => setSection('information')} locale={locale} />
				{([['properties', `${m.properties} (${entity.properties?.length ?? 0})`], ['relations', `${m.relations} (${entity.relations?.length ?? 0})`],
					['keys', m.keysIndexes], ['constraints', `${m.constraints} (${entity.constraints?.length ?? 0})`], ...(entity.abstract ? [['extendedBy', `${m.extendedBy} (${extendedBy.length})`]] : [['data', m.data]]), ...(served ? [['diagram', m.diagram]] : []), ...(admin?.history ? [['history', a.history]] : [])] as [Section, string][]).map(([key, label]) => (
					<button key={key} role="tab" aria-selected={section === key} className={section === key ? 'lw-active' : ''} onClick={() => setSection(key)}>{label}</button>
				))}
			</div>

			{(section === 'properties' || section === 'relations' || section === 'extendedBy') && <BarFilter barOnly value={filter} onChange={setFilter} label={m.searchRows} />}
			{section === 'history' && admin && <HistoryView admin={admin} schema={schema} target={`domain/entities/${entity.name}`} locale={locale} revision={revision} />}
			{section === 'information' && (
				<Information name={entity.name} description={entity.description} locale={locale} facts={[
					[t.kind, entity.abstract ? t.abstractEntity : entity.view ? t.viewEntity : t.entity], [t.schema, `/${schema}`], [t.extends, (inheritance?.bases.length ? inheritance.bases : basesOf(entity.extends)).join(', ')],
					[t.primaryKey, entity.primaryKey?.join(', ')], [t.uniqueKey, entity.uniqueKey?.join(', ')],
					[t.properties, entity.properties?.length ?? 0], [t.relations, namesFact((entity.relations ?? []).map(r => r.name)) ?? 0], [t.indexes, entity.indexes?.length ?? 0], [t.constraints, entity.constraints?.length ?? 0],
					[t.referencedBy, namesFact([...new Set(referencedBy.map(r => r.entity))])], [t.extendedBy, namesFact(extendedBy.map(e => e.name))]
				]} />
			)}
			{section === 'properties' && (
				<div className="lw-view">
					<div className="lw-mapping-bar">
						<label className="lw-mapping-order"><span>{diagramMessagesOf(locale).fieldOrder}</span>
							<select aria-label={diagramMessagesOf(locale).fieldOrder} value={fieldOrder} onChange={e => setFieldOrder(e.target.value as FieldOrder)}>
								<option value="alphabetical">{diagramMessagesOf(locale).fieldOrderAlphabetical}</option>
								<option value="declared">{diagramMessagesOf(locale).fieldOrderDeclared}</option>
							</select>
						</label>
					</div>
					<table className="lw-table lw-form-table">
						<thead><tr><th>#</th><th>{m.name}</th><th>{m.type}</th><th>{m.length}</th><th>{m.required}</th><th>PK</th><th>{m.auto}</th><th>{m.defaultValue}</th><th>{m.references}</th><th>{m.expressions}</th>{inherits && <th>{m.inherited}</th>}</tr></thead>
						<tbody>
							{/* #: its place as declared, whatever the order shown */}
							{orderedProperties((entity.properties ?? []).map((p, i) => ({ ...p, place: i })), fieldOrder).filter(p => rowHas(filter, p.name, p.enum, p.type, references.get(p.name))).map(({ place: i, ...p }) => (
								<tr key={p.name} className={expressionsShown === p.name ? 'lw-active' : undefined}>
									<td className="lw-muted">{i + 1}</td>
									<td className={keys.has(p.name) ? 'lw-pk' : ''}>{p.name}</td>
									<td>{p.enum ? `${p.enum} (enum)` : p.type ?? 'string'}</td>
									<td>{p.length ?? ''}</td>
									<td><Check on={p.required} /></td>
									<td><Check on={keys.has(p.name)} />{unique.has(p.name) ? ' U' : ''}</td>
									<td><Check on={p.autoIncrement} /></td>
									<td><code>{p.default ?? ''}</code></td>
									<td>{references.has(p.name) && link(references.get(p.name)!.split('.')[0])}{references.has(p.name) && <span className="lw-muted">.{references.get(p.name)!.split('.').slice(1).join('.')}</span>}</td>
									<td>{(expressionsOf(p).length > 0 || constraintsOf(entity, p.name).length > 0) && (
										<button type="button" className="lw-link lw-expression-toggle" aria-pressed={expressionsShown === p.name}
											title={[...expressionsOf(p), ...(constraintsOf(entity, p.name).length ? [`${m.constraints} (${constraintsOf(entity, p.name).length})`] : [])].join(', ')}
											onClick={() => setExpressionsShown(expressionsShown === p.name ? undefined : p.name)}>ƒ {m.expression}</button>
									)}</td>
									{inherits && <td>{originOf('properties', p.name)}</td>}
								</tr>
							))}
						</tbody>
					</table>
					{shown && (
						<section className="lw-expression-detail" aria-label={format(m.expressionsOf, { name: shown.name })}>
							<h4>{format(m.expressionsOf, { name: shown.name })}</h4>
							{expressionsOf(shown).map(k => (
								<div key={k} className="lw-expression-item">
									<p className="lw-expression-label"><code>{k}</code>: {m[EXPRESSION_HELP[k]]}</p>
									<ExpressionView expression={shown[k]!} variables={names} />
								</div>
							))}
							{constraintsOf(entity, shown.name).length > 0 && (
								<div className="lw-validations">
									<p className="lw-expression-label"><code>constraints</code>: {m.validationsHint}</p>
									{constraintsOf(entity, shown.name).map((c, i) => (
										<div key={i} className="lw-expression-item">
											<p className="lw-constraint-message">{c.message}</p>
											<ExpressionView expression={c.condition} variables={names} />
										</div>
									))}
								</div>
							)}
						</section>
					)}
				</div>
			)}

			{section === 'extendedBy' && (
				<div className="lw-view">
					{extendedBy.length === 0 ? <p className="lw-muted">{m.none}</p> : (
						<table className="lw-table lw-form-table" aria-label={m.extendedBy}>
							<thead><tr><th>#</th><th>{m.entity}</th><th>{format(m.extendsEntity, { name: '' }).trim()}</th></tr></thead>
							<tbody>
								{extendedBy.filter(e => rowHas(filter, e.name, e.base)).map((e, i) => (
									<tr key={e.name}>
										<td className="lw-muted">{i + 1}</td>
										<td>{link(e.name)}{e.abstract && <> <span className="lw-badge">{m.abstract}</span></>}</td>
										<td>{e.base === name ? <span className="lw-muted">{e.base}</span> : link(e.base)}</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			)}
			{section === 'relations' && (
				<div className="lw-view">
					<h4>{m.relations}</h4>
					{(entity.relations ?? []).length === 0 ? <p className="lw-muted">{m.none}</p> : (
						<table className="lw-table lw-form-table">
							<thead><tr><th>{m.name}</th><th>{m.type}</th><th>{m.entity}</th><th>{m.from}</th><th>{m.to}</th><th>{m.cardinality}</th><th>{m.weak}</th>{inherits && <th>{m.inherited}</th>}</tr></thead>
							<tbody>
								{(entity.relations ?? []).filter(r => rowHas(filter, r.name, r.entity, r.from, r.to)).map(r => (
									<tr key={r.name}><td>{r.name}</td><td>{r.type}</td><td>{link(r.entity)}</td><td>{r.from}</td><td>{r.to}</td><td>{cardinalityOf(r)}</td><td><Check on={r.weak} /></td>{inherits && <td>{originOf('relations', r.name)}</td>}</tr>
								))}
							</tbody>
						</table>
					)}
					<h4>{m.referencedBy}</h4>
					{referencedBy.length === 0 ? <p className="lw-muted">{m.none}</p> : (
						<table className="lw-table lw-form-table">
							<thead><tr><th>{m.entity}</th><th>{m.name}</th><th>{m.type}</th><th>{m.from}</th><th>{m.to}</th><th>{m.cardinality}</th></tr></thead>
							<tbody>
								{referencedBy.filter(x => rowHas(filter, x.entity, x.relation.name, x.relation.from, x.relation.to)).map(({ entity: other, relation: r }) => (
									<tr key={`${other}.${r.name}`}><td>{link(other)}</td><td>{r.name}</td><td>{r.type}</td><td>{r.from}</td><td>{r.to}</td><td>{cardinalityOf(r)}</td></tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			)}

			{section === 'keys' && (
				<div className="lw-view">
					<h4>{m.primaryKey}</h4>
					<p>{entity.primaryKey?.length ? <code>{entity.primaryKey.join(', ')}</code> : <span className="lw-muted">{m.none}</span>}</p>
					<h4>{m.uniqueKey}</h4>
					<p>{entity.uniqueKey?.length ? <code>{entity.uniqueKey.join(', ')}</code> : <span className="lw-muted">{m.none}</span>}</p>
					<h4>{m.indexes}</h4>
					{entity.indexes?.length ? (
						<table className="lw-table lw-form-table"><thead><tr><th>{m.name}</th><th>{m.fields}</th></tr></thead>
							<tbody>{entity.indexes.map(i => <tr key={i.name}><td>{i.name}</td><td><code>{i.fields.join(', ')}</code></td></tr>)}</tbody></table>
					) : <p className="lw-muted">{m.none}</p>}
				</div>
			)}

			{section === 'constraints' && (
				<div className="lw-view">
					<p className="lw-muted">{m.validationsHint}</p>
					{entity.constraints?.length ? (
						<table className="lw-table lw-form-table" aria-label={m.constraints}>
							<thead><tr><th>#</th><th>{m.message}</th><th>{m.condition}</th><th>{m.usesProperties}</th></tr></thead>
							<tbody>
								{entity.constraints.map((c, i) => (
									<tr key={i}>
										<td className="lw-muted">{i + 1}</td>
										<td>{c.message}</td>
										<td className="lw-condition"><ExpressionView expression={c.condition} variables={names} /></td>
										<td>{propertiesIn(c.condition, names).map(n => <code key={n} className="lw-uses">{n}</code>)}</td>
									</tr>
								))}
							</tbody>
						</table>
					) : <p className="lw-muted">{m.none}</p>}
				</div>
			)}

			{section === 'data' && (
				// the data as a backoffice (docs/BACKOFFICE.md): editable with write, exported as CSV, JSON or Excel
				<DataTable api={api} schema={schema} entity={entity} canWrite={canWrite} locale={locale} pageSize={pageSize} />
			)}

			{section === 'diagram' && (
				<DomainDiagram api={api} schema={schema} focus={entity.name} theme={theme} locale={locale} onOpenEntity={onOpenEntity} onQueryText={onQueryText} height="fill" exportName={`${entity.name}-diagram`} fieldOrder={fieldOrder} onFieldOrderChange={setFieldOrder}
					options source={source?.length ? source : undefined} />
			)}
		</div>
	)
}

/** An entity the role of who calls doesn't see (or that doesn't exist): its role, and how to go on */
const NotInRole: React.FC<{ api: QueryApiPort, schema: string, name: string, theme?: 'light' | 'dark', m: ReturnType<typeof messagesOf> }> = ({ api, schema, name, theme = 'light', m }) => {
	const [role, setRole] = useState<string>()
	useEffect(() => {
		let live = true
		Promise.resolve(api.whoami(schema)).then(who => { if (live) setRole(who?.view === 'default' ? 'default.owner' : who?.view) }, () => undefined)
		return () => { live = false }
	}, [api, schema])
	return (
		<div className={`lw-workbench lw-${theme}`}>
			<div className="lw-notice lw-forbidden" role="alert">
				<strong>{m.forbiddenTitle}.</strong> {formatText(role ? m.notInRole : m.notInRoleUnknown, { role: role ?? '', names: name })}
			</div>
		</div>
	)
}
