import { IOrm, Orm } from '@lambdaorm/lib'
import { Actor, appQueries, QueryOptions, ResolvedObservability, ScriptOptions } from '@lambdaorm/base'
import { FunctionTestReport, NamedQuery, OrmCommandPort, OrmQueryPort, OrmSchemaPort, OrmScriptPort, OrmStagePort, SourceSentences, SourceStructure, StageScope } from '../../../application/ports/output/ormPorts'

/** The sentences of a plan of λORM by source, with the entity of each one */
const bySource = (queries: { source: string, entity: string, sentence: string, destructive?: string }[]): SourceSentences[] => {
	const sources = new Map<string, SourceSentences>()
	for (const query of queries) {
		const source = sources.get(query.source) ?? sources.set(query.source, { source: query.source, sentences: [], entities: [] }).get(query.source)!
		source.sentences.push(query.sentence)
		source.entities!.push(query.entity)
		if (query.destructive) (source.destructive ??= []).push({ sentence: query.sentence, reason: query.destructive })
	}
	return [...sources.values()]
}

/** λORM (@lambdaorm/lib) behind the ports of the application: one instance per schema. */
export class LambdaOrmAdapter implements OrmQueryPort, OrmScriptPort, OrmSchemaPort, OrmStagePort, OrmCommandPort {
	public readonly orm: IOrm

	constructor (orm?: IOrm) {
		this.orm = orm ?? new Orm()
	}

	/** Loads the schema (lambdaORM.yaml of the workspace) and creates its connection pools */
	public async init (workspace: string): Promise<void> {
		await this.orm.init(workspace)
	}

	/**
	 * Opens and releases one connection of every source with a connection: a database down, wrong credentials or a
	 * missing variable fail here, at start, instead of in the first query.
	 */
	public async checkConnections (timeoutMs: number): Promise<void> {
		const sources: { name: string, connection?: unknown }[] = this.infrastructure()?.sources ?? []
		// first the variables that are not set, all of them at once and without the network (λORM L43)
		const unset = sources.filter(s => typeof s.connection === 'string' && s.connection.includes('${'))
		if (unset.length) {
			const variables = [...new Set(unset.flatMap(s => [...(s.connection as string).matchAll(/\$\{([^}]+)\}/g)].map(m => m[1])))]
			const several = variables.length > 1
			throw new Error(`${unset.length > 1 ? 'sources' : 'source'} ${unset.map(s => s.name).join(', ')} ${unset.length > 1 ? 'need' : 'needs'} ` +
				`${variables.join(', ')}, which ${several ? 'are' : 'is'} not set: give ${several ? 'them' : 'it'} in orm.schemas[].env of ` +
				'data-gateway.config.yaml, or in the environment of the gateway')
		}
		// a connection of each source, all at once: the first that fails, in the order of the schema
		const failed = (await this.orm.checkConnections({ timeout: timeoutMs })).find(p => !p.ok)
		if (failed) throw new Error(`source "${failed.source}": ${failed.error}`)
	}

	public async end (): Promise<void> {
		await this.orm.end()
	}

	/** The raw infrastructure of the loaded schema (queue, legacy service settings, …) */
	public infrastructure (): any {
		return this.orm.state?.schema?.infrastructure
	}

	/**
	 * λORM's spans and metrics with this configuration (the gateway's, for a schema without its own); the trace conditions
	 * of the entities of the schema still decide for them
	 */
	public observe (config: ResolvedObservability): void {
		this.orm.observeWith(config)
	}

	// ─── queries ─────────────────────────────────────────────────────────────

	public execute (query: string, data?: unknown, options?: QueryOptions) { return this.orm.execute(query, data, options) }
	public executeStream (query: string, data?: unknown, options?: QueryOptions & { batchSize?: number }) { return this.orm.executeStream(query, data, options) }
	public async plan (query: string, options?: QueryOptions) { return this.orm.plan(query, options) }
	public async metadata (query: string, options?: QueryOptions) { return this.orm.metadata(query, options) }
	public async model (query: string, options?: QueryOptions) { return this.orm.model(query, options) }
	public async parameters (query: string, options?: QueryOptions) { return this.orm.parameters(query, options) }
	public async constraints (query: string, options?: QueryOptions) { return this.orm.constraints(query, options) }
	public executeScript (script: string, data?: unknown, options?: ScriptOptions) { return this.orm.executeScript(script, data, options) }
	public namedQueries (): NamedQuery[] {
		const schema = this.orm.state.schema
		if (!schema) return []
		return appQueries(schema).map(q => ({
			name: q.fullName,
			...(q.element.description ? { description: q.element.description } : {}),
			...(q.element.signature ? { signature: q.element.signature } : {}),
			query: q.element.body
		}))
	}
	/** the writes of this λORM, after their commit (a DataChange each, those of one transaction together) */
	public onDataChange (listener: (changes: { entity: string, action: string, keys?: Record<string, unknown>[], count?: number }[]) => void): () => void {
		return this.orm.onDataChange(async changes => listener(changes))
	}

	// ─── schema ──────────────────────────────────────────────────────────────

	public check (): void {
		const infrastructure = this.infrastructure()
		if (!infrastructure) throw new Error('Lambda ORM not initialized')
		if (!infrastructure.stages || infrastructure.stages.length === 0) throw new Error('Lambda ORM can\'t stages not initialized')
		if (!infrastructure.sources || infrastructure.sources.length === 0) throw new Error('Lambda ORM can\'t sources not initialized')
	}

	public version () { return this.orm.state.getSchemaVersion() }
	public domain (view?: string) { return this.orm.state.getSchemaDomain(view) }
	public sources () { return this.orm.state.getSchemaSources() }
	// only a source of the schema (getSchemaSource answers { name, dialect: 'unknown' } for any other name)
	public source (name: string) { return this.orm.state.getSchemaSources()?.find(source => source.name === name) }
	public entities (view?: string) { return this.orm.state.getSchemaEntities(view) }
	public entity (name: string, view?: string) { return this.orm.state.getSchemaEntity(name, view) }
	public enums () { return this.orm.state.getSchemaEnums() }
	public enum (name: string) { return this.orm.state.getSchemaEnum(name) }
	public mappings () { return this.orm.state.getSchemaMappings() }
	public mapping (name: string) { return this.orm.state.getSchemaMapping(name) }
	public entityMapping (mapping: string, entity: string) { return this.orm.state.getSchemaEntityMapping(mapping, entity) }
	public stages () { return this.orm.state.getSchemaStages() }
	public stage (name: string) { return this.orm.state.getSchemaStage(name) }
	/** each role of λORM a query may name (view.role, a view without roles; default.owner) */
	public views () { return this.orm.state.getSchemaViews() }
	/** the views with their roles, as λORM lists them (default with default.owner) */
	public viewRoles () { return this.orm.state.getSchemaViewRoles() }
	/** what a role of λORM reads and writes (docs/VIEWS_AUTHORIZATION.md); undefined, everything */
	public access (view: string) { return this.orm.state.view.access(view) }

	// ─── stages ──────────────────────────────────────────────────────────────

	public exists (stage: string) { return this.orm.stage.exists(stage) }
	public export (stage: string) { return this.orm.stage.export({ stage }).execute() }
	public import (stage: string, data: unknown, actor?: Actor) { return this.orm.stage.import({ stage, actor }).execute(data as any) }

	// ─── commands (admin) ────────────────────────────────────────────────────

	public stageNames (): string[] { return (this.orm.state.getSchemaStages() ?? []).map((s: { name: string }) => s.name) }
	public stageSources (stage: string): string[] { return (this.orm.state.getSchemaStage(stage)?.sources ?? []).map((s: { name: string }) => s.name) }
	/** JSON: the native type and the real length of what λORM reads (dbType, length) are in it (λORM ≥ 5.1, S2) */
	public async fetch (stage: string, scope?: StageScope) { return JSON.parse(JSON.stringify(await this.orm.stage.fetch({ stage, ...scope }))) as unknown[] }
	public async pushSentences (stage: string, scope?: StageScope): Promise<SourceSentences[]> {
		return bySource(await this.orm.stage.push({ stage, ...scope }).queries())
	}

	public push (stage: string, force: boolean, actor?: Actor, allowDestructive?: boolean, scope?: StageScope) {
		return this.orm.stage.push({ stage, tryAllCan: force, actor, ...(allowDestructive ? { allowDestructive } : {}), ...scope }).execute() as Promise<unknown[]>
	}

	public migrations (stage: string) { return this.orm.stage.migrations.list({ stage }) as Promise<unknown[]> }

	/** as λORM's migrate does it: the applied migrations after the version, the newest first, and their undo */
	public async migrateSentences (stage: string, version: string): Promise<SourceSentences[]> {
		const later = (await this.orm.stage.migrations.list({ stage })).filter(m => m.status === 'applied' && m.version > version)
		return later.map(m => {
			const undo = m.undo ?? []
			const destructive = undo.filter(u => u.destructive).map(u => ({ sentence: u.sentence, reason: u.destructive! }))
			return { source: m.source, version: m.version, sentences: undo.map(u => u.sentence), ...(destructive.length ? { destructive } : {}) }
		})
	}

	public migrate (stage: string, version: string, actor?: Actor, allowDestructive?: boolean) {
		return this.orm.stage.migrate(version, { stage, actor, ...(allowDestructive ? { allowDestructive } : {}) }) as Promise<unknown[]>
	}

	public seedFiles (stage: string) { return this.orm.stage.seed({ stage }).files() }
	public seed (stage: string, actor?: Actor) { return this.orm.stage.seed({ stage, actor }).execute() as Promise<unknown[]> }
	public tests (stage: string, functions?: string[]) { return this.orm.executeTests({ stage, ...(functions ? { functions } : {}) }) as Promise<unknown[]> }
	public dropSentences (stage: string, scope?: StageScope) { return this.orm.stage.drop({ stage, ...scope }).sentence() as Promise<unknown[]> }
	public drop (stage: string, force: boolean, actor?: Actor, scope?: StageScope) { return this.orm.stage.drop({ stage, tryAllCan: force, actor, ...scope }).execute() as Promise<unknown[]> }

	public async functionTests (stage: string, functions?: string[]): Promise<FunctionTestReport[]> {
		return JSON.parse(JSON.stringify(await this.orm.executeTests({ stage, ...(functions ? { functions } : {}) })))
	}

	public async sourceStructure (stage: string, source: string): Promise<SourceStructure> {
		const { dialect, mapping } = (this.infrastructure()?.sources ?? []).find((s: { name: string }) => s.name === source) ?? {}
		const mappings = JSON.parse(JSON.stringify(await this.orm.stage.read({ stage, sources: [source] }))) as { name: string, dbSchema?: string, entities?: unknown[] }[]
		const read = mappings.find(m => m.name === mapping)
		const dbSchema = read?.dbSchema ?? mappings.find(m => m.dbSchema)?.dbSchema
		return { source, dialect, mapping, ...(dbSchema ? { dbSchema } : {}), entities: read?.entities ?? mappings.flatMap(m => m.entities ?? []) }
	}

	/** The schema as written (variables unsolved): λORM's preview of pull is a copy of it */
	public async pullSchema (stage: string, scope?: StageScope): Promise<unknown> {
		return JSON.parse(JSON.stringify(await this.orm.stage.pull({ stage, ...scope, dryRun: true })))
	}

	/**
	 * pull on the schema served: the model in memory and the state of the stage (orm_state) updated by λORM, without
	 * writing the lambdaORM.yaml (`write: false`, λORM ≥ 5.4): the gateway writes the schema it answers, keeping the
	 * comments and the order of the file (js-yaml loses them)
	 */
	public async pull (stage: string, actor?: Actor, scope?: StageScope): Promise<unknown> {
		await this.orm.stage.pull({ stage, actor, ...scope, write: false })
		return JSON.parse(JSON.stringify(this.orm.state.originalSchema))
	}

	public async introspectSchema (stage: string, data: unknown, name: string, scope?: StageScope) {
		const preview = await this.orm.stage.introspect(data as any, name, { stage, ...scope, dryRun: true })
		const before = new Map((this.orm.state.originalSchema.domain?.entities ?? []).map(e => [e.name, JSON.stringify(e)]))
		// the ones it creates or changes: incorporate pushes only them, as λORM's does
		const entities = (preview.schema.domain?.entities ?? []).filter(e => JSON.stringify(e) !== before.get(e.name)).map(e => e.name)
		return { schema: JSON.parse(JSON.stringify(preview.schema)), data: preview.data, entities, sentences: bySource(preview.queries) }
	}
}
