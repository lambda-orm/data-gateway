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
| `domain` | the business model: entities, their properties, relations, keys, indexes and constraints; enums; abstract entities | [Domain](../schema/SchemaDefinition.md#domain) |
| `application` | the projects of the application: named queries, scripts, listeners, tasks and functions | [Application](../schema/SchemaDefinition-Application.md) |
| `infrastructure` | where and how the data is stored: mappings, sources (with their dialect and connection), stages, views and their roles, migrations, outbox | [Infrastructure](../schema/SchemaDefinition.md#infrastructure) |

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
