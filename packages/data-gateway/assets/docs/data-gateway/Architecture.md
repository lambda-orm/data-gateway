# Architecture

The Data Gateway is **one process written in Rust** that serves several schemas. Each schema has its own λORM;
the gateway puts the transports, the security and the administration around them.

![Inside the Data Gateway: the layers of the gateway (ports and adapters), one λORM per schema, and its components](images/internals.svg)

## Inside: Rust, ports and adapters {#inside}

The Data Gateway and λORM are **written in Rust**: one binary (on `axum` and `tokio`), without a runtime to install.

- **Clean architecture, ports and adapters.** The gateway and λORM are split the same way: the **domain** (the
  configuration, the users and roles, the schema, the types of queries and sentences), the **application** (the use
  cases: execute, stream, transactions, scripts, the administration) and the **infrastructure** (the adapters: the
  transports in, the connections out). The application only talks to ports: a transport or a database is an adapter
  behind one, and adding one doesn't touch the rest.
- **SOLID.** Each component has one responsibility and depends on abstractions, not on a database or a transport: a
  new dialect, transport or credential is a new implementation of a port, not a change of the ones there.
- **One λORM per schema.** Each schema the gateway serves loads its own λORM from its workspace (`lambdaORM.yaml`),
  with its own variables and connection pools: schemas are isolated from each other and are reloaded one by one.
- **The dialects are configuration.** Each dialect is a YAML file that extends the one of its family (SQL, NoSQL,
  Http): its reserved words, its types, the templates of its DDL and DML, its operators and functions. A new database
  of a known family is mostly a new YAML; the adapter of its connection is the only code.
- **The query, step by step.** `expr3` parses and types the lambda; λORM plans it per source, writes the sentence of
  each dialect, runs them (in parallel when they can) and joins the results in memory.

## The hexagon: the Data Gateway and λORM {#hexagon}

The gateway with a schema of λORM is a hexagon: the domain in the center, the application around it and the
infrastructure outside.
Everything that touches the outside is on the edge, and the dependencies point inwards: the domain doesn't know who
asks nor where the data is.

![The Data Gateway as a hexagon: the domain in the center, the application around it and, outside, the infrastructure: in, the transports, the views and the roles; out, the stages, the mappings and the sources](images/position-hexagonal.svg)

- **Domain.** The [entities](../schema/SchemaDefinition-Domain.md#domain), their relations, enums and rules. A query only
  names what is here: `Orders`, `p.customer`, never a table or a database.
- **Application.** What is built on the domain, in [projects](../schema/SchemaDefinition-Application.md): named
  queries, scripts, listeners, tasks and functions. It only uses the names of the domain.
- **Infrastructure, in.** The transports are the ports of the gateway. Behind them, every request crosses two filters
  of the schema: its [view](../schema/Views.md) says what exists, and its [role](../schema/Roles.md) what it can do
  with it and on which rows.
- **Infrastructure, out.** The way of each entity to its data: the
  [stage](../schema/SchemaDefinition-Infrastructure.md#stage) chooses its source, the
  [mapping](../schema/SchemaDefinition-Infrastructure.md#mapping) gives its table and columns, and the
  [source](../schema/SchemaDefinition-Infrastructure.md#source) is the port to a database or an API, with its dialect and its
  connection.

The transports belong to the gateway (`data-gateway.config.yaml`); the rest, to the schema (`lambdaORM.yaml`). In that
file the views, the roles, the stages, the mappings and the sources are all in `infrastructure`: *in* and *out* are the
way a request goes through them. So each change stays in its place:

| What changes | What is edited |
| --- | --- |
| A table or a column is renamed | the mapping |
| An entity moves to another database | the source and the rule of the stage |
| Someone must see less, or other rows | the view or the role |
| The clients use another protocol | the transports of the gateway |

In none of them does the domain change, and the queries stay as they are. The exception is a view or a role that hides an
entity or a property: a query that names it fails.

## A query, from the client to the sources {#query}

The path of a query through the hexagon. A user with the role `sales.clerk` asks for the orders with their customer, in
a stage that keeps the orders in SQL Server and the customers in PostgreSQL:

```typescript
Orders.include(p => p.customer)
```

![Sequence of a query: the client, the transport, the gateway, λORM and the two sources, in nine steps](images/query-sequence.svg)

1. The client sends the query and its values with its credential. Over WebSocket or MCP the path is the same.
2. The transport finds the schema of the route and authenticates the user, whose role there is `sales.clerk`.
3. The gateway applies what it adds to that role: the [stages, the actions and `maxRows`](Security.md#roles).
4. λORM compiles the query **only the first time**: it parses and types the lambda, checks it against the domain of the
   role, finds the source and the table of each entity, and writes the sentence of each dialect. It keeps the result
   [in a cache](../Performance.md#compiled-once).
5. It binds the values, and the context of the filters of the role, as parameters: never inside the sentence.
6. It reads the orders from their source.
7. With the keys of those orders it reads their customers from the other one:
   [one sentence per relation](../Performance.md#one-query-per-relation), never one per row.
8. It puts each customer in its order, in memory.
9. The answer goes back by the same transport: one JSON tree, or NDJSON in streaming.

**A write** (`insert`, `update`, `delete`…) goes the same way, with these differences:

- The role needs `write` on the entity, and its [`writeExp`](../schema/Roles.md) says which rows it can write.
- The [listeners](../schema/SchemaExample-Listener.md) of the write run, by default, in its transaction: if one
  fails, nothing is written.
- Several writes go together in a [transaction](../usage/Transaction.md) or a [script](../usage/Script.md). With several
  databases the commit is done source by source: there is no two-phase commit.

If the schema has [listeners](../schema/SchemaDefinition-Application.md#listeners) for the entity, they run before and
after the sentence. To see the steps of a query of yours, ask for its [plan](../queries/Metadata.md), which doesn't run
it, or for the [trace](Rest.md#trace) of its execution.

## The components {#components}

| Component | What it does |
| --- | --- |
| `data-gateway` | the gateway: the transports (REST, WebSocket, MCP, management), the security, the administration, the schemas it serves |
| `lambdaorm` | the engine: the query language, the plans, the dialects, the execution and the connections to each source |
| `lambdaorm-base` | the schema (domain, mapping, sources, stages, views) and the types of queries and sentences |
| `expr3` | the expressions: parse, type and evaluate the lambdas |
| `typ3s` | the types of the data: infer, describe and validate them |
| `h3lp` | dynamic values and helpers shared by the others |

## Two configuration files {#configuration}

What the gateway serves is said by two kinds of YAML files: **one per schema** (`lambdaORM.yaml`, what the data is
and where it lives) and **one for the gateway** (`data-gateway.config.yaml`, how the schemas are exposed and who uses
them). The schema doesn't know the gateway: the same `lambdaORM.yaml` serves on any gateway.

### The schema: `lambdaORM.yaml` {#schema-file}

Each schema is a workspace (a folder) with its `lambdaORM.yaml`, organized as the code is: **domain**, **application**
and **infrastructure**.

| Section | What it says | More |
| --- | --- | --- |
| `domain` | the business model: entities, their properties, relations, keys, indexes and constraints; enums; abstract entities | [Domain](../schema/SchemaDefinition-Domain.md#domain) |
| `application` | the projects of the application: named queries, scripts, listeners, tasks and functions | [Application](../schema/SchemaDefinition-Application.md) |
| `infrastructure` | where and how the data is stored: mappings, sources (with their dialect and connection), stages, views and their roles, migrations, outbox | [Infrastructure](../schema/SchemaDefinition-Infrastructure.md#infrastructure) |

The domain never names a database: a query talks about `Orders`, and the infrastructure says that, in this stage,
`Orders` is a table of PostgreSQL and `Customers` a collection of MongoDB.

### The gateway: `data-gateway.config.yaml` {#gateway-file}

One file for the whole gateway: which schemas it serves and at which route, by which transports, with which users
and roles, and its limits.

| Section | What it says |
| --- | --- |
| `orm` | the workspaces and the schemas served: `path` (its route), `workspace`, `env` (its variables), the transports and limits of each one |
| `transports` | the ports: `http`, `webSocket`, `mcpHttp` and `management` (each one listens only if it has a port) |
| `authentication` | how a request proves who it is: API key, Bearer, Basic, JWT |
| `authorization` | the users, their keys or passwords and their roles in each schema (roles of the views of λORM) |
| `scripts`, `transactions`, `mcp`, `server` | the limits of scripts, interactive transactions, MCP and requests |
| `admin`, `state` | the administration (sessions, what it may write) and where the gateway keeps its state |

The details and every key: [Configuration](Configuration.md) and [Security](Security.md).

## Concepts {#concepts}

| Concept | What it is |
| --- | --- |
| **Schema** | a λORM workspace (a folder with `lambdaORM.yaml`): domain, sources, mappings, stages, views; served at a route |
| **Route** | where a schema is reached: `/iot/v1/execute`, `/iot/v1/mcp`, `ws://host/iot/v1`; a single schema can be at the root |
| **Transport** | a way in, on its own port: `http`, `mcpHttp`, `webSocket`, and `management` (the administration, for the IDE and `dgw`) |
| **User** | a name with its **roles** and its keys or password (or the claims of a token); the client sends its credential in each request |
| **Role** | in a schema, a role of a view of λORM (`shop.reader`): what it reads and writes; the gateway adds its actions (`script`, `transaction`, `stage.import`, `ddl`, …) |
| **Stage** | a λORM scenario of a schema (which sources hold which entities); chosen with `options.stage` |

## A request, step by step {#a-request-step-by-step}

1. A client sends `POST /iot/v1/execute` with `X-Api-Key: …` and `{ "query": "Orders.filter(…)", "data": {…} }`.
2. The `http` transport finds the user (`agent`, whose role in `iot/v1` is `iot.reader`) and the schema `iot/v1`.
3. The query only selects `Orders`, which its role reads.
4. λORM translates it for each source of the stage, runs it and joins the results.
5. The answer goes back as JSON (or NDJSON, in streaming). Had it written data, its role would have needed to write
   `Orders`.

What it doesn't do: it doesn't accept SQL, only λORM queries, translated for each source; and it doesn't replace your
identity provider: a user is a key or a password of its configuration, or a token of your provider
([JWT / OIDC](Security.md#jwt)).
