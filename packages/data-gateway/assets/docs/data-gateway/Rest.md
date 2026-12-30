# REST API

The `http` transport ([Transports](Transports.md#http)) exposes every operation of λORM on a schema as REST, with JSON
in and out: the way in for an application in any language, or for a tool that speaks HTTP. The gateway serves its
OpenAPI 3 document at `/openapi.json` and Swagger UI, to read and try every method, at `/doc` (and `/api-docs`).

## Routes

The examples use a gateway at `http://localhost:8080` with an API key. Each schema's methods are under its route:

| Gateway | Schema `iot/v1` | Only schema at the root |
| --- | --- | --- |
| `http://localhost:8080` | `http://localhost:8080/iot/v1/execute` | `http://localhost:8080/execute` |

With `transports.http.basePath: /data-gateway`, every route is under it: `/data-gateway/iot/v1/execute`.

- Every request needs the credential, except `/ping`, `/health`, `/metrics` and `/version` (at the root and under
  each schema), `/schemas`, `/transports` and the documentation (`/openapi.json`, `/doc`, `/api-docs`). How it is sent
  depends on the [authentication](Security.md):
  `X-Api-Key: <key>`, `Authorization: Bearer <token>` or `Authorization: Basic <base64>`.
- `?format=beautiful` indents the JSON of the answer.
- `data` (the parameters of a query) and `options` (for example `{ "stage": "default" }`) are JSON objects; JSON text
  (`"data": "{\"id\": 10}"`) is also accepted.
- An error answers a status and `{ "error", "code"?, "message" }` ([Errors](Security.md#errors)).
- An answer from `server.compression.threshold` (8 KB) goes compressed when the request sends
  `Accept-Encoding` (`br`, else `gzip`); `curl --compressed` asks for it.
- A query with a name the schema doesn't have answers `400` with the closest names, in the message (`nam is neither a
  property nor a relation of Areas; did you mean name?`) and as data: `"suggestions": [{ "name": "nam", "didYouMean": ["name"] }]`.
- A route that doesn't exist answers `404` in JSON, with the closest routes in the message.

## Gateway methods

| Method | Route | Answers | Credential |
| --- | --- | --- | --- |
| `GET` | `/ping` | `{ "message": "pong", "time" }` | no |
| `GET` | `/health` | `{ "message", "time", "uptime", "schemas" }`: `OK` when every schema is `ready`, `DEGRADED` if not; always `200` while the gateway answers | no |
| `GET` | `/metrics` | the metrics of every worker, Prometheus text | no |
| `GET` | `/version` | `{ "version" }`, the version of the gateway | no |
| `GET` | `/schemas` | each schema with its state | no |
| `GET` | `/transports` | the transports of the gateway: port, base path, how a schema is reached, its document ([Transports](Transports.md#http)) | no |
| `GET` | `/openapi.json` | the OpenAPI 3 document | no |

With a single schema at the root, its own routes (below) take the place of `/ping`, `/health` and `/version`, and
`/whoami` is at the root too.

```sh
curl http://localhost:8080/schemas
```

```json
[
  { "path": "iot/v1", "status": "ready", "since": "2026-11-18T13:35:56.407Z", "restarts": 0 },
  { "path": "iot/v2", "status": "error", "reason": "connect ECONNREFUSED 10.0.0.5:5432", "since": "…", "restarts": 3 }
]
```

The states are `starting`, `ready`, `error` and `restarting`; `reason` says why a schema is not `ready`, and `pending`
why a new version of its workspace didn't start while the last one keeps serving
([Administration](Admin.md#workspaces-in-the-volume)).

## State of a schema

Under each schema's route (`/iot/v1/…`), these answer only about that schema:

| Method | Route | Answers |
| --- | --- | --- |
| `GET` | `/{schema}/ping` | `200` if the schema is `ready`, `503` if not |
| `GET` | `/{schema}/health` | `{ "message": "OK", "time", "uptime" }`; `503` if the schema is not `ready` |
| `GET` | `/{schema}/metrics` | the metrics of that schema |
| `GET` | `/{schema}/version` | `{ "version" }`, the version of the gateway (the version of the schema is `GET /{schema}/schema/version`) |
| `GET` | `/{schema}/whoami` | the user with the authentication of that schema and whether the schema has scripts enabled; its role of λORM here and its stage (`view`, `stage`), every role and stage it may choose (`views`, `stages`), its actions (`permissions`), what it reads and writes by entity (`access`) and its `maxRows` (needs the credential) |

```sh
curl http://localhost:8080/iot/v1/whoami -H "X-Api-Key: $KEY"
```

```json
{ "name": "ana", "permissions": ["read"], "view": "shop.reporter", "views": ["shop.reporter", "shop.tenant"],
  "stage": "reporting", "stages": ["reporting"], "roles": ["iot/v1.shop.reporter"],
  "access": { "Customers": { "read": true, "write": false } }, "maxRows": 5, "schema": "iot/v1", "scripts": true }
```

`options.view` and `options.stage` of a request choose among them ([the role and the stage of a
request](Security.md#choice)): a stage its role doesn't have is `403`; a `view` that is not one of its roles changes
nothing. Without a role in the schema, `refused` says why.

The secret of the credential is never answered.

## Query methods

### execute

`POST /{schema}/execute` runs a query. The body is `{ query, data?, options? }`.

```sh
curl -X POST "http://localhost:8080/execute?format=beautiful" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"query": "Orders.filter(p => p.customerId == customerId).include(p => p.details)", "data": {"customerId": "CENTC"}}'
```

```json
[
  {
    "id": 12,
    "customerId": "CENTC",
    "orderDate": "1996-07-18T00:00:00.000Z",
    "details": [
      { "orderId": 12, "productId": 21, "unitPrice": 8, "quantity": 10 },
      { "orderId": 12, "productId": 37, "unitPrice": 20.8, "quantity": 1 }
    ]
  }
]
```

- A select answers the rows; `update` and `delete` answer the number of affected rows (`0` when nothing matched);
  `insert` answers the inserted data.
- The answer of a read has an `ETag` (and `Cache-Control: private, no-cache`); a request with the
  same `If-None-Match` is answered `304` without a body. Also `POST /queries/{name}`. With the
  [cache](Configuration.md#cache), a repeated read doesn't reach the database.
- Not available yet (`501`): a write that [waits for a person](Security.md#approvals) answers `202` with its approval;
  `GET /{schema}/approvals/{id}` tells its state.
- What the [role of λORM](Security.md#views) of the user doesn't write (or doesn't read) is refused with `403` before
  reaching the database, with everything that is missing (`"reader" may not write Orders (shop.reader, stage default)`);
  a row out of its `writeExp` is a `403 AuthorizationError` of λORM.
- **A read doesn't answer the properties whose value is `null`, `""` or `[]`** (in the rows of
  its includes neither). The options keep them, on every transport and in the [clients](../clients/index.md):

| Option | Keeps |
| --- | --- |
| `includeNull: true` | the properties that are `null` |
| `includeEmpty: true` | the properties that are `""` or `[]` (an include without rows) |

```sh
curl -X POST http://localhost:8080/execute -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"query": "Customers.map(p => ({ id: p.id, region: p.region }))", "options": {"includeNull": true}}'
```

Others say how it runs:

| `options` | What it does |
| --- | --- |
| `maxRows` | a read gives at most these rows; one more is an error |
| `maxTotalRows` | a read brings at most these rows, with those of its includes; one more is an error |
| `includeCacheSize` | how many children of includes of one a read keeps, so as not to read them again (200 000; `0`, none) |
| `maxConnections`, `maxConnectionsPerSource` | how many connections the query takes at once, in all and of each source; with more, its includes are read in parallel. Without them, those the pools have free |
| `transactional` | `true` in a transaction, `false` without one (each sentence commits on its own). Without it, λORM decides: a write of an aggregate and a script, yes; a read, no |
| `chunkSize`, `tryAllCan` | the rows of each batch of a bulk operation; go on when a sentence fails |
| `timeout`, `maxIterations`, `rollback` | of a [script](#script): when it stops (ms), its loops in all, and whether what it did is undone when it gives its value |

They reach λORM as the client sends them, and the [cache](Configuration.md#cache) tells them apart. The other options
too, but those the gateway decides: `view` and `stage` among those of the role, `context` (only the
[keys the schema declares](Security.md#context)), `maxRows` up to that of the role, `actor`.

**The `maxRows` of the role holds for every read** (before, only across sources): the database brings at
most `maxRows + 1` rows, and one more is `422 TooManyRowsError`, never a cut in silence. Ask for a page
(`.page(1, n)`), or read it [in streaming](#streaming).

```json
{ "error": "TooManyRowsError", "message": "…", "details": { "entity": "Orders", "maxRows": 5000 } }
```

A result larger than the `maxBytes` of the [role](Security.md#roles) is `413 ResponseTooLargeError`. A limit for the whole gateway
(`server.maxResponseBytes`) is not available yet.

```sh
curl -X POST http://localhost:8080/execute -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"query": "Orders.update(p => ({ freight: freight })).filter(p => p.id == id)", "data": {"id": 10248, "freight": 40}}'
```

```json
1
```

### Streaming {#streaming}

`POST /{schema}/execute` answers a read in streaming when the request sends `Accept: application/x-ndjson`: one row per
line, as λORM reads them (a cursor of the database in PostgreSQL, MySQL and MongoDB), and a last line that says how it
ended. The gateway never holds the whole result, and the client can use each row as it comes.

```sh
curl -N -X POST http://localhost:8080/execute -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -H "Accept: application/x-ndjson" \
  -d '{"query": "Products.map(p => ({ id: p.id, name: p.name })).sort(p => p.id)", "options": {"batchSize": 500}}'
```

```
{"id":1,"name":"Chai"}
{"id":2,"name":"Chang"}
…
{"@end":{"rows":77}}
```

- The body and the options are those of `execute`, with the same role, stage and context. `options.batchSize`
  (1–10 000; λORM's default 1 000) is the size of the batches; the next one is read when the client took the one
  before, so a slow client doesn't fill the memory of the gateway.
- **The last line** is `{"@end":{"rows":n}}` when it ended well. An error before the first row is the usual answer (its
  status and its JSON); after it the status was already `200`, so the error is the last line,
  `{"@error":{"error":"TooManyRowsError","message":"…","details":{…},"status":422}}`. A stream without `@end` is not
  complete.
- **Only a read of one source:** a write, or a query λORM solves in memory (across sources, a transformation), is
  `422 StreamNotSupportedError`: run it without the header.
- The `maxRows` of the role holds (its error is the last line). It never goes through the
  [cache](Configuration.md#cache) and has no `ETag` (`Cache-Control: no-store`).
- Compressed batch by batch with `Accept-Encoding` (`br`, `gzip`). A client that closes the connection stops it: λORM
  closes its cursor.
- Over [WebSocket](WebSocket.md#streaming), `query.stream` and `query.cancel`. MCP doesn't stream.

### To files of a storage {#exports}

(9.48.0) `POST /{schema}/exports` runs a query that only selects and leaves its rows in files of a [storage](Configuration.md#storages): the gateway
writes them, and they don't go through who asks. It needs `read`, as the query, and the action `export`.

```json
{ "query": "Orders.include(p => p.details)", "data": {}, "options": { "stage": "default" },
  "to": { "storage": "archive", "path": "daily", "folder": "monthly" },
  "name": "Orders_20261228-101500", "split": { "rows": 100000 },
  "compression": "zstd", "encrypt": true }
```

- `to`: a storage and, optional, one of its paths and a folder inside. The files go to `<path>/<folder>/<route>/exports`.
- `split`, optional: a new file every so many `rows` or `bytes` (before they are compressed). A file never has more than 128 MB before it is compressed:
  what is larger goes on in another.
- `compression` and `encrypt`, optional: without them, as the storage and its path say. One that requires encryption refuses `encrypt: false` (`409`).
- The files are [JSON Lines](https://jsonlines.org/): `Orders_20261228-101500-1a2b3c4d_1.jsonl.zst.age`. The gateway adds eight characters
  to the name, so one never writes over another; `.gz` or `.zst` when compressed and `.age` when encrypted. An encrypted one is opened with
  `age` or `rage` and the private key. They aren't signed.

It answers in NDJSON how it goes, an event a line: `{"@start":{"id":…}}`, `{"@progress":{"rows":…,"files":…}}` and, at last, `{"@end":{…}}` with `place`,
`files`, `rows`, `bytes`, `stopped`, `compression`, `encrypted` and `elapsedMs`; or `{"@error":{…}}`, whose `saved` says what there is of it.
`POST /{schema}/exports/{id}/stop` ends it keeping the rows written, and so does closing the connection.

`GET /{schema}/exports`: the storages it can go to, with their paths, their encryption and their compression, never where they are.

### The trace of an execution {#trace}

With `options.trace: true`, `execute` also gives what λORM did for the query: a tree of spans with
their times. It is for who runs the query (the IDE, a developer looking at a slow or a wrong query), not for a
collector: it needs no `observability`. Without `options.trace` nothing changes, and it costs nothing.

```sh
curl -X POST http://localhost:8080/execute -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"query": "Orders.include(p => p.details)", "options": {"trace": true}}'
```

```json
{
  "result": [ { "id": 10248, "customerId": "VINET", "details": [ "…" ] } ],
  "trace": [
    { "id": 1, "name": "execute", "startMs": 0, "durationMs": 12.4, "attributes": { "expression": "Orders.include(p => p.details)", "stage": "default", "rows": 830 } },
    { "id": 2, "parent": 1, "name": "compile", "startMs": 0.1, "durationMs": 0.3, "attributes": { "cacheHit": true, "entity": "Orders", "action": "select" } },
    { "id": 3, "parent": 1, "name": "sentence", "startMs": 0.6, "durationMs": 11.7, "attributes": { "entity": "Orders", "action": "select", "source": "default", "dialect": "PostgreSQL", "sentence": "SELECT o.OrderID AS \"id\", … FROM Orders o ", "rows": 830 } },
    { "id": 4, "parent": 3, "name": "connection", "startMs": 0.6, "durationMs": 0.3, "attributes": { "source": "default" } },
    { "id": 5, "parent": 3, "name": "includes", "startMs": 6.1, "durationMs": 6.2, "attributes": { "includes": ["details"], "parents": 830, "mode": "sequential" } },
    { "id": 6, "parent": 5, "name": "sentence", "startMs": 6.2, "durationMs": 5.9, "attributes": { "entity": "Orders.details", "action": "select", "source": "default", "dialect": "PostgreSQL", "sentence": "SELECT o1.OrderID AS \"orderId\", … FROM \"Order Details\" o1  WHERE  o1.OrderID IN ($1) ", "parameters": { "LambdaOrmParentId": [10248, 10249, "…", "… 810 more"] }, "rows": 2155 } }
  ]
}
```

| Span | What | Attributes |
| --- | --- | --- |
| `execute` | the expression (the root; one inside another when λORM runs a query first, across sources) | `expression`, `stage`, `view`, `rows` (at its end), `stream` |
| `compile` | its compilation, or the compiled query from the cache | `cacheHit`, `entity`, `action` |
| `connection` | a connection taken from a pool (its time is the wait) | `source`, `parallel` (one more, for includes) |
| `sentence` | a sentence sent to a source; its time includes its includes | `entity`, `action`, `source`, `dialect`, `sentence`, `parameters`, `rows` |
| `includes` | the includes of the rows of a level | `includes`, `parents`, `mode` (`spread`, `parallel`, `sequential`) |
| `transaction` | a transaction (a write of an aggregate, listeners) | `result` (`commit`) |
| `cursor`, `fetch` | the cursor of a read in streaming and each batch it fetches | `cursor`, `size`, `rows` |

- A span is `{ id, parent?, name, startMs, durationMs?, attributes, error? }`; `startMs` counts from the start of the
  trace. Of a long list of `parameters` (the ids of an include) only the first 20 values go, and how many more there
  are.
- **The tree:** a span is a child of the one it ran in. The `connection` a sentence takes and its `includes` are
  children of that `sentence`; the sentence of each include is a child of its `includes`; one `execute` may be inside
  another (λORM runs a query first, across sources). The spans come in the order they started.
- An attribute without a value is left out (`view` when the query has none); a text of `parameters` keeps its first
  200 characters.
- **A failure** is the usual error, with the trace in `details.trace`.
- **In streaming** (NDJSON), a line per event among the rows, as it happens: `{"@trace":{"event":"start", …span}}` and
  `{"@trace":{"event":"end","id":…,"durationMs":…,"attributes":{…}}}`, then `{"@end":…}`. The root is an `execute`
  with `stream: true`.
- Over [WebSocket](WebSocket.md#notifications), `query.execute` answers `{ result, trace }`, and `query.stream` sends
  the events as `query.trace` notifications among `query.rows`.
- The IDE has a check **trace** next to run, and a tab **trace** with the spans as a tree, live while a read in
  streaming runs ([Trace](../ide/Trace.md)).

### plan

`POST /{schema}/plan` answers how the query is executed: the dialect, the source and the sentence of each part, without
running it. Body `{ query, options? }`.

```sh
curl -X POST http://localhost:8080/plan -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"query": "Orders.filter(p => p.customerId == customerId).include(p => p.details)"}'
```

```json
{
  "entity": "Orders",
  "dialect": "PostgreSQL",
  "source": "default",
  "sentence": "SELECT o.OrderID AS \"id\", o.CustomerID AS \"customerId\", o.OrderDate AS \"orderDate\", o.OrderID AS \"__id\" FROM Orders o  WHERE o.CustomerID = $1 ",
  "children": [
    {
      "entity": "Orders.details",
      "dialect": "PostgreSQL",
      "source": "default",
      "sentence": "SELECT o1.OrderID AS \"orderId\", o1.ProductID AS \"productId\", o1.UnitPrice AS \"unitPrice\", o1.Quantity AS \"quantity\", o1.OrderID AS \"LambdaOrmParentId\" FROM \"Order Details\" o1  WHERE  o1.OrderID IN ($1) "
    }
  ]
}
```

| Field | What |
| --- | --- |
| `entity` | the entity of the sentence: the root, or the entity of an include (`Orders.details`, `Customers`) |
| `dialect` | the dialect of its source (`PostgreSQL`, `MySQL`, `MongoDB`…) |
| `source` | the source it runs on, in the stage of the options |
| `sentence` | the SQL (or the pipeline of MongoDB) it sends, with its parameters as `$1`, `?`…; that of an include reads the ids of its parents (`IN ($1)`) |
| `children` | one plan per include, in the order of the query; none when it has no includes |
| `inMemory` | at the root: the steps λORM runs in memory after the sentences, those of a query across sources or a transformation (`["map", "sort"]`); none when everything runs in the sources |

It needs `read`. The whole of what λORM does with each field, mapping and filter is in [metadata](#metadata); the
[IDE](../ide/Plan.md) draws both.

### model

`POST /{schema}/model` answers the shape of the result: its properties and their types.

```json
[
  { "name": "id", "type": "integer" },
  { "name": "customerId", "type": "string" },
  { "name": "orderDate", "type": "dateTime" },
  { "name": "details", "type": "Orders.details[]", "children": [
    { "name": "orderId", "type": "integer" },
    { "name": "productId", "type": "integer" },
    { "name": "unitPrice", "type": "decimal" },
    { "name": "quantity", "type": "decimal" }
  ] }
]
```

### parameters

`POST /{schema}/parameters` answers the variables the query uses, which go in `data`. If one is missing in `data`, the query is a `400` ([The variables and the data](../queries/Query-Language.md#variables)).

```json
[ { "name": "customerId", "type": "string" } ]
```

### constraints

`POST /{schema}/constraints` answers the constraints that apply to the entities of the query.

```json
{ "entity": "Orders", "constraints": [], "children": [ { "entity": "Orders.details", "constraints": [] } ] }
```

### metadata

`POST /{schema}/metadata` answers everything λORM does with a query, a read or a write, without running it. Body
`{ query, options? }`: it is resolved with the `stage` and the `view` of the request. Each sentence (the root, and each
include in `children`) has its action (`select`, `insert`, …), entity, columns, parameters and constraints, and
:

| Field | What |
| --- | --- |
| `stage`, `view` | the stage and the view it was resolved with |
| `source` | `{ name, dialect, mapping }`: the source the sentence goes to in that stage |
| `mapping` | `{ name, entity, table, dbSchema }`: the table or collection of the entity |
| `sentence` | the SQL or the pipeline, the text `plan` gives |
| `relation` | in an include: the relation it is read by |
| `clauses` | each clause in order, `{ name, pos, expression, resolved }`: as written, and after the expressions of the mapping and the view and the filters added |
| `filters` | the filters λORM added, each with its `origin` (`entity.readFilter`, `entity.writeFilter`, `view.filter`, `view.readFilter`, `view.writeFilter`, `role.writeFilter`, `context`) |
| `fields` | how each field is read or written: its `property`, `column`, `dbType`, `pii`, `readMappingExp`, `readExp`, `viewReadExp` (the mask of the view), `writeExp`, `default`, `resolved` |
| `context` | the keys of the context the query needs |
| `inMemory` | at the root: what runs in memory (a transformation, a query across sources) |

```yaml
entity: Orders
clause: select
stage: default
view: customer
source: { name: Postgres, dialect: PostgreSQL, mapping: default }
mapping: { name: default, entity: Orders, table: orders, dbSchema: public }
sentence: SELECT o.OrderID AS "id", … FROM orders o … WHERE (o.CustomerID = $1) AND …
clauses:
  - name: filter
    expression: o => o.customerId == customerId
    resolved: o => o.customerId == customerId && o.customerId == context.customerId
filters:
  - { origin: view.filter, expression: o => o.customerId == context.customerId }
fields:
  - { name: phone, property: Customers.phone, column: Phone, pii: phone, viewReadExp: mask(phone), resolved: mask(o.customer.phone) }
```

It needs the action **`metadata.read`** of the role ([Actions](Security.md#permissions)), not `read`: it tells how each
datum is stored and protected. `plan`, `model`, `parameters` and `constraints` stay with `read`. A field that can't be
known (a schema without sources) is not there; it is not an error.

### script

`POST /{schema}/script` runs a [script](../usage/Script.md): several queries and logic in one transaction. Body
`{ script, data?, options? }`. It needs `scripts.enabled` (otherwise `403`) and the `script` permission; the limits of
`scripts` apply (`maxLength`, `timeoutMs`, `maxIterations`).

```sh
curl -X POST http://localhost:8080/script -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{
  "script": "order = orm.execute(\"Orders.filter(p => p.id == id)\", { id: id }); if (order.length() == 0) { throw { status: 404, message: \"order not found\" }; } order[0]",
  "data": { "id": 10248 }
}'
```

A script can choose the status of the answer with `throw { status, message }`.

### call {#call}

`POST /{schema}/call/{name}` calls a procedure or a function of the database that the schema declares ([`domain.procedures`](../schema/SchemaDefinition-Domain.md#procedure)),
by its name in the domain. Body `{ parameters?, options? }`: the parameters by name, or a list in the order the schema
declares them. It needs the action `call`.

```sh
curl -X POST http://localhost:8080/call/countCustomers -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{ "parameters": { "country": "Germany" } }'
# {"out":{"total":2},"outList":[null,2],"rows":[]}
```

It answers the `out` parameters by name (`out`) and by position (`outList`), the `rows`, and the `value` of a function.

### Interactive transactions {#transactions}

Several requests in one [transaction](../usage/Transaction.md): each `execute` or `script` of it carries its `id` in the
header `X-Data-Gateway-Transaction`. They need `transactions.enabled` (otherwise `403`) and the action `transaction`.

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/{schema}/transactions` | begins one: `{ stage?, view? }` → `{ id, stage, view, expiresAt }` |
| `POST` | `/{schema}/transactions/{id}/commit` | writes what was done in it |
| `POST` | `/{schema}/transactions/{id}/rollback` | undoes it |

One statement at a time: another one meanwhile is `409 TransactionBusyError`. Too many open is 
`429 TooManyTransactionsError`, and one that ended, expired or is of another user, `404`. The limits are in the
[configuration](Configuration.md#reference).

### execute-queued

!!! note
    Not available yet: the gateway answers `501` to it. What follows describes how it is meant to work ([Not available yet](Comparison.md#not-yet)).

`POST /{schema}/execute-queued` runs a query in the background and sends its result to a Kafka topic, in chunks. It
answers at once the id of the execution, as a JSON string (`"…"`); the messages carry the keys `<queueId>-<chunk>`. Body
`{ topic, query, data?, chunk?, options? }`. It needs the `queue` permission (and `write` if the query writes) and an
`infrastructure.queue` in the schema's `lambdaORM.yaml`.

```sh
curl -X POST http://localhost:8080/execute-queued -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"query": "Countries.map(p => [p.iso3, p.name])", "topic": "countries", "chunk": 1000}'
```

The queue of a schema is configured in its `lambdaORM.yaml` (`config` is the [kafkajs](https://kafka.js.org/docs/configuration)
configuration), where consumers can also be declared:

```yaml
infrastructure:
  queue:
    config: $QUEUE_CONFIG
    consumers:
      - name: syncInsights
        config: { groupId: group1 }
        subscribe: { topic: insights-sync, fromBeginning: true }
        execute: orm.execute(message.query, message.data, { stage: "insights" })
```

Over the [WebSocket API](WebSocket.md), `query.executeQueued` with `notify: true` also tells the connection when the
execution ends.

### Named queries {#named-queries}

The queries of the [projects of the application](../schema/SchemaDefinition-Application.md#queries)
(`type: query`) are served by their name: a client (or an agent) uses a curated query instead of writing its own, and
never sees its text.

```yaml
# projects/northwind.yaml (application.projects of the lambdaORM.yaml)
name: Northwind
content:
  - name: customersOf
    type: query
    signature: Northwind.customersOf(country:string)
    description: the customers of a country, by their id
    body: Customers.filter(p => p.country == country).map(p => [p.id, p.city]).sort(p => p.id)
```

```sh
curl http://localhost:8080/queries -H "X-Api-Key: $KEY"
# [{ "name": "Northwind.customersOf", "description": "…", "parameters": [{ "name": "country", "type": "string" }],
#    "model": [{ "name": "id", "type": "string" }, { "name": "city", "type": "string" }],
#    "signature": "Northwind.customersOf(country:string)", "entity": "Customers", "writes": false, "reads": ["Customers"] }]
curl -X POST http://localhost:8080/queries/Northwind.customersOf -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{ "data": { "country": "Germany" } }'
```

- **Its name** is the one its `signature` says, `[namespace.]name` (λORM 7): `Northwind.customersOf`. A query
  without a signature, or with one without a namespace, is global: `customersOf`. The namespace is free (it doesn't
  have to be the project), and a name is once in the application. In 7.x it was always `<project>.<query>`; before
  7.0.0, the queries were `application.queries`.
- `GET /queries` gives, for each one, its `parameters`, the `model` of its rows, whether it `writes` and what it
  `reads`; also its `signature` and the `entity` of its rows (the one its body starts from).
- In the [role of who calls](Security.md#views): a query that uses what its role doesn't have is not listed to it, and
  its rows are those of its role.
- It runs as `execute`: a query that writes needs `write`, and the [audit](Security.md#audit) says its `name`.
- Its limits are those of its [role](Security.md#roles) and of the gateway. Limits of its own (`orm.schemas[].queries`) are not available
  yet: the gateway warns about them when it starts and ignores them.
- Over [WebSocket](WebSocket.md#methods), `queries.list` and `queries.execute`; over [MCP](Mcp.md#named-queries), a
  tool `query_[<namespace>__]<query>` each (`query_Northwind__customersOf`: a tool name has no dot).
- The scripts of the projects (`type: script`) are saved and tested from the [administration](Admin.md#projects),
  but REST, WebSocket and MCP don't serve them yet.

### Files {#files}

The properties that keep [files](Configuration.md#files): URLs signed for the storage (S3 with SigV4,
Azure Blob with a SAS), never the bytes.

```sh
curl http://localhost:8080/files -H "X-Api-Key: $KEY"
# [{ "entity": "Products", "property": "photo", "storage": "images", "maxBytes": 10485760, "types": ["image/png"] }]
curl -X POST http://localhost:8080/files/Products/photo/upload -H "X-Api-Key: $KEY" -H "Content-Type: application/json" \
  -d '{ "name": "chai.png", "type": "image/png", "size": 48213 }'
# { "key": "products/Products/photo/0b1e….png", "url": "https://…", "method": "PUT", "headers": { … }, "expiresAt": "…" }
curl -X PUT "<url>" -H "Content-Type: image/png" --data-binary @chai.png      # straight to the storage
# then the key in the row: Products.update(p => ({ photo: key })).filter(p => p.id == 1)
curl "http://localhost:8080/files/Products/photo/url?key=products/Products/photo/0b1e….png" -H "X-Api-Key: $KEY"
# { "url": "https://…", "expiresAt": "…" }
```

- Upload needs `write` and stays within the `types` and `maxBytes` of the storage; the key is made by the gateway (nobody
  overwrites the file of another).
- A URL to read is signed only for a key that a row of the [role](Security.md#views) of the caller keeps; a property its
  role doesn't have is `403`.
- A type out of the `types` of the storage is `415 FileTypeError`; a size over its `maxBytes`, `413 FileTooLargeError`.

## Schema methods

The model of the schema. They need `read`. The connections of the sources are never answered.

| Method | Route | Answers |
| --- | --- | --- |
| `GET` | `/{schema}/schema` | the version and the domain of the schema |
| `GET` | `/{schema}/schema/version` | the version of the schema |
| `GET` | `/{schema}/domain` | the domain: entities (properties, relations, keys, indexes, constraints) and enums |
| `GET` | `/{schema}/entities` | the entities |
| `GET` | `/{schema}/entities/{entity}` | one entity |
| `GET` | `/{schema}/enums` | the enums |
| `GET` | `/{schema}/enums/{enum}` | one enum |
| `GET` | `/{schema}/sources` | the sources, with their name and dialect |
| `GET` | `/{schema}/sources/{source}` | one source |
| `GET` | `/{schema}/mappings` | the mappings (entities to tables and columns) |
| `GET` | `/{schema}/mappings/{mapping}` | one mapping |
| `GET` | `/{schema}/mappings/{mapping}/{entity}` | the mapping of one entity |
| `GET` | `/{schema}/views` | the views |
| `GET` | `/{schema}/stages` | the stages, with their sources |
| `GET` | `/{schema}/stages/{stage}` | one stage |
| `GET` | `/{schema}/typings` | the domain as TypeScript declarations (`text/plain`), for an editor's autocompletion |
| `GET` | `/{schema}/search?q={text}` | the entities, properties and relations whose name contains the text, compact ([large schemas](#large-schemas)) |
| `GET` | `/{schema}/describe?entities={A,B}` | some entities in two lines each, and the names it doesn't know with the closest ones |

```sh
curl http://localhost:8080/sources -H "X-Api-Key: $KEY"
```

```json
[ { "name": "catalog", "dialect": "PostgreSQL" }, { "name": "accounts", "dialect": "PostgreSQL" } ]
```

```sh
curl http://localhost:8080/entities/Categories -H "X-Api-Key: $KEY"
```

```json
{
  "name": "Categories",
  "primaryKey": ["id"],
  "uniqueKey": ["name"],
  "properties": [
    { "name": "id", "type": "integer", "required": true, "autoIncrement": true },
    { "name": "name", "type": "string", "length": 80, "required": true },
    { "name": "description", "type": "string", "length": 1000 }
  ],
  "relations": []
}
```

### The backups of a source {#backups}

(9.45.0) To where the source says: a [storage of the gateway](Configuration.md#storages), `backup: { storage, path?, folder? }` (9.47.0), or a destination
of its own, `backup: { type: file | ftp | s3, … }` (9.46.0; before, only in its connection), with the keys of the storages.

| Method | Path | Does | Actions |
| --- | --- | --- | --- |
| `GET` | `/{schema}/sources/{source}/backups` | the backups, the last one first, where they go and the restores of this gateway | `backup` |
| `POST` | `/{schema}/sources/{source}/backups` | starts one (`{ objects?, encrypt? }`) | `backup` |
| `GET` | `/{schema}/sources/{source}/backups/{id}` | how it goes | `backup` |
| `POST` | `/{schema}/sources/{source}/backups/{id}/stop` | stops it; what it finished is kept | `backup` |
| `POST` | `/{schema}/sources/{source}/backups/{id}/resume` | goes on from the last whole object (`{ identity? }`) | `backup` |
| `POST` | `/{schema}/sources/{source}/backups/{id}/cancel` | stops it and deletes what it wrote | `backup` |
| `DELETE` | `/{schema}/sources/{source}/backups/{id}` | deletes one | `backup`, `destructive` |
| `POST` | `/{schema}/sources/{source}/backups/{id}/restore` | restores it (`{ target?, replace?, objects?, identity?, unsigned? }`) | `restore`; with `replace` or `unsigned`, `destructive` |
| `GET` | `/{schema}/sources/{source}/restores/{id}` | how a restore goes (`source`: the target) | `backup` |
| `POST` | `/{schema}/sources/{source}/restores/{id}/cancel` | cancels a restore | `restore` |

- Starting, resuming and restoring answer **202** at once, with the state: `running`, `stopping`, `stopped`,
  `cancelling`, `cancelled`, `completed`, `failed`.
- **409**: the source already has a backup or a restore running, the backup isn't in a state for that, or the database
  already has objects of the backup and `replace` wasn't asked. **400**: the source has no backup (its dialect), or
  doesn't say where they go.
- A resumed backup is no longer of one instant: `consistent` is `false`.

#### Encryption and signature {#backup-encryption}

(9.48.0) With `encryption` in the [storage or its path](Configuration.md#storages), the backups are encrypted before they leave the gateway and signed.
`encrypt` when starting one says whether it is encrypted; without it, as the source says (`backup.encrypt`) or, if it says nothing, as the storage and its
path do. Not encrypted, it is only signed; where the encryption is required, `false` is refused (409). To restore an encrypted one, `identity`
is its private key: it is used in memory, and neither kept nor written in the log. Use HTTPS.

**Each backup says with what it was made**, also in the list and without opening it: `compression` (`{ algorithm, level }`), `encrypted`, and `encryption`:
its algorithm and, in `keys`, the SHA256 of each public key it was encrypted for. `lambdaorm backup-keys` shows that same reference beside each key:
the private one of any of them opens it. No key is written. One made by a gateway before 9.48.0 is of gzip.

It also says `by`, who asked for it (the user or the key it was asked with, never what the request says), and `elapsedMs`, how long it took without the
pauses between stopping and resuming it. The name is in sight where the backups are kept.

`compression` when starting one chooses how it is compressed (`zstd`, or `{ "algorithm": "zstd", "level": 9 }`); without it, as its destination says.
It is done before encrypting.

The signature is checked before the database is touched. In a storage that signs, a backup without signature only comes back with `unsigned: true`
(it needs `destructive`): a restore runs the sentences the backup brings. `encrypted` and `signature` (`valid`, `invalid`, `untrusted`) are in its state.

### The backups of a stage {#stage-backups}

(9.45.0) All its sources at once, each to its destination and with the same id.

| Method | Path | Does | Actions |
| --- | --- | --- | --- |
| `GET` | `/{schema}/stages/{stage}/backups` | the backups of the stage, the last one first | `backup` |
| `POST` | `/{schema}/stages/{stage}/backups` | starts all its sources in parallel (`{ encrypt? }`, 202) | `backup` |
| `GET` | `/{schema}/stages/{stage}/backups/{id}` | how it goes: the totals, and each source in `sources` | `backup` |
| `POST` | `/{schema}/stages/{stage}/backups/{id}/stop` | stops all of them; what each one finished is kept | `backup` |
| `POST` | `/{schema}/stages/{stage}/backups/{id}/resume` | goes on with those that aren't completed (`{ identity? }`, 202) | `backup` |
| `POST` | `/{schema}/stages/{stage}/backups/{id}/cancel` | cancels all of them: nothing is kept, neither of the ones that had finished | `backup` |
| `DELETE` | `/{schema}/stages/{stage}/backups/{id}` | deletes it, of all its sources | `backup`, `destructive` |

- **They all start or none does**: 400 if one doesn't say where it goes, 409 if one is busy. The
  sources without backup (an API) are in `skipped`.
- It is `completed` when every source is. If one fails, the others go on, and the stage can be resumed.
- Each source is of its own instant: there is no common one to several databases.
- A source is restored on its own, with the same id: `POST /{schema}/sources/{source}/backups/{id}/restore`.

### Large schemas

With hundreds of entities, the whole domain is too much to read to write one query. `/search` finds names by part of
them (`Products.cat` searches only in Products; with no match, the closest names) and `/describe` gives some entities
in two lines each. MCP has the same as [`schema_search` and `schema_describe`](Mcp.md#large-schemas).

```sh
curl "http://localhost:8080/search?q=Products.cat" -H "X-Api-Key: $KEY"
```

```json
{ "matches": [ "Products.categoryId: integer", "Products.category → Categories" ] }
```

```sh
curl "http://localhost:8080/describe?entities=Categories,Categorie" -H "X-Api-Key: $KEY"
```

```json
{
  "entities": [ "- Categories: id: integer (pk, auto); name: string (required)\n  relations: products → Products[]" ],
  "notFound": [ { "name": "Categorie", "didYouMean": [ "Categories" ] } ]
}
```

## Stage methods

| Method | Route | Answers | Permission |
| --- | --- | --- | --- |
| `GET` | `/{schema}/stages/{stage}/exists` | `{ "exists": true }` when the stage was created and its state file exists | `read` |
| `GET` | `/{schema}/stages/{stage}/export` | the rows of every entity of the stage | `stage.export` |
| `POST` | `/{schema}/stages/{stage}/import` | imports rows (the body is an export) into the entities of the stage | `stage.import` |

```sh
curl http://localhost:8080/stages/default/export -H "X-Api-Key: $KEY" > data.json
curl -X POST http://localhost:8080/stages/default/import -H "X-Api-Key: $BACKEND_KEY" -H "Content-Type: application/json" -d @data.json
```

## Summary

| Operation | REST | [MCP tool](Mcp.md#tools) | [WebSocket method](WebSocket.md#methods) | Permission |
| --- | --- | --- | --- | --- |
| execute | `POST /execute` | `orm_execute` | `query.execute` | `read` (selects) / `write` |
| [streaming](#streaming) | `POST /execute` with `Accept: application/x-ndjson` | — | `query.stream`, `query.cancel` | `read` |
| script | `POST /script` | `orm_execute_script` | `query.script` | `script` |
| [procedures](#call) | `POST /call/{name}` | `orm_call` | `procedure.call` | `call` |
| [transactions](#transactions) | `POST /transactions`, `…/{id}/commit`, `…/{id}/rollback` | `transaction_*` | `transaction.*` | `transaction` |
| execute queued (not available yet) | `POST /execute-queued` | `orm_execute_queued` | `query.executeQueued` | `queue` |
| plan | `POST /plan` | `orm_plan` | `query.plan` | `read` |
| metadata | `POST /metadata` | `orm_metadata` | `query.metadata` | `metadata.read` |
| model | `POST /model` | `orm_model` | `query.model` | `read` |
| parameters | `POST /parameters` | `orm_parameters` | `query.parameters` | `read` |
| constraints | `POST /constraints` | `orm_constraints` | `query.constraints` | `read` |
| [named queries](#named-queries) | `GET /queries`, `POST /queries/{name}` | `query_[<namespace>__]<query>` | `queries.list`, `queries.execute` | `read` / `write` |
| [subscribe](Changes.md#subscriptions) | `GET /subscribe` (SSE) | — | `subscribe.entity`, `subscribe.query`, `unsubscribe` | `read` |
| [an approval](Security.md#approvals) (not available yet) | `GET /approvals/{id}` | `approval_status` | `approvals.status` | `read` / `write` |
| [files](#files) | `GET /files`, `POST /files/{Entity}/{property}/upload`, `GET /files/{Entity}/{property}/url` | — | `files.list`, `files.upload`, `files.url` | `read` / `write` |
| schema | `GET /schema` | `schema_get` | `schema.schema` | `read` |
| schema version | `GET /schema/version` | `schema_version` | `schema.version` | `read` |
| domain | `GET /domain` | `schema_domain` | `schema.domain` | `read` |
| entities | `GET /entities[/{entity}]` | `schema_entities` | `schema.entities`, `schema.entity` | `read` |
| enums | `GET /enums[/{enum}]` | `schema_enums` | `schema.enums`, `schema.enum` | `read` |
| backups | `/sources/{source}/backups…`, `/sources/{source}/restores…` | `backup_*` | `backups.*` | `backup`, `restore`, `destructive` |
| backups of a stage | `/stages/{stage}/backups…` | `stage_backup_*` | `stageBackups.*` | `backup`, `destructive` |
| sources | `GET /sources[/{source}]` | `schema_sources` | `schema.sources`, `schema.source` | `read` |
| mappings | `GET /mappings[/{mapping}[/{entity}]]` | `schema_mappings` | `schema.mappings`, `schema.mapping`, `schema.entityMapping` | `read` |
| views | `GET /views` | `schema_views` | `schema.views` | `read` |
| stages | `GET /stages[/{stage}]` | `schema_stages` | `schema.stages`, `schema.stage` | `read` |
| typings | `GET /typings` | — | `schema.typings` | `read` |
| search | `GET /search?q=` | `schema_search` | `schema.search` | `read` |
| describe | `GET /describe?entities=` | `schema_describe` | `schema.describe` | `read` |
| stage exists | `GET /stages/{stage}/exists` | `stage_exists` | `stage.exists` | `read` |
| stage export | `GET /stages/{stage}/export` | `stage_export` | `stage.export` | `stage.export` |
| stage import | `POST /stages/{stage}/import` | `stage_import` | `stage.import` | `stage.import` |
| version | `GET /version` | `gateway_version` | `general.version` | — |
| health | `GET /health` | `gateway_health` | `general.health` | — |
| ping | `GET /ping` | — | `general.ping` | — |

## Administration {#administration}

On the [`management` transport](Transports.md#management) ([Administration](Admin.md)), under `/admin`. A workspace is named by its route in one segment (`iot%2Fv1`; `~` the root). Every read answers its version (`ETag`); every write says the one it changes (`If-Match`, or the element as it was read): another version is a `412` with what there is now.

| Method | Route | | Permission |
| --- | --- | --- | --- |
| `GET` | `/admin` | `{ enabled, can }`: what this user can do | — |
| `GET` / `POST` | `/admin/workspaces` | the workspaces / a new one (`{ path, template?, copyOf?, name?, description?, text?, variables? }`: `text` its `lambdaORM.yaml`, `variables` its `.env`) | a `.read` of a section / `schema.admin` |
| `DELETE` | `/admin/workspaces/{route}?confirm={route}` | to `.trash` | `schema.admin` |
| `GET` / `PUT` / `PATCH` | `/admin/workspaces/{route}/schema` | the `lambdaORM.yaml`; replaced; one element changed (`{ op, at, value?, to?, expected? }`), or several at once (`{ patches: [ … ] }`: all of them, or none). `?complete=true` gives the views with a file of their own complete | a `.read` of a section (the whole file, `config.read`) / `config.write`; an element, the `.write` of its section |
| `GET` / `PUT` | `/admin/workspaces/{route}/view-file?file=` | the file of a [view](../schema/Views.md#file) / replaced | `infrastructure.read` / `infrastructure.write` |
| `GET` | `/admin/workspaces/{route}/stages/{stage}/routing` | each source of a stage, with its condition and the entities it takes | `infrastructure.read` |
| `GET` | `/admin/known-schemas[/{name}]` | the [known products](Admin.md#schema-wizard) | any |
| `POST` | `/admin/schema-wizard/structure`, `…/preview`, `…/project` | the tables of a source, and the schema with the ones chosen ([a source from a database](Admin.md#schema-wizard)); nothing is written | `infrastructure.write`, `config.write` |
| `POST` | `/admin/workspaces/{route}/references` | who uses an element | the `.read` of its section |
| `POST` | `/admin/workspaces/{route}/sources/check` | opens a connection of each source of the schema: which one opened, in how long, and why not (`{ stage?, sources?, timeout? }`) | `infrastructure.read` |
| `POST` | `/admin/workspaces/{route}/sources/test` | the same for a connection that is not saved yet (`{ dialect, connection, name?, timeout? }`) | `infrastructure.write` |
| `GET` | `/admin/workspaces/{route}/structure?stage=`, `…/sources/{source}/structure?stage=` | the tables, columns, keys and relations that the databases of a stage, or of a source, have now; nothing is written | `infrastructure.read` |
| `POST` | `/admin/workspaces/{route}/agents-view` | adds the [view of the agents](../ai/Roles.md) to the schema; `added: false` when it has it already | `infrastructure.write` |
| `GET` | `/admin/workspaces/{route}/sources/{source}/related` | what is only of a source: its rules in the stages, its entities, its mapping, and the views, roles and projects that work with nothing else; what others also use is said apart | `infrastructure.read`, `domain.read`, `application.read` |
| `POST` | `/admin/workspaces/{route}/sources/{source}/remove` | removes a source, its rules in the stages, and what is chosen of what is only its own (`{ views?, projects?, entities?, mapping?, version? }`), in one write or nothing. The entities take their views with them; the files of the projects are deleted; 412 when the schema is not the `version` read. The databases are not touched | `infrastructure.write`; `domain.write` for the entities; `application.write` for the projects |
| `POST` | `/admin/validate` | `{ text }` → `{ valid, issues }` | `config.read` |
| `GET` / `PUT` | `/admin/workspaces/{route}/variables` | the variables of the connections (never their value) / set or removed (`{ set?, remove? }`) | `infrastructure.read` / `infrastructure.write` |
| `GET` | `/admin/workspaces/{route}/files?dir=`, `…/files/content?path=` | the files of `data/` and `src/` / the text of one (never `.env`, `orm_state/` or a hidden file) | `state.read` (`data/`), `sourceCode.read` (`src/`) |
| `GET` / `POST` | `/admin/expressions`, `/admin/expressions/check` | the language of the expressions (3xpr) / one expression checked (`{ expression, context? }`), for the condition of a source of a stage | a `.read` of a section |
| `GET` / `PUT` | `/admin/session` | where the IDE of this user was (its tabs, what was unfolded) / saved | any |
| `GET` / `PUT` / `POST` | `/admin/workbench`, `/admin/workbench/remove` | what is saved / saved / removed | `read` / `workbench.write` |
| `GET` | `/admin/workspaces/{route}/commands` | the stages and what may be run | `read` |
| `POST` | `/admin/workspaces/{route}/commands/{command}/preview` | what it will do | the command's |
| `POST` | `/admin/workspaces/{route}/commands/{command}` | runs it (`{ stage?, previewId?, force?, save? }`) → a job | the command's |
| `GET` | `/admin/workspaces/{route}/jobs[/{id}]` | the last jobs / one with its result | `read` |
| `POST` / `GET` | `/admin/workspaces/{route}/build`, `…/build.zip` | the code of the domain in `src/` / as a zip | `sourceCode.write` |

The [history of a schema](Admin.md#history): `GET /admin/workspaces/{route}/history` (`since`, `target`, `kind`,
`limit`, `cursor`; `config.read`). Not available yet: `GET …/files.zip?dir=` (a folder of `data/` or `src/` as a zip) and
`DELETE …/files?dir=src/…` (removes a generated code).

The [users and roles](Admin.md#roles): `/admin/users`, `/admin/roles`, `/admin/schemas/{path}/roles`, `…/keys`,
`…/revert`, `/admin/changes`, `/admin/access`, `/admin/scopes` (`roles`) and `/admin/state` (`roles` or `persist`);
and of a session, `PUT /sessions/current/schemas/{schema}` ([Sessions](Transports.md#sessions)).

The [settings](Admin.md#settings) of the gateway: `/admin/settings…`, and its [storages](Admin.md#storages): `/admin/storages…`
(`settings`).

The [projects of the application](Admin.md#projects): `GET …/projects`, `GET` / `PUT …/projects/{name}`
and `…/project-file?file=` (the file of a project; `config.read` / `config.write`), `POST …/projects` (a new one),
`POST` / `PUT …/project-elements` (an element added or replaced; a function or a script only if its tests pass, else
`422 FunctionTestsError`) and `POST …/function-tests` (`application.write`); the command `test`. Also
`POST …/project-elements/rename` and `DELETE …/project-elements` (`{ project, folders?, name, to?, expected? }`: `412`
when it changed, `409` when the new name is taken).
