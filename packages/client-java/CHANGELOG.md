# Changelog

## 0.13.0 (not published yet)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.
- The jars have their `LICENSE`, in `META-INF`.

## 0.12.0 (2026-12-30)

- **Faster reads**: the results come in binary from a gateway that has the format, and are read straight into your classes while they
  arrive. Nothing to change; with another gateway it is JSON, as before.
- **Small requests over `http://` on sockets of the client**, kept open: a read by key takes half the time. With `https://`, a proxy or
  your own `HttpClient`, they go by `java.net.http` as before.
- `readRows` of the client and of a transaction: the rows one at a time while the others arrive.
- `GatewayOptions.objectMapper(mapper)`: your own mapper of Jackson. The one of the client now knows the dates of `java.time`.
- `GatewayOptions.sharedObjects()`: an object that is in several rows is one in all of them. Always so for the records.

## 0.11.0 (2026-12-25)

- **`forEachRow`** of the client and of a transaction: runs a query and gives its rows one at a time, without the whole result in
  memory as JSON. The answer is complete before the first row.

## 0.10.0 (2026-12-25)

- **`bulkDelete` of a repository answers the number of rows deleted** (`long`), as `delete` does, and it takes the relations to delete too. It works from the gateway
  9.38.7; before, it was always an error.

## 0.9.0 (2026-12-21)

- **The trace of OpenTelemetry without writing it**: without `traceparent(…)`, each request sends the `traceparent` of
  `Span.current()` when `opentelemetry-api` is on the class path (`GatewayOptions.activeTraceparent()`); an optional
  dependency.
- A `501` of the gateway (a route it doesn't serve yet) is the code `UNSUPPORTED`, as in the admin client (it was `INTERNAL`).
- A `412` is `CONFLICT` and a `428` `INVALID` in `ErrorCode.of`, as in `AdminClient`.

## 0.8.0 (2026-12-13)

- `AdminClient` over the MCP of management (`POST /admin/mcp`, gateway ≥ 9.6): `new AdminClient(url, AdminTransport.MCP)`
  (or the constructor with a session, timeout and `HttpClient` and `AdminTransport`); REST stays the default. `me`,
  `workspaces`, `readSchema`, `variables`, `preview`, `run`, `job`, `command`, `build` and `structure` call the tool of
  their endpoint and answer the same as over REST; `login` and `logout` stay on REST, `request` is `UNSUPPORTED`. A
  tool that writes without the `mcp.adminWrites` of the gateway is `FORBIDDEN`.
- `AdminClient.tools()` and `callTool(name, arguments)`: the tools of the MCP of management and a call of one by its
  name, on both transports.

## 0.7.0 (2026-12-13)

- Typed queries: `repository.query(QProduct::new)` with the metamodel of the entity (`dgw build -l java` writes it,
  gateway ≥ 9.6), its clauses `filter`, `include`, `having`, `map`, `sort`, `page`, and `list`, `first`,
  `execute`, `deleteAll`, `updateAll`; the expressions of λORM in `io.github.lambdaorm.gateway.query`. The values go
  to the data of the query as variables, never into its text.
- `whoami`, `queries` and `schema().typings()` over WebSocket and MCP, the interactive transactions and the
  procedures over MCP (the gateway ≥ 9.6, where every operation of a schema is a tool).
- `GatewayOptions.builder().basic(user, password)` (or `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`): a user of the
  gateway and its password, sent as `Authorization: Basic`; a token goes before them.
- `callProcedure(name, parameters, options)`: a procedure or a function of a database the schema declares (G3 of the
  gateway), by REST (`POST /call/{name}`), WebSocket (`procedure.call`) and MCP (`orm_call`): `{ out, rows, value }`.
- `client.begin(options)`: an interactive transaction of the gateway (G1, gateway ≥ 9.6), a `Transaction` with
  `execute`, `executeScript`, `commit`, `rollback` (and `close`, which rolls back one not ended), over HTTP (its header)
  and WebSocket.
- `GatewayOptions.traceparent(Supplier<String>)`: the context of the trace (W3C) of each request, asked on the thread
  that calls; over HTTP in the header `traceparent` (and the handshake of a WebSocket), over a WebSocket in the
  `params._meta.traceparent` of each message. The gateway (≥ 9.6) continues it.
- `GatewayException.category()`, `entity()` and `action()`: what kind of failure of the database it is, the same for
  every dialect (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`,
  `query_timeout`), and the entity and action of the sentence that failed (gateway ≥ 9.6; null before). The code
  `unique` / `foreign_key` comes from the category when there is one, the codes of the database are the fallback.
- The WebSocket transport and the subscriptions lock with `ReentrantLock` instead of `synchronized`: a virtual thread
  waiting on one doesn't pin its carrier on Java 21.
- `schema().entities(view)`: the entities of the domain of a view (gateway ≥ 9.5).
- `Source` has the `mapping` of its entities (gateway ≥ 9.5; null before), with its constructor of two arguments; and
  its `capabilities` (transactions, locks, joins, sequences) and the `entities` the stage reads from it (gateway ≥ 9.6;
  null before).
- The jar has a stable name of module, `io.github.lambdaorm.gateway` (`Automatic-Module-Name`), not taken from the
  name of the file.

## 0.6.0 (2026-12-11)

- `Repository<T>` (`new Repository<>(client, "Countries", Country.class, RepositoryOptions.none())`): the repository of
  an entity, the methods of λORM's (`insert`, `bulkInsert`, `update`, `merge`, `upsert`, `delete`, `bulkDelete`,
  `bulkMerge`, `list`, `execute`), its rows read into `T`, the class `dgw build -l java` (or `kotlin`) generates.
  `query()` builds a query by its clauses as texts of λORM (`filter`, `include`, `having`, `map`, `sort`, `page`) and
  runs it with `execute`, `list`, `first`, `deleteAll`, `updateAll`, `insert` or `bulkInsert`.
- `AdminClient`: the administration of a gateway (its management port), the API of the Go client's `admin`: a session
  (`login` with `basic`, `apiKey` or `bearer`, `logout`, `me`), the workspaces, the commands of λORM as jobs
  (`preview`, `run`, `job`, `waitJob`, and `command`: from the preview to the result), `build` and `structure`.
## 0.5.0 (2026-12-08)

- `GatewayClient.stream` → `RowStream`: a read in streaming (Data Gateway ≥ 8.2), its rows a batch at a time
  (`nextBatch`, `nextBatch(type)`) as the gateway reads them, over REST (`POST /execute` with
  `Accept: application/x-ndjson`) and WebSocket (`query.stream`); `close()` before its end stops the read in the
  gateway (the body is closed, or `query.cancel`). `QueryOptions.batchSize`. On MCP, `unsupported`.
- REST asks for its answers compressed (`Accept-Encoding: gzip`; the JDK has no brotli) and uncompresses them: a large
  result of a gateway with `server.compression` (8.2) travels several times smaller.

## 0.4.0 (2026-12-04)

- `general().ping()` (`Pong`; on MCP, MCP's own `ping`), `schema().typings()` (the declarations of TypeScript of the
  domain; REST and WebSocket) and `general().schemas()` (`List<SchemaState>`, the schemas of the gateway: on a
  connection to its root, a URL without a schema; REST and WebSocket).
- `files()`: `list()`, `upload(entity, property, new FileUploadRequest(name, type, size))` and `url(entity, property,
  key)`, the files of some properties (the gateway signs the URLs, `docs/FILES_AND_PANELS.md`); REST and WebSocket.
- The status 415 (a file of a type its storage doesn't take, `FileTypeError`) is `ErrorCode.INVALID`.
- `GatewayClient.VERSION` says the version of the client (it said 0.1.0).

## 0.3.0 (2026-12-02)

- The queries of the projects of a schema (λORM 6, Data Gateway 7): a query is run by its full name `<project>.<query>`
  (`Northwind.categoryByName`); on MCP its tool is `query_<project>__<query>` (a tool name has no dot). A name without a
  dot is the same as before.

## 0.2.0 (2026-11-30)

- The options `includeNull(…)` and `includeEmpty(…)` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The Java client of the Data Gateway: `GatewayClient.connect` with the five transports chosen by the scheme of the
  connection string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API
  as the Node and Go clients (`execute`, `executeScript`, `executeQueued`, `plan`, `metadata`, `query`, `queries`,
  `approval`, `subscribe`, `on`, `schema()`, `stage()`, `general()`, `whoami`), results as `JsonNode` or as your types,
  the `GatewayException` with the codes of the conformance suite, and the suite in green on the five transports. Java
  17, Jackson.
