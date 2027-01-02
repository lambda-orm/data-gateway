import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AdminApiPort, AdminCapabilities, canSection, sectionOfElement } from '../application/ports'
import { adminMessagesOf } from '../domain/adminI18n'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { APP_ELEMENT_KINDS, appContentOf, AppElementKind, AppElementRef, AppTreeElement } from '../domain/appProjects'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { format, Locale } from '../domain/i18n'
import { performanceMessagesOf } from '../domain/performanceI18n'
import { fromYaml } from '../domain/results'
import { NewAppElementDialog, NewProjectDialog } from './ApplicationDialogs'
import { Icons, Modal } from './dialogs'
import { FormFocus } from './SchemaForms'

/** what the + of the bar can create that needs a dialog of its own: where it goes is asked there */
export type Creating = { kind: 'project' } | { kind: 'element', element: AppElementKind } | { kind: 'role' }

interface CreateItem { label: string, icon?: React.ReactNode, onClick: () => void }

/**
 * The + of the bar: everything that can be created, by where it goes (the administration of its connection; application,
 * domain, infrastructure and workbench of a schema). Only what the credential may write, and what the gateway has.
 */
export const CreateMenu: React.FC<{
	/** the schema it creates in; without one, only a new schema */
	schema?: string
	can?: AdminCapabilities
	api?: AdminApiPort
	locale?: Locale
	/** its own dialogs (CreateDialog) */
	onCreating: (what: Creating) => void
	/** the form of a new element of the schema */
	onElement: (focus: FormFocus) => void
	onSource: () => void
	onNewSchema: () => void
	/** what its host adds, whatever the schema (an IDE: a new connection) */
	hostItems?: { label: string, icon?: React.ReactNode, onClick: () => void }[]
	/** what its host creates in the administration of the connection: its title and its items */
	administration?: { title: string, items: { label: string, icon?: React.ReactNode, onClick: () => void }[] }
	onFolder: () => void
	onQuery: () => void
	/** without it, scripts can't be run: not offered */
	onScript?: () => void
	onDiagram: () => void
	onPanel: () => void
	/** without it, performance tests can't be run: not offered */
	onPerformanceTest?: () => void
}> = props => {
	const { schema, can, api, locale, hostItems = [], administration } = props
	const x = explorerMessagesOf(locale)
	const a = adminMessagesOf(locale)
	const ap = applicationMessagesOf(locale)
	const [open, setOpen] = useState(false)
	const box = useRef<HTMLSpanElement>(null)
	useEffect(() => {
		if (!open) return
		const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
		const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
		document.addEventListener('mousedown', outside)
		document.addEventListener('keydown', escape)
		return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
	}, [open])

	const elementIcon: Record<AppElementKind, React.ReactNode> = {
		folder: <Icons.folderPlus />,
		query: <Icons.queryPlus />,
		script: <Icons.terminal />,
		dashboard: <Icons.dashboard />,
		listener: <Icons.state />,
		task: <Icons.terminal />,
		expressionFunction: <Icons.expressionFunction />,
		dialectFunction: <Icons.dialectFunction />,
		transformationFunction: <Icons.transformationFunction />
	}
	const writes = (section: string) => !!api && canSection(can, sectionOfElement(section), 'write')
	const element = (label: string, icon: React.ReactNode, section: 'entities' | 'abstracts' | 'enums' | 'views' | 'mappings' | 'stages'): CreateItem =>
		({ label, icon, onClick: () => props.onElement({ section }) })
	const ofSchema: { title: string, items: CreateItem[] }[] = schema === undefined
		? []
		: [
				{
					title: a.application,
					items: !can?.applicationWrite
						? []
						: [
								...(api?.createProject ? [{ label: 'project', icon: <Icons.project />, onClick: () => props.onCreating({ kind: 'project' }) }] : []),
								...(api?.addProjectElement ? APP_ELEMENT_KINDS.map(kind => ({ label: kind, icon: elementIcon[kind], onClick: () => props.onCreating({ kind: 'element', element: kind }) })) : [])
							]
				},
				{
					title: a.domain,
					items: writes('entities') ? [element('entity', <Icons.entity />, 'entities'), element('abstract', <Icons.entity />, 'abstracts'), element('enum', <Icons.enums />, 'enums')] : []
				},
				{
					title: a.infrastructure,
					items: writes('views')
						? [
								element('view', <Icons.views />, 'views'),
								{ label: 'role', icon: <Icons.roles />, onClick: () => props.onCreating({ kind: 'role' }) },
								element('mapping', <Icons.mappings />, 'mappings'),
								{ label: 'source', icon: <Icons.sources />, onClick: props.onSource },
								element('stage', <Icons.stages />, 'stages')
							]
						: []
				},
				{
					title: a.projects,
					items: [
						{ label: x.newFolder, icon: <Icons.folderPlus />, onClick: props.onFolder },
						{ label: x.newQuery, icon: <Icons.queryPlus />, onClick: props.onQuery },
						...(props.onScript ? [{ label: x.newScript, icon: <Icons.terminal />, onClick: props.onScript }] : []),
						{ label: x.newDiagram, icon: <Icons.diagramPlus />, onClick: props.onDiagram },
						{ label: x.newPanel, icon: <Icons.dashboard />, onClick: props.onPanel },
						...(props.onPerformanceTest ? [{ label: performanceMessagesOf(locale).newTest, icon: <Icons.performance />, onClick: props.onPerformanceTest }] : [])
					]
				}
			]
	const groups = [...(administration ? [administration] : []), ...ofSchema].filter(g => g.items.length > 0)
	const newSchema = !!can?.schemaAdmin
	const choose = (run: () => void) => () => { setOpen(false); run() }
	return (
		<span className="lw-menu" ref={box}>
			<button type="button" className="lw-tool" aria-label={ap.add} title={ap.add} disabled={!groups.length && !newSchema && !hostItems.length} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icons.plus size={18} /></button>
			{open && (
				<span role="menu" aria-label={ap.add} className="lw-menu-list lw-create-menu">
					<span className="lw-create-head">
						{/* where it creates: the schema of the active tab */}
						{schema !== undefined && <span className="lw-create-schema"><Icons.schema /> /{schema}</span>}
						{schema !== undefined && <span className="lw-spacer" />}
						{hostItems.map(item => <button type="button" key={item.label} role="menuitem" onClick={choose(item.onClick)}>{item.icon} {item.label}</button>)}
						{newSchema && <button type="button" role="menuitem" onClick={choose(props.onNewSchema)}><Icons.schemaPlus /> {a.newSchema}</button>}
					</span>
					{groups.length > 0 && <span className="lw-create-groups">
						{groups.map(g => (
							<span key={g.title} role="group" aria-label={g.title} className="lw-create-group">
								<strong>{g.title}</strong>
								{g.items.map(item => <button type="button" key={item.label} role="menuitem" onClick={choose(item.onClick)}>{item.icon} {item.label}</button>)}
							</span>
						))}
					</span>}
				</span>
			)}
		</span>
	)
}

interface Place { project: string, folders: string[] }
const labelOf = (place: Place): string => [place.project, ...place.folders].join(' / ')

/** a project and its folders, as places where an element can go */
const placesIn = (project: string, content: AppTreeElement[], folders: string[] = []): Place[] => [
	{ project, folders },
	...content.filter(e => e.type === 'folder').flatMap(e => placesIn(project, e.content ?? [], [...folders, e.name]))
]

const listOf = (list: unknown): any[] => (Array.isArray(list) ? list : []).filter(e => typeof e?.name === 'string')

/** The dialogs of the + of the bar: a project, an element of one (which, asked here) or a role (of which view) */
export const CreateDialog: React.FC<{
	creating: Creating
	schema: string
	api: AdminApiPort
	locale?: Locale
	theme?: 'light' | 'dark'
	/** where the active tab is: chosen to start with */
	at?: { project?: string, folders?: string[], view?: string }
	onAppElement: (element: AppElementRef) => void
	onElement: (focus: FormFocus) => void
	/** created at once (a project, a folder): what is said, and the tree reads it */
	onCreated: (notice: string) => void
	onClose: () => void
}> = ({ creating, schema, api, locale, theme, at, onAppElement, onElement, onCreated, onClose }) => {
	const a = adminMessagesOf(locale)
	const ap = applicationMessagesOf(locale)
	const x = explorerMessagesOf(locale)
	const [places, setPlaces] = useState<Place[]>()
	const [views, setViews] = useState<string[]>()
	const [problem, setProblem] = useState<string>()
	const [chosen, setChosen] = useState<string>()
	const reads = creating.kind !== 'project'
	useEffect(() => {
		if (!reads) return
		let alive = true
		const read = async () => {
			const doc: any = fromYaml((await api.readSchema(schema, true)).text)
			const found = await Promise.all(creating.kind !== 'element'
				? []
				: listOf(doc?.application?.projects).map(async p => {
					if (!p.file) return placesIn(p.name, appContentOf(p.content))
					// a file that can't be read: the project itself, without its folders
					const content = await api.projectFile?.(schema, String(p.file).replace(/^\.\//, '')).then(f => (fromYaml(f.text) as any)?.content, () => undefined)
					return placesIn(p.name, appContentOf(content))
				}))
			if (!alive) return
			setPlaces(found.flat())
			setViews(listOf(doc?.infrastructure?.views).map(v => v.name))
		}
		read().catch(e => { if (alive) setProblem(e?.message ?? String(e)) })
		return () => { alive = false }
	}, [api, schema, reads])

	const labels = useMemo(() => places?.map(labelOf), [places])
	const pick = (all: string[] | undefined, preferred: string | undefined) => all?.includes(chosen ?? '') ? chosen! : all?.includes(preferred ?? '') ? preferred! : all?.[0] ?? ''

	if (creating.kind === 'project') {
		return <NewProjectDialog locale={locale} theme={theme} onClose={onClose}
			onCreate={async project => { await api.createProject!(schema, project); onCreated(format(ap.created, { name: project.name })) }} />
	}
	if (creating.kind === 'role') {
		const view = pick(views, at?.view)
		return (
			<Modal title={format(a.newNamed, { name: a.roles })} onClose={onClose} theme={theme}>
				<div className="lw-form">
					<label>view
						<select aria-label="view" value={view} disabled={!views?.length} autoFocus onChange={e => setChosen(e.target.value)}>
							{views?.length ? views.map(v => <option key={v} value={v}>{v}</option>) : <option value="">{views ? a.empty : x.loading}</option>}
						</select>
					</label>
					{problem && <div className="lw-notice" role="alert">{problem}</div>}
					<div className="lw-form-actions">
						<button type="button" onClick={onClose}>{ap.cancel}</button>
						<button type="button" className="lw-primary" disabled={!view} onClick={() => { onClose(); onElement({ section: 'roles', view }) }}>{ap.create}</button>
					</div>
				</div>
			</Modal>
		)
	}
	const where = pick(labels, at?.project === undefined ? undefined : labelOf({ project: at.project, folders: at.folders ?? [] }))
	const place = places?.find(p => labelOf(p) === where)
	return (
		<NewAppElementDialog kind={creating.element} where={where || (labels ? a.empty : '…')} places={labels ?? []} placesNote={problem ?? (labels ? a.empty : x.loading)} onPlace={setChosen} locale={locale} theme={theme} onClose={onClose}
			onCreate={async ({ name, description }) => {
				if (!place) return
				const { project, folders } = place
				// not a folder: its form, in a tab; its Save creates it with what its kind needs
				if (creating.element !== 'folder') {
					onAppElement({ project, folders, name, kind: creating.element, isNew: true, ...(description ? { description } : {}) })
					return
				}
				await api.addProjectElement!(schema, { project, ...(folders.length ? { folders } : {}), element: { name, type: 'folder', ...(description ? { description } : {}), content: [] } })
				onCreated(format(ap.created, { name: `${project}.${name}` }))
			}} />
	)
}
