/* eslint-disable no-dupe-class-members */
import { IRepository, Metadata, MetadataConstraint, MetadataModel, MetadataParameter, QueryActions, QueryOptions, QueryPlan, Queryable } from '@lambdaorm/base'
import { DataGatewayClient, cleanLambda } from './client'

type Predicate<TQuery> = (value: TQuery, index: number, array: TQuery[]) => unknown

/** Where the queries of a repository run: the stage and the view of the schema (none: the connection's, the first) */
export interface RepositoryOptions {
	stage?: string
	view?: string
}

/** The text of a predicate as a clause of a query */
const clause = (predicate: (...args: any[]) => unknown): string => cleanLambda(predicate.toString())

/** What a Queryable of an entity runs, on a connection to the gateway (the queries begin with the entity) */
class GatewayQueryActions implements QueryActions {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly name: string, private readonly client: DataGatewayClient, private readonly options: QueryOptions) {}
	public execute (query: string, data: any): Promise<any> { return this.client.execute(this.text(query), data, this.options) }
	/** the text of λORM of the query, as the gateway receives it (λORM normalizes it there) */
	public normalize (query: string): string { return this.text(query) }
	public model (query: string): Promise<MetadataModel[]> { return this.client.model(this.text(query)) }
	public parameters (query: string): Promise<MetadataParameter[]> { return this.client.parameters(this.text(query)) }
	public constraints (query: string): Promise<MetadataConstraint> { return this.client.constraints(this.text(query)) }
	public metadata (query: string): Promise<Metadata> { return this.client.metadata(this.text(query), this.options) }
	public plan (query: string): Promise<QueryPlan> { return this.client.plan(this.text(query), this.options) }
	private text (query: string): string { return cleanLambda(`${this.name}${query}`) }
}

/**
 * The repository of an entity, on a connection to a gateway: the same methods as λORM's Repository (insert, update,
 * list, first…, `query()`), each one a query of λORM the gateway runs with the permissions of the credential.
 * `bulkDelete` answers the number of rows, not the list that `IRepository` declares.
 *
 * ```ts
 * const gateway = await connect('https://gateway/shop', { apiKey })
 * const customers = new Repository<Customer, QryCustomer>('Customers', gateway)
 * await customers.list({ country: 'ES' }, p => p.country == country)
 * ```
 */
export class Repository<TEntity, TQuery> implements Omit<IRepository<TEntity, TQuery>, 'bulkDelete'> {
	public readonly stage?: string
	public readonly view?: string

	constructor (public readonly name: string, private readonly client: DataGatewayClient, options: RepositoryOptions = {}) {
		this.stage = options.stage
		this.view = options.view
	}

	protected _execute (head: string, filter?: Predicate<TQuery>, include?: Predicate<TQuery>, data: any = {}): Promise<any> {
		let query = head
		if (filter !== undefined) query = `${query}.filter(${clause(filter)})`
		if (include !== undefined) query = `${query}.include(${clause(include)})`
		return this.client.execute(query, data, this.options())
	}

	/** a query of the entity, after its name: `.filter(p => p.id == id)` */
	public execute (query: string, data?: any): Promise<any> {
		return this.client.execute(`${this.name}${query}`, data, this.options())
	}

	public insert (entity: TEntity): Promise<any>
	public insert (entity: TEntity, include: Predicate<TQuery>): Promise<any>
	public insert (entity: TEntity, include?: Predicate<TQuery>): Promise<any> { return this._execute(`${this.name}.insert()`, undefined, include, entity) }

	public bulkInsert (entities: TEntity[]): Promise<any[]>
	public bulkInsert (entities: TEntity[], include: Predicate<TQuery>): Promise<any[]>
	public bulkInsert (entities: TEntity[], include?: Predicate<TQuery>): Promise<any[]> { return this._execute(`${this.name}.bulkInsert()`, undefined, include, entities) }

	public update (entity: TEntity): Promise<number>
	public update (entity: TEntity, include: Predicate<TQuery>): Promise<number>
	public update (entity: TEntity, include?: Predicate<TQuery>): Promise<number> { return this._execute(`${this.name}.update()`, undefined, include, entity) }

	public updateAll (data: any, map: (value: TEntity) => unknown, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<number> {
		return this._execute(`${this.name}.updateAll(${clause(map)})`, filter, include, data)
	}

	public merge (entity: TEntity): Promise<number>
	public merge (entity: TEntity, include: Predicate<TQuery>): Promise<number>
	public merge (entity: TEntity, include?: Predicate<TQuery>): Promise<number> { return this._execute(`${this.name}.merge()`, undefined, include, entity) }

	public upsert (entity: TEntity): Promise<number>
	public upsert (entity: TEntity, include: Predicate<TQuery>): Promise<number>
	public upsert (entity: TEntity, include?: Predicate<TQuery>): Promise<number> { return this._execute(`${this.name}.upsert()`, undefined, include, entity) }

	public delete (entity: TEntity): Promise<number>
	public delete (entity: TEntity, include: Predicate<TQuery>): Promise<number>
	public delete (entity: TEntity, include?: Predicate<TQuery>): Promise<number> { return this._execute(`${this.name}.delete()`, undefined, include, entity) }

	public bulkDelete (entities: TEntity[]): Promise<number>
	public bulkDelete (entities: TEntity[], include: Predicate<TQuery>): Promise<number>
	public bulkDelete (entities: TEntity[], include?: Predicate<TQuery>): Promise<number> { return this._execute(`${this.name}.bulkDelete()`, undefined, include, entities) }

	public bulkMerge (entities: TEntity[]): Promise<any[]>
	public bulkMerge (entities: TEntity[], include: Predicate<TQuery>): Promise<any[]>
	public bulkMerge (entities: TEntity[], include?: Predicate<TQuery>): Promise<any[]> { return this._execute(`${this.name}.bulkMerge()`, undefined, include, entities) }

	public deleteAll (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<number> {
		return this._execute(`${this.name}.deleteAll()`, filter, include, data)
	}

	public list (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<TEntity[]> {
		return this._execute(this.name, filter, include, data)
	}

	public distinct (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<any[]> {
		return this._execute(`${this.name}.distinct()`, filter, include, data)
	}

	public async first (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<TEntity | null> {
		const rows = await this._execute(`${this.name}.first()`, filter, include, data)
		return rows.length >= 1 ? rows[0] : null
	}

	public async last (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<TEntity | null> {
		const rows = await this._execute(`${this.name}.last()`, filter, include, data)
		return rows.length >= 1 ? rows[0] : null
	}

	/** a query of the entity built by its clauses: `customers.query().filter(p => p.id == id).include(p => p.orders).execute({ id })` */
	public query (): Queryable<TQuery> {
		return new Queryable<TQuery>(new GatewayQueryActions(this.name, this.client, this.options()), '')
	}

	private options (): QueryOptions {
		return { ...(this.stage ? { stage: this.stage } : {}), ...(this.view ? { view: this.view } : {}) }
	}
}

/** The repository of an entity that the role of the view only reads: the methods of a Repository that read */
export class ReadRepository<TEntity, TQuery> {
	protected readonly repository: Repository<TEntity, TQuery>

	constructor (public readonly name: string, client: DataGatewayClient, options: RepositoryOptions = {}) {
		this.repository = new Repository(name, client, options)
	}

	public list (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<TEntity[]> { return this.repository.list(data, filter, include) }
	public distinct (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<any[]> { return this.repository.distinct(data, filter, include) }
	public first (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<TEntity | null> { return this.repository.first(data, filter, include) }
	public last (data: any, filter?: Predicate<TQuery>, include?: Predicate<TQuery>): Promise<TEntity | null> { return this.repository.last(data, filter, include) }
	public query (): Queryable<TQuery> { return this.repository.query() }
}

/** The repository of an entity that the role of the view only writes: insert, update and delete, nothing that reads */
export class WriteRepository<TEntity, TQuery> {
	protected readonly repository: Repository<TEntity, TQuery>

	constructor (public readonly name: string, client: DataGatewayClient, options: RepositoryOptions = {}) {
		this.repository = new Repository(name, client, options)
	}

	public insert (entity: TEntity, include?: Predicate<TQuery>): Promise<any> { return include ? this.repository.insert(entity, include) : this.repository.insert(entity) }
	public bulkInsert (entities: TEntity[], include?: Predicate<TQuery>): Promise<any[]> { return include ? this.repository.bulkInsert(entities, include) : this.repository.bulkInsert(entities) }
	public update (entity: TEntity, include?: Predicate<TQuery>): Promise<number> { return include ? this.repository.update(entity, include) : this.repository.update(entity) }
	public delete (entity: TEntity, include?: Predicate<TQuery>): Promise<number> { return include ? this.repository.delete(entity, include) : this.repository.delete(entity) }
}
