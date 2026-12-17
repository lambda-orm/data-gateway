# Usage {#usage}

An application uses a schema of λORM through a Data Gateway: the gateway serves the schema (its domain, its sources,
its stages) over REST, WebSocket and MCP, and the application calls it with a client or with `dgw`. The queries are
written against the domain, so the same code works whether the data is in one database or in several.

This page shows the three steps: run the gateway with a schema, choose a client, and the patterns. At the end, the
[labs of each client](#labs-by-client).

## 1. Run the gateway with a schema {#run-the-gateway}

The labs use the same setup: a folder with the schema (`lambdaORM.yaml`), its variables (`.env`), the configuration of
the gateway and a `docker-compose.yaml`. The gateway is the image `flaviorita/data-gateway`.

```text
lab/
├── docker-compose.yaml          ← the database and the Data Gateway
├── data-gateway.config.yaml     ← the schema it serves, its users, its ports
├── lambdaORM.yaml               ← the schema of λORM: domain, sources, stages
├── .env                         ← the connection of the source, the API key
└── orm_state/                   ← what λORM knows of the databases (kept by the gateway)
```

The configuration serves the schema `lab` from `/workspace/lab`, with a user that has the role `lab.default.owner`
(every action on the schema, in every stage) and an API key, on two ports: the data (`http`) and the administration
(`management`):

```yaml
# data-gateway.config.yaml
orm:
  schemas:
    - path: lab
      workspace: /workspace/lab
authorization:
  users:
    lab: { roles: [lab.default.owner], keys: [{ name: lab, value: $LAB_API_KEY }] }
authentication:
  adapter: local
  type: apikey
transports:
  http: { port: 9291 }
  management: { port: 9292 }
```

```yaml
# docker-compose.yaml (the service of the gateway)
  data-gateway:
    image: flaviorita/data-gateway:latest
    env_file: .env
    volumes:
      - ./data-gateway.config.yaml:/config/data-gateway.config.yaml:ro
      - ./lambdaORM.yaml:/workspace/lab/lambdaORM.yaml
      - ./.env:/workspace/lab/.env:ro
      - ./orm_state:/workspace/lab/orm_state
    ports:
      - 9291:9291
      - 9292:9292
```

Then `dgw` creates the tables of the schema:

```sh
docker compose up -d
set -a; . ./.env; set +a
dgw profile set lab --url http://localhost:9291/lab --admin-url http://localhost:9292 --api-key-env LAB_API_KEY
dgw profile use lab
dgw login        # the session of the administration: push, export, import, drop
dgw push         # creates the tables of the schema
dgw execute "Countries.map(p => count(1))"
```

`dgw build -l <language> --out <folder>` writes the code of the schema for a client: the model, the repositories and
the metamodels of the [typed queries](TypedQueries.md) (`node` by default; `java`, `kotlin`, `csharp`, `python`, `go`,
`rust`). The [Getting started](../data-gateway/GettingStarted.md) guide does the same with Northwind and the IDE, and
[Configuration](../data-gateway/Configuration.md) has every setting.

## 2. Choose a client {#choose-a-client}

Every client has the same API: queries, scripts, transactions, repositories, typed queries, the schema and the
administration. See [Clients](../clients/index.md) and the page of each one:

| Client | Package | Page |
| --- | --- | --- |
| Command line | `dgw` | [dgw](../clients/cli/index.md) |
| Node.js | `@lambdaorm/data-gateway-client-node` (npm) | [Node.js](../clients/node/index.md) |
| Java, Kotlin | `io.github.lambda-orm:data-gateway-client` (Maven) | [Java](../clients/java/index.md) |
| C# | `LambdaOrm.DataGateway.Client` (NuGet) | [C#](../clients/csharp/index.md) |
| Python | `lambdaorm-data-gateway-client` (PyPI) | [Python](../clients/python/index.md) |
| Go | `github.com/lambda-orm/data-gateway/packages/client-go` | [Go](../clients/go/index.md) |
| Rust | `lambdaorm-data-gateway-client` (crates.io) | [Rust](../clients/rust/index.md) |

Any other language can call the [REST API](../data-gateway/Rest.md), and an AI agent the [MCP server](../data-gateway/Mcp.md).

## 3. The patterns {#patterns}

The same example domain (Northwind) on different infrastructures and ways of working. To keep the schemas short, the
properties, keys, indexes and relations of the entities, and the mappings, are left out; the complete schemas are in
the labs.

| Pattern | What it shows |
| --- | --- |
| [Single source](SingleSource.md) | the domain in one database |
| [Multiple sources](MultipleSources.md) | the domain in three databases, the same query |
| [CQRS](Cqrs.md) | reads from one source, writes to others, kept in step by a listener |
| [CQRS with Kafka](CqrsKafka.md) | the same, through a queue (not available yet) |
| [Repository](Repository.md) | the repositories that `dgw build` writes |
| [Transaction](Transaction.md) | several queries that are committed or rolled back together |
| [Script](Script.md) | a use case in one call and one transaction |
| [Changes of the data](DataEvents.md) | the writes announced: listeners, outbox, subscriptions |
| [Typed queries](TypedQueries.md) | queries checked by the compiler, and named queries |

## Labs by client {#labs-by-client}

The [Data Gateway labs](https://github.com/lambda-orm/data-gateway-labs) are complete and runnable: each one has its
schema, its configuration, its `docker-compose.yaml` and the code of its application, step by step. See
[Labs](../labs/index.md) for what each one shows.

| Client | Labs | What they have |
| --- | --- | --- |
| dgw | [labs/cli](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli) | simple, extend model, two stages, two sources with the same query, Northwind, multiple sources, multiple stages, CQRS, client (REST with `curl`), fetch, pull, introspect, incorporate |
| Node.js | [labs/node](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node) | basic, queries, repository, repository query, transaction, typed query, fetch, pull, introspect, incorporate |
| Java | [labs/java](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/java) | the same as Node.js, plus JPA and Spring Data JPA |
| Kotlin | [labs/kotlin](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/kotlin) | the same as Node.js, with the Java client |
| C# | [labs/csharp](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/csharp) | the same as Node.js |
| Python | [labs/python](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/python) | the same as Node.js |
| Go | [labs/go](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/go) | the same as Node.js |
| Rust | [labs/rust](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/rust) | the same as Node.js |

## Considerations {#considerations}

- Queries are written against the domain model and don't depend on the infrastructure. A project can start with a
  simple infrastructure and change it later without touching its code.
- Development, test and production can have different infrastructures (stages) with the same code.
- A read leaves out the properties whose value is `null`, `""` or `[]`; `includeNull` and `includeEmpty` in the options
  of the query keep them (see [Null and empty values](../queries/Select.md#null-and-empty-values)).
