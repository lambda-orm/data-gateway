import React, { useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DiagramPanel } from './DiagramPanel'
import { useRoom } from './useRoom'
import { adminMessagesOf } from '../domain/adminI18n'
import { basesOf, boxSize, DiagramEdge, DomainInfo, edgesOf, EntityInfo, foreignKeysOf, HEADER, hubOf, neighbourhood, Placed, PropertyInfo, RelationInfo, routeOrthogonal, ROW, TYPE_ICON, typeText } from '../domain/diagram'
import { format, Locale, messagesOf } from '../domain/i18n'
import { QueryApiPort, SchemaInfo } from '../application/ports'
import { Arrangement, ARRANGEMENTS, elkLayout, LayoutPort, LayoutResult, Point } from '../infrastructure/elkLayout'
import { HeadersProvider, RestQueryApi } from '../infrastructure/restQueryApi'
import { SchemaSelector } from './QueryWorkbench'
import { Icons, MenuButton, Modal, useInside } from './dialogs'
import { DiagramOutline } from './DiagramOutline'
import { sourceOfDomain } from '../domain/inheritance'
import { useBarViews } from './BarMenu'
import { BarPlaceContext, InBar } from './BarPlace'
import { useBarExports } from './Exports'
import { EntitySearch } from './EntitySearch'
import { namePattern } from '../domain/namePattern'
import { DIAGRAM_FILES, DiagramFile, saveDiagram } from '../infrastructure/diagramFile'
import { areaInSight, boundsOf, FAR, MANY_BOXES, tooLong, touches } from '../domain/diagramView'
import { diagramQuery } from '../domain/queryFormat'
import { DiagramDetail } from '../domain/savedItems'
import { typeKind } from '../domain/typeKind'
import { TypeIcon } from './typeIcon'
import { diagramMessagesOf } from '../domain/diagramI18n'
import { centeredLayout, LineLabel, linesOf, relationText } from '../domain/centeredLayout'
import { FieldOrder, HiddenFields, orderedProperties, showAllFields, showField, shownProperties } from '../domain/diagramFields'

export interface DomainDiagramProps {
	/** URL of the data-gateway (its REST transport); or api */
	baseUrl?: string
	api?: QueryApiPort
	/** Fixed schema; without it, a selector of the ready schemas (the first one at the start) */
	schema?: string
	headers?: HeadersProvider
	theme?: 'light' | 'dark'
	locale?: Locale
	/** A double click on an entity: query it (QueryTabs opens a tab with it) */
	onQuery?: (schema: string, entity: string) => void
	/** A double click on an entity, instead of onQuery (the Workspace opens its form) */
	onOpenEntity?: (schema: string, entity: string) => void
	/** The domain to draw, instead of reading it from api (the query wizard: its tables as entities) */
	domain?: DomainInfo
	/** Only these entities, always (a saved diagram); without it, an entity and its neighbours, or the whole model */
	entities?: string[]
	/** The entity to start on (default: the most connected one) */
	focus?: string
	/** Where the boxes were left; the ones without a place are laid out */
	positions?: Record<string, { x: number, y: number }>
	/** The boxes can be dragged; every move gives all the places (undefined: lay them out again) */
	onPositionsChange?: (positions: Record<string, { x: number, y: number }> | undefined) => void
	/** Where the lines moved by hand have their vertical stretch, by line (editable) */
	bends?: Record<string, number>
	onBendsChange?: (bends: Record<string, number> | undefined) => void
	/** The names of the relations on their lines */
	relationNames?: boolean
	onRelationNamesChange?: (show: boolean) => void
	/**
	 * The descriptions of the entities, properties and relations: in the panel of a box and on hover of the boxes, their
	 * rows and the lines (by default, not shown)
	 */
	descriptions?: boolean
	onDescriptionsChange?: (show: boolean) => void
	/** A × on each box (and the Delete key on the chosen one) takes an entity out of the diagram (editable) */
	onRemoveEntity?: (entity: string) => void
	/** What that × says it does (by default: out of the diagram) */
	removeLabel?: string
	/**
	 * The chosen boxes, kept by who uses it: a click chooses one, Ctrl/Shift+click one more, a rectangle several, without
	 * moving the boxes (the diagram of a source); without it, the boxes of an editable one are chosen here
	 */
	chosenEntities?: string[]
	onChosenEntitiesChange?: (entities: string[]) => void
	/** What can be done with the pointer, under the drawing (by default, that of the diagram) */
	hint?: string
	/** On the right, over the drawing: what is seen or changed of the chosen entity (the diagram of a source) */
	panel?: React.ReactNode
	/** its width is kept by this name */
	panelName?: string
	/** The query that reads what the diagram shows (a button of its bar): the Workspace opens it in a tab */
	onQueryText?: (schema: string, query: string) => void
	/** Several out at once: the selected boxes (Delete, or the button of the bar) */
	onRemoveEntities?: (entities: string[]) => void
	/** The boxes stay where they are when one goes or changes (a model being edited): only a new one lays them out again */
	steady?: boolean
	/** Names only at the start (detail 'name') */
	compact?: boolean
	onCompactChange?: (compact: boolean) => void
	/** What each box shows: all its properties, the keys (PK and FK), the primary key, or its name */
	detail?: DiagramDetail
	onDetailChange?: (detail: DiagramDetail) => void
	/** The order of the fields in the boxes and in the panel of a box: by name (the default), or as the entity (its mapping) declares them */
	fieldOrder?: FieldOrder
	onFieldOrderChange?: (order: FieldOrder) => void
	/** A + on each box that has related tables out of the diagram adds them (editable); from: the box of the + */
	onAddEntities?: (entities: string[], from?: string) => void
	/** Instead of the type of each field, a note (a view, a role: readExp when it has one), by entity and field: none, nothing */
	fieldNotes?: Record<string, Record<string, string>>
	/** What a view or a role says of each entity, in its header (write · readExp · writeExp; filter): none, nothing */
	entityTags?: Record<string, string>
	/**
	 * Other names shown for the entities and their properties (the diagram of a source: its tables and columns); their
	 * names are still their keys, and the search finds both
	 */
	labels?: { entities?: Record<string, string>, fields?: Record<string, Record<string, string>> }
	/**
	 * The entities compared with their database (docs/SOURCE.md §5.1): missing there, or differs, with what differs; by
	 * property, its column missing there or differing
	 */
	marks?: Record<string, { mark: 'missing' | 'differs', differences: string[], fields?: Record<string, { mark: 'missing' | 'differs', text: string }> }>
	/** What brings an entity that isn't named (a view or a role): a pattern (Case*) or childs: Orders, said in its header */
	via?: Record<string, string>
	/** The child entities of one (λORM's childs, docs/VIEWS.md §3): its + offers to choose them all at once */
	childsOf?: (entity: string) => string[]
	/** The query wizard: a check on each field of each box; a click on a field chooses it or leaves it */
	fieldSelection?: { chosen: Record<string, string[]>, onToggle: (entity: string, field: string) => void, onToggleAll?: (entity: string) => void }
	/**
	 * What each box shows instead of the properties of its entity, by entity (the query wizard: the fields it reads with
	 * their labels, its columns, its filter, order and page); the entities not in it show theirs
	 */
	boxes?: Record<string, PropertyInfo[]>
	/** An entity that can't be taken out (the one the wizard starts from) */
	keep?: string
	/** A click on the header of a box (its name), or on a field: what is chosen is shown elsewhere (the form of a role) */
	onSelectEntity?: (entity: string) => void
	onSelectField?: (entity: string, field: string) => void
	/** what is chosen: the box, and its field */
	selection?: { entity: string, field?: string }
	/** Buttons of the application in the bar (Save) */
	toolbar?: React.ReactNode
	/** File name of the exports, without extension */
	exportName?: string
	/** Where the boxes go (ELK by default) */
	layout?: LayoutPort
	/** Height of the drawing; 'fill' (the default): down to the bottom of the window, as it grows or shrinks */
	height?: number | string | 'fill'
	/**
	 * The diagram of an entity (focus): it in the centre, the ones it is related to directly around it, with the names of
	 * the relations; each one can be left out in its options, as the entities it extends (with source)
	 */
	options?: boolean
	/** The entities as the lambdaORM.yaml says them (their extends, the abstract ones): the completed domain has neither */
	source?: EntityInfo[]
	/** The fields each box hides, by entity (a saved diagram); none: every field */
	hiddenFields?: HiddenFields
	/** With it, a box selected opens a panel on the right to choose the fields it shows (editable, by entity) */
	onHiddenFieldsChange?: (hidden: HiddenFields | undefined) => void
}

type Depth = 1 | 2 | 'all'
interface View { x: number, y: number, k: number }

/** The colours are in the drawing (not in CSS): the exported SVG and PNG look the same as the screen */
const PALETTES = {
	light: { canvas: '#f6f7f9', box: '#ffffff', header: '#e8eefc', abstractHeader: '#efe9fb', abstractBorder: '#8b7fb0', border: '#9aa4b2', text: '#1d1f23', muted: '#6b7280', pk: '#b54708', fk: '#2563eb', line: '#7c8594', accent: '#2563eb', missing: '#c62828', differs: '#b54708' },
	dark: { canvas: '#16181d', box: '#1e2128', header: '#263049', abstractHeader: '#2e2942', abstractBorder: '#8f84b8', border: '#4a515c', text: '#e6e8eb', muted: '#9aa1ab', pk: '#f5b971', fk: '#6ea0ff', line: '#7d8590', accent: '#6ea0ff', missing: '#ff7b72', differs: '#f5b971' }
}
const NO_POINTS: Point[] = []
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MARGIN = 24
/** The steps in which the drawing of many boxes grows with its view */
const STEP = 512
/** The smallest zoom where the properties can be read */
const READABLE = 0.75
/** The smallest one where the names of the entities around another can */
const LEGIBLE = 0.45
/** More entities than these around one: their boxes start with their names only */
const MANY = 16

/** Where a cardinality goes: just off the end of the line, above it */
const labelAt = (from: Point, toward: Point): Point => {
	const dx = toward.x - from.x
	const dy = toward.y - from.y
	const length = Math.hypot(dx, dy) || 1
	return { x: from.x + (dx / length) * 12 + (dy / length) * 8, y: from.y + (dy / length) * 12 - (dx / length) * 8 + 4 }
}

/** Where the icon of the type of a row goes (after its PK / FK, or its check), and where its name goes, after it */
const ICON_X = 22
const NAME_X = ICON_X + TYPE_ICON + 2

/** The icon of the type of a property, before its name (its whole type on hover); none for what a view or a role says */
const TypeCell: React.FC<{ property: PropertyInfo, isKey: boolean, x: number, y: number, color: string }> = ({ property, isKey, x, y, color }) => property.note !== undefined
	? null
	: <TypeIcon kind={typeKind(property.type, { enum: property.enum, key: isKey })} title={typeText(property)} x={x} y={y - 11} size={TYPE_ICON - 2} color={color} />

/** What a view or a role says of a property, as text at the right of its row */
const NoteCell: React.FC<{ property: PropertyInfo, right: number, y: number, color: string }> = ({ property, right, y, color }) => property.note !== undefined
	? <text x={right} y={y} textAnchor="end" fill={color}>{property.note}</text>
	: null

/** the same to draw: a place or a set of names made again with the same content is no change */
const sameValue = (a: unknown, b: unknown): boolean => {
	if (Object.is(a, b)) return true
	if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every(x => b.has(x))
	return false
}
const sameProps = (before: object, after: object): boolean => {
	const keys = new Set([...Object.keys(before), ...Object.keys(after)])
	for (const key of keys) {
		const a = (before as Record<string, unknown>)[key]
		const b = (after as Record<string, unknown>)[key]
		if (key === 'at' ? (a as Point).x !== (b as Point).x || (a as Point).y !== (b as Point).y : !sameValue(a, b)) return false
	}
	return true
}

/** The properties of a box seen from far: each one a stroke as long as its name (and its tag), all in one element */
const farRows = (entity: EntityInfo): string => (entity.properties ?? []).map((p, i) => `M${NAME_X},${HEADER + 13 + i * ROW}h${Math.round((p.label ?? p.name).length * 7)}`).join('')

/** An entity; drawn again only when something of it changes (sameProps): moving or zooming the view doesn't */
const Box = React.memo<{
	entity: EntityInfo, at: Point, /** seen from far: its rows as strokes */ far?: boolean, compact: boolean, focused: boolean, foreignKeys?: Set<string>, colors: typeof PALETTES.light
	onClick: (e: React.MouseEvent) => void, onDoubleClick: () => void, onPointerDown?: (e: React.PointerEvent) => void
	/** A × in the title that takes the box out of the diagram */
	onRemove?: () => void, removeLabel?: string
	/** A + in the title that adds its related tables out of the diagram */
	onAddRelated?: () => void, addRelatedLabel?: string
	/** the fields chosen (the wizard), and a click on a field */
	chosen?: Set<string>, onToggleField?: (field: string) => void
	/** the check of the title: every field (no map), and a click on it */
	allChosen?: boolean, onToggleAll?: () => void, allLabel?: string
	/** a click on the name of the box, or on a field (its check still chooses it), and the field chosen */
	onSelect?: () => void, onSelectField?: (field: string) => void, selectedField?: string
	/** the descriptions of the entity and of its properties on hover */
	descriptions?: boolean
}>(({ entity, at, far, compact, focused, foreignKeys, colors, onClick, onDoubleClick, onPointerDown, onRemove, removeLabel, onAddRelated, addRelatedLabel, chosen, onToggleField, allChosen, onToggleAll, allLabel, onSelect, onSelectField, selectedField, descriptions }) => {
	const { width, height } = boxSize(entity, compact, !!onToggleAll)
	const keys = new Set(entity.primaryKey ?? [])
	// an abstract one (no table, only what others extend): its own header, a dashed border, «abstract»
	const abstract = !!entity.abstract
	const header = abstract ? colors.abstractHeader : colors.header
	const marked = entity.mark === 'missing' ? colors.missing : entity.mark === 'differs' ? colors.differs : undefined
	const border = focused ? colors.accent : marked ?? (abstract ? colors.abstractBorder : colors.border)
	// brought by a pattern or by childs, not named: a dashed border too, and what brings it in its header; missing in its
	// database too (docs/SOURCE.md §5.1)
	const dash = abstract || entity.via || entity.mark === 'missing' ? '5 3' : undefined
	const shownName = entity.label ?? entity.name
	return (
		<g transform={`translate(${at.x},${at.y})`} className={`lw-entity ${abstract ? 'lw-abstract' : ''} ${onPointerDown ? 'lw-movable' : ''}`} data-entity={entity.name} onClick={onClick} onDoubleClick={onDoubleClick} onPointerDown={onPointerDown}>
			<title>{abstract ? `${entity.name} (abstract)` : entity.via ? `${entity.name} (${entity.via})` : entity.label && entity.label !== entity.name ? `${entity.label} (${entity.name})` : entity.name}{entity.markText ? `\n${entity.markText}` : ''}{descriptions && entity.description ? `\n${entity.description}` : ''}</title>
			<rect width={width} height={height} rx={6} fill={colors.box} stroke={border} strokeWidth={focused || marked ? 2 : 1} strokeDasharray={dash} />
			<rect width={width} height={HEADER} rx={6} fill={header} />
			{!compact && <rect y={HEADER - 6} width={width} height={6} fill={header} />}
			{!compact && <line x1={0} x2={width} y1={HEADER} y2={HEADER} stroke={colors.border} />}
			<rect width={width} height={height} rx={6} fill="none" stroke={border} strokeWidth={focused || marked ? 2 : 1} strokeDasharray={dash} />
			{onToggleAll && (
				<g role="checkbox" aria-checked={!!allChosen} aria-label={`${entity.name}: ${allLabel ?? 'all properties'}`} className="lw-field-row"
					onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onToggleAll() }} onDoubleClick={e => e.stopPropagation()}>
					<title>{allLabel}</title>
					<rect x={9} y={7} width={12} height={12} rx={2} fill={allChosen ? colors.accent : colors.box} stroke={allChosen ? colors.accent : colors.border} />
					{allChosen && <path d="M11.5 13l2.5 2.5 4.5 -5" fill="none" stroke="#fff" strokeWidth={1.8} />}
				</g>
			)}
			{onSelect && <rect className="lw-box-header" role="button" aria-label={`${entity.name}: header`} x={onToggleAll ? 26 : 0} y={0} width={width - (onToggleAll ? 26 : 0) - (onAddRelated ? 44 : 24)} height={HEADER} fill="transparent" onClick={() => onSelect()} />}
			<text x={onToggleAll ? 28 : 10} y={17} fontFamily={SANS} fontSize={13} fontWeight={700} fontStyle={entity.abstract ? 'italic' : undefined} fill={colors.text} pointerEvents={onSelect ? 'none' : undefined}>
				{entity.mark && <tspan className={`lw-entity-mark lw-mark-${entity.mark}`} fill={marked}>{entity.mark === 'missing' ? '⊖ ' : '△ '}</tspan>}
				{shownName}{basesOf(entity.extends).length > 0 && <tspan fill={colors.muted} fontWeight={400}> : {basesOf(entity.extends).join(', ')}</tspan>}
				{abstract && <tspan fill={colors.abstractBorder} fontWeight={400} fontStyle="normal" fontSize={10}> «abstract»</tspan>}
				{entity.tags && <tspan className="lw-entity-tags" fill={colors.accent} fontWeight={400} fontSize={10}> {entity.tags}</tspan>}
				{entity.via && <tspan className="lw-entity-via" fill={colors.muted} fontWeight={400} fontStyle="italic" fontSize={11}> ‹{entity.via}›</tspan>}
			</text>
			{!compact && far && <path d={farRows(entity)} stroke={colors.muted} strokeOpacity={0.55} strokeWidth={5} fill="none" />}
			{!compact && !far && (entity.properties ?? []).map((property, i) => {
				const y = HEADER + 4 + i * ROW + 13
				// on hover: what the source says of it, and its description
				const hover = [property.markText, descriptions ? property.description : undefined].filter(Boolean).join('\n')
				const tag = keys.has(property.name) ? 'PK' : foreignKeys?.has(property.name) ? 'FK' : ''
				if (onToggleField) {
					// the wizard: a check instead of the tag (a key keeps its colour), the whole row chooses it
					const on = chosen?.has(property.name) ?? false
					const picked = selectedField === property.name
					// with onSelectField, the row chooses the field to see it elsewhere, and its check takes it or leaves it
					return (
						<g key={property.name} fontFamily={MONO} fontSize={12} role={onSelectField ? 'button' : 'checkbox'} aria-checked={onSelectField ? undefined : on} aria-pressed={onSelectField ? picked : undefined} aria-label={`${entity.name}.${property.name}`} className="lw-field-row"
							onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); if (onSelectField) onSelectField(property.name); else onToggleField(property.name) }} onDoubleClick={e => e.stopPropagation()}>
							{hover && <title>{hover}</title>}
							<rect x={1} y={y - 13} width={width - 2} height={ROW} fill={picked ? colors.accent : on ? colors.accent : 'transparent'} fillOpacity={picked ? 0.3 : on ? 0.14 : 0} />
							<g role={onSelectField ? 'checkbox' : undefined} aria-checked={onSelectField ? on : undefined} aria-label={onSelectField ? `${entity.name}.${property.name} ✓` : undefined}
								onClick={onSelectField ? e => { e.stopPropagation(); onToggleField(property.name) } : undefined}>
								<rect x={9} y={y - 10} width={12} height={12} rx={2} fill={on ? colors.accent : colors.box} stroke={on ? colors.accent : colors.border} />
								{on && <path d={`M11.5 ${y - 4}l2.5 2.5 4.5 -5`} fill="none" stroke="#fff" strokeWidth={1.8} />}
							</g>
							<TypeCell property={property} isKey={keys.has(property.name)} x={ICON_X + 4} y={y} color={colors.muted} />
							<text x={NAME_X + 4} y={y} fill={tag === 'PK' ? colors.pk : tag === 'FK' ? colors.fk : colors.text} fontWeight={property.required ? 700 : 400}>{property.label ?? property.name}</text>
							<NoteCell property={property} right={width - 8} y={y} color={colors.muted} />
						</g>
					)
				}
				return (
					<g key={property.name} fontFamily={MONO} fontSize={12} data-field={property.name}>
						{hover && <title>{hover}</title>}
						{tag && <text x={8} y={y} fontSize={9} fontWeight={700} fill={tag === 'PK' ? colors.pk : colors.fk}>{tag}</text>}
						<TypeCell property={property} isKey={keys.has(property.name)} x={ICON_X} y={y} color={colors.muted} />
						<text x={NAME_X} y={y} fill={foreignKeys?.has(property.name) ? colors.fk : colors.text} fontWeight={property.required ? 700 : 400}>{property.label ?? property.name}</text>
						<NoteCell property={property} right={width - 8} y={y} color={colors.muted} />
						{/* what the source has of it (missing, differs): at the right of its row */}
						{property.mark && <text x={width - 8} y={y} fontSize={10} textAnchor="end" className={`lw-field-mark lw-mark-${property.mark}`} fill={property.mark === 'missing' ? colors.missing : colors.differs}>{property.mark === 'missing' ? '⊖' : '△'}</text>}
					</g>
				)
			})}
			{onAddRelated && (
				<g className="lw-box-remove lw-box-add" role="button" aria-label={`${addRelatedLabel ?? 'add related'} ${entity.name}`} transform={`translate(${width - (onRemove ? 40 : 20)},4)`}
					onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onAddRelated() }} onDoubleClick={e => e.stopPropagation()}>
					<title>{addRelatedLabel}</title>
					<rect width={16} height={16} rx={3} fill={colors.box} stroke={colors.border} />
					<path d="M8 4v8M4 8h8" stroke={colors.accent} strokeWidth={1.8} />
				</g>
			)}
			{onRemove && (
				<g className="lw-box-remove" role="button" aria-label={`${removeLabel ?? 'remove'} ${entity.name}`} transform={`translate(${width - 20},4)`}
					onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onRemove() }} onDoubleClick={e => e.stopPropagation()}>
					<title>{removeLabel}</title>
					<rect width={16} height={16} rx={3} fill={colors.box} stroke={colors.border} />
					<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke={colors.muted} strokeWidth={1.6} />
				</g>
			)}
		</g>
	)
}, sameProps)
Box.displayName = 'Box'

/**
 * A button of the bar (an icon, its name as tooltip) that opens a small form below it: a click outside it or Esc closes
 * it. active: what it sets is not the default (a dot on the icon).
 */
const ToolForm: React.FC<{ label: string, icon: React.ReactNode, open: boolean, setOpen: (open: boolean) => void, active?: boolean, activeLabel?: string, children: React.ReactNode }> = ({ label, icon, open, setOpen, active, activeLabel, children }) => {
	const ref = useRef<HTMLSpanElement>(null)
	const form = useRef<HTMLDivElement>(null)
	useInside(form, open)
	useEffect(() => {
		if (!open) return
		const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
		document.addEventListener('pointerdown', away)
		return () => document.removeEventListener('pointerdown', away)
	}, [open, setOpen])
	const title = active && activeLabel ? `${label} (${activeLabel})` : label
	return (
		<span ref={ref} className="lw-tool-form">
			<button type="button" className={`lw-tool${active ? ' lw-tool-on' : ''}`} aria-label={label} title={title} aria-haspopup="dialog" aria-expanded={open}
				data-active={active ? '' : undefined} onClick={() => setOpen(!open)}>
				{icon}{active && <span className="lw-tool-dot" aria-hidden="true" />}
			</button>
			{open && (
				<div ref={form} className="lw-popover" role="dialog" aria-label={label} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
					{children}
				</div>
			)}
		</span>
	)
}

/** The longest stretch of a line: where its name goes */
const middleOf = (points: Point[]): Point => {
	let best = { x: points[0].x, y: points[0].y }
	let length = -1
	for (let i = 1; i < points.length; i++) {
		const l = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
		if (l > length) { length = l; best = { x: (points[i].x + points[i - 1].x) / 2, y: (points[i].y + points[i - 1].y) / 2 } }
	}
	return best
}

/** A relation; drawn again only when something of it changes, as a box */
const Line = React.memo<{
	edge: DiagramEdge, points: Point[], /** seen from far: without its ends */ far?: boolean, highlighted: boolean, colors: typeof PALETTES.light, showName?: boolean
	/** Where its name goes (its middle, by default) */
	nameAt?: LineLabel
	/** The descriptions of its relations on hover */
	descriptions?: boolean
	/** The line can be dragged sideways (and a double click puts it back) */
	onPointerDown?: (e: React.PointerEvent) => void, onReset?: () => void
}>(({ edge, points, far, highlighted, colors, showName, nameAt, descriptions, onPointerDown, onReset }) => {
	if (points.length < 2) return null
	const d = points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ')
	const stroke = highlighted ? colors.accent : colors.line
	const first = points[0]
	const last = points[points.length - 1]
	const title = edge.kind === 'extends'
		? `${edge.child} extends ${edge.parent}`
		: `${edge.names.join(', ')}\n${edge.parent}.${edge.parentField} 1 — ${edge.childCardinality} ${edge.child}.${edge.childField}` +
			(descriptions && edge.descriptions ? Object.entries(edge.descriptions).map(([name, text]) => `\n${name}: ${text}`).join('') : '')
	if (edge.kind === 'extends') {
		// a hollow triangle at the parent, as in a class diagram
		const next = points[1]
		const angle = Math.atan2(next.y - first.y, next.x - first.x)
		const tip = (a: number, r: number) => `${first.x + Math.cos(angle + a) * r},${first.y + Math.sin(angle + a) * r}`
		return (
			<g data-edge={edge.id}>
				<title>{title}</title>
				<path d={d} fill="none" stroke={stroke} strokeWidth={highlighted ? 2 : 1.2} strokeDasharray="6 4" />
				<polygon points={`${first.x},${first.y} ${tip(0.45, 12)} ${tip(-0.45, 12)}`} fill={colors.box} stroke={stroke} />
			</g>
		)
	}
	const one = labelAt(first, points[1])
	const many = labelAt(last, points[points.length - 2])
	return (
		<g data-edge={edge.id}>
			<title>{title}</title>
			<path d={d} fill="none" stroke={stroke} strokeWidth={highlighted ? 2 : 1.2} />
			{onPointerDown && <path d={d} fill="none" stroke="transparent" strokeWidth={10} className="lw-line-handle" onPointerDown={onPointerDown} onDoubleClick={onReset} />}
			{!far && <circle cx={last.x} cy={last.y} r={2.5} fill={stroke} />}
			{showName && !far && (() => {
				const middle = nameAt ? undefined : middleOf(points)
				const at = nameAt ?? { x: middle!.x + 4, y: middle!.y - 4, anchor: 'start' as const }
				return <text x={at.x} y={at.y} textAnchor={at.anchor} fontFamily={SANS} fontSize={11} fill={stroke} stroke={colors.canvas} strokeWidth={4} paintOrder="stroke" className="lw-line-name">{relationText(edge)}</text>
			})()}
			{!far && <text x={one.x} y={one.y} fontFamily={SANS} fontSize={11} fontWeight={700} fill={stroke} textAnchor="middle">1</text>}
			{!far && <text x={many.x} y={many.y} fontFamily={SANS} fontSize={11} fontWeight={700} fill={stroke} textAnchor="middle">{edge.childCardinality}</text>}
		</g>
	)
}, sameProps)
Line.displayName = 'Line'

/**
 * The domain of a schema as a diagram (classes / entity-relationship): a box per entity with its properties, types,
 * primary (PK) and foreign (FK) keys, required ones in bold; a line per relation with its cardinality (1 — N), dashed
 * for an inheritance. It starts on the most connected entity and its neighbours (the whole model can be drawn too);
 * click centres on an entity, double click queries it, the wheel zooms, dragging moves; SVG and PNG export.
 */
export const DomainDiagram: React.FC<DomainDiagramProps> = props => {
	const { schema: fixedSchema, theme = 'light', locale, onQuery, onOpenEntity, layout = elkLayout, height = 'fill', entities: only, positions, onPositionsChange, toolbar } = props
	// the boxes of the wizard have a check in their title (every field)
	const checks = !!props.fieldSelection?.onToggleAll
	const editable = onPositionsChange !== undefined
	const m = messagesOf(locale)
	const d = diagramMessagesOf(locale)
	const colors = PALETTES[theme]
	const api = useMemo(() => props.api ?? new RestQueryApi(props.baseUrl ?? '', props.headers), [props.api, props.baseUrl, props.headers])
	const [schemas, setSchemas] = useState<SchemaInfo[]>([])
	const [schema, setSchema] = useState<string | undefined>(fixedSchema)
	const [loaded, setDomain] = useState<DomainInfo>()
	// the options of the diagram of an entity: its related entities, and the entities it extends
	const [related, setRelated] = useState(true)
	const [extended, setExtended] = useState(true)
	// the entities as written: given (the lambdaORM.yaml), else from the completed domain (λORM ≥ 5: extends,
	// inheritedFrom, domain.abstracts)
	const source = useMemo<EntityInfo[] | undefined>(() => props.source ?? sourceOfDomain(loaded), [props.source, loaded])
	const extending = !!props.options && extended && !!source?.length
	// what is drawn: the domain, and with the entities it extends, the extends of each one and the abstract ones (their own
	// properties; their relations are drawn from the entities that have them)
	const domain = useMemo<DomainInfo | undefined>(() => {
		if (!loaded || !extending) return loaded
		const written = new Map(source!.map(e => [e.name, e]))
		const entities: EntityInfo[] = loaded.entities.map(e => written.get(e.name)?.extends ? { ...e, extends: written.get(e.name)!.extends } : e)
		const names = new Set(entities.map(e => e.name))
		for (const e of source!) {
			if (e.abstract && !names.has(e.name)) entities.push({ ...e, properties: (e.properties ?? []).map(p => ({ ...p, type: p.type ?? 'string' })), relations: [] })
		}
		return { ...loaded, entities }
	}, [loaded, extending, source])
	const [error, setError] = useState<string>()
	// the entities a saved diagram (or a view, a role) names that the role of who calls doesn't see: said, with its role
	const missing = useMemo(() => {
		if (!only || !loaded) return []
		const seen = new Set([...loaded.entities.map(e => e.name), ...(loaded.abstracts ?? []).map(e => e.name)])
		return only.filter(name => !seen.has(name))
	}, [only?.join('\n'), loaded])
	const [roleName, setRoleName] = useState<string>()
	useEffect(() => {
		if (!missing.length || schema === undefined) return
		let live = true
		Promise.resolve(api.whoami(schema)).then(who => { if (live) setRoleName(who?.view === 'default' ? 'default.owner' : who?.view) }, () => undefined)
		return () => { live = false }
	}, [missing.length, schema, api])
	const [focus, setFocus] = useState<string>()
	const [depth, setDepth] = useState<Depth>(1)
	// the places while a box is dragged (the saved ones come back in positions)
	const [moving, setMoving] = useState<Record<string, { x: number, y: number }>>()
	const [movingBends, setMovingBends] = useState<Record<string, number>>()
	const lineDrag = useRef<{ id: string, all: Record<string, number>, moved: boolean }>()
	const [namesState, setNamesState] = useState(props.relationNames ?? !!props.options)
	const relationNames = props.relationNames ?? namesState
	const setRelationNames = (value: boolean) => { setNamesState(value); props.onRelationNamesChange?.(value) }
	const [descriptionsState, setDescriptionsState] = useState(props.descriptions ?? false)
	const descriptions = props.descriptions ?? descriptionsState
	const setDescriptions = (value: boolean) => { setDescriptionsState(value); props.onDescriptionsChange?.(value) }
	const [fieldOrderState, setFieldOrderState] = useState<FieldOrder>(props.fieldOrder ?? 'alphabetical')
	const fieldOrder = props.fieldOrder ?? fieldOrderState
	const setFieldOrder = (value: FieldOrder) => { setFieldOrderState(value); props.onFieldOrderChange?.(value) }
	const boxDrag = useRef<{ name: string, x: number, y: number, from: { x: number, y: number }, all: Record<string, { x: number, y: number }>, moved: boolean, group: string[], starts: Record<string, { x: number, y: number }> }>()
	const [laid, setLaid] = useState<LayoutResult>()
	const [drawing, setDrawing] = useState(false)
	// every box drawn, for what is exported; else, of a large diagram, those in sight
	const [whole, setWhole] = useState(false)
	const [size, setSize] = useState({ width: 0, height: 0 })
	const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
	// the outline of the drawing: hidden until its button shows it
	const [outline, setOutline] = useState(false)
	const viewport = useRef<HTMLDivElement>(null)
	const svg = useRef<SVGSVGElement>(null)
	const pendingFit = useRef(false)
	// the view the last fit gave: while it is still the one seen (not zoomed nor moved), a new size fits again
	const fitted = useRef<View>()
	const drag = useRef<{ x: number, y: number, view: View, moved: boolean }>()
	// the boxes selected (editable): moved together, removed together
	const [selectedHere, setSelectedHere] = useState<Set<string>>(new Set())
	const chooses = !!props.onChosenEntitiesChange
	const barred = useContext(BarPlaceContext) !== undefined && fixedSchema !== undefined
	const selectable = editable || chooses
	const selected = useMemo(() => chooses ? new Set(props.chosenEntities ?? []) : selectedHere, [chooses, props.chosenEntities, selectedHere])
	const setSelected = (next: Set<string> | ((now: Set<string>) => Set<string>)) => {
		if (chooses) props.onChosenEntitiesChange!([...(typeof next === 'function' ? next(selected) : next)])
		else setSelectedHere(next)
	}
	// what dragging the background does: move the drawing, or select the boxes it encloses (Shift: select with any)
	const [tool, setTool] = useState<'move' | 'select'>('move')
	const [band, setBand] = useState<{ x0: number, y0: number, x1: number, y1: number, add: boolean }>()
	const clickTimer = useRef<ReturnType<typeof setTimeout>>()
	// 'fill': the height from the top of the drawing to the bottom of the window (again when the window or the page change)
	const fillHeight = useRoom(viewport, 320, height === 'fill')
	// the boxes the drawing was last fitted to
	const fittedIds = useRef<string>()
	// how the boxes are arranged, and an arrangement just chosen (its places replace those moved by hand)
	const [arrange, setArrange] = useState<Arrangement | 'centered'>(props.options ? 'centered' : 'layered')
	const arranged = useRef(false)
	// nobody chose how: a large model that in layers is too long goes in a grid
	const chosenArrange = useRef(false)
	const [packed, setPacked] = useState(false)
	const [arrangeAgain, setArrangeAgain] = useState(0)

	useEffect(() => {
		if (fixedSchema !== undefined) { setSchema(fixedSchema); return }
		api.schemas().then(all => {
			const ready = all.filter(s => s.status === 'ready')
			setSchemas(ready)
			setSchema(current => current ?? ready[0]?.path)
		}, e => setError(e?.message ?? String(e)))
	}, [api, fixedSchema])

	// given: drawn as it changes (what was laid out stays)
	useEffect(() => { if (props.domain) { setDomain(props.domain); setError(undefined) } }, [props.domain])
	useEffect(() => {
		if (schema === undefined || props.domain) return
		if (!api.domain) { setError(m.noDomain); return }
		let live = true
		setDomain(undefined)
		setLaid(undefined)
		fittedIds.current = undefined
		setError(undefined)
		api.domain(schema).then(d => { if (live) { setDomain({ entities: d.entities ?? [], enums: d.enums ?? [] }) } }, e => { if (live) setError(`${e?.name ?? 'Error'}: ${e?.message ?? e}`) })
		return () => { live = false }
	}, [api, schema, !props.domain])

	const edges = useMemo(() => domain ? edgesOf(domain) : [], [domain])
	const foreignKeys = useMemo(() => foreignKeysOf(edges), [edges])
	useEffect(() => { if (domain) setFocus(props.focus && domain.entities.some(e => e.name === props.focus) ? props.focus : only?.[0] ?? hubOf(domain, edges)) }, [domain, edges, props.focus])

	const onlyKey = only?.join('\n')
	const visible = useMemo(() => {
		if (!domain) return new Set<string>()
		if (only) return new Set(only)
		if (!props.options) return neighbourhood(domain, edges, focus, depth)
		// the related ones by their relations (an inheritance would bring every other entity of the same base)
		const shown = related ? neighbourhood(domain, edges.filter(e => e.kind === 'relation'), focus, depth) : new Set(focus ? [focus] : [])
		if (extending) {
			const byName = new Map(domain.entities.map(e => [e.name, e]))
			// every base of it (with more than its neighbours, of each one), and theirs (one or several each, λORM ≥ 5)
			const pending = depth === 1 && focus ? [focus] : [...shown]
			while (pending.length) {
				for (const base of basesOf(byName.get(pending.pop()!)?.extends)) if (byName.has(base) && !shown.has(base)) { shown.add(base); pending.push(base) }
			}
		}
		return shown
		// only changes by its content
	}, [domain, edges, focus, depth, onlyKey, props.options, related, extending])
	const [detailState, setDetailState] = useState<DiagramDetail | undefined>(props.detail ?? (props.compact ? 'name' : props.options ? undefined : 'all'))
	// the diagram of an entity, until it is chosen: the keys, what relates them; only the names when they are many
	const detailHere: DiagramDetail = detailState ?? (visible.size > MANY ? 'name' : 'keys')
	const detail: DiagramDetail = props.detail ?? (props.compact !== undefined && !props.onDetailChange ? (props.compact ? 'name' : (detailHere === 'name' ? 'all' : detailHere)) : detailHere)
	const compact = detail === 'name'
	const setDetail = (value: DiagramDetail) => { setDetailState(value); props.onDetailChange?.(value); props.onCompactChange?.(value === 'name') }
	// what a box shows of its entity: its keys only (PK, and FK), or all its properties
	// the entities a pattern typed in the search finds (case*, *case*), and the properties the filter of properties finds
	// both applied by the form of the filter (its Apply), typed there first
	const [entityFilter, setEntityFilter] = useState('')
	const [propertyFilter, setPropertyFilter] = useState('')
	const [filtering, setFiltering] = useState<{ entities: string, properties: string }>()
	const openFilter = useCallback((open: boolean) => setFiltering(open ? { entities: entityFilter, properties: propertyFilter } : undefined), [entityFilter, propertyFilter])
	const [optionsOpen, setOptionsOpen] = useState(false)
	// the fields each box hides (a saved diagram): by its content
	const hiddenKey = JSON.stringify(props.hiddenFields ?? null)
	const detailed = useCallback((e: EntityInfo): EntityInfo => {
		const kept = { ...e, properties: orderedProperties(shownProperties(e.properties, props.hiddenFields?.[e.name]), fieldOrder) }
		const shown = detail === 'all' || detail === 'name'
			? kept
			: { ...kept, properties: kept.properties.filter(p => (e.primaryKey ?? []).includes(p.name) || (detail === 'keys' && !!foreignKeys.get(e.name)?.has(p.name))) }
		if (!propertyFilter.trim()) return shown
		const keep = namePattern(propertyFilter)
		return { ...shown, properties: (shown.properties ?? []).filter(p => keep(p.name)) }
	}, [detail, foreignKeys, propertyFilter, hiddenKey, fieldOrder])
	// what a view or a role says of the boxes, by its content (a new object of the same content draws nothing again)
	const viaKey = JSON.stringify(props.via ?? null)
	const notesKey = JSON.stringify(props.fieldNotes ?? null)
	const tagsKey = JSON.stringify(props.entityTags ?? null)
	const labelsKey = JSON.stringify(props.labels ?? null)
	const marksKey = JSON.stringify(props.marks ?? null)
	const boxesKey = JSON.stringify(props.boxes ?? null)
	// what a box shows: the properties given for it (the wizard), else those of its entity
	const boxed = useCallback((e: EntityInfo): EntityInfo => props.boxes?.[e.name] ? { ...e, properties: props.boxes[e.name] } : e, [boxesKey])
	const visibleKey = [...visible].join('\n')
	const entityKeep = useMemo(() => namePattern(entityFilter), [entityFilter])
	// a pattern in the model (not fixed entities): every entity of the domain it finds, not only the neighbours
	// the search finds an entity by its name or by the one shown (its table)
	const shownEntities = useMemo(() => domain?.entities.filter(e => (entityFilter && !only ? true : visible.has(e.name)) && (entityKeep(e.name) || (!!props.labels?.entities?.[e.name] && entityKeep(props.labels.entities[e.name])))).map(boxed).map(detailed).map(e => ({
		...e,
		...(props.labels?.entities?.[e.name] ? { label: props.labels.entities[e.name] } : {}),
		...(props.marks?.[e.name] ? { mark: props.marks[e.name].mark, markText: props.marks[e.name].differences.join('\n') } : {}),
		...(props.via?.[e.name] ? { via: props.via[e.name] } : {}),
		...(props.entityTags?.[e.name] ? { tags: props.entityTags[e.name] } : {}),
		...(props.fieldNotes || props.labels?.fields?.[e.name] || props.marks?.[e.name]?.fields
			? {
					properties: (e.properties ?? []).map(p => ({
						...p,
						...(props.fieldNotes ? { note: props.fieldNotes[e.name]?.[p.name] ?? '' } : {}),
						...(props.labels?.fields?.[e.name]?.[p.name] ? { label: props.labels.fields[e.name][p.name] } : {}),
						...(props.marks?.[e.name]?.fields?.[p.name] ? { mark: props.marks[e.name].fields![p.name].mark, markText: props.marks[e.name].fields![p.name].text } : {})
					}))
				}
			: {})
	})) ?? [], [domain, visibleKey, detailed, viaKey, notesKey, tagsKey, labelsKey, marksKey, entityKeep, onlyKey, boxed])
	// the related tables of each entity not in the diagram yet, with what relates them (relations, an inheritance)
	const outside = useMemo(() => {
		const map = new Map<string, Map<string, string[]>>()
		const add = (a: string, b: string, how: string) => {
			if (visible.has(b) || a === b) return
			const of = map.get(a) ?? map.set(a, new Map()).get(a)!
			of.set(b, [...new Set([...(of.get(b) ?? []), how])])
		}
		for (const e of edges) {
			const how = e.kind === 'extends' ? 'extends' : e.names.join(', ')
			add(e.parent, e.child, how)
			add(e.child, e.parent, how)
		}
		return map
	}, [edges, visible])
	// the related tables of a box being chosen (its +)
	const [adding, setAdding] = useState<{ entity: string, chosen: Set<string> }>()
	// the lines between the boxes drawn (a filter of entities leaves some out)
	const shownNames = useMemo(() => new Set(shownEntities.map(e => e.name)), [shownEntities])
	// the entity in the centre, with its own lines: with its neighbours only, not a filter nor more levels
	const centered = arrange === 'centered' && depth === 1 && !only && !entityFilter && focus !== undefined && shownNames.has(focus) ? focus : undefined
	const shownEdges = useMemo(() => {
		const between = edges.filter(e => shownNames.has(e.parent) && shownNames.has(e.child))
		return centered === undefined ? between : linesOf(centered, between)
	}, [edges, shownNames, centered])

	const entityMap = useMemo(() => new Map((domain?.entities ?? []).map(e => [e.name, detailed(boxed(e))])), [domain, detailed, boxed])

	// what was asked: the whole of it, however small (the button, an arrangement chosen), or to open it
	const seeWhole = useRef(false)
	const fit = useCallback((result: LayoutResult | undefined = laid, all = seeWhole.current) => {
		seeWhole.current = all
		const box = viewport.current
		if (!result || !box || box.clientWidth === 0) { pendingFit.current = true; return }
		pendingFit.current = false
		const k = Math.min(1, (box.clientWidth - MARGIN * 2) / Math.max(1, result.width), (box.clientHeight - MARGIN * 2) / Math.max(1, result.height))
		const at = focus !== undefined ? result.nodes.get(focus) : undefined
		const entity = domain?.entities.find(e => e.name === focus)
		if (centered !== undefined && at && k < LEGIBLE) {
			// too many around it: legible, on it (the wheel shows the rest)
			const size = boxSize(entityMap.get(centered)!, compact, checks)
			const legible = { k: LEGIBLE, x: box.clientWidth / 2 - (at.x + size.width / 2) * LEGIBLE, y: box.clientHeight / 2 - (at.y + size.height / 2) * LEGIBLE }
			fitted.current = legible
			setView(legible)
			return
		}
		if (centered === undefined && depth !== 'all' && !only && k < READABLE && at && entity) {
			// the neighbours don't fit readable: readable, on the entity in focus (the wheel shows the rest)
			const size = boxSize(entity, compact, checks)
			const readable = { k: READABLE, x: box.clientWidth / 2 - (at.x + size.width / 2) * READABLE, y: MARGIN - Math.max(0, at.y * READABLE - box.clientHeight / 3) }
			fitted.current = readable
			setView(readable)
			return
		}
		if (!all && shownEntities.length > MANY_BOXES && k < FAR && at && entity) {
			// so many that none could be read: it opens legible, on the one in focus (the button shows the whole)
			const size = boxSize(entity, compact, checks)
			const legible = { k: LEGIBLE, x: box.clientWidth / 2 - (at.x + size.width / 2) * LEGIBLE, y: box.clientHeight / 2 - (at.y + size.height / 2) * LEGIBLE }
			fitted.current = legible
			setView(legible)
			return
		}
		const whole = { k, x: (box.clientWidth - result.width * k) / 2, y: Math.max(MARGIN, (box.clientHeight - result.height * k) / 2) }
		fitted.current = whole
		setView(whole)
	}, [laid, focus, domain, depth, compact, only, centered, entityMap, shownEntities])

	// a layout takes a while: it is fitted with what is known when it ends (the entity in focus, set meanwhile)
	const fitNow = useRef(fit)
	fitNow.current = fit

	const [base, setBase] = useState<LayoutResult>()
	const placed = moving ?? positions
	const bends = movingBends ?? props.bends
	// with places by hand (saved or while dragging), the boxes go there and the lines are routed between them
	useEffect(() => {
		if (!base) { setLaid(undefined); return }
		if (!placed && !bends) { setLaid(base); return }
		const boxes = new Map<string, Placed>()
		for (const e of shownEntities) {
			const at = placed?.[e.name] ?? base.nodes.get(e.name)
			if (at) boxes.set(e.name, { ...at, ...boxSize(e, compact, checks) })
		}
		let width = 0
		let height = 0
		for (const b of boxes.values()) { width = Math.max(width, b.x + b.width); height = Math.max(height, b.y + b.height) }
		setLaid({ nodes: new Map([...boxes].map(([name, b]) => [name, { x: b.x, y: b.y }])), edges: routeOrthogonal(shownEdges, boxes, entityMap, compact, bends), width, height })
	}, [base, placed, bends, shownEntities, shownEdges, compact, entityMap])

	useEffect(() => {
		// nothing to draw (a filter no entity matches): not drawing, the status says so
		if (!shownEntities.length) { setBase(undefined); setDrawing(false); return }
		if (props.steady && base && !arranged.current && shownEntities.every(e => base.nodes.has(e.name))) {
			const boxes = new Map<string, Placed>(shownEntities.map(e => [e.name, { ...base.nodes.get(e.name)!, ...boxSize(e, compact, checks) }]))
			setBase({ ...base, edges: routeOrthogonal(shownEdges, boxes, entityMap, compact, bends) })
			return
		}
		let live = true
		setDrawing(true)
		const sizes = new Map(shownEntities.map(e => [e.name, boxSize(e, compact, checks)]))
		const layoutAs = async (how: Arrangement): Promise<LayoutResult> => {
			const result = await layout({
				nodes: shownEntities.map(e => ({ id: e.name, ...sizes.get(e.name)! })),
				edges: shownEdges.map(e => ({ id: e.id, source: e.parent, target: e.child })),
				arrange: how
			})
			// an arrangement that only places the boxes (a grid, by forces): the lines, between them
			if (!shownEdges.length || shownEdges.some(e => (result.edges.get(e.id)?.length ?? 0) > 1)) return result
			const boxes = new Map<string, Placed>([...result.nodes].map(([name, at]) => [name, { ...at, ...sizes.get(name)! }]))
			return { ...result, edges: routeOrthogonal(shownEdges, boxes, entityMap, compact) }
		}
		const place = async (): Promise<{ result: LayoutResult, grid: boolean }> => {
			if (centered !== undefined) return { result: centeredLayout(centered, shownEntities, shownEdges, compact), grid: false }
			const result = await layoutAs(arrange === 'centered' ? 'layered' : arrange)
			const grid = !chosenArrange.current && !positions && shownEntities.length > MANY_BOXES && tooLong(result)
			return grid ? { result: await layoutAs('grid'), grid } : { result, grid }
		}
		place().then(({ result, grid }) => {
			if (!live) return
			setPacked(grid)
			setBase(result)
			if (arranged.current) {
				// arranged by hand: the drawing as the arrangement leaves it, kept (a saved diagram saves its places), and seen whole
				arranged.current = false
				if (editable) {
					props.onBendsChange?.(undefined)
					onPositionsChange!(Object.fromEntries([...result.nodes].map(([n, p]) => [n, { x: Math.round(p.x), y: Math.round(p.y) }])))
				}
				fittedIds.current = shownEntities.map(e => e.name).join('\n')
				fitNow.current(result, true)
				return
			}
			// the same boxes drawn again (a check, a note): where the user left the zoom and the view
			const ids = shownEntities.map(e => e.name).join('\n')
			if (ids === fittedIds.current) return
			fittedIds.current = ids
			if (!positions) { fitNow.current(result, false); return }
			// saved places: fit what will be drawn there
			const nodes = new Map(shownEntities.map(e => [e.name, positions[e.name] ?? result.nodes.get(e.name) ?? { x: 0, y: 0 }]))
			let width = 0
			let height = 0
			for (const e of shownEntities) {
				const at = nodes.get(e.name)!
				const size = boxSize(e, compact, checks)
				width = Math.max(width, at.x + size.width)
				height = Math.max(height, at.y + size.height)
			}
			fitNow.current({ ...result, nodes, width, height }, false)
		}, e => { if (live) setError(String(e?.message ?? e)) })
			.finally(() => { if (live) setDrawing(false) })
		return () => { live = false }
		// fit changes with laid: not a reason to lay out again
	}, [shownEntities, shownEdges, compact, layout, arrange, arrangeAgain, centered])

	// a hidden tab has no size: fit when it shows; and when its size changes (its height measured, the window resized)
	// while the view is still the one fitted: it opens fitted to the whole of its room
	const seen = useRef(view)
	seen.current = view
	useEffect(() => {
		const box = viewport.current
		if (!box || typeof ResizeObserver === 'undefined') return
		let later: ReturnType<typeof setTimeout> | undefined
		const observer = new ResizeObserver(() => {
			// hidden, the size it had
			const { clientWidth: width, clientHeight: height } = box
			if (width && height) setSize(s => s.width === width && s.height === height ? s : { width, height })
			clearTimeout(later)
			const still = () => { if (pendingFit.current || (fitted.current && seen.current === fitted.current)) fit() }
			// many boxes are slow to paint: in their place once its size stops changing
			if (pendingFit.current || shownEntities.length <= MANY_BOXES) still()
			else later = setTimeout(still, 120)
		})
		observer.observe(box)
		return () => { clearTimeout(later); observer.disconnect() }
	}, [fit, shownEntities])

	// the wheel zooms around the pointer (a passive listener could not stop the page from scrolling)
	useEffect(() => {
		const box = viewport.current
		if (!box) return
		const wheel = (e: WheelEvent) => {
			// the panel of the fields scrolls its list
			if ((e.target as Element | null)?.closest?.('.lw-diagram-fields, .lw-diagram-panel')) return
			e.preventDefault()
			const rect = box.getBoundingClientRect()
			const cx = e.clientX - rect.left
			const cy = e.clientY - rect.top
			setView(v => {
				const k = Math.min(3, Math.max(0.05, v.k * Math.exp(-e.deltaY * 0.0015)))
				return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) }
			})
		}
		box.addEventListener('wheel', wheel, { passive: false })
		return () => box.removeEventListener('wheel', wheel)
	}, [])

	const centerOn = (name: string) => {
		const at = laid?.nodes.get(name)
		const entity = domain?.entities.find(e => e.name === name)
		const box = viewport.current
		if (!at || !entity || !box) return
		const size = boxSize(entity, compact, checks)
		setView(v => ({ k: v.k, x: box.clientWidth / 2 - (at.x + size.width / 2) * v.k, y: box.clientHeight / 2 - (at.y + Math.min(size.height, 200) / 2) * v.k }))
	}
	// one of the boxes drawn, found: the view goes to it (its zoom kept), it is selected and, in a form, chosen
	const find = (name: string) => {
		centerOn(name)
		setSelected(new Set([name]))
		props.onSelectEntity?.(name)
	}
		const choose = (name: string) => {
		if (depth === 'all') { setFocus(name); centerOn(name) } else setFocus(name)
	}
	const click = (name: string, e?: React.MouseEvent) => {
		if (drag.current?.moved) return
		if (selectable && e && (e.shiftKey || e.ctrlKey || e.metaKey)) {
			// one more, or one less, in the selection
			setSelected(s => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n })
			return
		}
		if (selectable) setSelected(new Set([name]))
		if (chooses) return
		// a box that is chosen to be shown elsewhere (the form of a view or a role): neither centered nor refocused
		if (props.onSelectEntity) { props.onSelectEntity(name); return }
		clearTimeout(clickTimer.current)
		clickTimer.current = setTimeout(() => choose(name), 220)
	}
	const doubleClick = (entity: EntityInfo) => {
		clearTimeout(clickTimer.current)
		if (schema === undefined) return
		if (onOpenEntity) onOpenEntity(schema, entity.name)
		else if (!entity.abstract) onQuery?.(schema, entity.name)
	}
	// a box dragged by hand (editable): its place follows the pointer at the zoom of the drawing
	const boxDown = (name: string) => (e: React.PointerEvent) => {
		if (!editable || !laid || e.button !== 0) return
		e.stopPropagation()
		const all: Record<string, { x: number, y: number }> = {}
		for (const [n, at] of laid.nodes) all[n] = { x: at.x, y: at.y }
		// a selected box moves with the others selected; another one alone
		const group = selected.has(name) && !(e.shiftKey || e.ctrlKey || e.metaKey) ? [...selected].filter(n => all[n]) : [name]
		boxDrag.current = { name, x: e.clientX, y: e.clientY, from: all[name], all, moved: false, group, starts: Object.fromEntries(group.map(n => [n, all[n]])) }
		;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
	}
	const boxMove = (e: React.PointerEvent): boolean => {
		const d = boxDrag.current
		if (!d) return false
		const dx = (e.clientX - d.x) / view.k
		const dy = (e.clientY - d.y) / view.k
		if (!d.moved && Math.hypot(dx, dy) < 3) return true
		d.moved = true
		// anywhere, the left and the top too: the drawing is moved back where it starts when the boxes are dropped
		d.all = { ...d.all, ...Object.fromEntries(d.group.map(n => [n, { x: Math.round(d.starts[n].x + dx), y: Math.round(d.starts[n].y + dy) }])) }
		setMoving(d.all)
		return true
	}
	const boxUp = (): boolean => {
		const d = boxDrag.current
		if (!d) return false
		boxDrag.current = undefined
		// a drag is not a click on the box
		if (d.moved) {
			// a box left of the drawing (or above it): every box moves by the same, and the view the other way, so nothing jumps
			const places = Object.values(d.all)
			const shiftX = Math.min(0, ...places.map(p => p.x))
			const shiftY = Math.min(0, ...places.map(p => p.y))
			const all = shiftX || shiftY ? Object.fromEntries(Object.entries(d.all).map(([n, p]) => [n, { x: p.x - shiftX, y: p.y - shiftY }])) : d.all
			if (shiftX || shiftY) setView(v => ({ k: v.k, x: v.x + shiftX * v.k, y: v.y + shiftY * v.k }))
			onPositionsChange?.(all)
			drag.current = { x: 0, y: 0, view, moved: true }
		}
		setMoving(undefined)
		return true
	}
	// a line dragged sideways: its vertical stretch follows the pointer; the boxes stay where they are drawn
	const lineDown = (id: string) => (e: React.PointerEvent) => {
		if (!editable || !laid || e.button !== 0) return
		e.stopPropagation()
		lineDrag.current = { id, all: { ...(props.bends ?? {}) }, moved: false }
		;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
	}
	const lineMove = (e: React.PointerEvent): boolean => {
		const d = lineDrag.current
		if (!d) return false
		const rect = viewport.current?.getBoundingClientRect()
		const x = Math.round((e.clientX - (rect?.left ?? 0) - view.x) / view.k)
		d.moved = true
		d.all = { ...d.all, [d.id]: x }
		setMovingBends(d.all)
		return true
	}
	const lineUp = (): boolean => {
		const d = lineDrag.current
		if (!d) return false
		lineDrag.current = undefined
		if (d.moved && laid) {
			if (!positions) {
				const all: Record<string, { x: number, y: number }> = {}
				for (const [n, at] of laid.nodes) all[n] = { x: Math.round(at.x), y: Math.round(at.y) }
				onPositionsChange?.(all)
			}
			props.onBendsChange?.(d.all)
			drag.current = { x: 0, y: 0, view, moved: true }
		}
		setMovingBends(undefined)
		return true
	}
	const resetLine = (id: string) => {
		if (props.bends?.[id] === undefined) return
		const rest = Object.fromEntries(Object.entries(props.bends).filter(([key]) => key !== id))
		props.onBendsChange?.(Object.keys(rest).length ? rest : undefined)
	}
	// an arrangement chosen (the same one again too): the boxes laid out by it
	const arrangeAs = (how: Arrangement | 'centered') => { setMoving(undefined); setMovingBends(undefined); arranged.current = true; chosenArrange.current = true; if (how === arrange) setArrangeAgain(n => n + 1); else setArrange(how) }
	useEffect(() => () => clearTimeout(clickTimer.current), [])

	const exportAs = (kind: DiagramFile) => {
		if (!svg.current || !laid) return
		// every box, as it is from near: the screen may show a part
		flushSync(() => setWhole(true))
		saveDiagram(svg.current, { x: 0, y: 0, width: laid.width, height: laid.height }, colors.canvas, props.exportName ?? `${(schema || 'root').replace(/\//g, '-')}-model`, kind)
		setWhole(false)
	}
	const exported = useBarExports(DIAGRAM_FILES.map(kind => ({ of: 'diagram', label: kind.toUpperCase(), disabled: !laid, run: () => exportAs(kind) }))) && barred

	// how it is seen: in the View of the bar, or in its own Options and Arrange
	const arrangements = [...(props.options ? ['centered' as const] : []), ...ARRANGEMENTS].map(how => ({
		label: how === 'centered' ? d.arrangeCentered : m[`arrange${how[0].toUpperCase()}${how.slice(1)}` as 'arrangeLayered'],
		on: how === (packed ? 'grid' : arrange),
		disabled: !laid,
		run: () => arrangeAs(how)
	}))
	const oneOf = <T, >(label: string, value: T, set: (value: T) => void, options: [T, string][]) => ({ label, options: options.map(([key, name]) => ({ label: name, on: key === value, run: () => set(key) })) })
	const inView = useBarViews([
		...(only ? [] : [oneOf<Depth>(m.around, depth, setDepth, [[1, m.depth1], [2, m.depth2], ['all', m.wholeModel]])]),
		oneOf<DiagramDetail>(m.detail, detail, setDetail, [['all', m.detailAll], ['keys', m.detailKeys], ['pk', m.detailPk], ['name', m.detailName]]),
		oneOf<FieldOrder>(d.fieldOrder, fieldOrder, setFieldOrder, [['alphabetical', d.fieldOrderAlphabetical], ['declared', d.fieldOrderDeclared]]),
		{
			label: m.diagramOptions,
			any: true,
			options: [
				{ label: m.relationNames, on: relationNames, run: () => setRelationNames(!relationNames) },
				{ label: d.descriptions, on: descriptions, run: () => setDescriptions(!descriptions) },
				...(props.options ? [{ label: m.relatedEntities, on: related, run: () => setRelated(!related) }] : []),
				...(props.options && source?.length ? [{ label: m.extendedEntities, on: extended, run: () => setExtended(!extended) }] : [])
			]
		},
		{ label: m.arrange, options: arrangements }
	])

	const pointerDown = (e: React.PointerEvent) => {
		// select by a rectangle: the select tool, or Shift with any (the middle button always moves the drawing)
		if (selectable && e.button === 0 && (tool === 'select' || e.shiftKey)) {
			const rect = viewport.current!.getBoundingClientRect()
			const x = e.clientX - rect.left
			const y = e.clientY - rect.top
			setBand({ x0: x, y0: y, x1: x, y1: y, add: e.shiftKey || e.ctrlKey || e.metaKey })
			;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
			return
		}
		drag.current = { x: e.clientX, y: e.clientY, view, moved: false }
	}
	const pointerMove = (e: React.PointerEvent) => {
		if (boxMove(e) || lineMove(e)) return
		if (band) {
			const rect = viewport.current!.getBoundingClientRect()
			setBand({ ...band, x1: e.clientX - rect.left, y1: e.clientY - rect.top })
			return
		}
		const start = drag.current
		if (!start || (e.buttons & (1 | 4)) === 0) return
		const dx = e.clientX - start.x
		const dy = e.clientY - start.y
		if (!start.moved && Math.hypot(dx, dy) < 4) return
		if (!start.moved) { start.moved = true; (e.currentTarget as Element).setPointerCapture?.(e.pointerId) }
		setView({ ...start.view, x: start.view.x + dx, y: start.view.y + dy })
	}
	const bandUp = (): boolean => {
		if (!band) return false
		setBand(undefined)
		if (!laid) return true
		// the rectangle in the coordinates of the drawing: the boxes it touches
		const left = (Math.min(band.x0, band.x1) - view.x) / view.k
		const right = (Math.max(band.x0, band.x1) - view.x) / view.k
		const top = (Math.min(band.y0, band.y1) - view.y) / view.k
		const bottom = (Math.max(band.y0, band.y1) - view.y) / view.k
		const tiny = Math.abs(band.x1 - band.x0) < 3 && Math.abs(band.y1 - band.y0) < 3
		const inside = tiny ? [] : shownEntities.filter(entity => {
			const at = laid.nodes.get(entity.name)
			if (!at) return false
			const size = boxSize(entity, compact, checks)
			return at.x < right && at.x + size.width > left && at.y < bottom && at.y + size.height > top
		}).map(e => e.name)
		setSelected(s => new Set([...(band.add ? s : []), ...inside]))
		drag.current = { x: 0, y: 0, view, moved: true }
		setTimeout(() => { drag.current = undefined }, 0)
		return true
	}
	const pointerUp = () => {
		if (bandUp()) return
		const plain = drag.current && !drag.current.moved && !boxDrag.current && !lineDrag.current
		boxUp(); lineUp()
		// a click on the background: nothing selected
		if (plain) setSelected(new Set())
		setTimeout(() => { drag.current = undefined }, 0)
	}
	// the buttons of the zoom: around the middle of the drawing
	const zoomBy = (factor: number) => {
		const box = viewport.current
		if (!box) return
		const cx = box.clientWidth / 2
		const cy = box.clientHeight / 2
		setView(v => { const k = Math.min(3, Math.max(0.05, v.k * factor)); return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) } })
	}
	// the selected ones out of the diagram (at least one box stays)
	const removable = [...selected].filter(n => visible.has(n))
	const canRemoveSelected = selectable && !!(props.onRemoveEntities || props.onRemoveEntity) && removable.length > 0 && removable.length < shownEntities.length
	const removeSelected = () => {
		if (!canRemoveSelected) return
		if (props.onRemoveEntities) props.onRemoveEntities(removable)
		else props.onRemoveEntity!(removable[0])
		setSelected(new Set())
	}

	// the fields of the box selected (one), to choose the ones it shows: a saved diagram
	const fieldsOf = props.onHiddenFieldsChange && !props.fieldSelection && selected.size === 1 ? [...selected][0] : undefined
	const fieldsEntity = fieldsOf !== undefined && shownNames.has(fieldsOf) ? domain?.entities.find(e => e.name === fieldsOf) : undefined
	const relations = shownEdges.filter(e => e.kind === 'relation').length
	// what is done with a box or a line: the same functions in every render, each doing what the last one says
	const act = useRef({ click, doubleClick, boxDown, lineDown, resetLine, props, setAdding })
	act.current = { click, doubleClick, boxDown, lineDown, resetLine, props, setAdding }
	const boxActions = useRef(new Map<string, ReturnType<typeof actionsOfBox>>())
	const actionsOfBox = (name: string) => ({
		click: (e: React.MouseEvent) => act.current.click(name, e),
		down: (e: React.PointerEvent) => act.current.boxDown(name)(e),
		remove: () => act.current.props.onRemoveEntity?.(name),
		add: () => act.current.setAdding({ entity: name, chosen: new Set() }),
		toggle: (field: string) => act.current.props.fieldSelection?.onToggle(name, field),
		toggleAll: () => act.current.props.fieldSelection?.onToggleAll?.(name),
		select: () => act.current.props.onSelectEntity?.(name),
		selectField: (field: string) => act.current.props.onSelectField?.(name, field)
	})
	const ofBox = (name: string) => {
		if (!boxActions.current.has(name)) boxActions.current.set(name, actionsOfBox(name))
		return boxActions.current.get(name)!
	}
	const lineActions = useRef(new Map<string, { down: (e: React.PointerEvent) => void, reset: () => void }>())
	const ofLine = (id: string) => {
		if (!lineActions.current.has(id)) lineActions.current.set(id, { down: e => act.current.lineDown(id)(e), reset: () => act.current.resetLine(id) })
		return lineActions.current.get(id)!
	}
	const opened = useRef(new WeakMap<EntityInfo, () => void>())
	const openOf = (entity: EntityInfo) => {
		if (!opened.current.has(entity)) opened.current.set(entity, () => act.current.doubleClick(entity))
		return opened.current.get(entity)!
	}
	// what is being dragged is always drawn: its element has the pointer
	const held = new Set([...(boxDrag.current?.group ?? []), ...(lineDrag.current ? [lineDrag.current.id] : [])])
	// the drawing: in the view (area: what is in sight), and small in the outline
	const draw = (far: boolean, area?: ReturnType<typeof areaInSight>) => laid && (
		<>
			{shownEdges.map(edge => {
				const points = laid.edges.get(edge.id) ?? NO_POINTS
				if (area && !held.has(edge.id) && (!points.length || !touches(area, boundsOf(points)))) return null
				return (
					<Line key={edge.id} edge={edge} points={points} far={far} colors={colors} highlighted={chooses ? selected.has(edge.parent) || selected.has(edge.child) : edge.parent === focus || edge.child === focus}
						showName={relationNames} nameAt={laid.labels?.get(edge.id)} descriptions={descriptions} onPointerDown={editable && edge.kind === 'relation' ? ofLine(edge.id).down : undefined} onReset={ofLine(edge.id).reset} />
				)
			})}
			{shownEntities.map(entity => {
				const at = laid.nodes.get(entity.name)
				if (!at || (area && !held.has(entity.name) && !touches(area, { ...at, ...boxSize(entity, compact, checks) }))) return null
				const actions = ofBox(entity.name)
				return (
					<Box key={entity.name} entity={entity} at={at} far={far} compact={compact} focused={(!chooses && entity.name === focus) || selected.has(entity.name) || props.selection?.entity === entity.name} foreignKeys={foreignKeys.get(entity.name)}
						colors={colors} onClick={actions.click} onDoubleClick={openOf(entity)} onPointerDown={editable ? actions.down : undefined}
						onRemove={props.onRemoveEntity && shownEntities.length > 1 && entity.name !== props.keep ? actions.remove : undefined} removeLabel={props.removeLabel ?? m.removeFromDiagram}
						onAddRelated={props.onAddEntities && outside.get(entity.name)?.size ? actions.add : undefined} addRelatedLabel={m.addRelated}
						// no field chosen: every field (no map), all of them ticked
						chosen={props.fieldSelection ? new Set(props.fieldSelection.chosen[entity.name]?.length ? props.fieldSelection.chosen[entity.name] : (entity.properties ?? []).map(p => p.name)) : undefined}
						onToggleField={props.fieldSelection ? actions.toggle : undefined}
						allChosen={props.fieldSelection ? !props.fieldSelection.chosen[entity.name]?.length : undefined}
						onToggleAll={props.fieldSelection?.onToggleAll ? actions.toggleAll : undefined} allLabel={m.detailAll}
						onSelect={props.onSelectEntity ? actions.select : undefined}
						onSelectField={props.onSelectField ? actions.selectField : undefined}
						selectedField={props.selection?.entity === entity.name ? props.selection.field : undefined} descriptions={descriptions} />
				)
			})}
		</>
	)
	// a few boxes: all, as they are; many, those in sight (none until its size is known: a tab not shown yet)
	const many = shownEntities.length > MANY_BOXES && !whole && typeof ResizeObserver !== 'undefined'
	const world = many && !size.width ? null : draw(many && !props.fieldSelection && view.k < FAR, many ? areaInSight(view, size) : undefined)
	// the browser lays out every text of an svg again when its size changes: with many boxes it grows in steps, past the
	// view (which cuts it), and not at each pixel of the explorer dragged
	const canvas = many && size.width ? { width: Math.ceil(size.width / STEP) * STEP, height: Math.ceil(size.height / STEP) * STEP } : undefined
	// the drawing as a whole, for the outline
	const outlineBounds = (() => {
		if (!laid) return undefined
		const rects = shownEntities.flatMap(e => { const at = laid.nodes.get(e.name); return at ? [{ ...at, ...boxSize(e, compact, checks) }] : [] })
		if (!rects.length) return undefined
		const x0 = Math.min(...rects.map(r => r.x)); const y0 = Math.min(...rects.map(r => r.y))
		return { x: x0, y: y0, width: Math.max(...rects.map(r => r.x + r.width)) - x0, height: Math.max(...rects.map(r => r.y + r.height)) - y0 }
	})()
	const outlineTo = (p: { x: number, y: number }) => {
		const box = viewport.current
		if (!box) return
		setView(v => ({ k: v.k, x: box.clientWidth / 2 - p.x * v.k, y: box.clientHeight / 2 - p.y * v.k }))
	}
	// its search and its tools, grouped by what they do: how it is looked at, what it shows, what is done with it; in the bar
	// over the tabs, or in its own
	const search = (
				<EntitySearch label={m.findEntity} placeholder={m.findEntity} empty={m.noEntityFound}
					names={only ? (domain?.entities ?? []).filter(e => visible.has(e.name)).map(e => e.name) : domain?.entities.map(e => e.name) ?? []}
					onChoose={name => only ? find(name) : choose(name)} />
	)
	const tools = (
		<>
			<span className="lw-tool-group" role="group" aria-label={m.zoomIn}>
				{selectable && (
					<>
						<button type="button" className="lw-tool" aria-label={m.toolSelect} title={m.toolSelect} aria-pressed={tool === 'select'} onClick={() => setTool('select')}><Icons.pointer size={18} /></button>
						<button type="button" className="lw-tool" aria-label={m.toolMove} title={m.toolMove} aria-pressed={tool === 'move'} onClick={() => setTool('move')}><Icons.hand size={18} /></button>
					</>
				)}
				<button type="button" className="lw-tool" aria-label={m.zoomOut} title={m.zoomOut} onClick={() => zoomBy(1 / 1.25)}><Icons.zoomOut size={18} /></button>
				<span className="lw-zoom" aria-live="polite">{Math.round(view.k * 100)}%</span>
				<button type="button" className="lw-tool" aria-label={m.zoomIn} title={m.zoomIn} onClick={() => zoomBy(1.25)}><Icons.zoomIn size={18} /></button>
				<button type="button" className="lw-tool" aria-label={m.fit} title={m.fit} onClick={() => fit(laid, true)}><Icons.fit size={18} /></button>
				<button type="button" className="lw-tool" aria-label={m.outline} title={m.outline} aria-pressed={outline} onClick={() => setOutline(o => !o)}><Icons.outline size={18} /></button>
			</span>
			<span className="lw-tool-group" role="group" aria-label={d.options}>
				{/* the filters of entities and of properties, in a form: applied by its Apply */}
				<ToolForm label={d.filter} icon={<Icons.filter size={18} />} open={!!filtering} setOpen={openFilter} active={!!entityFilter || !!propertyFilter} activeLabel={d.filterOn}>
					<form className="lw-popover-form" onSubmit={e => {
						e.preventDefault()
						setEntityFilter(filtering?.entities.trim() ?? '')
						setPropertyFilter(filtering?.properties.trim() ?? '')
						setFiltering(undefined)
					}}>
						<label className="lw-popover-field"><span>{d.filterEntities}</span>
							<input className="lw-entity-filter" placeholder="*, +" value={filtering?.entities ?? ''} autoFocus
								onChange={e => setFiltering(f => ({ properties: f?.properties ?? '', entities: e.target.value }))} />
						</label>
						<label className="lw-popover-field"><span>{m.filterProperties}</span>
							<input className="lw-property-filter" placeholder="*, +" value={filtering?.properties ?? ''}
								onChange={e => setFiltering(f => ({ entities: f?.entities ?? '', properties: e.target.value }))} />
						</label>
						<div className="lw-form-actions">
							<button type="submit" className="lw-primary">{d.apply}</button>
						</div>
					</form>
				</ToolForm>
				{/* what the boxes show, and the names of the relations (with options, the entities around too) */}
				{!inView && <ToolForm label={d.options} icon={<Icons.options size={18} />} open={optionsOpen} setOpen={setOptionsOpen}>
					<div className="lw-popover-form">
						{!only && <label className="lw-popover-field"><span>{m.around}</span><select aria-label="depth" value={String(depth)} onChange={e => setDepth(e.target.value === 'all' ? 'all' : Number(e.target.value) as Depth)}>
					<option value="1">{m.depth1}</option>
					<option value="2">{m.depth2}</option>
					<option value="all">{m.wholeModel}</option>
				</select></label>}
						<label className="lw-popover-field"><span>{m.detail}</span>
							<select aria-label={m.detail} value={detail} onChange={e => setDetail(e.target.value as DiagramDetail)}>
								<option value="all">{m.detailAll}</option>
								<option value="keys">{m.detailKeys}</option>
								<option value="pk">{m.detailPk}</option>
								<option value="name">{m.detailName}</option>
							</select>
						</label>
						<label className="lw-popover-field"><span>{d.fieldOrder}</span>
							<select aria-label={d.fieldOrder} value={fieldOrder} onChange={e => setFieldOrder(e.target.value as FieldOrder)}>
								<option value="alphabetical">{d.fieldOrderAlphabetical}</option>
								<option value="declared">{d.fieldOrderDeclared}</option>
							</select>
						</label>
						<div className="lw-popover-checks" role="group" aria-label={m.diagramOptions}>
							<label className="lw-check"><input type="checkbox" checked={relationNames} onChange={e => setRelationNames(e.target.checked)} /> {m.relationNames}</label>
							<label className="lw-check"><input type="checkbox" checked={descriptions} onChange={e => setDescriptions(e.target.checked)} /> {d.descriptions}</label>
							{props.options && <label className="lw-check"><input type="checkbox" checked={related} onChange={e => setRelated(e.target.checked)} /> {m.relatedEntities}</label>}
							{props.options && !!source?.length && <label className="lw-check"><input type="checkbox" checked={extended} onChange={e => setExtended(e.target.checked)} /> {m.extendedEntities}</label>}
						</div>
					</div>
				</ToolForm>}
				{!inView && <MenuButton label={m.arrange} icon={<Icons.arrange size={18} />} tool disabled={!laid} items={arrangements.map(({ label, on, run }) => ({ label: `${on ? '✓ ' : ''}${label}`, onClick: run }))} />}
			</span>
			<span className="lw-tool-group" role="group" aria-label={m.model}>
				{toolbar}
				{canRemoveSelected && !props.panel && (
					<button type="button" className="lw-tool" aria-label={format(m.removeSelected, { n: removable.length })} title={format(m.removeSelected, { n: removable.length })} onClick={removeSelected}><Icons.trash size={18} /></button>
				)}
				{props.onQueryText && (
					<button className="lw-tool" aria-label={m.diagramQuery} title={m.diagramQuery} disabled={!domain || shownEntities.length === 0}
						onClick={() => {
							// its root: the box selected (one), or the most connected
							const chosen = [...selected].filter(n => visible.has(n))
							props.onQueryText!(schema ?? '', diagramQuery(domain!, shownEntities.map(e => e.name), chosen.length === 1 ? chosen[0] : undefined))
						}}><Icons.query size={18} /></button>
				)}
				{!exported && <MenuButton label={m.exportAs} icon={<Icons.download size={18} />} disabled={!laid} tool items={DIAGRAM_FILES.map(kind => ({ label: kind.toUpperCase(), onClick: () => exportAs(kind) }))} />}
			</span>
		</>
	)
	return (
		<div className={`lw-diagram lw-workbench lw-${theme}`}>
			{barred || <div className="lw-header">
				{fixedSchema === undefined && <SchemaSelector schemas={schemas} value={schema} onChange={setSchema} locale={locale} />}
				{search}
				{tools}
			</div>}
			{barred && <InBar place="search">{search}</InBar>}
			{barred && <InBar place="tools">{tools}</InBar>}
			{adding && outside.get(adding.entity) && (() => {
				const options = [...outside.get(adding.entity)!].sort(([a], [b]) => a.localeCompare(b))
				const all = options.length > 0 && options.every(([name]) => adding.chosen.has(name))
				const flip = (name: string) => { const chosen = new Set(adding.chosen); if (chosen.has(name)) chosen.delete(name); else chosen.add(name); setAdding({ ...adding, chosen }) }
				return (
					<Modal title={format(m.relatedTitle, { name: adding.entity })} onClose={() => setAdding(undefined)} theme={theme}>
						<div className="lw-related">
							<label className="lw-related-all"><input type="checkbox" checked={all} onChange={() => setAdding({ ...adding, chosen: all ? new Set() : new Set(options.map(([name]) => name)) })} /> {m.allNone}</label>
							{props.childsOf && (() => {
								// its childs, every level of the composite ones too: added at once
								const offered = props.childsOf(adding.entity).filter(name => !visible.has(name))
								return offered.length > 0 && (
									<button type="button" className="lw-link" title={offered.join(', ')} onClick={() => { props.onAddEntities!(offered, adding.entity); setAdding(undefined) }}>+ childs ({offered.length})</button>
								)
							})()}
							<ul>
								{options.map(([name, how]) => (
									<li key={name}>
										<label><input type="checkbox" checked={adding.chosen.has(name)} onChange={() => flip(name)} /> <strong>{name}</strong> <span className="lw-type">{how.join(' · ')}</span></label>
									</li>
								))}
							</ul>
						</div>
						<div className="lw-form-actions">
							<button type="button" onClick={() => setAdding(undefined)}>{m.cancelAdd}</button>
							<button type="button" className="lw-primary" disabled={adding.chosen.size === 0}
								onClick={() => { props.onAddEntities!([...adding.chosen], adding.entity); setAdding(undefined) }}>{m.addChosen} ({adding.chosen.size})</button>
						</div>
					</Modal>
				)
			})()}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			{missing.length > 0 && (
				<div className="lw-notice lw-forbidden" role="note">
					<strong>{m.forbiddenTitle}.</strong> {format(roleName ? m.notInRole : m.notInRoleUnknown, { role: roleName ?? '', names: missing.join(', ') })}
				</div>
			)}
			<div ref={viewport} className={`lw-diagram-view${fieldsEntity ? ' lw-with-fields' : props.panel ? ' lw-with-panel' : ''}`} style={{ height: height === 'fill' ? fillHeight ?? 480 : height, background: colors.canvas }} tabIndex={selectable ? 0 : undefined}
				data-tool={tool}
				onKeyDown={selectable ? e => {
					if (e.key === 'Escape') { setSelected(new Set()); return }
					if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelected(new Set(shownEntities.map(x => x.name))); return }
					if (e.key !== 'Delete' && e.key !== 'Backspace') return
					if (canRemoveSelected && (chooses || removable.length > 1)) { e.preventDefault(); removeSelected(); return }
					if (!chooses && props.onRemoveEntity && focus && visible.has(focus) && shownEntities.length > 1) { e.preventDefault(); props.onRemoveEntity(focus); setSelected(new Set()) }
				} : undefined}
				onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
				{domain && !shownEntities.length && !error
					? <div className="lw-diagram-status">{m.noEntityFound}</div>
					: (drawing || (!laid && !error)) && <div className="lw-diagram-status">{m.loadingModel}</div>}
				{domain && <span className="lw-diagram-summary">{format(m.summary, { entities: shownEntities.length, relations })}</span>}
				<svg ref={svg} className="lw-diagram-svg" role="img" aria-label={m.model} style={canvas}>
					<g data-view="" transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
						{world}
					</g>
					{band && (
						<rect className="lw-band" x={Math.min(band.x0, band.x1)} y={Math.min(band.y0, band.y1)} width={Math.abs(band.x1 - band.x0)} height={Math.abs(band.y1 - band.y0)}
							fill={colors.accent} fillOpacity={0.08} stroke={colors.accent} strokeDasharray="4 3" />
					)}
				</svg>
				{outline && outlineBounds && (
					<DiagramOutline bounds={outlineBounds} view={view} viewport={{ width: viewport.current?.clientWidth ?? 0, height: viewport.current?.clientHeight ?? 0 }}
						colors={colors} label={m.outline} onCenter={outlineTo}>{many ? draw(true) : world}</DiagramOutline>
				)}
				{props.panel && (
					<DiagramPanel name={props.panelName ?? 'diagram'} resizeLabel={adminMessagesOf(locale).gridResize}>{props.panel}</DiagramPanel>
				)}
				{fieldsEntity && (() => {
					const all = (fieldsEntity.properties ?? []).map(p => p.name)
					const hidden = props.hiddenFields?.[fieldsEntity.name] ?? []
					const shownCount = all.filter(f => !hidden.includes(f)).length
					const keys = new Set(fieldsEntity.primaryKey ?? [])
					const title = format(d.fieldsOf, { name: fieldsEntity.name })
					return (
						<aside className="lw-diagram-fields" aria-label={title}
							onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}
							onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setSelected(new Set()) }}>
							<header>
								<strong>{title}</strong>
								<button type="button" className="lw-tool" aria-label={d.closePanel} title={d.closePanel} onClick={() => setSelected(new Set())}><Icons.close size={16} /></button>
							</header>
							{descriptions && fieldsEntity.description && <p className="lw-description">{fieldsEntity.description}</p>}
							<h4>{d.properties}</h4>
							<p className="lw-hint">{d.fieldsHint}</p>
							<label className="lw-check lw-fields-all">
								<input type="checkbox" checked={shownCount === all.length} ref={el => { if (el) el.indeterminate = shownCount > 0 && shownCount < all.length }}
									onChange={e => props.onHiddenFieldsChange!(showAllFields(props.hiddenFields, fieldsEntity.name, all, e.target.checked))} /> {m.allNone}
							</label>
							<ul>
								{orderedProperties(fieldsEntity.properties, fieldOrder).map(p => (
									<li key={p.name}>
										<label className="lw-check">
											<input type="checkbox" checked={!hidden.includes(p.name)} onChange={e => props.onHiddenFieldsChange!(showField(props.hiddenFields, fieldsEntity.name, p.name, e.target.checked))} />
											<TypeIcon kind={typeKind(p.type, { enum: p.enum, key: keys.has(p.name) })} title={typeText(p)} />
											<span className={keys.has(p.name) ? 'lw-pk' : undefined}>{p.name}</span>
										</label>
										{descriptions && p.description && <p className="lw-description">{p.description}</p>}
									</li>
								))}
							</ul>
							{(() => {
								// its relations: checked, the entity it goes to is in the diagram; the check adds it or takes it out
								const list = (fieldsEntity.relations ?? []).filter(r => domain?.entities.some(e => e.name === r.entity))
								if (list.length === 0) return null
								const can = (r: RelationInfo, on: boolean) => r.entity !== fieldsEntity.name && (on
									? !!props.onRemoveEntity && r.entity !== props.keep && shownEntities.length > 1
									: !!props.onAddEntities)
								return (
									<>
										<h4>{d.relations}</h4>
										<p className="lw-hint">{d.relationsHint}</p>
										<ul className="lw-fields-relations">
											{list.map(r => {
												const on = visible.has(r.entity)
												return (
													<li key={r.name}>
														<label className="lw-check">
															<input type="checkbox" checked={on} disabled={!can(r, on)}
																onChange={() => { if (on) props.onRemoveEntity!(r.entity); else props.onAddEntities!([r.entity], fieldsEntity.name) }} />
															<span>{r.name}</span>
															<span className="lw-type">→ {r.entity}{r.type === 'manyToOne' ? '[]' : ''}</span>
														</label>
														{descriptions && r.description && <p className="lw-description">{r.description}</p>}
													</li>
												)
											})}
										</ul>
									</>
								)
							})()}
						</aside>
					)
				})()}
			</div>
			<div className="lw-hint">{props.hint ?? (editable ? `${m.diagramEditHint} · ${m.selectHint}` : m.diagramHint)}</div>
		</div>
	)
}
