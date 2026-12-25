import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AdminApiPort, SchemaInfo } from '../application/ports'
import { WorkspaceController } from '../application/workspaceController'
import { adminMessagesOf } from '../domain/adminI18n'
import { explorerMessagesOf } from '../domain/explorerI18n'
import { format, Locale } from '../domain/i18n'
import { informationMessagesOf } from '../domain/informationI18n'
import { fromYaml } from '../domain/results'
import { ActionList } from './ActionList'
import { useBarItems } from './BarMenu'
import { BarFilter, rowHas } from './BarPlace'
import { Icons, Modal } from './dialogs'
import { problemText } from './Explorer'
import { saveText } from './Exports'
import { InformationTab, namesIn } from './Information'
import { useRecentTab } from './useRecentTab'

/** what the lambdaORM.yaml of a schema says of it */
interface About { name?: string, description?: string, version?: string, entities: number, sources: number }

const SEEN = 'lambdaorm.schemas.view'
const seenAs = (): 'grid' | 'cards' => { try { return globalThis.localStorage?.getItem(SEEN) === 'cards' ? 'cards' : 'grid' } catch { return 'grid' } }

/**
 * The schemas of a gateway. Information: each one with its description, in a grid or as cards (the View of the bar), a
 * click opens it. Actions: what is saved in the workbench of all of them, exported and imported.
 */
export const SchemasView: React.FC<{
	schemas: SchemaInfo[]
	controller: WorkspaceController
	/** reads what each one says of itself; without it (or its permission), only their routes and states */
	admin?: AdminApiPort
	locale?: Locale
	theme?: 'light' | 'dark'
	/** changes when a schema is another: read again */
	revision?: string
	onOpen: (schema: string) => void
}> = ({ schemas, controller, admin, locale, theme, revision, onOpen }) => {
	const a = adminMessagesOf(locale)
	const x = explorerMessagesOf(locale)
	const t = informationMessagesOf(locale)
	const [tab, setTab] = useRecentTab(['information', 'actions'], 'information')
	const [as, setAs] = useState(seenAs)
	const [filter, setFilter] = useState('')
	const [about, setAbout] = useState<Record<string, About>>({})
	const [message, setMessage] = useState<{ text: string, failed?: boolean }>()
	const [read, setRead] = useState<string>()
	const file = useRef<HTMLInputElement>(null)
	const paths = schemas.map(s => s.path).join('\n')
	useEffect(() => {
		if (!admin) return
		let alive = true
		for (const { path } of schemas) {
			admin.readSchema(path, true).then(({ text }) => {
				const doc: any = fromYaml(text)
				const said = (value: unknown) => value === undefined || value === null ? undefined : String(value)
				if (alive) setAbout(all => ({ ...all, [path]: { name: said(doc?.name), description: said(doc?.description), version: said(doc?.version), entities: namesIn(doc?.domain?.entities).length, sources: namesIn(doc?.infrastructure?.sources).length } }))
			}).catch(() => undefined)
		}
		return () => { alive = false }
	}, [admin, paths, revision])

	const show = (next: 'grid' | 'cards') => { setAs(next); try { globalThis.localStorage?.setItem(SEEN, next) } catch { /* no storage */ } }
	const exportAll = () => saveText(controller.exportText(), `lambdaorm-workspace-${new Date().toISOString().slice(0, 10)}`, 'json', 'application/json')
	const askFile = () => file.current?.click()
	const importAs = (text: string, mode: 'merge' | 'replace') => {
		setRead(undefined)
		controller.importText(text, mode).then(n => setMessage({ text: format(x.importDone, { n }) }), e => setMessage({ text: problemText(e, x), failed: true }))
	}
	useBarItems({
		exports: [{ of: 'workbench', label: 'JSON', run: exportAll }],
		imports: [{ of: 'workbench', label: 'JSON…', run: askFile }],
		views: tab === 'information'
			? [{ label: a.schemas, options: [{ label: x.asGrid, on: as === 'grid', run: () => show('grid') }, { label: x.asCards, on: as === 'cards', run: () => show('cards') }] }]
			: []
	})
	const shown = useMemo(() => schemas.map(s => ({ ...s, about: about[s.path] })).filter(s => rowHas(filter, s.path || '/', s.status, s.about?.name, s.about?.description)), [schemas, about, filter])
	const opens = (s: SchemaInfo) => !!admin && (s.status === 'ready' || s.status === 'error')
	const nameOf = (s: SchemaInfo) => opens(s)
		? <button type="button" className="lw-link" onClick={() => onOpen(s.path)}>{s.path || '/'}</button>
		: <strong>{s.path || '/'}</strong>
	const stateOf = (s: SchemaInfo) => <span className={s.status === 'ready' ? 'lw-ok' : 'lw-error-text'} title={s.reason}>{s.status}</span>
	return (
		<section className="lw-commands" aria-label={a.schemas}>
			<div className="lw-header">
				<div className="lw-title-row"><h2 className="lw-title">{a.schemas}</h2></div>
				<div className="lw-toolbar" role="tablist" aria-label={a.schemas}>
					<InformationTab selected={tab === 'information'} onSelect={() => setTab('information')} locale={locale} />
					<button type="button" role="tab" aria-selected={tab === 'actions'} className={tab === 'actions' ? 'lw-active' : ''} onClick={() => setTab('actions')}><Icons.run size={14} />{a.actions}</button>
				</div>
			</div>
			<input ref={file} type="file" accept="application/json,.json" hidden aria-label={x.importWorkspace} onChange={e => {
				const chosen = e.target.files?.[0]
				e.target.value = ''
				if (chosen) chosen.text().then(setRead, problem => setMessage({ text: String(problem?.message ?? problem), failed: true }))
			}} />
			{message && <div className="lw-notice" role={message.failed ? 'alert' : 'status'}>{message.text}</div>}
			{tab === 'information' && (
				<>
					<BarFilter value={filter} onChange={setFilter} label={x.findSchema} />
					{shown.length === 0 && <p className="lw-type">{a.empty}</p>}
					{shown.length > 0 && as === 'grid' && (
						<table className="lw-table lw-schemas-grid" aria-label={a.schemas}>
							<thead><tr><th>schema</th><th>{t.name}</th><th>{t.description}</th><th>{t.version}</th><th>{t.entities}</th><th>sources</th><th>{x.stateOf}</th></tr></thead>
							<tbody>
								{shown.map(s => (
									<tr key={s.path}>
										<td>{nameOf(s)}</td><td>{s.about?.name}</td><td className="lw-schemas-text">{s.about?.description}</td><td>{s.about?.version}</td><td>{s.about?.entities}</td><td>{s.about?.sources}</td><td>{stateOf(s)}</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
					{shown.length > 0 && as === 'cards' && (
						<ul className="lw-known-cards" aria-label={a.schemas}>
							{shown.map(s => (
								<li key={s.path}>
									<div className="lw-known-head"><Icons.schema size={20} /><div>{nameOf(s)}{s.about?.name && s.about.name !== s.path && <span className="lw-known-category">{s.about.name}</span>}</div></div>
									<p className="lw-known-text" title={s.about?.description}>{s.about?.description}</p>
									<div className="lw-known-foot">
										<span className="lw-known-facts">{s.about && <><span>{t.entities}: {s.about.entities}</span><span>sources: {s.about.sources}</span>{s.about.version && <span>{s.about.version}</span>}</>}</span>
										{stateOf(s)}
									</div>
								</li>
							))}
						</ul>
					)}
				</>
			)}
			{tab === 'actions' && (
				<ActionList locale={locale} actions={[
					{ key: 'import', name: x.importWorkspace, icon: <Icons.upload size={18} />, text: x.importWorkbenchText, allowed: true, onRun: askFile },
					{ key: 'export', name: x.exportWorkspace, icon: <Icons.download size={18} />, text: x.exportWorkbenchText, allowed: true, onRun: exportAll }
				]} />
			)}
			{read !== undefined && (
				<Modal title={x.importWorkspace} onClose={() => setRead(undefined)} theme={theme}>
					<div className="lw-form-actions lw-column">
						<button type="button" className="lw-primary" onClick={() => importAs(read, 'merge')}>{x.importMerge}</button>
						<button type="button" className="lw-danger" onClick={() => importAs(read, 'replace')}>{x.importReplace}</button>
						<button type="button" onClick={() => setRead(undefined)}>{x.cancel}</button>
					</div>
				</Modal>
			)}
		</section>
	)
}
