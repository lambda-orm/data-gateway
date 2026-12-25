# Repositories {#repositories}

A repository is associated with an entity and has methods to query and modify it, without writing the whole query.
Each method is a query of λORM that the gateway runs with the permissions of the credential.

## Generating repositories {#generating-repositories}

[`dgw build`](../clients/cli/index.md) asks the gateway for the code of the schema in the language of a client: the model (a
class or a struct per entity) and a repository per entity.

```sh
dgw build --out src/northwind/domain                                   # Node.js: model.ts, repositoryProduct.ts, …
dgw build -l java --out src/main/java/northwind/domain                 # Java: Product.java, ProductRepository.java, …
dgw build -l csharp --out Domain                                       # also kotlin, python, go, rust
```

The model is rewritten on each build; a repository is yours once written (with `--write`, the gateway keeps them in the
workspace too, and writes a repository only if it is not there), so you can add your own methods to it. In Node.js:

```typescript
import { Repository, DataGatewayClient, RepositoryOptions } from '@lambdaorm/data-gateway-client-node'
import { Product, QryProduct } from './model'
export class ProductRepository extends Repository<Product, QryProduct> {
	constructor (client: DataGatewayClient, options: RepositoryOptions = {}) {
		super('Products', client, options)
	}
	// Add your code here
}
```

The options of a repository are the `stage` and the [view](../schema/Views.md) of its queries. With
`dgw build --view <view.role>`, the code is the one of that [role](../schema/Roles.md): the entities it sees, and the
view as the default of each constructor; a repository of an entity the role only reads is a `ReadRepository` (`list`,
`distinct`, `first`, `last`, `query`), and one it only writes a `WriteRepository` (`insert`, `bulkInsert`, `update`,
`delete`).

## Example {#example}

In Node.js, the repository on the connection to the gateway; the lambdas are typed by the model, and the names in them
that are not of the entity (`country`) are variables whose values go in the data:

```typescript
import { connect, max, desc } from '@lambdaorm/data-gateway-client-node'
import { ProductRepository } from './northwind/domain/repositoryProduct'

declare const country: string

const client = await connect('http://localhost:9291/lab', { apiKey: process.env.LAB_API_KEY })
try {
	const products = new ProductRepository(client)
	const result = await products.query()
		.filter(p => (p.price > 5 && p.supplier.country == country) || (p.inStock < 3))
		.having(p => max(p.price) > 50)
		.map(p => ({ category: p.category.name, largestPrice: max(p.price) }))
		.sort(p => desc(p.largestPrice))
		.execute({ country: 'USA' })
	console.log(JSON.stringify(result, null, 2))
} finally {
	await client.close()
}
```

In Java, the repositories of `dgw build -l java` read the rows into the classes of the model:

```java
try (GatewayClient client = GatewayClient.connect("http://localhost:9291/lab", options)) {
	CountryRepository countries = new CountryRepository(client);
	countries.insert(new Country().setName("Argentina").setIso3("ARG"), "p => p.states");
	Country argentina = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first(Map.of("iso3", "ARG"));
	argentina.setName("Argentina!");
	countries.update(argentina);
	List<Country> all = countries.list();
}
```

The repositories of [C#](../clients/csharp/index.md), [Python](../clients/python/index.md), [Go](../clients/go/index.md) and
[Rust](../clients/rust/index.md) have the same methods, with the names of their language. A query of a repository can also be
written with the metamodel of the entity, checked by the compiler: see [Typed queries](TypedQueries.md).

## Methods {#methods}

| Method | Description |
| :-- | :-- |
| `insert(entity, include?)` | Inserts a record (and, with `include`, its related records). |
| `bulkInsert(entities, include?)` | Inserts several records. |
| `update(entity, include?)` | Updates a record. |
| `updateAll(data, map, filter?, include?)` | Updates all the records that match the filter (or all the records of the entity). |
| `merge(entity, include?)` | Inserts or updates a record. |
| `upsert(entity, include?)` | Inserts a record, or updates it if one with the same primary key exists ([upsert](../queries/Insert.md#upsert)). |
| `bulkMerge(entities, include?)` | Inserts or updates several records. |
| `delete(entity, include?)` | Deletes a record. |
| `bulkDelete(entities, include?)` | Deletes several records by their primary keys, and returns how many ([bulkDelete](../queries/Delete.md#delete-a-list-of-records)). |
| `deleteAll(data, filter?, include?)` | Deletes all the records that match the filter (or all the records of the entity). |
| `list(data, filter?, include?)` | Returns the records that match the filter. |
| `distinct(data, filter?, include?)` | Returns the distinct records that match the filter. |
| `first(data, filter?, include?)` | Returns the first record, or `null`. |
| `last(data, filter?, include?)` | Returns the last record, or `null`. |
| `query()` | Starts a query on the entity (`filter`, `include`, `having`, `map`, `sort`, `page`, …), run with `execute(data)`. |
| `execute(query, data?)` | Runs a query string appended to the entity, for example `.filter(p => p.id == id)`. |

`data` holds the values of the variables used by `filter` and `map`. These are the names of Node.js; in Java a filter or
an include is a text (`"p => p.iso3 == iso3"`), and each client page has its own.

## Labs {#labs}

- `03-repository`: insert an entity with its relations, get it, update it and delete it with a repository.
- `04-repository-query`: queries built from a repository by their clauses.

Both in every client: for example [node/03-repository](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/03-repository),
[java/03-repository](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/java/03-repository) and
[node/04-repository-query](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/04-repository-query).
See [Labs](../labs/index.md#clients).
