import React, { useCallback, useMemo, useState } from 'react'
import { QueryApiPort } from '../application/ports'
import { DomainInfo, typeText } from '../domain/diagram'
import { functionsOf, lambdaCompletions } from '../domain/lambdaCompletion'
import { QUERYABLE_DECLARATIONS } from '../infrastructure/monaco/queryableDeclarations.generated'
import {
	emptyWizard, entityNameOf, wizardOf, filterExample, isIncluded, isLabel, joinOf, outputsOf, pathOf, queryOf, tableKeys, tidy, variableOf, WizardEntity, wizardBoxesOf,
	wizardDomainOf, WizardReading, WizardSort, WizardState, withAllFields, withEntity, withField, withoutTable
} from '../domain/queryWizard'
import { FieldOrder, orderedProperties } from '../domain/diagramFields'
import { typeKind } from '../domain/typeKind'
import { wizardMessagesOf } from '../domain/wizardI18n'
import { format, Locale } from '../domain/i18n'
import { CodeEditor } from './CodeEditor'
import { DomainDiagram } from './DomainDiagram'
import { Icons, Modal } from './dialogs'
import { TypeIcon } from './typeIcon'
import type { LayoutPort } from '../infrastructure/elkLayout'

const LAMBDA_FUNCTIONS = functionsOf(QUERYABLE_DECLARATIONS)

export interface QueryWizardProps {
	api: QueryApiPort
	schema: string
	domain: DomainInfo
	/** the wizard as it was left (a query written by it); without it, a new one */
	initial?: WizardState
	/** the entity to start from when there is no wizard yet (the one the query of the tab reads) */
	start?: string
	/** the query of the tab read as a wizard (not written by one, or edited by hand since): it starts there, and tells what it couldn't read */
	reading?: WizardReading
	/** the query of the tab as it is now: edited by hand since the wizard wrote it, updating it replaces it */
	current?: string
	theme?: 'light' | 'dark'
	locale?: string
	onClose: () => void
	onAccept: (state: WizardState, query: string) => void
	/** where the boxes go (ELK by default) */
	layout?: LayoutPort
	/** in a tab of its own (the Workspace), not over the page */
	inline?: boolean
}

/**
 * The query wizard: the tables as in a diagram, each box with only what its table reads (its fields, their labels, its
 * columns, its filter and order; the page in the root); the + of a table adds its related ones, the × takes one out
 * (not the one it starts from). A click on a box chooses it: the form at its side sets what that table reads; the
 * page, only of the root. The query as it is written, with the button Query of the bar.
 */
export const QueryWizard: React.FC<QueryWizardProps> = ({ api, schema, domain, initial, start, reading, current, theme = 'light', locale, onClose, onAccept, layout, inline }) => {
	const m = wizardMessagesOf(locale)
	const names = useMemo(() => domain.entities.map(e => e.name).sort((a, b) => a.localeCompare(b)), [domain])
	// read through wizardOf: a state kept by an IDE before (a wizard tab of a restored session) has the shape before
	const [state, setState] = useState<WizardState>(() => wizardOf(reading?.state) ?? wizardOf(initial) ?? emptyWizard(start && names.includes(start) ? start : names[0] ?? ''))
	const [notice, setNotice] = useState<string>()
	// what of the query of the tab the wizard can't show: told until the wizard starts from another entity
	const [unread, setUnread] = useState<string[]>(() => reading?.unread ?? [])
	// the table whose form is at the side (the root at first), and the query shown under the diagram
	const [selected, setSelected] = useState<string>()
	const [showQuery, setShowQuery] = useState(false)
	// the order of the fields, in the boxes and in the form (an option of the diagram): by name, or as the entity declares them
	const [fieldOrder, setFieldOrder] = useState<FieldOrder>('alphabetical')
	const query = useMemo(() => state.root ? queryOf(state, domain) : '', [state, domain])
	const boxes = useMemo(() => wizardBoxesOf(state, domain), [state, domain])
	// each table a box of its own, named as in the wizard (an entity in several parts of the query: relation/entity)
	const tablesKey = JSON.stringify([state.root, state.tables])
	const drawn = useMemo(() => wizardDomainOf(state, domain), [tablesKey, domain])
	// read again from the tab, the edits are in the wizard: only what it couldn't read is told (unread)
	const edited = !reading && !!initial && current !== undefined && current.trim() !== queryOf(initial, domain).trim()

	const entities = tableKeys(state)
	const chosen = selected && entities.includes(selected) ? selected : state.root
	// the entity of the chosen table (customer/Customers: Customers)
	const entityName = entityNameOf(state, chosen)
	const entityInfo = domain.entities.find(e => e.name === entityName)
	const spec: WizardEntity = state.entities[chosen] ?? {}
	const v = variableOf(state, chosen)
	const outputs = useMemo(() => outputsOf(state, domain, chosen), [state, domain, chosen])
	const keys = new Set(entityInfo?.primaryKey ?? [])

	const addEntities = (added: string[], from?: string) => {
		let next = state
		const refused: string[] = []
		for (const entity of added) {
			const join = joinOf(domain, next, entity, from)
			if (join) next = { ...next, tables: [...next.tables, join] }
			else refused.push(entity)
		}
		setState(next)
		setNotice(refused.length ? format(m.cantJoin, { entity: refused.join(', ') }) : undefined)
	}
	// several boxes selected and removed at once: each one, and those reached from it
	const removeAll = (gone: string[]) => setState(s => {
		const next = gone.reduce(withoutTable, s)
		const keys = new Set(tableKeys(next))
		const positions = next.positions && Object.fromEntries(Object.entries(next.positions).filter(([name]) => keys.has(name)))
		return { ...next, positions }
	})
	const patch = (change: Partial<WizardEntity>) => setState(s => tidy(withEntity(s, chosen, change), domain))

	// an expression of the chosen table is the body of a lambda on its variable: its suggestions as if it were its filter
	const suggest = useCallback((text: string, line: number, column: number) => {
		const lines = text.split('\n')
		const before = [...lines.slice(0, line - 1), (lines[line - 1] ?? '').slice(0, column - 1)].join('\n')
		return lambdaCompletions(`${entityName}.filter(${v} => ${before}`, domain, LAMBDA_FUNCTIONS)
	}, [entityName, v, domain])

	// the labels: a name the result can have, that no other field or column of the table has
	const labelCount = new Map<string, number>()
	for (const o of outputs) labelCount.set(o.label, (labelCount.get(o.label) ?? 0) + 1)
	for (const c of spec.columns ?? []) {
		const label = c.label.trim()
		if (!outputs.some(o => o.kind === 'column' && o.label === label)) labelCount.set(label, (labelCount.get(label) ?? 0) + 1)
	}
	const badLabel = (label: string) => !!label.trim() && (!isLabel(label.trim()) || (labelCount.get(label.trim()) ?? 0) > 1)

	const setLabel = (field: string, label: string) => {
		const labels = { ...spec.labels }
		if (label.trim() && label.trim() !== field) labels[field] = label
		else delete labels[field]
		patch({ labels: Object.keys(labels).length ? labels : undefined })
	}
	const columns = spec.columns ?? []
	const setColumn = (index: number, change: Partial<{ label: string, expression: string }>) => {
		const before = columns[index]
		const next = columns.map((c, i) => i === index ? { ...c, ...change } : c)
		// an order by the column follows its label (not to a field that has it: that order goes)
		const to = change.label?.trim()
		const follows = to !== undefined && !outputs.some(o => o.kind === 'field' && (o.key === to || o.label === to))
		const sort = follows && spec.sort ? spec.sort.map(s => s.column === before.label.trim() ? { ...s, column: to } : s) : spec.sort
		patch({ columns: next, sort })
	}
	const sorts = spec.sort ?? []
	const setSort = (index: number, change: Partial<WizardSort>) => patch({ sort: sorts.map((item, i) => i === index ? { ...item, ...change } : item) })
	const unsorted = outputs.filter(o => !sorts.some(s => s.column === o.key))

	const queryButton = (
		<button type="button" className="lw-tool" aria-pressed={showQuery} aria-label={m.queryButton} title={m.query} onClick={() => setShowQuery(s => !s)}><Icons.query size={18} /></button>
	)

	const body = (
		<>
			<div className="lw-wizard-top">
				<div className="lw-wizard-start">
					<label className="lw-wizard-field">
						<span>{m.startFrom}</span>
						<select aria-label={m.startFrom} value={state.root} onChange={e => { setState(emptyWizard(e.target.value)); setSelected(undefined); setNotice(undefined); setUnread([]) }}>
							{names.map(name => <option key={name} value={name}>{name}</option>)}
						</select>
					</label>
					<span className="lw-hint">{m.tablesHint}</span>
				</div>
			</div>
			<div className="lw-wizard">
				<div className="lw-wizard-diagram">
					{state.root && (
						<DomainDiagram key={state.root} api={api} schema={schema} domain={drawn} theme={theme} locale={locale as Locale | undefined} entities={entities} keep={state.root}
							positions={state.positions} onPositionsChange={positions => setState(s => ({ ...s, positions }))} boxes={boxes} toolbar={queryButton}
							onSelectEntity={setSelected} selection={{ entity: chosen }}
							onAddEntities={addEntities} onRemoveEntity={entity => removeAll([entity])} onRemoveEntities={removeAll} detail="all" fieldOrder={fieldOrder} onFieldOrderChange={setFieldOrder} height="100%" layout={layout} />
					)}
					{notice && <div className="lw-hint lw-error-text" role="status">{notice}</div>}
					{showQuery && (
						<div className="lw-wizard-query">
							<CodeEditor ariaLabel={m.query} language="typescript" theme={theme} value={query} readOnly lambda compact onChange={() => undefined} height="100%" />
						</div>
					)}
				</div>
				<div className="lw-wizard-side">
					{edited && <div className="lw-hint lw-warning-text" role="alert">{m.edited}</div>}
					{unread.length > 0 && (
						<div className="lw-hint lw-warning-text lw-wizard-unread" role="status">
							{m.unread}
							<ul>{unread.map((part, i) => <li key={i}><code>{part}</code></li>)}</ul>
						</div>
					)}
					<div className="lw-wizard-entity">
						<strong>{chosen}</strong>{chosen !== state.root && <code> {pathOf(state, chosen)}</code>}
						<div className="lw-hint">{m.selectHint}</div>
					</div>
					<div className="lw-wizard-field">
						<span>{m.fields}</span>
						<label className="lw-check"><input type="checkbox" aria-label={`${chosen}: ${m.allFields}`} checked={!spec.fields}
							onChange={e => setState(s => withAllFields(s, domain, chosen, e.target.checked))} /> {m.allFields}</label>
						<div className="lw-wizard-fields">
							{orderedProperties(entityInfo?.properties, fieldOrder).map(property => {
								const on = isIncluded(spec, property.name)
								const label = spec.labels?.[property.name] ?? ''
								const bad = on && badLabel(label)
								return (
									<div key={property.name} className="lw-wizard-field-row">
										<input type="checkbox" aria-label={`${chosen}.${property.name}`} checked={on} onChange={e => setState(s => withField(s, domain, chosen, property.name, e.target.checked))} />
										<span className="lw-wizard-type"><TypeIcon kind={typeKind(property.type, { enum: property.enum, key: keys.has(property.name) })} title={typeText({ ...property, note: undefined })} /></span>
										<span className="lw-wizard-name" title={property.name}>{property.name}</span>
										<input aria-label={`${m.fieldLabel} ${chosen}.${property.name}`} placeholder={property.name} value={label} disabled={!on}
											aria-invalid={bad || undefined} title={bad ? m.badLabel : undefined} onChange={e => setLabel(property.name, e.target.value)} />
									</div>
								)
							})}
						</div>
						<div className="lw-hint">{m.fieldsHint}</div>
					</div>
					<div className="lw-wizard-field">
						<span>{m.columns}</span>
						{columns.map((column, index) => (
							<div key={`${chosen}:${index}`} className="lw-wizard-column">
								<div className="lw-option-pair">
									<input aria-label={`${m.columnLabel} ${index + 1}`} placeholder={m.columnLabel} value={column.label}
										aria-invalid={badLabel(column.label) || undefined} title={badLabel(column.label) ? m.badLabel : undefined} onChange={e => setColumn(index, { label: e.target.value })} />
									<button type="button" className="lw-icon" aria-label={`${m.removeColumn} ${index + 1}`} title={m.removeColumn} onClick={() => patch({ columns: columns.filter((_, i) => i !== index) })}>×</button>
								</div>
								<div className="lw-wizard-filter">
									<CodeEditor ariaLabel={`${m.columnExpression} ${index + 1}`} language="typescript" theme={theme} value={column.expression} lambda compact completion={suggest} triggerCharacters={['.']}
										onChange={expression => setColumn(index, { expression })} height={40} />
								</div>
							</div>
						))}
						<button type="button" onClick={() => patch({ columns: [...columns, { label: '', expression: '' }] })}>+ {m.addColumn}</button>
						<div className="lw-hint">{format(m.columnsHint, { v })}</div>
					</div>
					<div className="lw-wizard-field">
						<span>{m.filter}</span>
						<div className="lw-wizard-filter">
							<code aria-hidden="true">{pathOf(state, chosen)}.filter({v} =&gt;</code>
							<CodeEditor key={chosen} ariaLabel={m.filter} language="typescript" theme={theme} value={spec.filter ?? ''} lambda compact completion={suggest} triggerCharacters={['.']}
								onChange={filter => patch({ filter: filter || undefined })} height={80} />
						</div>
						<div className="lw-hint">{chosen === state.root
							? format(m.filterHint, { entity: chosen, example: filterExample(domain, entityName) ?? 'p.id == id' })
							: format(m.includeFilterHint, { v, entity: chosen, example: filterExample(domain, entityName, v) ?? `${v}.id == id` })}</div>
					</div>
					<div className="lw-wizard-field">
						<span>{m.sort}</span>
						{sorts.map((item, index) => (
							<div key={index} className="lw-option-pair">
								<select aria-label={`${m.sort} ${index + 1}`} value={item.column} onChange={e => setSort(index, { column: e.target.value })}>
									{outputs.filter(o => o.key === item.column || !sorts.some(s => s.column === o.key)).map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
								</select>
								<select aria-label={`${m.sort} ${index + 1} · ${m.descending}`} value={item.desc ? 'desc' : 'asc'} onChange={e => setSort(index, { desc: e.target.value === 'desc' })}>
									<option value="asc">{m.ascending}</option>
									<option value="desc">{m.descending}</option>
								</select>
								<button type="button" className="lw-icon" aria-label={m.removeSort} title={m.removeSort} onClick={() => patch({ sort: sorts.filter((_, i) => i !== index) })}>×</button>
							</div>
						))}
						<button type="button" disabled={!unsorted.length} onClick={() => patch({ sort: [...sorts, { column: unsorted[0].key, desc: false }] })}>+ {m.addSort}</button>
						<div className="lw-hint">{m.sortHint}</div>
					</div>
					{chosen === state.root && (
						<div className="lw-wizard-field">
							<span>{m.page}</span>
							<div className="lw-option-pair">
								<input aria-label={m.pageNumber} placeholder={m.pageNumber} inputMode="numeric" value={state.page.number} onChange={e => setState(s => ({ ...s, page: { ...s.page, number: e.target.value } }))} />
								<input aria-label={m.pageSize} placeholder={m.pageSize} inputMode="numeric" value={state.page.size} onChange={e => setState(s => ({ ...s, page: { ...s.page, size: e.target.value } }))} />
							</div>
							<div className="lw-hint">{m.pageHint}</div>
						</div>
					)}
				</div>
			</div>
			<div className="lw-form-actions lw-wizard-actions">
				<button type="button" onClick={onClose}>{m.cancel}</button>
				<button type="button" className="lw-primary" disabled={!state.root} onClick={() => onAccept(state, query)}>{initial ? m.update : m.create}</button>
			</div>
		</>
	)
	// in a tab of its own, or over the page
	return inline
		? <section className={`lw-wizard-tab lw-workbench lw-${theme}`} aria-label={m.title}>{body}</section>
		: <Modal title={m.title} onClose={onClose} theme={theme}>{body}</Modal>
}
