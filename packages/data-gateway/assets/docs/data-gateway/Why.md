# Why a data gateway {#why}

This page explains what an organization gains by putting the Data Gateway between those who use the data and the
databases: one domain, security, performance and one place to operate. It ends with the same query from every channel,
and over three databases.

## One domain for the whole organization {#domain}

- **One model over many databases.** The entities of PostgreSQL, SQL Server, Oracle, MongoDB… and of REST or gRPC
  APIs are seen as one domain, with their relations, enums and rules. A query brings an order with its customer and
  the product of each line even when each one is in a different engine: λORM splits it per source and joins the
  results ([One query, three databases](#one-query-three-databases)).
- **The names of the domain, not those of the tables.** Renaming a column, moving an entity to another database or
  splitting a table changes the mappings and the [stages](../schema/SchemaExample-MultiplesStages.md) of the schema, not
  the code of each consumer. The same domain runs on one SQLite in development and over three engines in production.
- **One query language, from any language.** The same query from the [clients](../clients/index.md) of Node.js, Java, C#,
  Python, Go and Rust, from [`dgw`](../clients/cli/index.md), from plain HTTP and from MCP
  ([One query language](../index.md#query-language)).
- **AI agents without a backend.** An agent discovers the entities, their relations and the query language through
  [MCP](Mcp.md), and queries the data with the role of its user, never more.

## Security {#security}

- **A view of the domain for each role.** Each user has, in each schema, a [role](Security.md#roles) of a
  [view](../schema/Views.md): the orders service reads and writes `Orders`, the support agent sees `Customers` with
  their personal data masked, the reports read and never write. What isn't in its view doesn't exist for that user:
  not in its queries, not in the metadata, not in what an AI agent discovers through MCP.
- **Permissions on entities, properties and rows.** A [role](../schema/Roles.md) says which entities it reads and which
  it writes, which properties it sees and which it may change, and filters the rows by the
  [context](Security.md#context) of who asks (its tenant, its country, its id): a filter no application
  can forget.
- **Masks and encryption.** A view reads a property through a mask (`maskEmail`, `maskLeft`…), or masks, hashes or
  excludes all the [personal data](../schema/Views.md#personal-data-pii) at once; a masked value is also what is filtered
  and sorted, so a filter can't reveal it. A property can be stored [encrypted](../schema/SchemaDefinition-Expressions.md),
  with a key only the gateway knows, and be read decrypted only by the views that decrypt it.
- **The credentials of the sources never leave the gateway.** The services and the agents hold a key or a token of the
  gateway, or one of your identity provider ([JWT / OIDC](Security.md#jwt)), never the user and password
  of a database. A key is revoked in the gateway, and no consumer can open a connection to a database nor run SQL on
  it.
- **No SQL from outside.** The gateway only accepts λORM queries: each one is checked against the role before it
  runs, and its values travel as parameters, never inside the sentence.
- **Limits per role.** Each role has its `maxRows`, so no consumer reads a whole table by mistake
  ([Security](Security.md)).

## Performance {#performance}

A gateway adds a network hop: between a service and its database there is one HTTP call more. That hop is small and
fixed, while what the gateway saves grows with the data:

- **The fewest queries, in parallel.** A query with its relations is one sentence per level, never one per row (no
  "N+1"): a page of 10 000 orders with their customer and their lines is three sentences, not 20 001. The reads of a
  level, and those of different sources, run at the same time.
- **Results as they are read.** A large read goes in streaming (NDJSON over REST, `query.stream` over WebSocket, the
  streams of each client): the gateway sends the rows in batches as it reads them, and the consumer works on the first
  ones while the rest arrive. On PostgreSQL it reads with a cursor of the database, with the memory of one batch.
- **The gateway builds the JSON.** Joining the rows of each level, putting them under their parents (an order, its
  lines, the product of each line, its customer) and writing the JSON is done by the gateway, straight from the rows
  to the bytes of the answer. Each service receives the document it needs, ready to use, instead of building it in
  its own process.
- **In Rust.** The gateway and λORM are one binary in Rust, on an asynchronous runtime over all the cores and without
  a garbage collector: a large read takes one thread while the small queries of other callers go on in others. A
  query is compiled once and kept; the next executions only bind its values.
- **One pool instead of one per service.** Ten services with pools of 10 are 100 connections to the database; the
  gateway has its pool, sized once.
- **It scales horizontally.** REST, WebSocket and stateless MCP need no session affinity: more replicas behind a load
  balancer give more throughput ([Operations](Operations.md)).

What was measured, how to measure it yourself and how to tune it: [Performance](../Performance.md).

## One place to operate {#operations}

- **Several schemas per instance**, each at its own route (`/crm`, `/iot/v2`), with its own variables and
  connections: two versions of a domain can be served side by side.
- **Administration without a restart.** The schemas are edited from the [IDE](../ide/index.md) or `dgw` (as YAML or
  element by element), and the commands of λORM (`push`, `pull`, `import`, `migrate`…) run after a preview of what
  they will do.
- **Observability in one component.** Health probes for Kubernetes, metrics, logs and the trace of each query come
  out of one place ([Operations](Operations.md)).
- **Data changes for everyone.** A consumer subscribes to the writes of an entity or to the result of a query
  ([Data changes](Changes.md)).

See the [features](../Features.md) for a complete list.

![Data Gateway](images/architecture.svg)

## The same query, from everywhere {#the-same-query-from-everywhere}

The expression `Products.filter(p => p.price > minPrice).map(p => [p.name, p.price])` is the same in every channel.

### A client of the gateway {#a-client-of-the-gateway}

One API over REST, WebSocket and MCP, the transport chosen by the scheme of the URL, in
[Node.js](../clients/node/index.md), [Java](../clients/java/index.md), [C#](../clients/csharp/index.md), [Python](../clients/python/index.md),
[Go](../clients/go/index.md) and [Rust](../clients/rust/index.md). In Node.js:

```typescript
import { connect } from '@lambdaorm/data-gateway-client-node'

const gateway = await connect('ws://gateway:8083/northwind', { apiKey: key })
const products = await gateway.execute('Products.filter(p => p.price > minPrice).map(p => [p.name, p.price])', { minPrice: 50 })
```

### The command line {#the-command-line}

[`dgw`](../clients/cli/index.md), for terminals, scripts and pipelines:

```sh
dgw execute 'Products.filter(p => p.price > minPrice).map(p => [p.name, p.price])' --var minPrice=50 -o table
```

### REST, from any language {#rest-from-any-language}

See [REST API](Rest.md); the OpenAPI document is at `/openapi.json`.

```python
import requests

products = requests.post("http://gateway:8080/northwind/execute", headers={"X-Api-Key": key}, json={
    "query": "Products.filter(p => p.price > minPrice).map(p => [p.name, p.price])",
    "data": {"minPrice": 50},
}).json()
```

### AI agents {#ai-agents}

The gateway speaks [MCP](Mcp.md): an agent explores the domain and queries it with the role of its user.

```sh
claude mcp add --transport http northwind http://gateway:8081/northwind/mcp --header "X-Api-Key: $KEY"
```

> *"Which products cost more than 50?"*: the agent reads the domain of the schema from the tools and calls
> `orm_execute` with `Products.filter(p => p.price > 50).map(p => [p.name, p.price])`. With a role that only reads,
> it can't change anything.

### The IDE {#the-ide}

The [IDE](../ide/index.md), in the browser or as a [desktop app](../ide/Download.md): connect to gateways, browse the
schemas, read each entity as a form, write queries with autocompletion, draw diagrams and administer the schemas.

![The IDE of the Data Gateway](../ide/images/ide-query.png)

## One query, three databases {#one-query-three-databases}

Another example, with a different split from the one of the diagram of the [Overview](../index.md). A stage that keeps the catalog in MySQL, the customers in PostgreSQL and the orders in MongoDB:

```yaml
stages:
  - name: default
    sources:
      - name: Catalog                                   # MySQL
        condition: entity.in(["Categories","Products"])
      - name: Crm                                       # PostgreSQL
        condition: entity.in(["Address","Customers"])
      - name: Ordering                                  # MongoDB
        condition: entity.in(["Orders","Orders.details"])
```

The application doesn't know it. It asks for the orders of a customer with the name of the customer and, for each
line, the product and its category:

```typescript
Orders
  .filter(p => p.customerId == customerId)
  .include(p => [
    p.customer.map(c => c.name),
    p.details
      .include(d => d.product.include(pr => pr.category.map(c => c.name)).map(pr => pr.name))
      .map(d => [d.quantity, d.unitPrice])
  ])
```

and its plan, in the [IDE](../ide/Plan.md), shows what λORM will run, without running it: each level of the query
in the **domain**, the table or collection of its **mapping**, the sentence in the **dialect** of its source (an
aggregation pipeline of MongoDB, the SQL of PostgreSQL or MySQL) and the **source** where it runs:

![The plan of the query: domain, mapping, dialect and source of each level](images/plan-three-databases.svg)

**One query per relation, never one per row:** each level reads the keys of the level above with an `IN`. The result
is one JSON tree, as if everything were in one database. See [include](../queries/Include.md) and the
[lab of several sources](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/06-northwind-multiples-datasources).

## Governed access {#governed-access}

```yaml
authorization:
  users:
    agent:   { roles: [ northwind.shop.reader ],  keys: [ { name: agent,   value: $AGENT_KEY } ] }
    backend: { roles: [ northwind.shop.backend ], keys: [ { name: backend, value: $BACKEND_KEY } ] }
authentication:
  adapter: local
  type: apikey
transports:
  http:       { port: 8080 }    # REST, OpenAPI
  mcpHttp:    { port: 8081 }    # AI agents
  management: { port: 9090 }    # the administration, for the IDE and dgw (internal network only)
```

- The same roles on every transport: what each one reads and writes is the [role of λORM](../schema/Roles.md) of its
  view, which can also filter rows and mask properties; the gateway adds the actions (`script`, `transaction`,
  `stage.import`, `ddl`…).
- Every port comes from the configuration (or a variable): a transport without a port is not exposed.
- Health probes for Kubernetes, and the context of a W3C trace continued in each request
  ([Operations](Operations.md)); the [trace of an execution](Rest.md#trace) shows what λORM
  did for a query, span by span.
