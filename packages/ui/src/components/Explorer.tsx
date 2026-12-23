import React, { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { canSection, QueryApiPort, SchemaInfo, sectionOfElement } from '../application/ports'
import { WorkspaceController, WorkspaceError } from '../application/workspaceController'
import { basesOf, cardinalityOf, DomainInfo, EntityInfo, typeText } from '../domain/diagram'
import { ExplorerMessages, explorerMessagesOf, format } from '../domain/explorerI18n'
import { filterEntities } from '../domain/entityFilter'
import { typeKind } from '../domain/typeKind'
import { TypeIcon } from './typeIcon'
import { abstractEntityOf, sourceEntitiesOf } from '../domain/inheritance'
import { Locale } from '../domain/i18n'
import { canDropIn, childrenOf, folderPaths, SavedItem, subtreeOf } from '../domain/savedItems'
import { ConfirmDialog, Icons, ItemDialog, MenuButton, Modal } from './dialogs'
import { adminMessagesOf } from '../domain/adminI18n'
import { isDisconnected } from '../domain/knownSchemas'
import { sourceWizardMessagesOf } from '../domain/sourceWizardI18n'
import { FormFocus } from './SchemaForms'
import { AdminApiPort, AdminCapabilities } from '../application/ports'
import { BuildDialog, downloadBlob } from './BuildDialog'
import { NewAppElementDialog, NewProjectDialog } from './ApplicationDialogs'
import { APP_ELEMENT_KINDS, appContentOf, AppElementKind, AppElementRef, AppTreeElement } from '../domain/appProjects'
import { applicationMessagesOf } from '../domain/applicationI18n'
import { problemsOfElement, problemsOfProject, SchemaProblem, schemaProblemsOf } from '../domain/schemaProblems'
import { fromYaml } from '../domain/results'

export interface ExplorerProps {
	schemas: SchemaInfo[]
	controller: WorkspaceController
	/** Asked to read again (its Refresh): what it has read of a schema, or of all when schema is undefined */
	refresh?: { n: number, schema?: string }
	/** The lambdaORM.yaml of a schema was just written (the wizard): its mappings and sources are read again and unfolded */
	written?: { n: number, schema: string }
	/** Its Refresh of a schema (a button on its row) */
	onRefreshSchema?: (schema: string) => void
	api: QueryApiPort
	locale?: Locale
	theme?: 'light' | 'dark'
	/** What is unfolded, to start with (a restored session); later changes come through onExpandedChange */
	expanded?: string[]
	onExpandedChange?: (keys: string[]) => void
	/** The saved item of the active tab, marked */
	activeId?: string
	onOpen: (item: SavedItem) => void
	/** Open the form of an entity */
	onOpenEntity: (schema: string, entity: string) => void
	/** The domain of a schema, read once (the Workspace shares it with the forms); by default api.domain */
	loadDomain?: (schema: string) => Promise<DomainInfo>
	onOpenDomain: (schema: string) => void
	onNewQuery: (schema: string, parentId?: string) => void
	/** a script, apart: what an item is, is decided when it is created */
	onNewScript?: (schema: string, parentId?: string) => void
	/** Without it, no diagrams are offered */
	onNewDiagram?: (schema: string, parentId?: string) => void
	/** Without it, no panels are offered (docs/FILES_AND_PANELS.md §2) */
	onNewPanel?: (schema: string, parentId?: string) => void
	/** The administration of the workspaces (admin.enabled), with what this credential may do there */
	admin?: ExplorerAdmin
	/** what its host adds inside each schema (an IDE: its Security, with its roles and permissions); after its projects */
	schemaNodes?: (schema: string) => AdministrationNode[]
}

export interface ExplorerAdmin {
	can: AdminCapabilities
	/** the lambdaORM.yaml, in infrastructure › config (read first, Edit with config.write) */
	onOpenSchemaFile: (schema: string) => void
	/** the file of a project of the application (λORM ≥ 6, application.projects[].file), in infrastructure › config */
	onOpenProjectFile?: (schema: string, file: string) => void
	/** the file of a view with its roles (infrastructure.views[].file) */
	onOpenViewFile?: (schema: string, file: string) => void
	/** the form of an element of a project (a query, a listener, a task, a function); a new one, created by its Save */
	onOpenAppElement?: (schema: string, element: AppElementRef) => void
	/** the schema itself: its tab with the commands in a toolbar */
	onOpenSchema?: (schema: string) => void
	/** one element of the schema (an entity, a source…), the application section or the variables */
	/** edit: asked by Edit (the form opens in edit), not by a click to read it */
	onOpenElement?: (schema: string, focus: FormFocus, edit?: boolean) => void
	/** a file of data/ or src/ */
	onOpenFile?: (schema: string, path: string) => void
	/** the diagram of a stage: its sources, the tables of each one, their conditions */
	onOpenStageDiagram?: (schema: string, stage: string) => void
	/** a mapping: its view (its entities with their tables and columns, its diagram); without it, its form */
	onOpenMapping?: (schema: string, mapping: string) => void
	/** the administration itself: the code of the domain built (build), a folder of the code downloaded as a zip */
	api?: AdminApiPort
	/** the lambdaORM.yaml as an object (the lists of infrastructure) */
	loadSchemaDoc?: (schema: string) => Promise<any>
	/** what the credential works with in a schema: its role of λORM (view.role) and its stage, shown next to its name */
	loadScope?: (schema: string) => Promise<{ view?: string, stage?: string }>
	/** changes when a role or a stage is chosen: the schemas say theirs again */
	scopeRevision?: number
	/** the files under a folder of data/ or src/ */
	loadFiles?: (schema: string, dir?: string) => Promise<{ roots: { data: string, src: string, model: string }, files: { path: string, dir: boolean }[] }>
	onNewSchema: () => void
	/** a new source, step by step (of a known product, or of any database) */
	onSourceWizard?: (schema: string) => void
	onRemoveSchema: (schema: string) => void
}

/** the folders of src/ the build of the gateway writes, one for each of its languages */
const BUILD_FOLDERS = ['node']

type Dialog =
	| { kind: 'folder', schema: string, parentId?: string, project?: boolean }
	| { kind: 'edit', item: SavedItem }
	| { kind: 'delete', item: SavedItem }
	| { kind: 'import', text: string }

const MIME = 'application/x-lambdaorm-item'
/** what is being dragged in a tree (the data of a drag can't be read until it is dropped): to say where it can go */
let dragged: string | undefined

/** The text for a problem of the workspace, or the error as it is */
export const problemText = (error: unknown, m: ExplorerMessages): string => {
	if (error instanceof WorkspaceError) {
		switch (error.problem) {
		case 'required': return m.nameRequired
		case 'taken': return m.nameTaken
		case 'cannotMove': return m.cannotMove
		case 'invalidFile': return m.invalidFile
		}
	}
	const message = (error as any)?.message ?? String(error)
	// refused by the role of who calls: said plainly, before what the gateway says
	return (error as any)?.status === 403 ? `${m.forbidden}: ${message}` : message
}

/** How many levels a tree is inside another (the schemas, under the node Schemas of a connection): its rows go that far in */
const TreeDepth = React.createContext(0)
/** the labels of the chevron of a node that has a form and unfolds: to unfold it, to fold it */
const ChevronLabels = React.createContext({ expand: 'Expand', collapse: 'Collapse' })
/** in what is unfolded: the node Schemas folded (it starts unfolded) */
const SCHEMAS_FOLDED = '!schemas'
const INDENT = 14

const Row: React.FC<{
	/** beside its name: its state */
	note?: React.ReactNode
	level: number, label: React.ReactNode, icon: React.ReactNode, expanded?: boolean, active?: boolean, title?: string, muted?: boolean
	onToggle?: () => void, onOpen?: () => void, actions?: React.ReactNode, drag?: string, dropTarget?: { onDrop: (id: string) => void, accepts?: (id: string) => boolean }
}> = ({ level, label, note, icon, expanded, active, title, muted, onToggle, onOpen, actions, drag, dropTarget }) => {
	const [over, setOver] = useState(false)
	const depth = useContext(TreeDepth)
	const labels = useContext(ChevronLabels)
	// a node with a form that unfolds: a click on its name opens its form, and only its chevron unfolds or folds it
	const chevron = !!onToggle && !!onOpen && expanded !== undefined
	return (
		<div role="treeitem" aria-level={level + depth} aria-expanded={expanded} aria-selected={active ?? false} tabIndex={0} title={title}
			className={`lw-tree-row ${active ? 'lw-active' : ''} ${over ? 'lw-drop' : ''} ${muted ? 'lw-muted' : ''}`}
			style={{ paddingLeft: 6 + (level - 1 + depth) * INDENT }}
			draggable={drag !== undefined}
			onDragStart={drag !== undefined ? e => { e.stopPropagation(); dragged = drag; e.dataTransfer.setData(MIME, drag); e.dataTransfer.effectAllowed = 'move' } : undefined}
			onDragEnd={drag !== undefined ? () => { dragged = undefined } : undefined}
			onDragOver={dropTarget ? e => {
				if (!e.dataTransfer.types.includes(MIME) || (dropTarget.accepts && !(dragged !== undefined && dropTarget.accepts(dragged)))) return
				e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(true)
			} : undefined}
			onDragLeave={dropTarget ? () => setOver(false) : undefined}
			onDrop={dropTarget ? e => {
				e.preventDefault(); setOver(false)
				const id = e.dataTransfer.getData(MIME) || dragged
				dragged = undefined
				if (id && (!dropTarget.accepts || dropTarget.accepts(id))) dropTarget.onDrop(id)
			} : undefined}
			onClick={() => { if (onOpen) onOpen(); else onToggle?.() }}
			onDoubleClick={onToggle && onOpen ? onOpen : undefined}
			onKeyDown={e => {
				if (e.target !== e.currentTarget) return
				if (e.key === 'Enter') { e.preventDefault(); if (onOpen) onOpen(); else onToggle?.() }
				if (e.key === 'ArrowRight' && expanded === false) onToggle?.()
				if (e.key === 'ArrowLeft' && expanded === true) onToggle?.()
			}}>
			{chevron
				? <span role="button" tabIndex={-1} aria-label={expanded ? labels.collapse : labels.expand} title={expanded ? labels.collapse : labels.expand}
					className={`lw-chevron lw-chevron-button ${expanded ? 'lw-open' : ''}`} onClick={e => { e.stopPropagation(); onToggle?.() }} onDoubleClick={e => e.stopPropagation()}><Icons.chevron /></span>
				: <span className={`lw-chevron ${expanded ? 'lw-open' : ''}`}>{expanded !== undefined && <Icons.chevron />}</span>}
			<span className="lw-tree-icon">{icon}</span>
			<span className="lw-tree-label">{label}</span>{note}
			{actions && <span className="lw-tree-actions" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>{actions}</span>}
		</div>
	)
}

const Action: React.FC<{ label: string, onClick: () => void, children: React.ReactNode }> = ({ label, onClick, children }) => (
	<button className="lw-icon-button" aria-label={label} title={label} onClick={onClick}>{children}</button>
)

/** A node of the administration of a connection, as its host says it (an IDE: its roles, its sessions, its observability) */
export interface AdministrationNode {
	key: string
	label: string
	icon?: React.ReactNode
	title?: string
	/** what a click opens (a page of the host) */
	onOpen?: () => void
	/** the buttons of its row (add one) */
	actions?: { label: string, icon?: React.ReactNode, onClick: () => void }[]
	children?: AdministrationNode[]
}

/**
 * The administration of a connection, next to its schemas: a tree its host gives (what it is and what it opens are of
 * the host); a node with children unfolds, one without them opens.
 */
export const AdministrationTree: React.FC<{ title: string, nodes: AdministrationNode[], theme?: 'light' | 'dark', icon?: React.ReactNode, locale?: string }> = ({ title, nodes, theme, icon, locale }) => {
	const a = adminMessagesOf(locale)
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
	const [open, setOpen] = useState(false)
	const toggle = (key: string) => setExpanded(e => { const n = new Set(e); if (n.has(key)) n.delete(key); else n.add(key); return n })
	const rows = (list: AdministrationNode[], level: number): React.ReactNode[] => list.flatMap(node => {
		const parent = node.children !== undefined
		return [
			<Row key={node.key} level={level} label={node.label} icon={node.icon ?? <Icons.config />} title={node.title}
				expanded={parent ? expanded.has(node.key) : undefined}
				onToggle={parent ? () => toggle(node.key) : undefined}
				onOpen={node.onOpen}
				actions={node.actions?.length ? <>{node.actions.map(a => <Action key={a.label} label={a.label} onClick={a.onClick}>{a.icon ?? <Icons.plus />}</Action>)}</> : undefined} />,
			...(parent && expanded.has(node.key) ? rows(node.children!, level + 1) : [])
		]
	})
	return (
		<ChevronLabels.Provider value={{ expand: a.gridExpand, collapse: a.gridCollapse }}>
		<nav className={`lw-explorer lw-administration lw-workbench lw-${theme ?? 'light'}`} aria-label={title}>
			<div role="tree" aria-label={title} className="lw-tree">
				<Row level={1} label={<strong>{title}</strong>} icon={icon ?? <Icons.administration />} expanded={open} onToggle={() => setOpen(!open)} />
				{open && rows(nodes, 2)}
			</div>
		</nav>
		</ChevronLabels.Provider>
	)
}

/**
 * The schemas on the left: for each, its domain (as YAML, read only), its entities with their properties, and what is
 * saved in it (folders, queries, diagrams) with a name and a description. Folders nest; items and folders are dragged from one folder to another, of their project or of another.
 * The whole workspace is exported to and imported from a JSON file.
 */
/** the nodes of the tree in lowercase, as λORM names them (sources, stages…) */
const lower = (label: string): string => label.toLocaleLowerCase()

export const Explorer: React.FC<ExplorerProps> = ({ refresh, written, onRefreshSchema, schemas, controller, api, locale, theme, activeId, onOpen, onOpenEntity, onOpenDomain, onNewQuery, onNewScript, onNewDiagram, onNewPanel, loadDomain: domainOf, admin, schemaNodes, expanded: expandedProp, onExpandedChange }) => {
	const m = explorerMessagesOf(locale)
	const a = adminMessagesOf(locale)
	const chevronLabels = useMemo(() => ({ expand: a.gridExpand, collapse: a.gridCollapse }), [locale])
	// the lambdaORM.yaml of a schema (to fix one that didn't start, too) and removing it
	const ap = applicationMessagesOf(locale)
	const appKey = (schema: string, project: string) => `${schema}\0${project}`
	/** the content of a project: its file, or as the lambdaORM.yaml has it */
	const loadProject = (schema: string, project: { name: string, file?: string, content?: unknown }) => {
		if (!project.file) return
		if (!admin?.api?.projectFile) { setAppContents(c => ({ ...c, [appKey(schema, project.name)]: a.projectFileUnsupported })); return }
		admin.api.projectFile(schema, project.file.replace(/^\.\//, '')).then(
			read => setAppContents(c => ({ ...c, [appKey(schema, project.name)]: appContentOf((fromYaml(read.text) as any)?.content) })),
			e => setAppContents(c => ({ ...c, [appKey(schema, project.name)]: e?.message ?? String(e) })))
	}
	const projectsOf = (doc: any): { name: string, file?: string, content?: unknown }[] =>
		(Array.isArray(doc?.application?.projects) ? doc.application.projects : []).filter((p: any) => typeof p?.name === 'string')
	const canAddToApplication = (schema: string) => !!admin?.can.applicationWrite && !!admin.api?.addProjectElement && !!schema
	/** the + of a project or of a folder of it: a folder, a query, a listener, a task, or a function by its kind */
	const elementCreators = (schema: string, project: string, folders: string[]) => canAddToApplication(schema)
		? <MenuButton label={ap.add} icon={<Icons.plus />} items={APP_ELEMENT_KINDS.map(kind => ({ label: kind, icon: kind === 'folder' ? <Icons.folderPlus /> : kind === 'query' ? <Icons.queryPlus /> : kind.endsWith('Function') ? ELEMENT_ICONS[kind] : <Icons.plus />, onClick: () => setAppDialog({ kind, schema, project, folders }) }))} />
		: null
	/** what opens an element of a project: the file of its project, or the application when it is written in the lambdaORM.yaml */
	const openProject = (schema: string, project: { file?: string }) => () => {
		if (project.file && admin?.onOpenProjectFile) admin.onOpenProjectFile(schema, project.file.replace(/^\.\//, ''))
		else admin?.onOpenElement?.(schema, { section: 'application' })
	}
	const ELEMENT_ICONS: Record<string, React.ReactNode> = { folder: <Icons.folder />, query: <Icons.query />, script: <Icons.terminal />, listener: <Icons.state />, task: <Icons.terminal />, expressionFunction: <Icons.expressionFunction />, dialectFunction: <Icons.dialectFunction />, transformationFunction: <Icons.transformationFunction /> }
	// what λORM found wrong in a schema that didn't start: marked where it is (the rest opens as always)
	const problemsIn = (schema: string): SchemaProblem[] => {
		const s = schemas.find(x => x.path === schema)
		return s?.status === 'error' ? schemaProblemsOf(s.reason) : []
	}
	const elementProblems = (schema: string, project: string, e: AppTreeElement): SchemaProblem[] => e.type === 'folder'
		? [...problemsIn(schema).filter(p => p.project === project && p.folders?.includes(e.name)), ...(e.content ?? []).flatMap(c => elementProblems(schema, project, c))]
		: problemsOfElement(problemsIn(schema), project, e.name)
	const elementRowsOf = (schema: string, project: { name: string, file?: string }, elements: AppTreeElement[], folders: string[], level: number, k: (part: string) => string): React.ReactNode[] =>
		elements.flatMap(e => {
			const problems = elementProblems(schema, project.name, e)
			// a query, a script or a function by the name it is called (geo.distance), as when it is created
			const shown = e.callName ?? e.name
			const label = problems.length ? <span className="lw-has-problem">{shown} <ProblemMark problems={problems} /></span> : shown
			if (e.type !== 'folder') {
				const open = admin?.onOpenAppElement ? () => admin.onOpenAppElement!(schema, { project: project.name, folders, name: e.name, kind: e.type as AppElementKind }) : openProject(schema, project)
				return [<Row key={`app:${project.name}:${[...folders, e.name].join('/')}`} level={level} label={label} icon={ELEMENT_ICONS[e.type] ?? <Icons.code />} title={problems.length ? problems.map(p => p.message).join('\n') : `${shown} · ${e.type} · ${project.name}`} onOpen={open} />]
			}
			const key = k(`app:${project.name}:${[...folders, e.name].join('/')}`)
			return [
				<Row key={key} level={level} label={label} icon={<Icons.folder />} expanded={expanded.has(key)} onToggle={() => toggle(key)}
					actions={elementCreators(schema, project.name, [...folders, e.name])} />,
				...(expanded.has(key) ? elementRowsOf(schema, project, e.content ?? [], [...folders, e.name], level + 1, k) : [])
			]
		})
	/** the projects of the application in the tree: each one with its folders and elements */
	const projectRows = (schema: string, doc: any, level: number, k: (part: string) => string): React.ReactNode[] => {
		if (doc === undefined) return [<Row key="app-loading" level={level} label={m.loading} icon={null} muted />]
		const projects = projectsOf(doc)
		if (!projects.length) return [<Row key="app-none" level={level} label={a.empty} icon={null} muted />]
		return projects.flatMap(project => {
			const key = k(`app:${project.name}`)
			// written in the lambdaORM.yaml: as it has it now; in its file: the file read when it unfolded
			const content = project.file ? appContents[appKey(schema, project.name)] : appContentOf(project.content)
			const problems = problemsOfProject(problemsIn(schema), project.name)
			return [
				<Row key={key} level={level} label={problems.length ? <span className="lw-has-problem">{project.name} <ProblemMark problems={problems} /></span> : project.name} icon={<Icons.projects />}
					title={problems.length ? problems.map(p => p.message).join('\n') : project.file ?? 'lambdaORM.yaml'}
					expanded={expanded.has(key)} onToggle={() => { toggle(key); if (!expanded.has(key)) loadProject(schema, project) }}
					onOpen={openProject(schema, project)} actions={elementCreators(schema, project.name, [])} />,
				...(expanded.has(key)
					? content === undefined
						? [<Row key={`${key}-loading`} level={level + 1} label={m.loading} icon={null} muted />]
						: typeof content === 'string'
							? [<Row key={`${key}-error`} level={level + 1} label={content} icon={null} muted />]
							: content.length === 0
								? [<Row key={`${key}-none`} level={level + 1} label={a.empty} icon={null} muted />]
								: elementRowsOf(schema, project, content, [], level + 1, k)
					: [])
			]
		})
	}
	const schemaFileRow = (schema: string, level = 2) => admin?.can.configRead
		? <Row level={level} label="lambdaORM.yaml" icon={<Icons.yaml />} onOpen={() => admin.onOpenSchemaFile(schema)} title={a.schemaFile} />
		: null
	/** the files of the projects the lambdaORM.yaml declares (application.projects[].file), as it has them */
	const projectFileRows = (schema: string, doc: any, level: number) => {
		if (doc === undefined) return [<Row key="projects-loading" level={level} label={m.loading} icon={null} muted />]
		const projects: { name?: string, file?: string }[] = Array.isArray(doc?.application?.projects) ? doc.application.projects : []
		return projects.filter(p => typeof p?.file === 'string' && p.file).map(p => {
			const problems = p.name ? problemsOfProject(problemsIn(schema), p.name) : []
			const file = p.file!.replace(/^\.\//, '')
			return <Row key={`project:${p.file}`} level={level} label={problems.length ? <span className="lw-has-problem">{file} <ProblemMark problems={problems} /></span> : file} icon={<Icons.yaml />} title={p.name}
				onOpen={admin?.onOpenProjectFile ? () => admin.onOpenProjectFile!(schema, file) : undefined} />
		})
	}
	/** the files of its views (infrastructure.views[].file), with their roles */
	const viewFileRows = (schema: string, doc: any, level: number) => {
		const views: { name?: string, file?: string }[] = Array.isArray(doc?.infrastructure?.views) ? doc.infrastructure.views : []
		return views.filter(v => typeof v?.file === 'string' && v.file).map(v => (
			<Row key={`view:${v.file}`} level={level} label={v.file!} icon={<Icons.yaml />} title={v.name}
				onOpen={admin?.onOpenViewFile ? () => admin.onOpenViewFile!(schema, v.file!) : undefined} />
		))
	}
	// what the workspace has that the domain doesn't say: the lambdaORM.yaml as written, the files of data/ and src/
	const [docs, setDocs] = useState<Record<string, any>>({})
	const [files, setFiles] = useState<Record<string, { path: string, dir: boolean }[] | string>>({})
	const [roots, setRoots] = useState<Record<string, { data: string, src: string, model: string }>>({})
	// the schema whose code is being built (its dialog), and the code being deleted (its confirmation)
	const [building, setBuilding] = useState<{ schema: string, language?: 'node', name?: string }>()
	// the projects of the application (λORM ≥ 6): the content of each one (its file read, or as the lambdaORM.yaml has it),
	// and the dialog of a new project or of a new element of one
	const [appContents, setAppContents] = useState<Record<string, AppTreeElement[] | string>>({})
	const [appDialog, setAppDialog] = useState<{ kind: 'project', schema: string } | { kind: AppElementKind, schema: string, project: string, folders: string[] }>()
	const [removingCode, setRemovingCode] = useState<{ schema: string, dir: string, name: string }>()
	const loadDoc = (schema: string) => {
		if (!admin?.loadSchemaDoc) return
		admin.loadSchemaDoc(schema).then(doc => setDocs(d => ({ ...d, [schema]: doc ?? {} })), () => setDocs(d => ({ ...d, [schema]: {} })))
	}
	const loadFolder = (schema: string, which: 'data' | 'src') => {
		if (!admin?.loadFiles) return
		const known = roots[schema]
		const id = `${schema}\0${which}`
		admin.loadFiles(schema, known ? known[which] : which === 'data' ? undefined : 'src')
			.then(async answer => {
				setRoots(r => ({ ...r, [schema]: answer.roots }))
				// without its roots, the first answer may be of another folder: ask again for the right one
				const list = known || which === 'data' ? answer : await admin.loadFiles!(schema, answer.roots[which])
				setFiles(f => ({ ...f, [id]: list.files }))
			}, e => setFiles(f => ({ ...f, [id]: e?.message ?? String(e) })))
	}
	// a schema reloaded: what was read of it, again
	const sinceSeen = useRef<Record<string, string | undefined>>({})
	useEffect(() => {
		for (const s of schemas) {
			const before = sinceSeen.current[s.path]
			sinceSeen.current[s.path] = s.since
			if (before === undefined || before === s.since) continue
			if (docs[s.path] !== undefined) loadDoc(s.path)
			for (const which of ['data', 'src'] as const) if (files[`${s.path}\0${which}`] !== undefined) loadFolder(s.path, which)
		}
	}, [schemas])
	// what it works with in each schema (its role of λORM and its stage), read again when one is chosen
	const [scopes, setScopes] = useState<Record<string, { view?: string, stage?: string }>>({})
	const scopePaths = schemas.filter(s => !s.pending).map(s => s.path).join('\n')
	useEffect(() => {
		if (!admin?.loadScope) return
		let alive = true
		for (const path of scopePaths ? scopePaths.split('\n') : []) {
			admin.loadScope(path).then(scope => { if (alive) setScopes(all => ({ ...all, [path]: scope })) }, () => undefined)
		}
		return () => { alive = false }
	}, [scopePaths, admin?.scopeRevision])
	// a write of the section of what is added: an entity of the domain, a source of the infrastructure
	const canWriteOf = (section: string) => canSection(admin?.can, sectionOfElement(section), 'write') && !!admin?.onOpenElement
	const canWrite = canWriteOf('entities')
	// a new source is made step by step: it reads the database (infrastructure.write) and writes the lambdaORM.yaml
	const takesSteps = !!admin?.onSourceWizard && admin.can.configWrite && admin.can.infrastructureWrite
	const newOf = (schema: string, section: 'entities' | 'enums' | 'sources' | 'mappings' | 'stages') => canWriteOf(section)
		? <Action label={format(a.newNamed, { name: a[section] })} onClick={() => section === 'sources' && takesSteps ? admin!.onSourceWizard!(schema) : admin!.onOpenElement!(schema, { section })}><Icons.plus /></Action>
		: null
	/** a source without its connection yet */
	const off = (schema: string, section: string, name: string) => section === 'sources' && isDisconnected((docs[schema]?.infrastructure?.sources ?? []).find((s: any) => s?.name === name))
	const elementRows = (schema: string, section: 'enums' | 'sources' | 'mappings' | 'stages', names: string[], level: number) => names.length === 0
		? [<Row key={`${section}-none`} level={level} label={a.empty} icon={null} muted />]
		: names.map(name => (
			<Row key={`${section}:${name}`} level={level} label={name} note={off(schema, section, name) ? <span className="lw-disconnected" role="img" aria-label={sourceWizardMessagesOf(locale).disconnected} title={sourceWizardMessagesOf(locale).disconnected}><Icons.disconnected size={13} /></span> : undefined} icon={section === 'enums' ? <Icons.enums /> : section === 'mappings' ? <Icons.mappings /> : section === 'sources' ? <Icons.sources /> : <Icons.stages />}
				onOpen={section === 'mappings' && admin?.onOpenMapping ? () => admin.onOpenMapping!(schema, name) : admin?.onOpenElement ? () => admin.onOpenElement!(schema, { section, name }) : undefined}
				actions={section === 'stages' && admin?.onOpenStageDiagram
					? <Action label={`${a.stageDiagram}: ${name}`} onClick={() => admin.onOpenStageDiagram!(schema, name)}><Icons.diagram /></Action>
					: undefined} />
		))
	/**
	 * The views of the schema (infrastructure.views, docs/VIEWS.md): each one with the entities it includes (as it lists
	 * them: a name, a pattern with *, with childs) and its roles (docs/VIEWS_AUTHORIZATION.md); a role opens its form
	 */
	const viewRows = (schema: string, doc: any, k: (part: string) => string, unfold: (part: string, load?: () => void) => () => void, load: () => void, base = 3): React.ReactNode[] => {
		const views: any[] = Array.isArray(doc?.infrastructure?.views) ? doc.infrastructure.views.filter((v: any) => typeof v?.name === 'string') : []
		const known = new Set(namesIn(doc?.domain?.entities))
		const rows: React.ReactNode[] = [<Row key="views" level={base} label={lower(a.views)} icon={<Icons.views />} expanded={expanded.has(k('views'))} onToggle={unfold('views', load)}
			actions={canWriteOf('views') ? <Action label={format(a.newNamed, { name: a.views })} onClick={() => admin!.onOpenElement!(schema, { section: 'views' })}><Icons.plus /></Action> : null} />]
		if (!expanded.has(k('views'))) return rows
		if (doc === undefined) return [...rows, <Row key="views-loading" level={base + 1} label={m.loading} icon={null} muted />]
		if (!views.length) return [...rows, <Row key="views-none" level={base + 1} label={a.empty} icon={null} muted />]
		for (const view of views) {
			const vk = `view:${view.name}`
			// a click on its name opens its form (its entities, a diagram, Edit and Remove); its chevron unfolds it
			const openView = admin?.onOpenElement ? () => admin.onOpenElement!(schema, { section: 'views', name: view.name }) : undefined
			rows.push(<Row key={vk} level={base + 1} label={view.name} icon={<Icons.views />} expanded={expanded.has(k(vk))} onToggle={unfold(vk)} onOpen={openView} />)
			if (!expanded.has(k(vk))) continue
			const entities: any[] = Array.isArray(view.entities) ? view.entities : []
			const roles: any[] = Array.isArray(view.roles) ? view.roles.filter((r: any) => typeof r?.name === 'string') : []
			rows.push(<Row key={`${vk}:e`} level={base + 2} label={a.entities} icon={<Icons.entity />} expanded={expanded.has(k(`${vk}:e`))} onToggle={unfold(`${vk}:e`)} />)
			if (expanded.has(k(`${vk}:e`))) {
				rows.push(...(entities.length === 0
					? [<Row key={`${vk}:e-none`} level={base + 3} label={a.empty} icon={null} muted />]
					: entities.map((e: any, i: number) => {
						const name = String(e?.name ?? '')
						const label = `${name}${e?.childs ? ' + childs' : ''}${e?.filter ? ' · filter' : ''}`
						// a name of the domain opens the entity; a pattern (*) only says what it includes
						return <Row key={`${vk}:e:${i}`} level={base + 3} label={label} icon={<Icons.entity />}
							onOpen={known.has(name) && admin?.onOpenElement ? () => admin.onOpenElement!(schema, { section: 'entities', name }) : undefined} />
					})))
			}
			rows.push(<Row key={`${vk}:r`} level={base + 2} label={a.roles} icon={<Icons.roles />} expanded={expanded.has(k(`${vk}:r`))} onToggle={unfold(`${vk}:r`)}
				actions={canWriteOf('roles') ? <Action label={format(a.newNamed, { name: `${view.name} · ${a.roles}` })} onClick={() => admin!.onOpenElement!(schema, { section: 'roles', view: view.name })}><Icons.plus /></Action> : null} />)
			if (expanded.has(k(`${vk}:r`))) {
				rows.push(...(roles.length === 0
					? [<Row key={`${vk}:r-none`} level={base + 3} label={a.empty} icon={null} muted />]
					: roles.map((r: any) => (
						<Row key={`${vk}:r:${r.name}`} level={base + 3} label={r.extends ? `${r.name} · extends ${r.extends}` : r.name} icon={<Icons.roles />}
							onOpen={admin?.onOpenElement ? () => admin.onOpenElement!(schema, { section: 'roles', view: view.name, name: r.name }) : undefined} />
					))))
			}
		}
		return rows
	}
	const fileRows = (schema: string, which: 'data' | 'src', level: number) => {
		const list = files[`${schema}\0${which}`]
		if (list === undefined) return [<Row key={`${which}-loading`} level={level} label={m.loading} icon={null} muted />]
		if (typeof list === 'string') return [<Row key={`${which}-error`} level={level} label={list} icon={null} muted />]
		const root = roots[schema]?.[which] ?? which
		const shown = list.filter(f => !f.dir)
		if (shown.length === 0) return [<Row key={`${which}-none`} level={level} label={a.empty} icon={null} muted />]
		return shown.map(f => (
			<Row key={f.path} level={level} label={f.path.slice(root.length + 1)} icon={<Icons.query />} title={f.path}
				onOpen={admin?.onOpenFile ? () => admin.onOpenFile!(schema, f.path) : undefined} />
		))
	}
	// the language of a folder of code, by the extensions of its files (the most of them)
	const LANGUAGES: Record<string, string> = { ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', mjs: 'JavaScript', kt: 'Kotlin', java: 'Java', go: 'Go', py: 'Python', cs: 'C#', rs: 'Rust', php: 'PHP', rb: 'Ruby', swift: 'Swift', dart: 'Dart', scala: 'Scala' }
	/** what a node of code is named: its language, and the folder when it is the one of a build (node) */
	const codeName = (folder: string, paths: string[]): string => {
		const counts = new Map<string, number>()
		for (const p of paths) { const language = LANGUAGES[p.split('.').pop()?.toLowerCase() ?? '']; if (language) counts.set(language, (counts.get(language) ?? 0) + 1) }
		const language = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
		if (!language) return folder
		return BUILD_FOLDERS.includes(folder) ? `${language} · ${folder}` : language
	}
	// the source code: a folder of src/ for each language built (node…), with its files and its zip
	const codeRows = (schema: string, level: number, k: (part: string) => string, unfold: (part: string) => () => void) => {
		const list = files[`${schema}\0src`]
		if (list === undefined) return [<Row key="code-loading" level={level} label={m.loading} icon={null} muted />]
		if (typeof list === 'string') return [<Row key="code-error" level={level} label={list} icon={null} muted />]
		const root = roots[schema]?.src ?? 'src'
		const codes = [...new Set(list.filter(f => f.path.startsWith(`${root}/`)).map(f => f.path.slice(root.length + 1).split('/')[0]).filter(Boolean))].sort()
		if (codes.length === 0) return [<Row key="code-none" level={level} label={a.empty} icon={null} muted />]
		return codes.flatMap(name => {
			const dir = `${root}/${name}`
			const inside = list.filter(f => !f.dir && f.path.startsWith(`${dir}/`))
			const label = codeName(name, inside.map(f => f.path))
			const api = admin?.api
			const canBuild = !!admin?.can.sourceCodeWrite && !!api
			const actions = (
				<>
					{api?.folderZip && <Action label={format(a.downloadZip, { name: label })} onClick={() => { api.folderZip!(schema, dir).then(blob => downloadBlob(blob, `${schema.replace(/\//g, '_') || 'root'}-${name}.zip`), e => setMessage(e?.message ?? String(e))) }}><Icons.download /></Action>}
					{canBuild && BUILD_FOLDERS.includes(name) && (
						<Action label={format(a.rebuildCode, { name: label })} onClick={() => setBuilding({ schema, language: name as 'node', name: label })}><Icons.rebuild /></Action>
					)}
					{canBuild && api!.removeCode && <Action label={format(a.removeCode, { name: label })} onClick={() => setRemovingCode({ schema, dir, name: label })}><Icons.trash /></Action>}
				</>
			)
			return [
				<Row key={`code:${name}`} level={level} label={label} icon={<Icons.code />} title={dir} expanded={expanded.has(k(`code:${name}`))} onToggle={unfold(`code:${name}`)} actions={actions} />,
				...(expanded.has(k(`code:${name}`))
					? inside.length
						? inside.map(f => <Row key={f.path} level={level + 1} label={f.path.slice(dir.length + 1)} icon={<Icons.query />} title={f.path} onOpen={admin?.onOpenFile ? () => admin.onOpenFile!(schema, f.path) : undefined} />)
						: [<Row key={`code:${name}-none`} level={level + 1} label={a.empty} icon={null} muted />]
					: [])
			]
		})
	}
	const namesIn = (list: unknown): string[] => Array.isArray(list) ? list.map((e: any) => e?.name).filter((n: unknown): n is string => typeof n === 'string') : []
	// the abstract entities, as the lambdaORM.yaml says them (the completed domain has none): `abstract: true` among the
	// entities, and domain.abstracts once λORM has it (L52); by name
	const abstractsIn = (doc: any): { name: string, extends?: string }[] => [
		...(Array.isArray(doc?.domain?.abstracts) ? doc.domain.abstracts : []),
		...(Array.isArray(doc?.domain?.entities) ? doc.domain.entities.filter((e: any) => e?.abstract === true) : [])
	].filter((e: any) => typeof e?.name === 'string').map((e: any) => ({ name: e.name, ...(typeof e.extends === 'string' ? { extends: e.extends } : {}) }))
		.sort((x, y) => x.name.localeCompare(y.name))
	// as the entities, with what each inherits: from the completed domain (λORM ≥ 5, domain.abstracts), else from the
	// lambdaORM.yaml; each opens its view (Edit there, as an entity)
	const abstractRows = (schema: string, doc: any, level: number): React.ReactNode[] => {
		const served = domains[schema]
		const completed = typeof served === 'object' && Array.isArray(served.abstracts) ? served.abstracts : undefined
		if (completed) {
			const list = [...completed].sort((x, y) => x.name.localeCompare(y.name)).map(e => ({ ...e, abstract: true }))
			if (list.length === 0) return [<Row key="abstracts-none" level={level} label={m.none} icon={null} muted />]
			return list.flatMap(entity => entityNode(schema, entity, level, 'abstract', basesOf(entity.extends).length ? format(m.extendsEntity, { name: basesOf(entity.extends).join(', ') }) : undefined))
		}
		if (doc === undefined) return [<Row key="abstracts-loading" level={level} label={m.loading} icon={null} muted />]
		const all = sourceEntitiesOf(doc)
		const list = abstractsIn(doc).map(e => abstractEntityOf(all, e.name)).filter(Boolean)
		if (list.length === 0) return [<Row key="abstracts-none" level={level} label={m.none} icon={null} muted />]
		return list.flatMap(entity => entityNode(schema, entity, level, 'abstract', entity.extends ? format(m.extendsEntity, { name: entity.extends }) : undefined))
	}
	const removeSchema = (schema: string) => admin?.can.schemaAdmin
		? <Action label={`${a.removeSchema} ${schema || '/'}`} onClick={() => admin.onRemoveSchema(schema)}><Icons.trash /></Action>
		: null
	const state = useSyncExternalStore(controller.subscribe, controller.getState)
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set(expandedProp ?? []))
	// what was unfolded, restored (the state of the session): it replaces what there is
	useEffect(() => { if (expandedProp) setExpanded(new Set(expandedProp)) }, [expandedProp])
	useEffect(() => { onExpandedChange?.([...expanded]) }, [expanded])
	// the text that narrows the entities of each schema
	const [filters, setFilters] = useState<Record<string, string>>({})
	const [domains, setDomains] = useState<Record<string, DomainInfo | string>>({})
	const [dialog, setDialog] = useState<Dialog>()
	const [message, setMessage] = useState<string>()
	const file = useRef<HTMLInputElement>(null)

	// the first schema starts open
	const first = schemas[0]?.path
	useEffect(() => { if (first !== undefined) setExpanded(e => e.size ? e : new Set([`s:${first}`])) }, [first])
	useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(undefined), 5000); return () => clearTimeout(t) }, [message])

	const toggle = (key: string) => setExpanded(e => { const n = new Set(e); if (n.has(key)) n.delete(key); else n.add(key); return n })
	const open = (key: string) => setExpanded(e => e.has(key) ? e : new Set(e).add(key))

	// what an unfolded branch shows, read when it was unfolded by a restored session (not by a click)
	const requested = useRef(new Set<string>())
	useEffect(() => {
		for (const s of schemas) {
			const has = (part: string) => expanded.has(`${part}:${s.path}`)
			const once = (id: string, load: () => void) => { if (!requested.current.has(id)) { requested.current.add(id); load() } }
			if (has('d') || has('e') || has('n')) loadDomain(s.path)
			if (has('i') || has('ab') || has('mappings') || has('sources') || has('stages') || has('app') || has('cf')) once(`doc:${s.path}`, () => loadDoc(s.path))
			if (has('da')) once(`data:${s.path}`, () => loadFolder(s.path, 'data'))
			if (has('sc')) once(`src:${s.path}`, () => loadFolder(s.path, 'src'))
			// the projects of the application unfolded: the file of each one (read when its lambdaORM.yaml is)
			for (const project of projectsOf(docs[s.path])) {
				if (project.file && has(`app:${project.name}`) && appContents[appKey(s.path, project.name)] === undefined) once(`project:${s.path}:${project.name}`, () => loadProject(s.path, project))
			}
		}
	}, [expanded, schemas, docs])

	// a schema reloaded (another since): its domain and its YAML again (abstracts, infrastructure), if they were read
	const seen = useRef<Record<string, string | undefined>>({})
	useEffect(() => {
		for (const s of schemas) {
			const before = seen.current[s.path]
			seen.current[s.path] = s.since
			if (before === undefined || before === s.since) continue
			if (docs[s.path] !== undefined) loadDoc(s.path)
			// the files of its projects read: again
			for (const project of projectsOf(docs[s.path])) if (appContents[appKey(s.path, project.name)] !== undefined) loadProject(s.path, project)
			if (domains[s.path] === undefined) continue
			const read = domainOf ?? (api.domain ? (path: string) => api.domain!(path) : undefined)
			if (read) read(s.path).then(domain => setDomains(d => ({ ...d, [s.path]: domain })), () => undefined)
		}
	}, [schemas])

	const loadDomain = (schema: string) => {
		if (domains[schema] !== undefined) return
		const read = domainOf ?? (api.domain ? (path: string) => api.domain!(path) : undefined)
		if (!read) { setDomains(d => ({ ...d, [schema]: 'no domain' })); return }
		setDomains(d => ({ ...d, [schema]: m.loading }))
		read(schema).then(domain => setDomains(d => ({ ...d, [schema]: domain })), e => setDomains(d => ({ ...d, [schema]: e?.message ?? String(e) })))
	}

	// written by the wizard: its file is read at once (it doesn't wait for the gateway to reload the schema), and what it
	// added is in sight; the rest of the tree stays as it is
	useEffect(() => {
		if (!written?.n) return
		loadDoc(written.schema)
		setExpanded(e => new Set([...e, ...['s', 'i', 'out', 'mappings', 'sources'].map(part => `${part}:${written.schema}`)]))
	}, [written?.n])

	// Refresh: what it read of the schema (or of all) is read again (its domain, its YAML, its folders)
	useEffect(() => {
		if (!refresh?.n) return
		const of = (path: string) => refresh.schema === undefined || refresh.schema === path
		const read = domainOf ?? (api.domain ? (path: string) => api.domain!(path) : undefined)
		for (const path of Object.keys(domains)) {
			if (!of(path) || !read) continue
			read(path).then(domain => setDomains(d => ({ ...d, [path]: domain })), e => setDomains(d => ({ ...d, [path]: e?.message ?? String(e) })))
		}
		for (const path of Object.keys(docs)) if (of(path)) loadDoc(path)
		for (const id of Object.keys(files)) {
			const [path, which] = id.split('\0')
			if (of(path) && (which === 'data' || which === 'src')) loadFolder(path, which)
		}
	}, [refresh?.n])

	const move = (id: string, parentId: string | undefined) => { controller.move(id, parentId).catch(e => setMessage(problemText(e, m))) }

	const download = () => {
		const url = URL.createObjectURL(new Blob([controller.exportText()], { type: 'application/json' }))
		const link = document.createElement('a')
		link.href = url
		link.download = `lambdaorm-workspace-${new Date().toISOString().slice(0, 10)}.json`
		document.body.appendChild(link)
		link.click()
		link.remove()
		setTimeout(() => URL.revokeObjectURL(url), 1000)
	}
	const chooseFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const chosen = e.target.files?.[0]
		e.target.value = ''
		if (!chosen) return
		const text = await chosen.text()
		setDialog({ kind: 'import', text })
	}
	const importAs = (text: string, mode: 'merge' | 'replace') => {
		setDialog(undefined)
		controller.importText(text, mode).then(n => setMessage(format(m.importDone, { n })), e => setMessage(problemText(e, m)))
	}

	const creators = (schema: string, parentId?: string, top = false) => (
		<MenuButton label={m.add} icon={<Icons.plus />} items={[
			{ label: top ? a.newProject : m.newFolder, icon: <Icons.folderPlus />, onClick: () => setDialog({ kind: 'folder', schema, parentId, project: top }) },
			{ label: m.newQuery, icon: <Icons.queryPlus />, onClick: () => onNewQuery(schema, parentId) },
			...(onNewScript ? [{ label: m.newScript, icon: <Icons.terminal />, onClick: () => onNewScript(schema, parentId) }] : []),
			...(onNewDiagram ? [{ label: m.newDiagram, icon: <Icons.diagramPlus />, onClick: () => onNewDiagram(schema, parentId) }] : []),
			...(onNewPanel ? [{ label: m.newPanel, icon: <Icons.dashboard />, onClick: () => onNewPanel(schema, parentId) }] : [])
		]} />
	)

	const savedRows = (schema: string, parentId: string | undefined, level: number): React.ReactNode[] =>
		childrenOf(state.items, schema, parentId).flatMap(item => {
			const key = `f:${item.id}`
			const isFolder = item.kind === 'folder'
			const edit = (
				<>
					<Action label={m.edit} onClick={() => setDialog({ kind: 'edit', item })}><Icons.edit /></Action>
					<Action label={m.remove} onClick={() => setDialog({ kind: 'delete', item })}><Icons.trash /></Action>
				</>
			)
			const row = (
				<Row key={item.id} level={level} label={item.name} title={item.description ? `${item.name}\n${item.description}` : item.name}
					icon={isFolder ? <Icons.folder /> : item.kind === 'panel' ? <Icons.dashboard /> : item.kind === 'diagram' ? (item.stage ? <Icons.stages /> : <Icons.diagram />) : item.kind === 'query' && item.mode === 'script' ? <Icons.terminal /> : <Icons.query />}
					expanded={isFolder ? expanded.has(key) : undefined} active={item.id === activeId}
					onToggle={isFolder ? () => toggle(key) : undefined} onOpen={isFolder ? undefined : () => onOpen(item)}
					drag={item.parentId ? item.id : undefined}
					dropTarget={isFolder ? { accepts: id => canDropIn(state.items, id, item.id), onDrop: id => { move(id, item.id); open(key) } } : undefined}
					actions={isFolder ? <>{creators(schema, item.id)}{edit}</> : edit} />
			)
			return isFolder && expanded.has(key) ? [row, ...savedRows(schema, item.id, level + 1)] : [row]
		})

	// an entity of the tree (an abstract one too): its name opens its view; unfolded, its properties and relations
	const propertyRow = (entity: EntityInfo, name: string, key: string, level: number) => {
		const p = (entity.properties ?? []).find(q => q.name === name)!
		const isKey = (entity.primaryKey ?? []).includes(name)
		// the field of a relation to one (N — 1): a foreign key
		const isForeign = !isKey && (entity.relations ?? []).some(r => r.type === 'oneToMany' && r.from === name)
		const tag = isKey ? 'PK' : isForeign ? 'FK' : ''
		// as the boxes of the diagrams: PK / FK, the icon of its type (its whole type on hover), its name
		return <Row key={key} level={level} icon={null} muted={!isKey} title={`${p.name}: ${typeText(p)}`}
			label={<span className="lw-property"><span className={`lw-key-tag${tag ? ` lw-key-${tag.toLowerCase()}` : ''}`}>{tag}</span>
				<TypeIcon kind={typeKind(p.type, { enum: p.enum, key: isKey })} title={typeText(p)} size={13} />
				<span className={isKey ? 'lw-pk' : isForeign ? 'lw-fk' : ''}>{p.name}</span></span>} />
	}
	const relationRow = (schema: string, entity: EntityInfo, name: string, key: string, level: number) => {
		const r = (entity.relations ?? []).find(q => q.name === name)!
		return <Row key={key} level={level} icon={null} title={`${r.name}: ${r.from} → ${r.entity}.${r.to} (${r.type})`}
			onOpen={() => onOpenEntity(schema, r.entity)}
			actions={<Action label={`${m.open} ${r.entity}`} onClick={() => onOpenEntity(schema, r.entity)}><Icons.open /></Action>}
			label={<span className="lw-property"><span>{r.name}</span><span className="lw-type">→ {r.entity} · {cardinalityOf(r)}</span></span>} />
	}
	// kind: of the entities (the keys a saved session has unfolded) or of the abstracts
	const entityNode = (schema: string, entity: EntityInfo, level: number, kind: 'entity' | 'abstract', title?: string, matched?: { properties: string[], relations: string[] }): React.ReactNode[] => {
		const [k, kp, kr] = kind === 'entity' ? ['en', 'ep', 'er'] : ['ab', 'abp', 'abr']
		const key = `${k}:${schema}:${entity.name}`
		const propertiesKey = `${kp}:${schema}:${entity.name}`
		const relationsKey = `${kr}:${schema}:${entity.name}`
		const relations = entity.relations ?? []
		const rows: React.ReactNode[] = [
			<Row key={key} level={level} label={entity.name} icon={<Icons.entity />} title={title ?? `${entity.name} — ${m.openEntity}`}
				expanded={expanded.has(key)} onToggle={() => toggle(key)} onOpen={() => onOpenEntity(schema, entity.name)} />
		]
		if (!expanded.has(key)) {
			// what the filter found in it, without opening it
			rows.push(...(matched?.properties ?? []).map(name => propertyRow(entity, name, `${key}.p.${name}`, level + 1)))
			rows.push(...(matched?.relations ?? []).map(name => relationRow(schema, entity, name, `${key}.r.${name}`, level + 1)))
			return rows
		}
		rows.push(<Row key={propertiesKey} level={level + 1} label={`${m.properties} (${entity.properties?.length ?? 0})`} icon={null}
			expanded={expanded.has(propertiesKey)} onToggle={() => toggle(propertiesKey)} />)
		if (expanded.has(propertiesKey)) rows.push(...(entity.properties ?? []).map(p => propertyRow(entity, p.name, `${propertiesKey}.${p.name}`, level + 2)))
		rows.push(<Row key={relationsKey} level={level + 1} label={`${m.relations} (${relations.length})`} icon={null}
			expanded={expanded.has(relationsKey)} onToggle={() => toggle(relationsKey)} />)
		if (expanded.has(relationsKey)) rows.push(...relations.map(r => relationRow(schema, entity, r.name, `${relationsKey}.${r.name}`, level + 2)))
		return rows
	}
	const entityRows = (schema: string): React.ReactNode[] => {
		const domain = domains[schema]
		if (domain === undefined) return []
		if (typeof domain === 'string') return [<Row key="e-status" level={4} label={domain} icon={null} muted />]
		const filter = filters[schema] ?? ''
		const found = filterEntities(domain.entities, filter)
		const head = (
			<div key="e-filter" className="lw-tree-filter" style={{ paddingLeft: 6 + 4 * INDENT }}>
				<input type="search" value={filter} placeholder={m.filterEntities} aria-label={m.filterEntities} spellCheck={false}
					onChange={e => setFilters(f => ({ ...f, [schema]: e.target.value }))}
					onKeyDown={e => { if (e.key === 'Escape') setFilters(f => ({ ...f, [schema]: '' })) }} />
				{filter.trim() !== '' && <span className="lw-type" role="status">{format(m.matchesOf, { n: found.length, total: domain.entities.length })}</span>}
			</div>
		)
		if (found.length === 0) return [head, <Row key="e-none" level={4} label={m.noMatches} icon={null} muted />]
		return [head, ...found.flatMap(({ entity, properties, relations }) => entityNode(schema, entity, 4, 'entity', undefined, { properties, relations }))]
	}

	const folders = (schema: string) => folderPaths(state.items, schema)

	// the nodes of its host in a schema: one with children unfolds (kept with the others: x:<schema>:<key>), one without opens
	const hostRows = (schema: string, nodes: AdministrationNode[], level: number): React.ReactNode[] => nodes.flatMap(node => {
		const key = `x:${schema}:${node.key}`
		const parent = node.children !== undefined
		return [
			<Row key={key} level={level} label={node.label} icon={node.icon ?? <Icons.config />} title={node.title}
				expanded={parent ? expanded.has(key) : undefined} onToggle={parent ? () => toggle(key) : undefined} onOpen={node.onOpen}
				actions={node.actions?.length ? <>{node.actions.map(x => <Action key={x.label} label={x.label} onClick={x.onClick}>{x.icon ?? <Icons.plus />}</Action>)}</> : undefined} />,
			...(parent && expanded.has(key) ? (node.children!.length ? hostRows(schema, node.children!, level + 1) : [<Row key={`${key}-none`} level={level + 1} label={a.empty} icon={null} muted />]) : [])
		]
	})

	return (
		<ChevronLabels.Provider value={chevronLabels}>
		<nav className={`lw-explorer lw-workbench lw-${theme ?? 'light'}`} aria-label={m.explorer}>
			<input ref={file} type="file" accept="application/json,.json" hidden onChange={chooseFile} aria-label={m.importWorkspace} />
			<div role="tree" aria-label={m.explorer} className="lw-tree">
				{/* the node Schemas of the connection, next to its Administration: its schemas one level in */}
				<Row level={1} label={<strong>{a.schemas}</strong>} icon={<Icons.schemas />} expanded={!expanded.has(SCHEMAS_FOLDED)} onToggle={() => toggle(SCHEMAS_FOLDED)}
					actions={<>
						{admin?.can.schemaAdmin && <Action label={a.newSchema} onClick={admin.onNewSchema}><Icons.schemaPlus /></Action>}
						<Action label={m.exportWorkspace} onClick={download}><Icons.exportFolder /></Action>
						<Action label={m.importWorkspace} onClick={() => file.current?.click()}><Icons.importFolder /></Action>
					</>} />
				{!state.durable && <div className="lw-notice">{m.notDurable}</div>}
				{state.error && <div className="lw-notice" role="alert">{state.error}</div>}
				{message && <div className="lw-notice lw-toast" role="status">{message}</div>}
				{!expanded.has(SCHEMAS_FOLDED) && <TreeDepth.Provider value={1}>
				{schemas.map(s => {
					const key = `s:${s.path}`
					// one whose lambdaORM.yaml has an error opens as the others (from its files), its problems marked where they are
					const opens = s.status === 'ready' || (s.status === 'error' && !!admin?.loadSchemaDoc)
					if (!opens) {
						// a schema that didn't start (a database down, a variable not set): its reason, nothing to do in it
						return (
							<React.Fragment key={s.path}>
								<Row level={1} label={<span>{s.path || '/'} <span className="lw-type">{format(m.schemaStatus, { status: s.status })}</span></span>}
									icon={<Icons.schema />} muted expanded={expanded.has(key)} onToggle={() => toggle(key)} title={s.reason ?? s.status} actions={removeSchema(s.path)} />
								{expanded.has(key) && <div className="lw-schema-reason" role="note" style={{ paddingLeft: 6 + 2 * INDENT + 22 }}>{s.reason ?? m.noReason}</div>}
								{expanded.has(key) && schemaFileRow(s.path)}
							</React.Fragment>
						)
					}
					// the schema as its workspace is: config, domain, application, infrastructure, data, src, projects
					const k = (part: string) => `${part}:${s.path}`
					const domainInfo = domains[s.path]
					const enums = typeof domainInfo === 'object' ? namesIn((domainInfo as any).enums) : []
					const doc = docs[s.path]
					const projects = expanded.has(k('p')) ? savedRows(s.path, undefined, 3) : []
					const unfold = (part: string, load?: () => void) => () => { toggle(k(part)); if (!expanded.has(k(part))) load?.() }
					const scope = scopes[s.path]
					const scopeText = scope?.view ? `${scope.view}${scope.stage ? ` · ${scope.stage}` : ''}` : undefined
					return (
						<React.Fragment key={s.path}>
							<Row level={1} label={(
								<span>
									{s.path || '/'}
									{s.pending && <> <span className="lw-pending" aria-label={m.schemaPending}>⚠</span></>}
									{s.status !== 'ready' && <> <span className="lw-type">{format(m.schemaStatus, { status: s.status })}</span> <ProblemMark problems={schemaProblemsOf(s.reason ?? s.status)} /></>}
									{scopeText && <> <span className="lw-schema-scope" title={scopeText}>{scopeText}</span></>}
								</span>
							)}
								icon={<Icons.schema />} expanded={expanded.has(key)}
								onToggle={() => toggle(key)}
								onOpen={admin?.onOpenSchema ? () => admin.onOpenSchema!(s.path) : undefined}
								title={s.pending ? `${m.schemaPending}: ${s.pending}` : undefined}
								actions={onRefreshSchema ? <Action label={format(m.refreshOf, { name: s.path || '/' })} onClick={() => onRefreshSchema(s.path)}><Icons.refresh /></Action> : undefined} />
							{expanded.has(key) && (
								<>
									{s.pending && <div className="lw-schema-reason lw-schema-pending" role="note" style={{ paddingLeft: 6 + 2 * INDENT + 22 }}>{m.schemaPending}: {s.pending}</div>}
									{s.status !== 'ready' && <div className="lw-schema-reason lw-schema-error" role="alert" style={{ paddingLeft: 6 + 2 * INDENT + 22 }}>{s.reason ?? m.noReason}</div>}
									{admin?.can.applicationRead && admin.onOpenElement && (
										<>
											{/* its name opens the application (its YAML); unfolded, its projects, each with its folders and elements */}
											<Row level={2} label={problemsIn(s.path).some(p => p.project) ? <span className="lw-has-problem">{a.application} <ProblemMark problems={problemsIn(s.path).filter(p => p.project)} /></span> : a.application}
												icon={<Icons.application />} onOpen={() => admin.onOpenElement!(s.path, { section: 'application' })}
												expanded={admin.loadSchemaDoc ? expanded.has(k('app')) : undefined} onToggle={admin.loadSchemaDoc ? unfold('app', () => loadDoc(s.path)) : undefined}
												actions={admin.can.applicationWrite && admin.api?.createProject ? <Action label={ap.newProject} onClick={() => setAppDialog({ kind: 'project', schema: s.path })}><Icons.plus /></Action> : null} />
											{expanded.has(k('app')) && projectRows(s.path, doc, 3, k)}
										</>
									)}
									<Row level={2} label={a.domain} icon={<Icons.domain />} expanded={expanded.has(k('d'))} onToggle={unfold('d', () => loadDomain(s.path))}
										onOpen={() => onOpenDomain(s.path)} title={`${m.domainYaml} — ${m.readOnly}`} />
									{expanded.has(k('d')) && (
										<>
											{/* the abstract ones first: the entities extend them */}
											{/* from the completed domain (λORM ≥ 5: domain.abstracts, no schemaRead needed), else from the lambdaORM.yaml */}
											{((typeof domainInfo === 'object' && Array.isArray(domainInfo.abstracts) && domainInfo.abstracts.length > 0) || (admin?.can.domainRead && admin.loadSchemaDoc && admin.onOpenElement)) && (
												<>
													<Row level={3} label={a.abstracts} icon={<Icons.entity />} expanded={expanded.has(k('ab'))}
														onToggle={unfold('ab', () => { loadDomain(s.path); if (admin?.loadSchemaDoc) loadDoc(s.path) })}
														actions={canWrite && admin?.onOpenElement ? <Action label={format(a.newNamed, { name: a.abstracts })} onClick={() => admin.onOpenElement!(s.path, { section: 'abstracts' })}><Icons.plus /></Action> : null} />
													{expanded.has(k('ab')) && abstractRows(s.path, doc, 4)}
												</>
											)}
											<Row level={3} label={m.entities} icon={<Icons.entity />} expanded={expanded.has(k('e'))}
												onToggle={unfold('e', () => loadDomain(s.path))} actions={newOf(s.path, 'entities')} />
											{expanded.has(k('e')) && entityRows(s.path)}
											<Row level={3} label={a.enums} icon={<Icons.enums />} expanded={expanded.has(k('n'))}
												onToggle={unfold('n', () => loadDomain(s.path))} actions={newOf(s.path, 'enums')} />
											{expanded.has(k('n')) && elementRows(s.path, 'enums', enums, 4)}
										</>
									)}
									{((admin?.can.infrastructureRead && admin.loadSchemaDoc) || admin?.can.configRead || (admin?.can.stateRead && admin.loadFiles) || (admin?.can.sourceCodeRead && admin.loadFiles)) && (
										<Row level={2} label={a.infrastructure} icon={<Icons.infrastructure />} expanded={expanded.has(k('i'))} onToggle={unfold('i', () => loadDoc(s.path))} />
									)}
									{/* in: its views, its source code, its state; out: its config, mappings, sources, stages, variables */}
									{expanded.has(k('i')) && ((admin?.can.infrastructureRead && admin.loadSchemaDoc) || (admin?.can.stateRead && admin.loadFiles) || (admin?.can.sourceCodeRead && admin.loadFiles)) && (
										<Row level={3} label={a.infrastructureIn} icon={<Icons.inbound />} expanded={expanded.has(k('in'))} onToggle={unfold('in', () => loadDoc(s.path))} />
									)}
									{expanded.has(k('i')) && expanded.has(k('in')) && admin?.can.infrastructureRead && admin.loadSchemaDoc && viewRows(s.path, doc, k, unfold, () => loadDoc(s.path), 4)}
									{expanded.has(k('i')) && expanded.has(k('in')) && admin?.can.sourceCodeRead && admin.loadFiles && (
										<>
											<Row level={4} label={lower(a.sourceCode)} icon={<Icons.src />} expanded={expanded.has(k('sc'))} onToggle={unfold('sc', () => loadFolder(s.path, 'src'))}
												actions={admin.can.sourceCodeWrite && admin.api ? <Action label={`${a.build}: ${s.path || '/'}`} onClick={() => setBuilding({ schema: s.path })}><Icons.code /></Action> : null} />
											{expanded.has(k('sc')) && codeRows(s.path, 5, k, unfold)}
										</>
									)}
									{expanded.has(k('i')) && expanded.has(k('in')) && admin?.can.stateRead && admin.loadFiles && (
										<>
											<Row level={4} label={lower(a.state)} icon={<Icons.state />} expanded={expanded.has(k('st'))} onToggle={unfold('st')} />
											{expanded.has(k('st')) && <Row level={5} label={a.data} icon={<Icons.data />} expanded={expanded.has(k('da'))} onToggle={unfold('da', () => loadFolder(s.path, 'data'))} />}
											{expanded.has(k('st')) && expanded.has(k('da')) && fileRows(s.path, 'data', 5)}
										</>
									)}
																		{expanded.has(k('i')) && (admin?.can.configRead || (admin?.can.infrastructureRead && admin.loadSchemaDoc)) && (
										<Row level={3} label={a.infrastructureOut} icon={<Icons.outbound />} expanded={expanded.has(k('out'))} onToggle={unfold('out', () => loadDoc(s.path))} />
									)}
									{expanded.has(k('i')) && expanded.has(k('out')) && admin?.can.configRead && (
										<>
											{/* the configuration files: the lambdaORM.yaml, and the files of its views and of the projects of its application */}
											<Row level={4} label={lower(a.config)} icon={<Icons.config />} expanded={expanded.has(k('cf'))} onToggle={unfold('cf', () => loadDoc(s.path))} />
											{expanded.has(k('cf')) && (
												<>
													{schemaFileRow(s.path, 5)}
													{viewFileRows(s.path, doc, 5)}
													{projectFileRows(s.path, doc, 5)}
												</>
											)}
										</>
									)}
									{expanded.has(k('i')) && expanded.has(k('out')) && admin?.can.infrastructureRead && admin.loadSchemaDoc && (
										<>
											{(['mappings', 'sources', 'stages'] as const).flatMap(section => [
												<Row key={section} level={4} label={lower(a[section])} icon={section === 'mappings' ? <Icons.mappings /> : section === 'sources' ? <Icons.sources /> : <Icons.stages />} expanded={expanded.has(k(section))}
													onToggle={unfold(section, () => loadDoc(s.path))} actions={newOf(s.path, section)} />,
												...(expanded.has(k(section)) ? (doc === undefined ? [<Row key={`${section}-loading`} level={5} label={m.loading} icon={null} muted />] : elementRows(s.path, section, namesIn(doc?.infrastructure?.[section]), 5)) : [])
											])}
											{admin.onOpenElement && (
												<Row level={4} label={lower(a.variables)} icon={<Icons.variables />} onOpen={() => admin.onOpenElement!(s.path, { section: 'variables' })} />
											)}
										</>
									)}
									<Row level={2} label={a.projects} icon={<Icons.projects />} expanded={expanded.has(k('p'))} onToggle={unfold('p')}
										actions={creators(s.path, undefined, true)} />
									{projects}
									{expanded.has(k('p')) && state.loaded && projects.length === 0 && <Row level={3} label={m.nothingSaved} icon={null} muted />}
									{schemaNodes && hostRows(s.path, schemaNodes(s.path), 2)}
								</>
							)}
						</React.Fragment>
					)
				})}
				</TreeDepth.Provider>}
			</div>

			{removingCode && admin?.api?.removeCode && (
				<ConfirmDialog title={a.removeCode.replace('{name}', removingCode.name)} confirm={format(a.removeCode, { name: '' }).trim()} cancel={m.cancel} theme={theme}
					message={format(a.removeCodeConfirm, { name: removingCode.name, dir: removingCode.dir })}
					onConfirm={() => {
						const { schema, name } = removingCode
						admin.api!.removeCode!(schema, removingCode.dir).then(() => { setMessage(format(a.removedCode, { name })); loadFolder(schema, 'src') }, e => setMessage(e?.message ?? String(e)))
					}}
					onClose={() => setRemovingCode(undefined)} />
			)}
			{appDialog?.kind === 'project' && admin?.api?.createProject && (
				<NewProjectDialog locale={locale} theme={theme} onClose={() => setAppDialog(undefined)}
					onCreate={async project => {
						const schema = appDialog.schema
						await admin.api!.createProject!(schema, project)
						setMessage(format(ap.created, { name: project.name }))
						loadDoc(schema)
						setExpanded(e => new Set([...e, `app:${schema}`]))
					}} />
			)}
			{appDialog && appDialog.kind !== 'project' && admin?.api?.addProjectElement && (
				<NewAppElementDialog kind={appDialog.kind} where={[appDialog.project, ...appDialog.folders].join(' / ')} locale={locale} theme={theme} onClose={() => setAppDialog(undefined)}
					onCreate={async ({ name, description }) => {
						const { schema, project, folders, kind } = appDialog as { schema: string, project: string, folders: string[], kind: AppElementKind }
						// not a folder: its form, in a tab; its Save creates it with what its kind needs
						if (kind !== 'folder' && admin.onOpenAppElement) {
							admin.onOpenAppElement(schema, { project, folders, name, kind, isNew: true, ...(description ? { description } : {}) })
							return
						}
						await admin.api!.addProjectElement!(schema, { project, ...(folders.length ? { folders } : {}), element: { name, type: 'folder', ...(description ? { description } : {}), content: [] } })
						setMessage(format(ap.created, { name: `${project}.${name}` }))
						const doc: any = docs[schema]
						const ref = projectsOf(doc).find(p => p.name === project)
						if (ref?.file) loadProject(schema, ref)
						loadDoc(schema)
					}} />
			)}
			{building && admin?.api && (
				<BuildDialog admin={admin.api} schema={building.schema} language={building.language} locale={locale} theme={theme} onClose={() => setBuilding(undefined)}
					onBuilt={(built, language) => {
						const { schema, name } = building
						setMessage(format(a.rebuilt, { name: name ?? language, n: built.filter(f => f.written === 'created' || f.written === 'updated').length }))
						loadFolder(schema, 'src')
						setExpanded(e => new Set([...e, `sc:${schema}`]))
					}} />
			)}
			{dialog?.kind === 'folder' && (
				<ItemDialog title={dialog.project ? a.newProject : m.newFolder} submit={m.create} texts={m} theme={theme} initial={{ parentId: dialog.parentId }} folders={folders(dialog.schema)}
					onClose={() => setDialog(undefined)}
					onSubmit={async v => {
						try { const f = await controller.createFolder({ schema: dialog.schema, ...v }); open(v.parentId ? `f:${v.parentId}` : `s:${dialog.schema}`); open(`f:${f.id}`) } catch (e) { return problemText(e, m) }
					}} />
			)}
			{dialog?.kind === 'edit' && (
				<ItemDialog title={m.edit} submit={m.save} texts={m} theme={theme}
					initial={{ name: dialog.item.name, description: dialog.item.description, parentId: dialog.item.parentId }}
					folders={folders(dialog.item.schema).filter(f => !subtreeOf(state.items, dialog.item.id).includes(f.id))}
					onClose={() => setDialog(undefined)}
					onSubmit={async v => {
						try {
							if (v.parentId !== dialog.item.parentId) await controller.move(dialog.item.id, v.parentId)
							await controller.update(dialog.item.id, { name: v.name, description: v.description ?? '' })
						} catch (e) { return problemText(e, m) }
					}} />
			)}
			{dialog?.kind === 'delete' && (
				<ConfirmDialog title={m.deleteTitle} confirm={m.remove} cancel={m.cancel} theme={theme}
					message={dialog.item.kind === 'folder'
						? format(m.confirmDeleteFolder, { name: dialog.item.name, n: subtreeOf(state.items, dialog.item.id).length - 1 })
						: format(m.confirmDelete, { name: dialog.item.name })}
					onConfirm={() => { controller.remove(dialog.item.id).catch(e => setMessage(problemText(e, m))) }}
					onClose={() => setDialog(undefined)} />
			)}
			{dialog?.kind === 'import' && (
				<Modal title={m.importWorkspace} onClose={() => setDialog(undefined)} theme={theme}>
					<div className="lw-form-actions lw-column">
						<button className="lw-primary" onClick={() => importAs(dialog.text, 'merge')}>{m.importMerge}</button>
						<button className="lw-danger" onClick={() => importAs(dialog.text, 'replace')}>{m.importReplace}</button>
						<button onClick={() => setDialog(undefined)}>{m.cancel}</button>
					</div>
				</Modal>
			)}
		</nav>
		</ChevronLabels.Provider>
	)
}

/** what λORM found wrong there: its messages on hover and for a reader of the screen */
const ProblemMark: React.FC<{ problems: SchemaProblem[] }> = ({ problems }) => (
	<span className="lw-problem" role="img" aria-label={problems.map(p => p.message).join('; ')} title={problems.map(p => p.message).join('\n')}>⚠</span>
)
