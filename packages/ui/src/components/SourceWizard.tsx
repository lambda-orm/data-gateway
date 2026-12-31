import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AdminApiPort, KnownProjectPlan, SourceStructure, SourceTable, WizardPreview, WizardTarget } from '../application/ports'
import { connectionOf, initialForm, passwordInVariable, plainSecretIn, secretFieldOf, suggestedFieldVariable, suggestedVariable } from '../domain/connectionForm'
import { addsOnlySource, DIALECT_NAMES, DialectInfo, dialectInfo } from '../domain/dialects'
import { format } from '../domain/i18n'
import { chosenContent, databaseName, KnownProduct, MOCK, productsOf, queriesOf, sourceNameOf } from '../domain/knownSchemas'
import { namePattern } from '../domain/namePattern'
import { fromYaml } from '../domain/results'
import {
	chosenColumns, collisions, columnType, emptyChoice, flipTable, keyColumns, KnownTable, knownTable, knownTables, newColumns, relatedTables, selectionOf, sourcesOf,
	stagesOf, WizardChoice, withColumns
} from '../domain/sourceWizard'
import { SourceWizardMessages, sourceWizardMessagesOf } from '../domain/sourceWizardI18n'
import { SourceMessages, sourceMessagesOf } from '../domain/sourceI18n'
import { ConnectionEditor } from './ConnectionEditor'
import { SchemaDiff } from './CommandsPanel'
import { DialectCatalog, DialectFacts, DialectIcon } from './DialectCatalog'
import { Icons } from './dialogs'
import { KnownCatalog, ProductLinks } from './KnownCatalog'
import { KnownProject } from './KnownProject'
import { ProductIcon } from './ProductIcon'
import { Steps } from './Steps'

export interface SourceWizardProps {
	admin: AdminApiPort
	schema: string
	/** the source it starts with; without it, a new one: of a known product or of any other database */
	source?: string
	theme?: 'light' | 'dark'
	locale?: string
	onClose: () => void
	/** the schema was written */
	onDone: () => void
	/** a new source by its form, without steps (an API, or an empty one) */
	onByHand?: () => void
	/** application.write: the project of a known schema can be added */
	canProject?: boolean
	/** as a part of another wizard (a new schema): its title, its steps before and after these, and what leaving it is */
	title?: string
	before?: string[]
	after?: string[]
	closeLabel?: string
}

type Step = 'origin' | 'dialect' | 'version' | 'take' | 'project' | 'connection' | 'source' | 'entities' | 'properties' | 'review'
type Origin = 'known' | 'unknown'
const FROM_DATABASE: Step[] = ['source', 'entities', 'properties', 'review']

/** of an engine without tables to read, only its source */
const ONLY_SOURCE: Step[] = ['source', 'review']
const NEW = ''
/** the url of the connection of an API */
const urlOf = (connection: any): string => typeof connection === 'object' && connection ? String(connection.url ?? '').trim() : ''
const errorOf = (e: any): string => e?.message ?? String(e)

/**
 * A new source, step by step (docs/SOURCE.md §11), in a tab of its own. Of a known product: which one, its version and its
 * database, its entities and properties, the queries of its project and, when it is known, its connection. Of any other
 * database: its engine, its connection, its tables and the columns of each one; of a REST API, the same from its OpenAPI document. With `source`, more tables of one of the schema.
 * Nothing is written until the last step (what changes in the lambdaORM.yaml), and a database is only read.
 */
export const SourceWizard: React.FC<SourceWizardProps> = ({ admin, schema, source: initial, theme = 'light', locale, onClose, onDone, onByHand, canProject = true, title, before = [], after = [], closeLabel }) => {
	const w = sourceWizardMessagesOf(locale)
	const m = sourceMessagesOf(locale)
	const [step, setStep] = useState<Step>(initial === undefined ? 'origin' : 'source')
	const [origin, setOrigin] = useState<Origin>()
	// a known schema: the product, its version and its database, the databases of that version
	const [products, setProducts] = useState<KnownProduct[]>()
	const [product, setProduct] = useState<KnownProduct>()
	const [version, setVersion] = useState('')
	const [databases, setDatabases] = useState<{ dialect: string, entities: number, connection?: unknown }[]>([])
	const [project, setProject] = useState<KnownProjectPlan>()
	const [queries, setQueries] = useState<string[]>([])
	const [later, setLater] = useState(true)
	// its sample data in the place of its database: the entities it has, and whether they are used
	const [sample, setSample] = useState<{ entities: number }>()
	const [useSample, setUseSample] = useState(false)
	const isKnown = origin === 'known'
	const isMock = isKnown && useSample && !!sample
	const isPublic = isKnown && !!product?.public
	// the source: one of the schema by its name, or a new one
	const [saved, setSaved] = useState(initial ?? NEW)
	const [source, setSource] = useState<{ name: string, dialect: string, connection?: unknown }>({ name: '', dialect: 'PostgreSQL' })
	// the engine chosen of an unknown origin (the source has one from the start)
	const [engine, setEngine] = useState<string>()
	const onlySource = saved === NEW && !isKnown && addsOnlySource(source.dialect)
	const fromSource = onlySource ? ONLY_SOURCE : FROM_DATABASE
	const steps: Step[] = initial !== undefined
		? fromSource
		: isKnown
			? ['origin', 'version', 'take', ...(canProject && admin.knownProject && admin.createProject ? ['project' as const] : []), ...(isMock ? [] : ['connection' as const]), 'review']
			: ['origin', 'dialect', ...fromSource]
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string>()

	// the schema as it is
	const [doc, setDoc] = useState<any>()
	const [defined, setDefined] = useState<string[]>([])

	const [variables, setVariables] = useState<Record<string, string>>({})
	// an API: its OpenAPI document, by its URL or a file
	const [document, setDocument] = useState<{ url: string, file?: string, text?: string }>({ url: '' })
	const [stage, setStage] = useState<string>()
	const [entityPrefix, setEntityPrefix] = useState('')

	// what was read, for which source, and what was chosen of it
	const [read, setRead] = useState<{ key: string, structure: SourceStructure }>()
	const [choice, setChoice] = useState<WizardChoice>(emptyChoice)
	const [preview, setPreview] = useState<WizardPreview>()

	const sources = useMemo(() => sourcesOf(doc), [doc])
	const names = useMemo<string[]>(() => (doc?.infrastructure?.sources ?? []).map((s: any) => s?.name).filter(Boolean), [doc])
	const stages = useMemo(() => stagesOf(doc), [doc])
	const known = useMemo(() => saved === NEW ? {} : knownTables(doc, saved), [doc, saved])
	const structure = read?.structure
	const tables = useMemo(() => [...(structure?.entities ?? [])].sort((x, y) => x.mapping.localeCompare(y.mapping)), [structure])

	// a password goes to a variable of the .env, one that isn't used: only the password when the form of the connection
	// has it (host, user… are seen in the schema), else the whole connection
	const isApi = saved === NEW && !isKnown && source.dialect === 'Http'
	// an API or an MCP server of a known product: it has no tables to read either
	const onlyReached = isApi || onlySource || (isKnown && (source.dialect === 'Http' || addsOnlySource(source.dialect)))
	const connects = saved === NEW && !(isKnown && (later || isMock))
	const secret = connects && plainSecretIn(source.connection)
	const secretField = secret ? secretFieldOf(source.dialect, source.connection) : undefined
	const alone = secret && passwordInVariable(source.dialect, source.connection, 'X') !== undefined
	const variable = useMemo(() => {
		const wanted = alone ? suggestedFieldVariable(source.name, secretField ?? 'password') : suggestedVariable(source.name)
		let name = wanted
		for (let n = 2; defined.includes(name) || variables[name] !== undefined; n++) name = `${wanted}_${n}`
		return name
	}, [source.name, alone, secretField, defined, variables])

	const target = (): WizardTarget => {
		const known = isKnown && product
			? { known: { name: product.name, version, dialect: isMock ? MOCK : source.dialect } }
			: isApi ? { openapi: document.text !== undefined ? { text: document.text } : { url: document.url.trim() } } : {}
		if (!connects) return { schema, source: { name: saved === NEW ? source.name.trim() : saved }, ...known }
		const kept = !secret
			? { connection: source.connection }
			: passwordInVariable(source.dialect, source.connection, variable)
				?? { connection: `\${${variable}}`, value: typeof source.connection === 'string' ? source.connection : JSON.stringify(source.connection) }
		// the variables saved while filling in the form that it no longer uses are not kept
		const text = JSON.stringify(kept.connection ?? '')
		const given = Object.fromEntries(Object.entries(variables).filter(([name]) => new RegExp(`\\$\\{?${name}\\b`).test(text)))
		if ('value' in kept) given[variable] = kept.value
		return {
			schema,
			source: { name: source.name.trim(), dialect: source.dialect, connection: kept.connection },
			...known,
			...(Object.keys(given).length ? { variables: given } : {})
		}
	}

	// the form of a connection works on a schema: here nothing is saved yet, so its variables are kept until the end
	const current = useRef({ variables, target, source, onlyReached })
	current.current = { variables, target, source, onlyReached }
	const draft = useMemo<AdminApiPort>(() => Object.assign(Object.create(admin) as AdminApiPort, {
		variables: async () => ({ variables: [...defined, ...Object.keys(current.current.variables)].map(name => ({ name, defined: true, usedBy: [], used: false })) }),
		setVariables: async (_schema: string, change: { set?: Record<string, string> }) => {
			const next = { ...current.current.variables, ...change.set }
			setVariables(next)
			return { variables: [...defined, ...Object.keys(next)].map(name => ({ name, defined: true, usedBy: [], used: false })) }
		},
		// a test that reads what the next step shows
		testConnection: async () => {
			const start = Date.now()
			// an API, or a store without tables: only that its server is reached. What it doesn't have in the .env yet goes with it
			if (current.current.onlyReached) {
				const text = Object.entries(current.current.variables).reduce((all, [name, value]) => all.split(`\${${name}}`).join(JSON.stringify(value).slice(1, -1)), JSON.stringify(current.current.source.connection ?? {}))
				return admin.testConnection!(schema, { dialect: current.current.source.dialect, connection: JSON.parse(text) })
			}
			// the database itself is asked, also of a known product
			const asked = { ...current.current.target(), known: undefined }
			try {
				await admin.wizardStructure!({ ...asked, source: { ...asked.source, name: asked.source.name || 'test' } })
				return { ok: true, ms: Date.now() - start }
			} catch (e) { return { ok: false, ms: Date.now() - start, error: errorOf(e) } }
		}
	}), [admin, schema, defined])

	const attempt = async (task: () => Promise<void>) => {
		setBusy(true)
		setError(undefined)
		try { await task() } catch (e) { setError(errorOf(e)) } finally { setBusy(false) }
	}

	useEffect(() => {
		attempt(async () => {
			const [file, env] = await Promise.all([admin.readSchema(schema), admin.variables(schema).then(r => r.variables.filter(v => v.defined).map(v => v.name), () => [])])
			const found: any = fromYaml(file.text)
			setDoc(found ?? {})
			setDefined(env)
			setStage(stagesOf(found)[0])
		})
	}, [admin, schema])

	const chooseDialect = (d: DialectInfo) => {
		setError(undefined)
		setEngine(d.dialect)
		// another engine, another connection: the one its form proposes (its host and its port), when it does
		const proposed = initialForm(d.dialect)
		const connection = Object.keys(proposed.values).length ? connectionOf(d.dialect, proposed) : undefined
		setSource(s => s.dialect === d.dialect && s.connection !== undefined ? s : { ...s, dialect: d.dialect, connection })
		setStep('source')
	}
	const chooseKnown = () => {
		setOrigin('known')
		if (!products) attempt(async () => setProducts(productsOf(await admin.knownSchemas!())))
	}
	/** the databases of a version: the one chosen stays when it has it */
	const toVersion = (chosen: KnownProduct, wanted: string) => attempt(async () => {
		const found = await admin.knownSchema!(chosen.name, wanted)
		setDatabases(found.dialects)
		setSample(admin.createMock ? found.mock : undefined)
		if (product?.name !== chosen.name) setUseSample(false)
		// the one suggested for another product
		if (product && product.name !== chosen.name && entityPrefix === product.prefix) setEntityPrefix('')
		const again = product?.name === chosen.name
		// a public source comes with its connection; one of another product is not kept
		const proposed = found.dialects[0]?.connection
		if (!again) setLater(proposed === undefined)
		setProduct(chosen)
		setVersion(wanted)
		setSource(s => ({
			...s,
			...(again ? {} : { connection: proposed }),
			name: again && s.name ? s.name : sourceNameOf(chosen.name, names),
			dialect: again && found.dialects.some(d => d.dialect === s.dialect) ? s.dialect : found.dialects[0]?.dialect ?? s.dialect
		}))
		setStep('version')
	})
	const toTake = () => attempt(async () => {
		const asked = { schema, source: { name: source.name.trim() }, known: target().known }
		const key = JSON.stringify(asked.known)
		if (read?.key !== key) {
			setRead({ key, structure: await admin.wizardStructure!(asked) })
			setChoice(emptyChoice())
			setQueries([])
		}
		setStep('take')
	})
	const fromTake = () => steps.includes('project')
		? attempt(async () => {
			const planned = await admin.knownProject!({ schema, source: { name: source.name.trim() }, known: target().known, ...selection() })
			setProject(planned)
			// what was chosen before and can't be planned now is out
			const able = queriesOf(planned).filter(q => q.ok).map(q => q.key)
			setQueries(now => now.filter(k => able.includes(k)))
			setStep('project')
		})
		: afterProject()
	const toEntities = () => attempt(async () => {
		const asked = target()
		const keyOf = (connection: unknown) => JSON.stringify([asked.schema, { ...asked.source, connection }, asked.variables, asked.openapi])
		if (read?.key !== keyOf(asked.source.connection)) {
			const structure = await admin.wizardStructure!(asked)
			let { connection } = asked.source
			if (isApi && typeof source.connection !== 'string' && !urlOf(source.connection)) {
				// where the API is, as its document says
				if (!structure.url) throw new Error(w.noApiUrl)
				connection = { ...(source.connection as object ?? {}), url: structure.url }
				setSource(s => ({ ...s, connection }))
			}
			setRead({ key: keyOf(connection), structure })
			setChoice(emptyChoice())
		}
		setStep('entities')
	})
	/** what was chosen, as the gateway takes it */
	const selection = () => ({ ...(stage ? { stage } : {}), ...(entityPrefix && saved === NEW ? { entityPrefix } : {}), ...selectionOf(structure!, choice, known) })
	const toReview = () => attempt(async () => {
		setPreview(await admin.wizardPreview!(onlySource ? { ...target(), onlySource, ...(stage ? { stage } : {}) } : { ...target(), ...selection() }))
		setStep('review')
	})
	const afterProject = () => isMock ? toReview() : go('connection')()
	const written = useRef(false)
	const fileInput = useRef<HTMLInputElement>(null)
	const adds = isKnown && steps.includes('project') && queries.length > 0
	const apply = () => attempt(async () => {
		// written already, and its project failed: only the project is tried again
		if (!written.current) {
			// the connection finds its variable when the schema loads
			const { variables: given } = target()
			if (given) await admin.setVariables(schema, { set: given })
			// before the schema that uses it: λORM would open an empty one
			if (isMock) await admin.createMock!(schema, { name: product!.name, version })
			await admin.writeSchema(schema, preview!.text, preview!.version!)
			written.current = true
		}
		if (project && adds) await admin.createProject!(schema, { name: project.name, description: project.description, content: chosenContent(project, queries) })
		onDone()
	})

	const at = steps.indexOf(step)
	const named = source.name.trim() !== '' && !names.some(n => n.toLowerCase() === source.name.trim().toLowerCase())
	const connected = source.connection !== undefined && source.connection !== ''
	const colliding = saved === NEW && structure ? collisions(structure, choice, entityPrefix, (doc?.domain?.entities ?? []).map((x: any) => String(x?.name))) : []
	const ready: Record<Step, boolean> = {
		origin: !!doc && (origin === 'unknown' || (isKnown && !!product)),
		dialect: engine !== undefined && engine === source.dialect,
		version: named && databases.length > 0,
		take: choice.tables.length > 0 && !colliding.length,
		project: true,
		connection: later || connected,
		source: !!doc && (saved !== NEW || (named && (isApi ? document.text !== undefined || document.url.trim() !== '' : connected))),
		entities: choice.tables.length > 0 && !colliding.length,
		properties: true,
		review: !!preview
	}
	const go = (to: Step) => () => { setError(undefined); setStep(to) }
	const next: Record<Step, () => void> = {
		origin: () => isKnown ? toVersion(product!, version || product!.versions[0]) : go('dialect')(),
		dialect: go('source'),
		version: toTake, take: fromTake, project: afterProject, connection: toReview,
		source: onlySource ? toReview : toEntities, entities: go('properties'), properties: toReview, review: apply
	}
	const info = dialectInfo(source.dialect)
	const labels: Record<Step, string> = {
		origin: w.stepOrigin, dialect: w.stepDialect, version: w.stepVersion, take: w.stepTake, project: w.stepProject, connection: w.stepConnection,
		source: initial === undefined ? w.stepConnection : w.stepSource, entities: m.stepEntities, properties: m.stepProperties, review: m.stepReview
	}
	const nameField = (
		<label className="lw-form-field"><span>{w.sourceName}</span>
			<input aria-label="source name" value={source.name} onChange={e => setSource({ ...source, name: e.target.value.replace(/[^A-Za-z0-9_-]/g, '') })} />
		</label>
	)
	const prefixInput = <input aria-label={w.entityPrefix} size={12} value={entityPrefix} onChange={e => setEntityPrefix(e.target.value.replace(/[^A-Za-z0-9_]/g, '').replace(/^[0-9]+/, ''))} />
	// of a known product, the one it suggests: by a click, as it is empty until one wants it
	const suggested = isKnown ? product?.prefix : undefined
	const suggestion = suggested && suggested !== entityPrefix && <button type="button" onClick={() => setEntityPrefix(suggested)}>{format(w.usePrefix, { prefix: suggested })}</button>
	const prefixField = (
		<>
			<label className="lw-form-field"><span>{w.entityPrefix}</span>{prefixInput}</label>
			{suggestion && <div className="lw-prefix-suggested">{suggestion}</div>}
			<p className="lw-hint">{w.entityPrefixNote}</p>
		</>
	)
	const collisionNotice = colliding.length > 0 && <div className="lw-notice">{w.collide} <code>{colliding.join(', ')}</code></div>
	const stageField = stages.length > 1 && (
		<label className="lw-form-field"><span>stage</span>
			<select aria-label="stage" value={stage} onChange={e => setStage(e.target.value)}>{stages.map(s => <option key={s} value={s}>{s}</option>)}</select>
		</label>
	)
	const connection = (
		<>
			<ConnectionEditor key={source.dialect} admin={draft} schema={schema} source={source.name} dialect={source.dialect} value={source.connection}
				onChange={connection => setSource(s => ({ ...s, connection }))} editable canAdmin saved={false} keepsSecrets locale={locale} />
			{secret && <p className="lw-hint">{format(w.keptIn, { name: variable })}</p>}
		</>
	)

	return (
		<div className={`lw-source-wizard lw-workbench lw-${theme}`}>
			<h3>{title ?? (initial === undefined ? w.newTitle : w.title)}{isKnown && product && step !== 'origin' ? ` · ${product.title} ${version}` : ''} <code>/{schema}</code></h3>
			<div className="lw-wizard-head">
				<Steps steps={[
					...before.map((label, i) => ({ id: `before:${i}`, label, fixed: true })),
					...(origin || initial !== undefined ? steps : (['origin'] as Step[])).map(s => ({ id: s, label: labels[s] })),
					...(origin || initial !== undefined ? after : []).map((label, i) => ({ id: `after:${i}`, label }))
				]} current={step} open={!origin && initial === undefined}
					disabled={busy} onBack={id => go(id as Step)()} />
				<div className="lw-form-actions">
					<button type="button" onClick={onClose}>{closeLabel ?? m.cancel}</button>
					<button type="button" disabled={busy || at <= 0} onClick={() => go(steps[at - 1])()}>{m.back}</button>
					<button type="button" className="lw-primary" disabled={busy || !ready[step]} onClick={next[step]}>{step !== 'review' ? m.next : w.apply}</button>
				</div>
			</div>
			{busy && doc && step !== 'review' && <p className="lw-type" role="status">{step === 'source' && !onlySource ? isApi ? w.readingApi : w.reading : w.preparing}</p>}
			{error && <div className="lw-notice" role="alert">{error}</div>}
			<div className="lw-source-wizard-body">
				{step === 'origin' && (
					<>
						<div className="lw-origins" role="group" aria-label={w.stepOrigin}>
							<button type="button" aria-label={w.known} aria-pressed={isKnown} className={isKnown ? 'lw-active' : ''} disabled={!admin.knownSchemas} onClick={chooseKnown}>
								<Icons.known size={20} /><span><strong>{w.known}</strong><span className="lw-type">{w.knownText}</span></span>
							</button>
							<button type="button" aria-label={w.unknown} aria-pressed={origin === 'unknown'} className={origin === 'unknown' ? 'lw-active' : ''} onClick={() => { setOrigin('unknown'); setError(undefined) }}>
								<Icons.sources size={20} /><span><strong>{w.unknown}</strong><span className="lw-type">{w.unknownText}</span></span>
							</button>
						</div>
						{onByHand && !isKnown && <button type="button" className="lw-link" onClick={onByHand}>{w.byHand}</button>}
						{isKnown && products && <KnownCatalog w={w} products={products} chosen={product?.name} onChoose={p => toVersion(p, product?.name === p.name ? version : p.versions[0])} />}
					</>
				)}

				{step === 'dialect' && <DialectCatalog w={w} chosen={engine} onChoose={chooseDialect} />}

				{step === 'version' && product && (
					<div>
						<div className="lw-known-head lw-known-chosen">
							<ProductIcon product={product} size={52} />
							<div><strong>{product.title}</strong><span>{product.description}</span><span className="lw-known-under"><ProductLinks w={w} product={product} text />{product.license && <span>{w.license}: {product.license}</span>}</span></div>
						</div>
						<label className="lw-form-field"><span>{w.version}</span>
							<select aria-label={w.version} value={version} disabled={busy} onChange={e => toVersion(product, e.target.value)}>{product.versions.map(v => <option key={v} value={v}>{v}</option>)}</select>
						</label>
						<p className="lw-hint">{w.versionNote}</p>
						{sample && (
							<div className="lw-origins" role="group" aria-label={w.connectTo}>
								<button type="button" aria-label={w.realDatabase} aria-pressed={!isMock} className={isMock ? '' : 'lw-active'} onClick={() => setUseSample(false)}>
									<Icons.sources size={20} /><span><strong>{w.realDatabase}</strong><span className="lw-type">{w.realDatabaseText}</span></span>
								</button>
								<button type="button" aria-label={w.mock} aria-pressed={isMock} className={isMock ? 'lw-active' : ''} onClick={() => setUseSample(true)}>
									<Icons.known size={20} /><span><strong>{w.mock}</strong><span className="lw-type">{w.mockText} · {format(w.entitiesIn, { n: sample.entities })}</span></span>
								</button>
							</div>
						)}
						{!isMock && <label className="lw-form-field"><span>{w.dialect}</span>
							<select aria-label="dialect" value={source.dialect} onChange={e => setSource({ ...source, dialect: e.target.value, connection: databases.find(d => d.dialect === e.target.value)?.connection })}>
								{databases.map(d => <option key={d.dialect} value={d.dialect}>{databaseName(d.dialect)} · {format(w.entitiesIn, { n: d.entities })}</option>)}
							</select>
						</label>}
						{nameField}
						{prefixField}
						{stageField}
					</div>
				)}

				{(step === 'take' || step === 'entities') && saved === NEW && <div className="lw-toolbar"><label className="lw-type" title={w.entityPrefixNote}>{w.entityPrefix} {prefixInput}</label>{suggestion}</div>}
				{(step === 'take' || step === 'entities') && collisionNotice}
				{step === 'take' && structure && <Entities w={w} m={m} structure={structure} tables={tables} choice={choice} known={known} prefix={saved === NEW ? entityPrefix : ''} onChange={setChoice} whole />}
				{step === 'project' && project && <KnownProject w={w} project={project} chosen={queries} onChange={setQueries} />}

				{step === 'connection' && (
					<div>
						<label className="lw-check"><input type="checkbox" checked={later} onChange={e => setLater(e.target.checked)} /> {w.connectLater}</label>
						{isPublic && !later && <p className="lw-hint">{w.publicNote}</p>}
						{later ? <p className="lw-hint">{w.later}</p> : connection}
					</div>
				)}

				{step === 'source' && (
					<div>
						{initial !== undefined && sources.length > 0 && (
							<label className="lw-form-field"><span>source</span>
								<select aria-label="source" value={saved} onChange={e => setSaved(e.target.value)}>
									{sources.map(s => <option key={s.name} value={s.name}>{s.name} · {s.dialect}</option>)}
									<option value={NEW}>{w.newSource}</option>
								</select>
							</label>
						)}
						{saved === NEW && initial === undefined && info && (
							<div className="lw-known-head lw-known-chosen">
								<DialectIcon info={info} size={52} />
								<div><strong>{info.title}</strong><span className="lw-known-under"><DialectFacts w={w} info={info} /><button type="button" className="lw-link" onClick={go('dialect')}>{w.changeDialect}</button></span></div>
							</div>
						)}
						{saved === NEW && (
							<>
								{nameField}
								{initial !== undefined && <label className="lw-form-field"><span>{w.dialect}</span>
									<select aria-label="dialect" value={source.dialect} onChange={e => setSource({ ...source, dialect: e.target.value, connection: (e.target.value === 'Http') === isApi ? source.connection : undefined })}>{DIALECT_NAMES.map(d => <option key={d} value={d}>{d}</option>)}</select>
								</label>}
								{onlySource ? <p className="lw-hint">{w.onlySourceNote}</p> : prefixField}
								{isApi && (
									<>
										<label className="lw-form-field"><span>{w.openapi}</span>
											<input aria-label="openapi" type="url" placeholder="https://api.example.com/openapi.json" value={document.file ?? document.url} readOnly={document.file !== undefined}
												onChange={e => setDocument({ url: e.target.value })} />
										</label>
										<div className="lw-prefix-suggested">
											{document.file !== undefined
												? <button type="button" aria-label={w.none} onClick={() => setDocument({ url: '' })}>×</button>
												: <button type="button" onClick={() => fileInput.current?.click()}>{w.openapiFile}</button>}
											<input ref={fileInput} type="file" hidden aria-label="openapi file" accept=".json,.yaml,.yml" onChange={e => {
												const file = e.target.files?.[0]
												e.target.value = ''
												if (file) attempt(async () => setDocument({ url: '', file: file.name, text: await file.text() }))
											}} />
										</div>
										<p className="lw-hint">{w.openapiNote} {w.openapiUrl}</p>
									</>
								)}
								{connection}
							</>
						)}
						{stageField}
					</div>
				)}

				{step === 'entities' && structure?.warnings && structure.warnings.length > 0 && <ul className="lw-warning-text">{structure.warnings.map(x => <li key={x}>{x}</li>)}</ul>}
				{step === 'entities' && structure && <Entities w={w} m={m} structure={structure} tables={tables} choice={choice} known={known} prefix={saved === NEW ? entityPrefix : ''} onChange={setChoice} />}
				{step === 'properties' && <Properties w={w} m={m} tables={tables.filter(t => choice.tables.includes(t.mapping))} choice={choice} known={known} prefix={saved === NEW ? entityPrefix : ''} onChange={setChoice} />}

				{step === 'review' && preview && (
					<div className="lw-preview">
						<p><strong>{format(w.changes, { name: schema || '/' })}</strong></p>
						<ul className="lw-wizard-summary">{preview.entities.map(e => <li key={e.name}><code>{e.name}</code> <span className="lw-type">{e.properties} · {e.new ? m.statusNew : m.statusDiffers}</span></li>)}</ul>
						{preview.warnings.length > 0 && <ul className="lw-warning-text">{preview.warnings.map(x => <li key={x}>{x}</li>)}</ul>}
						{adds && project && <p>{format(w.projectAdded, { name: project.name, n: queries.length })}</p>}
						{isMock && <p>{w.mockMade}</p>}
						{isKnown && !isMock && later && <p className="lw-warning-text">{w.disconnectedText}</p>}
						<p className="lw-type">{isKnown || onlySource ? w.noDatabase : isApi ? w.apiReadOnly : w.readOnly}</p>
						<SchemaDiff diff={preview.diff} locale={locale} />
					</div>
				)}
			</div>
		</div>
	)
}

interface StepProps {
	w: SourceWizardMessages
	m: SourceMessages
	tables: SourceTable[]
	choice: WizardChoice
	known: Record<string, KnownTable>
	/** what the names of the new entities start with */
	prefix: string
	onChange: (choice: WizardChoice) => void
}

/** The tables of the database: the ones to take, and the name of the entity of each one; `whole`, its columns under it */
const Entities: React.FC<StepProps & { structure: SourceStructure, whole?: boolean }> = ({ w, m, structure, tables, choice, known, prefix, onChange, whole = false }) => {
	const [filter, setFilter] = useState('')
	const [only, setOnly] = useState(false)
	const [open, setOpen] = useState<string[]>([])
	const keep = useMemo(() => namePattern(filter), [filter])
	const shown = tables.filter(t => (keep(t.mapping) || keep(t.name)) && (!only || choice.tables.includes(t.mapping)))
	// a table the schema has whole has nothing to take
	const takes = (t: SourceTable) => newColumns(t, knownTable(known, t.mapping)).length > 0
	const able = shown.filter(takes).map(t => t.mapping)
	const related = relatedTables(structure, choice, known)
	return (
		<>
			<div className="lw-source-wizard-top">
				<div className="lw-toolbar">
					<input type="search" aria-label={m.filter} placeholder={m.filter} value={filter} onChange={e => setFilter(e.target.value)} />
					<button type="button" onClick={() => onChange({ ...choice, tables: [...new Set([...choice.tables, ...able])] })}>{w.all}</button>
					<button type="button" onClick={() => onChange({ ...choice, tables: choice.tables.filter(t => !able.includes(t)) })}>{w.none}</button>
					<label className="lw-type"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> {w.onlyChosen}</label>
					{!whole && <label className="lw-type">{m.tablePrefix} <input aria-label={m.tablePrefix} size={8} value={choice.tablePrefix} onChange={e => onChange({ ...choice, tablePrefix: e.target.value })} /></label>}
					<span className="lw-type" role="status">{format(w.chosen, { n: choice.tables.length, total: tables.length })}</span>
					{structure.dbSchema && <span className="lw-type">{format(m.dbSchema, { schema: structure.dbSchema })}</span>}
				</div>
				{tables.length === 0 && <p>{w.noTables}</p>}
				{related.length > 0 && (
					<div className="lw-notice">
						{w.related} <code>{related.join(', ')}</code>{' '}
						<button type="button" onClick={() => onChange({ ...choice, tables: [...choice.tables, ...related] })}>{w.addThem}</button>
					</div>
				)}
			</div>
			<table className="lw-table lw-form-table" aria-label={m.stepEntities}>
				<thead><tr>{whole && <th className="lw-cell-handle" />}<th className="lw-cell-handle" /><th>{m.table}</th><th>{w.entity}</th><th>{w.columns}</th><th /></tr></thead>
				<tbody>
					{shown.map(t => {
						const has = knownTable(known, t.mapping)
						const on = choice.tables.includes(t.mapping)
						const unfolded = whole && open.includes(t.mapping)
						return (
							<React.Fragment key={t.mapping}>
								<tr>
									{whole && (
										<td className="lw-cell-handle"><button type="button" className="lw-icon-button" aria-expanded={unfolded} aria-label={`${w.columns}: ${t.mapping}`} onClick={() => setOpen(o => unfolded ? o.filter(x => x !== t.mapping) : [...o, t.mapping])}>
											<span className={`lw-chevron ${unfolded ? 'lw-open' : ''}`}><Icons.chevron /></span>
										</button></td>
									)}
									<td><input type="checkbox" aria-label={t.mapping} checked={on} disabled={!takes(t)} onChange={() => onChange(flipTable(choice, t.mapping))} /></td>
									<td><code>{t.mapping}</code></td>
									<td>{has || !on
										? has?.entity ?? <span className="lw-type">{prefix}{t.name}</span>
										: <>{prefix}<input aria-label={`${w.entity} ${t.mapping}`} placeholder={t.name} value={choice.names[t.mapping] ?? ''} onChange={e => onChange({ ...choice, names: { ...choice.names, [t.mapping]: e.target.value } })} /></>}</td>
									<td>{whole && on ? `${chosenColumns(choice, t, has).length}/` : ''}{t.properties?.length ?? 0}</td>
									<td className="lw-type">{[t.view && w.view, has && w.inSchema, has && takes(t) && format(w.newInTable, { n: newColumns(t, has).length })].filter(Boolean).join(' · ')}</td>
								</tr>
								{unfolded && <tr className="lw-wizard-unfolded"><td colSpan={6}><Columns w={w} m={m} table={t} choice={choice} known={known} prefix={prefix} onChange={onChange} /></td></tr>}
							</React.Fragment>
						)
					})}
				</tbody>
			</table>
		</>
	)
}

/** The columns of a table: the ones to take, and the name of the property of each one. A column of a table that is not chosen chooses it */
const Columns: React.FC<Omit<StepProps, 'tables'> & { table: SourceTable }> = ({ w, m, table, choice, known, prefix, onChange }) => {
	const has = knownTable(known, table.mapping)
	const chosen = choice.tables.includes(table.mapping)
	const picked = chosen ? chosenColumns(choice, table, has) : []
	const free = newColumns(table, has)
	const key = keyColumns(table, has)
	const take = (columns: string[]) => onChange(withColumns(chosen ? choice : { ...choice, tables: [...choice.tables, table.mapping] }, table, columns, has))
	return (
		<div>
			<div className="lw-toolbar">
				<strong>{has?.entity ?? `${prefix}${choice.names[table.mapping]?.trim() || table.name}`}</strong>
				<button type="button" onClick={() => take(free)}>{w.all}</button>
				<button type="button" disabled={!chosen} onClick={() => take([])}>{w.none}</button>
			</div>
			<table className="lw-table lw-form-table" aria-label={table.mapping}>
				<thead><tr><th className="lw-cell-handle" /><th>{m.column}</th><th>{w.property}</th><th>{w.type}</th><th /></tr></thead>
				<tbody>
					{(table.properties ?? []).map(p => {
						const isNew = free.includes(p.mapping)
						const on = !isNew || picked.includes(p.mapping)
						const id = `${table.mapping}.${p.mapping}`
						return (
							<tr key={p.mapping}>
								<td><input type="checkbox" aria-label={id} checked={on} disabled={!isNew || (chosen && key.includes(p.mapping))}
									onChange={() => take(on ? picked.filter(c => c !== p.mapping) : [...picked, p.mapping])} /></td>
								<td><code>{p.mapping}</code></td>
								<td>{isNew && on
									? <input aria-label={`${w.property} ${id}`} placeholder={p.name} value={choice.names[id] ?? ''} onChange={e => onChange({ ...choice, names: { ...choice.names, [id]: e.target.value } })} />
									: <span className="lw-type">{p.name}</span>}</td>
								<td><code>{columnType(p)}</code></td>
								<td className="lw-type">{[p.primaryKey && 'PK', p.required && 'not null', !isNew && w.inSchema].filter(Boolean).join(' · ')}</td>
							</tr>
						)
					})}
				</tbody>
			</table>
		</div>
	)
}

/** The columns of each table chosen: the list of the tables, and the columns of the one shown */
const Properties: React.FC<StepProps> = ({ w, m, tables, choice, known, prefix, onChange }) => {
	const [shown, setShown] = useState(tables[0]?.mapping)
	const table = tables.find(t => t.mapping === shown) ?? tables[0]
	if (!table) return null
	return (
		<div className="lw-wizard-columns">
			<ul role="listbox" aria-label={m.stepEntities}>
				{tables.map(t => {
					const its = knownTable(known, t.mapping)
					return (
						<li key={t.mapping} role="option" aria-selected={t === table}>
							<button type="button" className={t === table ? 'lw-active' : ''} onClick={() => setShown(t.mapping)}>
								{t.mapping} <span className="lw-type">{chosenColumns(choice, t, its).length}/{newColumns(t, its).length}</span>
							</button>
						</li>
					)
				})}
			</ul>
			<Columns w={w} m={m} table={table} choice={choice} known={known} prefix={prefix} onChange={onChange} />
		</div>
	)
}
