# Comparison

λORM and the Data Gateway are written in **Rust**. λORM is the engine: a query language over a domain, and its
translation to each database. The Data Gateway publishes the schemas of λORM over REST, WebSocket and MCP, with users
and roles. Together they sit between two families of products:

- **ORMs**, a library inside your application, in its language: Prisma, TypeORM, Hibernate/JPA, Entity Framework
  Core, SQLAlchemy, GORM, Diesel, SeaORM.
- **Data gateways and data APIs**, a service in front of the databases: Hasura, PostgREST, Supabase, Microsoft Data
  API builder, and GraphQL federation.

Like an ORM, λORM has a domain with relations and a query language over it. Like a data API, the Data Gateway is a
service that any language reaches over the network, with its security in one place. This page compares them on the
query, the schema, the engines, the security, the transports and the languages, and says where the others are
stronger.

## The same query {#the-same-query}

The orders of the customers of a country since a date, with the name of the customer, and the lines of each order with
the name of their product; the newest first, the first page of 10.

**λORM**

```typescript
Orders
  .filter(p => p.customer.country == country && p.orderDate >= since)
  .include(p => [p.customer.map(c => c.name), p.details.include(d => d.product.map(q => q.name))])
  .sort(p => desc(p.orderDate))
  .page(1, 10)
```

with `{ "country": "Germany", "since": "1997-01-01" }` as its data.

**Prisma** (TypeScript, [Prisma Client](https://www.prisma.io/docs/orm/prisma-client/queries/crud))

```typescript
const orders = await prisma.order.findMany({
  where: { customer: { country: country }, orderDate: { gte: since } },
  include: {
    customer: { select: { name: true } },
    details: { include: { product: { select: { name: true } } } },
  },
  orderBy: { orderDate: 'desc' },
  skip: 0,
  take: 10,
})
```

**SQLAlchemy** (Python, [ORM querying](https://docs.sqlalchemy.org/en/20/orm/queryguide/index.html))

```python
stmt = (
    select(Order)
    .join(Order.customer)
    .where(Customer.country == country, Order.order_date >= since)
    .options(
        selectinload(Order.customer).load_only(Customer.name),
        selectinload(Order.details).selectinload(OrderDetail.product).load_only(Product.name),
    )
    .order_by(Order.order_date.desc())
    .offset(0)
    .limit(10)
)
orders = session.scalars(stmt).all()
```

!!! note "Note"
    `load_only` also loads the primary key of the customer and of the product, and the join with `Customer` is
    written by hand.

**Entity Framework Core** (C#, [LINQ](https://learn.microsoft.com/ef/core/querying/related-data/eager))

```csharp
var orders = await db.Orders
    .Where(o => o.Customer.Country == country && o.OrderDate >= since)
    .Include(o => o.Customer)
    .Include(o => o.Details).ThenInclude(d => d.Product)
    .OrderByDescending(o => o.OrderDate)
    .Skip(0).Take(10)
    .ToListAsync();
```

!!! note "Note"
    `Include` cannot choose fields: it loads the whole customer and the whole product. To bring only their name the
    query has to become a projection with `Select`, which lists every field of the order and of its lines, and
    returns objects that are not tracked.

**Hasura** (GraphQL, [queries](https://hasura.io/docs/2.0/queries/postgres/index/))

```graphql
query ($country: String!, $since: timestamptz!) {
  orders(
    where: { customer: { country: { _eq: $country } }, order_date: { _gte: $since } }
    order_by: { order_date: desc }
    limit: 10
    offset: 0
  ) {
    id
    order_date
    customer { name }
    details { quantity unit_price product { name } }
  }
}
```

!!! note "Note"
    GraphQL has no "all the fields": every field of the order and of its lines is listed, while the `include` of
    λORM brings all of them.

What the comparison shows:

- **The relations are followed by their name** in all of them but SQLAlchemy, which asks for the join and for how
  each relation is loaded. In λORM the join of `p.customer.country` is deduced from the schema.
- **EF Core's LINQ is the closest** to λORM: lambdas, `Where`, `Include`, `OrderBy`. But LINQ is C#: the query is
  compiled with the application and runs only there. Prisma's query is an object of TypeScript, SQLAlchemy's one of
  Python.
- **A λORM query is a text**, short and readable, that means the same everywhere: the body of `POST /execute`, the
  argument of `dgw execute`, the `orm_execute` tool of MCP, a message over WebSocket, and `execute` in the
  [clients](../clients/index.md) of Node.js, Java, C#, Python, Go and Rust. An AI agent writes it as a person does.
  GraphQL is a text too, and any language sends it: that is the strength of Hasura and of GraphQL in general. λORM
  adds expressions over the domain (arithmetic, functions, `groupBy`, `having`, computed fields in `map`) and the
  writes (`insert`, `update`, `delete`, `bulkInsert`, `upsert`) in the same language.
- **With the help of the editor.** In Node.js a query can be written as a JavaScript lambda
  (`gateway.execute(() => Orders.filter(…))`), typed by the model that `dgw build` generates: IntelliSense completes
  the entities, their properties and relations and the functions of λORM, and a wrong name is a compile error
  ([in TypeScript and JavaScript](../queries/Query-Language.md#transparent-in-typescript-and-javascript)). The [query editor of the IDE](../ide/Queries.md) does the same while you type, from the
  schema, and marks the errors.
- **The values travel apart**, as variables: λORM always sends them as parameters of the sentence, never inside it.

The whole language is in [Queries](../queries/Query-Language.md).

## ORMs {#orms}

| Product | Language | How a query is written | Databases (from their docs) |
| --- | --- | --- | --- |
| [Prisma](https://www.prisma.io/docs) | TypeScript, JavaScript | objects of Prisma Client; SQL with `$queryRaw` | PostgreSQL, MySQL, MariaDB, SQL Server, SQLite, CockroachDB, MongoDB |
| [TypeORM](https://typeorm.io) | TypeScript, JavaScript | find options, a query builder; SQL | MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, SQLite, CockroachDB, MongoDB and others |
| [Hibernate / JPA](https://hibernate.org/orm/) | Java, Kotlin | JPQL / HQL, the Criteria API; SQL | most SQL databases |
| [Entity Framework Core](https://learn.microsoft.com/ef/core/) | C#, .NET | LINQ; SQL | SQL Server, SQLite, PostgreSQL, MySQL, Oracle, Cosmos DB and others, by providers |
| [SQLAlchemy](https://www.sqlalchemy.org) | Python | its SQL expression language and ORM; SQL | most SQL databases |
| [GORM](https://gorm.io) | Go | chained methods with conditions as SQL text (`Where("country = ?", c)`) | MySQL, PostgreSQL, SQLite, SQL Server and others |
| [Diesel](https://diesel.rs), [SeaORM](https://www.sea-ql.org/SeaORM/) | Rust | a query builder (Diesel's is checked by the compiler) | PostgreSQL, MySQL, SQLite |
| **λORM** | any, through the Data Gateway | one lambda-expression language, a text | SQL servers, data warehouses, embedded, time series, documents, key-value, text search, REST and gRPC APIs ([the list](#engines)) |

What λORM does differently:

- **One language for every application language.** An ORM has a language per platform: a team with services in
  Java, Python and Go writes the same query three times, with three ORMs. With the Data Gateway it is one text, and
  the code of the domain for each language is generated by [`dgw build`](../clients/cli/Build.md), with
  [typed queries](../usage/TypedQueries.md) checked by the compiler in Java, Kotlin, C#, Go and Rust.
- **The domain apart from the storage.** The schema says what the data is (`domain`), how it is named in each
  database (`mappings`), where it is (`sources`), which sources hold which entities (`stages`) and what each caller
  sees (`views` and their roles). An ORM usually maps a class to a table of one database.
- **Several databases in one query, SQL and NoSQL.** Orders in MongoDB, customers in PostgreSQL, products in MySQL:
  one query, and λORM splits it by source and joins the results ([across sources](../queries/CrossSource.md)). An ORM
  works on one connection at a time.
- **One query per relation, never one per row.** An include reads the keys of the level above in one query; the N+1
  of a lazy relation doesn't happen.
- **The security is not in each application.** The roles of the views (what each one reads and writes, which rows,
  which properties masked) are checked by the gateway on every transport.

Where the ORMs are stronger:

- **Maturity and ecosystem.** Hibernate, EF Core, SQLAlchemy and Prisma have years of production use, large
  communities, books, integrations and support. λORM and the Data Gateway are young.
- **No network hop.** An ORM talks straight to the database; through the gateway each call is one more request (HTTP
  or WebSocket, JSON). The [JPA lab](../clients/java/Comparison.md#by-query) measures it: reading one row at a time costs
  more through the gateway, while a lazy relation costs fewer trips.
- **Migrations.** Prisma Migrate, EF Core Migrations, Alembic, Flyway and Liquibase with Hibernate are mature
  tools. λORM has `push`, `pull`, `migrate` and `seed` with a preview ([Synchronization](../schema/SchemaSynchronization.md)),
  simpler and newer.
- **SQL when you need it.** Every ORM above lets you write SQL. The Data Gateway accepts only λORM queries (and the
  procedures and functions the schema declares, with `POST /call/{name}`).
- **Change tracking.** Hibernate and EF Core track the changes of the loaded objects and write them at the end (unit
  of work). The clients of the gateway write explicitly, except the [JPA providers](../clients/java/Jpa.md) of
  Java.

## Data gateways and data APIs {#data-gateways}

| Product | What it publishes | Query | Databases (from their docs) | Security |
| --- | --- | --- | --- | --- |
| [Hasura](https://hasura.io/docs/2.0/) | a GraphQL API of the tables, with relations between sources (remote relationships) | GraphQL | PostgreSQL and others (SQL Server, BigQuery, …) | roles with row filters and column permissions |
| [PostgREST](https://postgrest.org) | a REST API of a PostgreSQL schema | the URL (`select`, filters, embedding by foreign keys) | PostgreSQL | the roles of PostgreSQL and its row level security |
| [Supabase](https://supabase.com/docs) | a platform on PostgreSQL: its data API (PostgREST, and GraphQL), auth, storage, realtime | the URL, or GraphQL | PostgreSQL | row level security |
| [Data API builder](https://learn.microsoft.com/azure/data-api-builder/) | REST and GraphQL from a configuration file; an MCP server (SQL MCP Server, from 1.7) | REST filters (OData-like), GraphQL | SQL Server, Azure SQL, PostgreSQL, MySQL, Cosmos DB | roles with permissions and policies per entity |
| GraphQL federation ([Apollo Federation](https://www.apollographql.com/docs/federation/), …) | one graph composed of services you write (subgraphs) | GraphQL | whatever each service uses | in each service, or at the router |
| **Data Gateway** | the schemas of λORM over REST, WebSocket and MCP | λORM, the same text on every transport | every kind, SQL and NoSQL, several in one query ([the list](#engines)) | users with roles of the views of λORM: entities, actions, rows, masked properties |

What the Data Gateway does differently:

- **A query language, not a selection.** A URL of PostgREST or a GraphQL selection chooses fields, filters and
  relations. A λORM query also computes: expressions, functions, grouping and aggregates, and the writes, in the same
  language. Scripts run several queries in one transaction, and interactive transactions span calls.
- **A domain, not the tables.** PostgREST and Data API builder publish the tables (or the entities named in the
  configuration) of a database; the schema of λORM is a domain mapped to one or several databases, with stages for
  development and production.
- **SQL and NoSQL in one query.** MongoDB, the SQL engines and APIs, joined by λORM. Hasura joins across sources with
  remote relationships; federation joins across services you write.
- **Three transports, one set of roles.** REST (with OpenAPI), WebSocket (JSON-RPC) and [MCP](Mcp.md) for AI agents
  serve the same schemas, and the role of a user is the same on all of them.
- **The tools of a team.** An [IDE](../ide/index.md) (web or desktop) to explore, query, draw and administer the
  schemas, [`dgw`](../clients/cli/index.md) for terminals and pipelines, and clients in six languages with one API.

Where the others are stronger:

- **Maturity, hosting and community.** Hasura and Supabase are used in production by many teams, with managed cloud
  offerings, large communities and integrations. Data API builder is backed by Microsoft and integrated with Azure.
- **Realtime.** Hasura has GraphQL subscriptions and event triggers, and Supabase's realtime also sees what other
  applications write in the database. The [subscriptions](Changes.md#subscriptions) of the Data Gateway see only the
  writes made through it, and it doesn't deliver the changes to other systems (webhook, Kafka) yet ([below](#not-yet)).
- **GraphQL's ecosystem.** Client libraries with caches, code generators and tools work with any GraphQL API.
- **Security in the database.** PostgREST and Supabase rely on the roles and the row level security of PostgreSQL: one
  set of rules, also for whoever connects to the database directly. The roles of λORM are checked by the gateway, not
  by the database.
- **Federation composes services**, with their own logic, not only databases.

## The engines {#engines}

The dialects of λORM, by kind: the value of `dialect:` in a source of the schema. One query can read entities of
several of them.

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
| APIs | `Http` (REST), `Grpc`, `Mcp` (the tools of an MCP server) |

\* In development: see [the state of each dialect](../schema/Engines.md#dialects).

And 411 [known products](../schema/KnownSchemas.md) (Keycloak, Grafana, Odoo…) come with their schema: their entities, their
mapping and example queries, to read them without modelling their tables.

See [λORM](LambdaOrm.md#dialects) and [Engines](../schema/Engines.md).

## The clients {#clients}

The same query and the same roles from:

| Way | What |
| --- | --- |
| Client libraries | [Node.js](../clients/node/index.md), [Java](../clients/java/index.md) (and Kotlin, JPA), [Python](../clients/python/index.md), [Go](../clients/go/index.md), [C#](../clients/csharp/index.md), [Rust](../clients/rust/index.md): one API over REST, WebSocket and MCP |
| Command line | [`dgw`](../clients/cli/index.md), for terminals, scripts and pipelines |
| HTTP | the [REST API](Rest.md), with OpenAPI, from any language; and [WebSocket](WebSocket.md) (JSON-RPC) |
| MCP | [MCP](Mcp.md), for AI agents |

## Written in Rust {#rust}

λORM and the Data Gateway are written in Rust: one binary, `data-gateway`, in the image
[`flaviorita/data-gateway`](https://hub.docker.com/r/flaviorita/data-gateway), with λORM and its drivers inside. There
is no runtime to install and no worker to start: every schema runs in the same process, on all the cores. A query is
compiled once and kept, the database does the work, and a large read goes as a stream with the memory of one batch.
See [Performance](../Performance.md).

## Not available yet {#not-yet}

What the Data Gateway (9.53.0) doesn't do yet. A section of the configuration it doesn't support is warned about in its
log when it starts, never silently ignored.

| Area | Not available yet |
| --- | --- |
| Transports | stateful MCP (`Mcp-Session-Id`); `trustedProxies`, `rateLimit` (the queries per minute of a user are [of its role](Security.md#roles)), `server.maxConcurrent`, `server.maxStreams`, `server.maxResponseBytes`, `mcp.pageSize` and compression; turning off Swagger or the AsyncAPI |
| Security | the expiry of keys (`expiresAt`); auditing the logins and logouts of `management` |
| Administration | writing files of `data/` and `src/`; `files.zip`; how long a command may take (`admin.commandTimeoutMs`), and limits of its own for a named query (`orm.schemas[].queries`); moving the state to another database or mapping (`persist`); the observability and the outbox from the administration; reloading a schema when its files change on disk (only a write through the administration reloads it) |
| Runtime | `queue` (queued executions, Kafka: 501), the dispatcher of the `outbox` (λORM still writes its events, and listeners work), approvals of writes, `cache`, `cluster` (Valkey), `runtime` |

CQRS with a [listener](../schema/SchemaExample-Listener.md) works. [CQRS with Kafka](../usage/CqrsKafka.md) is not
available yet. The [subscriptions](Changes.md#subscriptions) work: each replica tells of the writes made through it.

## When to choose something else {#choose}

- Your application is in one language, talks to one database, and you want the ORM of its ecosystem, its migrations
  and its community: an ORM.
- You want a GraphQL API with subscriptions, or a hosted platform with auth and storage: Hasura or Supabase.
- Your data is one PostgreSQL and its security is already its roles and row level security: PostgREST.
- You are on Azure with SQL Server or Cosmos DB: Data API builder.

The Data Gateway fits when several applications, in several languages, and AI agents share one domain over one or
several databases, with one query language and one set of roles.

How the work splits between the gateway and the services that consume it, and its limits: [Gateway or ORM](GatewayOrOrm.md).
