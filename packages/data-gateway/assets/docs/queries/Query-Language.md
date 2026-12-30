# Query Language

This page introduces the λORM query language: what a query looks like, the kinds of queries there are and where each one is documented.

λORM queries are written as [JavaScript lambda expressions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/Arrow_functions) over the entities of the domain. The [Data Gateway](../index.md) runs them: they travel as text over its REST, WebSocket and MCP APIs, from [dgw](../clients/cli/index.md), the [IDE](../ide/Queries.md) or a [client](../clients/index.md), and the Node client also takes them as TypeScript code over the model of the domain.

λORM translates each query into the language of the database engine of each source (SQL for MySQL, MariaDB, PostgreSQL, SQL Server, Oracle and SQLite, MongoDB aggregation pipelines, or HTTP requests to a REST API for an [Http source](../schema/HttpSource.md)). A query can also combine entities of different sources: see [Queries across sources](CrossSource.md).

## JavaScript over your domain

A λORM query is **the code you would write over an array of objects**. Take a list of products in memory:

```typescript
// an array in memory: plain JavaScript
products
  .filter(p => p.category.name == 'Beverages' && p.price > 20)
  .map(p => ({ name: p.name, category: p.category.name, price: p.price }))
  .sort((a, b) => b.price - a.price)
```

The same intent, as a λORM query over the `Products` of the domain:

```typescript
// a λORM query: the same lambdas, over the domain
Products
  .filter(p => p.category.name == 'Beverages' && p.price > 20)
  .map(p => ({ name: p.name, category: p.category.name, price: p.price }))
  .sort(p => desc(p.price))
```

which λORM runs on PostgreSQL as:

```sql
SELECT p.ProductName AS "name", c.CategoryName AS "category", p.UnitPrice AS "price"
FROM Products p INNER JOIN Categories c ON c.CategoryID = p.CategoryID
WHERE (c.CategoryName = 'Beverages' AND p.UnitPrice > 20)
ORDER BY p.UnitPrice desc
```

The query never named a table, a column or a join: `p.category.name` is enough, and the mapping of the schema says
that `Products` is the table `Products`, `name` the column `ProductName` and the relation `category` a join on
`CategoryID`.

`filter`, `map`, `sort`, `includes`, `p.category.name`: arrow functions, property paths and operators of JavaScript.
λORM reads that expression and turns it into SQL, a MongoDB pipeline or calls to a REST API. That is what sets it
apart from other ORMs and query languages:

| | λORM | Other approaches |
| --- | --- | --- |
| **The language** | JavaScript lambdas, as with an array | SQL in strings, a query builder of its own (`.where('price', '>', 20)`), or a DSL (GraphQL, JPQL, HQL) |
| **What a query names** | the domain: `p.category.name`, `p.details` | tables, columns and joins, or the names of one database |
| **Relations** | followed with a dot (`p.category.name`): λORM writes the joins, or the queries per source | joins written by hand, or an API to load them |
| **Where it runs** | every [dialect of λORM](../schema/Engines.md#dialects) (relational SQL, in the cloud too, analytical, embedded, CQL, time series, documents, key-value, text search, REST and gRPC APIs), several at once | usually one family of engines |
| **Where you write it** | TypeScript code, a string, the CLI, REST, WebSocket, MCP, the IDE: the same text | a different form for each |

Inside an arrow function, a path starts with its variable (`p.category.name`); a name that doesn't is a variable
of the query, whose value goes in the data. A path that starts with a property or a relation of the entity but
forgets the variable is a mistake, not a variable, and λORM says so with the variable it expects:

```typescript
States.map(p => ({ name: p.name, country: country.name }))
// SintaxisError: country.name: country is a member of States, not a variable; did you mean p.country.name?
//   (a name that does not start with the variable of the arrow is a parameter)
```

A name without a dot (`name`) is still a variable of the query.

### The variables and the data {#variables}

Every variable of a query has to be in its data. If one is missing, the query doesn't run: it is a `ValidationError`
(`400`) with its name and, if one that came is similar, that one (`did you mean …?`). So a mistyped name doesn't empty a
property nor leave a filter without rows. A null is given as null: `{ "price": null }`.

A filter that applies only when its value is given is written with `isNull`, and its variable goes in the data also when
it isn't used:

```typescript
const query = 'Customers.filter(p => isNull(country) || p.country == country).map(p => p.name)'
await gateway.execute(query, { country: 'Germany' }) // the ones of Germany
await gateway.execute(query, { country: null })      // all of them
await gateway.execute(query, {})                     // ValidationError: the parameter country is missing
```

An insert or an update of a whole entity (`insert()`, `update()`) can leave out the optional properties.

### What is the same and what changes {#what-changes}

If you know how to use `filter` and `map` on an array, you know how to read and write most queries. λORM adds what a
database needs, and a few things aren't as in an array, because the function is never run: its text is what goes.

| | In an array | In a λORM query |
| --- | --- | --- |
| **`filter`, `map`, `p.category.name`, `==`, `&&`** | JavaScript | the same |
| **A variable of the program** | the function sees it | it goes by its name, and its value in the data: `{ country: 'Germany' }` |
| **`sort`** | compares two elements: `(a, b) => b.price - a.price` | says by what: `p => desc(p.price)` |
| **`sum`, `count`, `max`… inside `map`** | don't exist | group by the other properties ([Grouping](Grouping.md)) |
| **`include`, `page`, `insert`, `update`…** | don't exist | clauses of λORM: relations, pages and writes |

These functions and clauses don't run on a real array, but in TypeScript they are typed as the rest: the editor
completes them and the compiler checks them.

### Transparent in TypeScript and JavaScript

In an application, a query can be code. `dgw build` generates the model of the domain (`Orders`, `Customers`…, see
[Schema Use](../schema/Schema-Use.md)) and, with the [Node client](../clients/node/index.md), a query is a function over it:
its variables are the variables of the query, and their values go in the data.

```typescript
import { connect } from '@lambdaorm/data-gateway-client-node'
import { Orders } from './domain/model' // generated by `dgw build`

declare const country: string
const gateway = await connect('http://localhost:8080/northwind', { apiKey: process.env.GATEWAY_KEY })
const result = await gateway.execute(() => Orders
  .filter(p => p.customer.country == country)
  .map(p => ({ id: p.id, customer: p.customer.name, date: p.orderDate })), { country: 'Germany' })
```

The examples of these pages call `gateway.execute(query, data, options)` of the Node client. The same query, data and
options go in the body of [`POST /execute`](../data-gateway/Rest.md#execute), in the `execute` of the other clients
and in [`dgw execute`](../clients/cli/index.md) (`-d`, `-v`, `--stage`, `--view`).

- **IntelliSense:** the editor completes the entities, their properties and their relations, as it does with any
  typed object; a wrong name is a compile error, not a runtime surprise.
- **Refactoring and review:** a query is read like the rest of the code, by anyone who knows JavaScript.
- **Typed results:** the [named queries](../usage/TypedQueries.md) of the schema get the type of their result. The
  other clients (Java, C#, Python, Go, Rust) have typed queries over the code that `dgw build -l <language>` generates.

### The same text everywhere

The same expression travels as a string where there is no TypeScript: the [CLI](../clients/cli/index.md), the REST, WebSocket
and MCP APIs of the [Data Gateway](../index.md), or an AI agent. In the
[Data Gateway IDE](../ide/Queries.md) the query editor completes it as you type, from the schema: entities,
properties and relations (`p.customer.` lists the properties of `Customers`), and the
[query wizard](../ide/QueryWizard.md) builds it for you.

The same language is used in the schema itself: the filters of the [views](../schema/Views.md), the conditions of the
stages, constraints and default values are lambda expressions too.

## Query types

### DQL

DQL (Data Query Language) queries retrieve data. They can be as simple as reading all the records of an entity, or they can filter, sort, group and paginate the records, compute values from them and load related entities.

**See:** [Select](Select.md), [Join](Join.md), [Grouping](Grouping.md), [Include](Include.md), [JSON, vectors and points](JsonVectorsPoints.md), [Queries across sources](CrossSource.md)

### DML

DML (Data Manipulation Language) queries change data. They include the following operations:

- **insert**: adds new records to an entity (also `bulkInsert` and `upsert`).
- **update**: modifies existing records.
- **delete**: removes records.

**See:** [Insert](Insert.md), [Bulk Insert](BulkInsert.md), [Update](Update.md), [Delete](Delete.md)

### DDL

DDL (Data Definition Language) statements create, modify and drop database structures and related objects:

- **CREATE**: creates new objects in the database, such as tables and indexes.
- **ALTER**: modifies the structure of existing objects, for example adding, changing or removing the columns of a table.
- **DROP**: deletes objects from the database.

You do not write DDL queries: λORM generates and runs them when you use the schema synchronization commands.

**See:** [Push](../schema/SchemaSynchronization-Push.md), [Pull](../schema/SchemaSynchronization-Pull.md), [Fetch](../schema/SchemaSynchronization-Fetch.md), [Introspect](../schema/SchemaSynchronization-Introspect.md), [Incorporate](../schema/SchemaSynchronization-Incorporate.md)

## Example

The following query reads the countries of a region, with their states whose name starts with "F". It returns the name, subregion and position of each country, 3 countries per page:

```typescript
Countries
	.filter(p => p.region == region)
	.map(p => [p.name, p.subregion, p.latitude, p.longitude]) // properties of the country
	.include(p => p.states.filter(p => substr(p.name, 1, 1) == "F") // states starting with 'F'
		.map(p => [p.name, p.latitude, p.longitude])
	)
	.page(1, 3) // first page, 3 countries per page
```

In this schema, `Countries` is in a MySQL source and `States` in a PostgreSQL source (see [Stage with multiple sources](../schema/SchemaExample-StageMultiplesSources.md)). λORM runs one statement per source:

```sql
-- MySQL: the countries of the region, first page of 3 records
SELECT c.name AS name, c.subregion AS subregion, c.latitude AS latitude, c.longitude AS longitude, c.iso3 AS `__iso3`
FROM Countries c
WHERE c.region = ?
ORDER BY c.name asc
LIMIT 0,3

-- PostgreSQL: the states starting with 'F' of the countries read above
SELECT s.NAME AS "name", s.LATITUDE AS "latitude", s.LONGITUDE AS "longitude", s.COUNTRY_CODE AS "LambdaOrmParentId"
FROM TBL_STATES s
WHERE SUBSTR(s.NAME,1,1) = 'F'
  AND s.COUNTRY_CODE IN (?)
```

The states are then attached to their country in memory, so each country of the result has a `states` array.
