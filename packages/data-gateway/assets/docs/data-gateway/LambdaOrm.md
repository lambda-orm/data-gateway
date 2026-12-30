# λORM {#orm}

λORM is the engine inside the Data Gateway: a **query language** over the domain of a schema, and its translation to
each database. It reads the schema of each workspace (`lambdaORM.yaml`), turns each query into the language of each
source (SQL, a MongoDB pipeline, calls to an API), runs it and joins the results. Like the gateway, it is written in
**Rust**: the image [`flaviorita/data-gateway`](https://hub.docker.com/r/flaviorita/data-gateway) has one binary,
`data-gateway`, with λORM and its drivers inside. There is nothing else to install.

```text
  a query (text)            the schema (lambdaORM.yaml)             the sources of the stage
  Orders.filter(…)   ──►   parse · check against the domain   ──►   PostgreSQL · MySQL · MongoDB · …
  .include(…)              · apply the role of the view            one sentence per source and level
                           · plan per source · cache               │
                                                                   ▼
                     ◄──  one JSON tree (or NDJSON, in streaming) ◄── join the results
```

Step by step, with a sequence diagram: [A query, from the client to the sources](Architecture.md#query). Where each part of
the schema acts: [The hexagon](Architecture.md#hexagon).

## The query language {#query-language}

A query is a **lambda expression** over the entities of the domain, the code you would write over an array of
objects: `filter`, `map`, `sort`, `page`, `include`, `groupBy`, and the writes `insert`, `update`, `delete`,
`bulkInsert`, `upsert`. The orders of the customers of a country, with the name of the customer and the lines of each
order with their product, the newest first:

```typescript
Orders
  .filter(p => p.customer.country == country && p.orderDate >= since)
  .include(p => [p.customer.map(c => c.name), p.details.include(d => d.product.map(q => q.name))])
  .sort(p => desc(p.orderDate))
  .page(1, 10)
```

- **Simple.** No SQL in strings, no new syntax to learn: the arrow functions of JavaScript or the lambdas of C# and
  Java, over the domain. Relations are followed by their name (`p.customer.country`): the join is deduced from the
  schema. An include brings a relation as a nested object, with the properties you choose.
- **One language for every client language and transport.** The query is a text, and the same text is the body of
  `POST /execute`, the argument of `dgw execute`, the `orm_execute` tool of MCP, a message over WebSocket, and
  `execute` in the [clients](../clients/index.md) of Node.js, Java, C#, Python, Go and Rust. The IDE completes it as
  you type, an AI agent writes it as a person does, and [typed queries](../usage/TypedQueries.md) build it from the
  model of each language.
- **Safe.** The values travel as variables, always as parameters of the sentence, never inside it. The role of the
  caller decides which entities, properties and rows the query reaches.
- **Fast.** A query is compiled once and kept; filters, joins, grouping, sorting and pages run in the database; a
  relation is one query per level, never one per row; a large read goes as a stream. See
  [Performance](../Performance.md).
- **Across databases.** One query can read entities of several sources, SQL and NoSQL: λORM splits it by source and
  joins the results.

The whole language is in [Queries](../queries/Query-Language.md):
[select](../queries/Select.md), [join](../queries/Join.md), [grouping](../queries/Grouping.md),
[include](../queries/Include.md), [insert](../queries/Insert.md), [update](../queries/Update.md),
[delete](../queries/Delete.md), [across sources](../queries/CrossSource.md) and the
[operators and functions](../queries/operatorsAndFunctions/OperatorsAndFunctions.md). How the same query looks in
Prisma, SQLAlchemy, Entity Framework Core and Hasura: [Comparison](Comparison.md).

Without running a query, λORM answers what it would do: `plan` (the sentence of each source), `model` (the shape of
its result), `parameters`, `constraints` and `metadata` ([Metadata](../queries/Metadata.md)). Over the gateway they are
methods of the [REST API](Rest.md), of [WebSocket](WebSocket.md) and tools of [MCP](Mcp.md).

## The schema {#schema}

A schema is a YAML (or JSON) file, `lambdaORM.yaml`, in the folder of its workspace. It separates **what** the data is
from **where** it is stored:

| Section | What it says | See |
| --- | --- | --- |
| `domain` | the entities, their properties, keys, indexes, relations, constraints and default values; enums; abstract entities and `extends` | [Definition](../schema/SchemaDefinition.md), [composite](../schema/SchemaDefinition-Composite.md) |
| `infrastructure.mappings` | how each entity and property is named in a database (`Products` → `Products`, `price` → `UnitPrice`) | [Definition](../schema/SchemaDefinition.md) |
| `infrastructure.sources` | each database or API: its dialect, its mapping and its connection (usually a variable, `${NORTHWIND_DB}`) | [Engines](../schema/Engines.md), [variables](../schema/SchemaDefinition-EnvironmentVariables.md) |
| `infrastructure.stages` | which sources hold which entities: one stage for development, another for production, a write side and a read side | [multiple stages](../schema/SchemaExample-MultiplesStages.md), [multiple sources](../schema/SchemaExample-StageMultiplesSources.md) |
| `infrastructure.views` | what each caller sees: entities, properties, masks, and the **roles** of each view (what each one reads and writes, which rows) | [Views](../schema/Views.md), [Roles](../schema/Roles.md), [Context](../schema/Context.md) |
| `application` | projects with named queries, scripts, listeners, tasks and functions | [Application](../schema/SchemaDefinition-Application.md), [listeners](../schema/SchemaExample-Listener.md) |

The gateway takes the roles of the views as they are: a user of the gateway has, in each schema, a role of a view of
λORM, and the gateway only adds the actions λORM doesn't know (`script`, `transaction`, `stage.import`, `ddl`…). See
[Security](Security.md#roles).

The schema is edited in the IDE ([Administration](../ide/Administration.md)), with `dgw schema …`, or as a file in its
workspace. Everything about it is in [Schema](../schema/Schema.md).

## The dialects {#dialects}

Each source of a schema has a `dialect`, the value of `dialect:` in its definition. λORM, with its own drivers in Rust, speaks these, by kind:

| Kind | Dialects |
| --- | --- |
| Relational SQL (server) | `MySQL`, `MariaDB`, `PostgreSQL`, `SqlServer`, `Oracle`; `DB2`\*, `DB2zOS`\*, `DB2iSeries`\*, `Informix`\*, `Firebird`\*, `MaxDB`\*, `Virtuoso`\*, `CrateDB`; in the cloud: `AuroraMySQL`, `AuroraPostgreSQL`, `CloudSqlMySQL`, `CloudSqlPostgreSQL`, `OracleADW` |
| Analytical, data warehouse | `Greenplum`, `Exasol`\*, `Vertica`\*, `Teradata`\*, `SapHana`\*, `Netezza`\*, `Databricks`\*, `Ocient`\*, `Kylin`\* |
| Embedded | `SQLite` (alias `SqlLite`), `SQLjs`, `LibSQL`, `H2`, `HSQLDB`\*, `Derby`\*, `Access`\*, `Dbf`\* |
| Distributed columnar (CQL) | `Cassandra`\*, `ScyllaDB`\* |
| Time series | with SQL: `TimescaleDB`, `GreptimeDB`, `DolphinDB`\*; over HTTP: `InfluxDB`, `TDengine`, `Machbase`, `IoTDB`, `TimechoDB`, `Timestream`\* |
| Documents | with the MongoDB protocol: `MongoDB`, `FerretDB`, `CosmosDB`\* (its MongoDB API); over HTTP: `CouchDB`, `Couchbase`, `CosmosDBNoSQL`, `DynamoDB` |
| Key-value | `Redis`, `Valkey`, `Etcd` |
| Text search | `Elasticsearch`, `OpenSearch`, `Solr` |
| APIs | `Http` (REST), `Grpc` |

\* In development: see [the state of each dialect](../schema/Engines.md#dialects).

The capabilities of the most used ones:

| Dialect | Source | Transactions | Locks | Joins in the database | Sequences |
| --- | --- | --- | --- | --- | --- |
| `PostgreSQL` | PostgreSQL | yes | yes | yes | yes |
| `MySQL` | MySQL | yes | yes | yes | no |
| `MariaDB` | MariaDB | yes | yes | yes | yes |
| `SqlServer` | SQL Server | yes | yes | yes | yes |
| `Oracle` | Oracle (the image has its client) | yes | yes | yes | yes |
| `SQLjs` | SQLite, a file in the workspace | yes | no | yes | no |
| `MongoDB` | MongoDB | no | no | no | no |
| `Http` | a REST API ([REST API source](../schema/HttpSource.md)) | no | no | no | no |
| `Grpc` | a gRPC API ([gRPC API source](../schema/GrpcSource.md)) | no | no | no | no |

The table is what `GET /sources` answers for each source (`capabilities`), so that a client checks an operation
before sending it: a pessimistic lock on MongoDB fails with a clear message instead of the error of the source. The
details of each engine (types, empty strings, `upsert`, keys) are in [Engines](../schema/Engines.md).

One query can involve several sources, even of different dialects: λORM splits it by source and joins the results
([across sources](../queries/CrossSource.md)).

## What λORM does in the gateway {#in-the-gateway}

| What | How you reach it |
| --- | --- |
| queries and writes | `POST /execute` (JSON, or NDJSON in streaming), `query.execute` over WebSocket, `orm_execute` in MCP, `execute` in the clients, `dgw execute` |
| named queries of the projects | `POST /queries/{name}`, `dgw query`, the repositories of the clients |
| scripts: several queries in one transaction | `POST /script` with `scripts.enabled` ([Script](../usage/Script.md)) |
| interactive transactions | `POST /transactions` with `transactions.enabled` ([Transaction](../usage/Transaction.md)) |
| procedures and functions the schema declares | `POST /call/{name}` |
| the stage: export and import its data | `/stages/{stage}/export`, `/stages/{stage}/import`, `dgw stage …` |
| the commands: `push`, `pull`, `fetch`, `drop`, `introspect`, `incorporate`, `migrate`, `seed`, `test` | the IDE ([Administration](../ide/Administration.md)) and `dgw`, each with a preview ([Synchronization](../schema/SchemaSynchronization.md)) |
| the code of a domain for a client: Node, Java, Kotlin, C#, Python, Go, Rust | `dgw build -l <language>`, the IDE ([Typed queries](../usage/TypedQueries.md)) |

## Queries and Schema, in this wiki {#queries-and-schema}

The sections [Queries](../queries/Query-Language.md) and [Schema](../schema/Schema.md) describe the language and the
schema of λORM. Some of their examples call `orm.execute(query, data)`: through the gateway, that is `execute` of a
[client](../clients/index.md), `POST /execute` of the [REST API](Rest.md) or `dgw execute`, with the same query and
the same data.
