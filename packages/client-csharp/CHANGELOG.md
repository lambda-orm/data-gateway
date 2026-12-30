# Changelog

## 0.13.0 (2026-12-30)

- **License:** from this version, the Apache License 2.0, instead of the Elastic License 2.0. The versions before keep theirs.

## 0.12.0 (2026-12-30)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.
- The package has its `LICENSE`.

## 0.11.0 (2026-12-30)

- **The rows come in binary** over `http(s)://` with a gateway that has them (`application/vnd.lambdaorm.rows`), in `ExecuteAsync<T>`, the
  named queries, the transactions and `StreamAsync<T>`, straight into the type of the program. The values are the ones of
  `System.Text.Json`, that still reads the types with converters, polymorphism or `required` properties; an older gateway answers
  JSON, as before.
- **Over `http(s)://` the rows are decoded while they arrive**, from the bytes of the answer into the type of the program, in
  `ExecuteAsync<T>` and in all that reads a list: the answer was whole in memory, as text and as `JsonNode`. The same for each row of
  `StreamAsync<T>`. Less time and much less memory with many rows.

## 0.10.0 (2026-12-25)

- **`BulkDeleteAsync` of a repository answers the number of rows deleted** (`long`), as `delete` does. It works from the gateway
  9.38.7; before, it was always an error.

## 0.9.0 (2026-12-21)

- **The trace of OpenTelemetry without writing it**: without `Traceparent`, each request sends the id of
  `Activity.Current` (`GatewayOptions.ActiveTraceparent`), where OpenTelemetry .NET keeps its span; no dependency.
- A `501` of the gateway (a route it doesn't serve yet) is the code `Unsupported`, as in the admin client (it was `Internal`).
- A `412` is `Conflict` and a `428` `Invalid` in `ErrorCode.Of`, as in `AdminClient`.

## 0.8.0 (2026-12-13)

- `AdminClient` over the MCP of management (gateway ≥ 9.6): `new AdminOptions { Transport = AdminTransport.Mcp }`
  calls the tool of each method (`admin_me`, `admin_workspaces`, `admin_schema_get`, `admin_command_preview`, …) on
  `POST {basePath}/admin/mcp` and answers the same types as REST (the default, unchanged). The session stays on REST
  (`LoginAsync`, `LogoutAsync`, `CurrentAsync`); `RequestAsync` is `Unsupported` over MCP. A tool that writes without
  `mcp.adminWrites` in the gateway is `Forbidden`, its message naming it. `ToolsAsync()` and `CallToolAsync(name, args)`
  list and call the tools of the MCP of management on either transport.

## 0.7.0 (2026-12-13)

- Typed queries: `repository.Query(p => new QProduct(p))` with the metamodel of the entity (`dgw build -l csharp`
  writes it in `Metamodel.cs`, gateway ≥ 9.6), its clauses `Filter`, `Include`, `Having`, `Map`, `Sort`, `Page`, and
  `ListAsync`, `FirstAsync`, `ExecuteAsync`, `DeleteAllAsync`, `UpdateAllAsync`; the expressions of λORM in
  `LambdaOrm.DataGateway.Typed`, with operators. The values go to the data of the query as variables, never into its
  text.
- `WhoamiAsync`, `QueriesAsync` and `Schema.TypingsAsync` over WebSocket and MCP, and the interactive transactions over
  MCP (the gateway ≥ 9.6, where every operation of a schema is a tool).
- `GatewayOptions.User` and `Password` (or `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`): a user of the gateway and
  its password, sent as `Authorization: Basic`; a token goes before them.
- The interactive transactions of the gateway (≥ 9.6, over http(s), ws(s) and MCP): `client.TransactionAsync(async tx => …)`
  commits when the work ends and rolls back when it throws, as `orm.transaction` of @lambdaorm/lib;
  `client.BeginAsync()` gives the `Transaction` (`ExecuteAsync`, `ExecuteScriptAsync`, `CommitAsync`,
  `RollbackAsync`; disposing it rolls back one not ended).
- `GatewayOptions.Traceparent` (`Func<string?>`): the context of the trace (W3C) of each request, asked on every
  request; over HTTP (REST and MCP) in the header `traceparent` (and the handshake of a WebSocket), over a WebSocket in
  the `params._meta.traceparent` of each message. With `System.Diagnostics.Activity`, no dependency:
  `Traceparent = () => Activity.Current?.Id` (a `traceparent` with the W3C id format). Null, empty or an exception sends
  none. The gateway (≥ 9.6) continues it.
- `GatewayException.Category`, `Entity` and `Action`: what kind of failure of the database it is, the same for every
  dialect (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`,
  `query_timeout`), and the entity and action of the sentence that failed (gateway ≥ 9.6). The code `unique` /
  `foreign_key` comes from the category when there is one; the codes of the database are the fallback.

## 0.6.0 (2026-12-11)

- `Repository<T>` (`new Repository<Country>(client, "Countries")`): the repository of an entity, the methods of λORM's
  (`InsertAsync`, `BulkInsertAsync`, `UpdateAsync`, `MergeAsync`, `UpsertAsync`, `DeleteAsync`, `BulkDeleteAsync`,
  `BulkMergeAsync`, `ListAsync`, `ExecuteAsync`), its rows read into `T`, the class `dgw build -l csharp` generates.
  `Query()` builds a query by its clauses as texts of λORM (`Filter`, `Include`, `Having`, `Map`, `Sort`, `Page`) and
  runs it with `ExecuteAsync`, `ListAsync`, `FirstAsync`, `DeleteAllAsync`, `UpdateAllAsync` or `BulkInsertAsync`.
- `AdminClient`: the administration of a gateway (its management port), the API of the Go client's `admin`: a session
  (`LoginAsync` with `Basic`, `ApiKey` or `Bearer`, `LogoutAsync`, `CurrentAsync`, `MeAsync`), the workspaces and their
  lambdaORM.yaml, the commands of λORM as jobs (`PreviewAsync`, `RunAsync`, `JobsAsync`, `WaitJobAsync`, and
  `CommandAsync`: from the preview to the result), `BuildAsync` and `StructureAsync`.
## 0.5.0 (2026-12-08)

- `StreamBatchesAsync` / `StreamAsync<T>`: a read in streaming (Data Gateway ≥ 8.2), an `IAsyncEnumerable` of its
  batches (or rows) as the gateway reads them, over REST (`POST /execute` with `Accept: application/x-ndjson`) and
  WebSocket (`query.stream`); leaving the `await foreach` before its end stops the read in the gateway (the request is
  aborted, or `query.cancel`). `QueryOptions.BatchSize`. On MCP, `unsupported`.
- REST asks for its answers compressed (`gzip`, `br`: `AutomaticDecompression` of the `HttpClient` the client creates; one
  given in `GatewayOptions.HttpClient` is used as it is) and gets them uncompressed: a large result of a gateway with
  `server.compression` (8.2) travels several times smaller.

## 0.4.0 (2026-12-04)

- `General.PingAsync()` (`GET /ping`, `general.ping`; on MCP, MCP's own `ping`) → `Pong`.
- `Schema.TypingsAsync()`: the declarations of TypeScript of the domain (REST and WebSocket; REST answers it as
  `text/plain`, the client gives it as a string).
- `General.SchemasAsync()`: the schemas of the gateway and their state (`SchemaState`), on a connection to its root (a
  URL without a schema; REST and WebSocket).
- `Files`: the files of some properties (`docs/FILES_AND_PANELS.md`; REST and WebSocket): `ListAsync()` → `FileProperty`,
  `UploadAsync(entity, property, FileUploadRequest)` → `FileUpload` (a URL signed to upload it), `UrlAsync(entity,
  property, key)` → `FileUrl` (a URL signed to read it).
- The status 415 (a file of a type its storage doesn't take: `FileTypeError`) is `ErrorCode.Invalid`.

## 0.3.0 (2026-12-02)

- The queries of the projects of a schema (λORM 6, Data Gateway 7): a query is run by its full name `<project>.<query>`
  (`Northwind.categoryByName`); on MCP its tool is `query_<project>__<query>` (a tool name has no dot). A name without a
  dot is the same as before.

## 0.2.0 (2026-11-30)

- The options `IncludeNull` and `IncludeEmpty` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The C# client of the Data Gateway: `GatewayClient.ConnectAsync` with the five transports chosen by the scheme of the
  connection string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API
  as the Node and Go clients (`ExecuteAsync`, `ExecuteAsync<T>`, `ExecuteScriptAsync`, `ExecuteQueuedAsync`, `PlanAsync`,
  `MetadataAsync`, `QueryAsync`, `QueriesAsync`, `ApprovalAsync`, `SubscribeAsync`, `On`, `Schema`, `Stage`, `General`,
  `WhoamiAsync`), the `GatewayException` with the codes of the conformance suite, and the suite in green on the five
  transports. .NET 8, no dependencies.
