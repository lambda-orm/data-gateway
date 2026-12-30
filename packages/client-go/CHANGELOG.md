# Changelog

## 0.16.0 (2026-12-30)

- **License:** from this version, the Apache License 2.0, instead of the Elastic License 2.0. The versions before keep theirs.

## 0.15.0 (2026-12-30)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.

## 0.14.0 (2026-12-30)

- **The rows come in binary** over `http(s)://` with a gateway that has them (`application/vnd.lambdaorm.rows`), in `ExecuteInto`, the
  named queries, the transactions and `Stream`, straight into the type of the program: five times less time decoding them. The
  results are the ones of `encoding/json`, with its tags and its `UnmarshalJSON`; an older gateway answers JSON, as before.
- **Fixed: with many calls at the same time some failed** with `connect: cannot assign requested address`. The client kept only the 2
  free connections for each server of `net/http`, and opened one for almost each call until the machine had no ports left. Now it
  keeps up to 256.
- **The rows are decoded while they arrive** over `http(s)://`, in `ExecuteInto` and in all that reads a list: the answer is not whole
  in memory. 100 000 rows in 20 % less time, with half of the memory. The same results and the same errors.
- **`WithHTTPClient`**: the `http.Client` that sends the requests. A program that changed `http.DefaultClient` or
  `http.DefaultTransport` before `Connect` has its changes, as before.

## 0.13.0 (2026-12-25)

- **`BulkDelete` of a repository answers the number of rows deleted** (`int64`), as `delete` does. It works from the gateway
  9.38.7; before, it was always an error.

## 0.12.0 (2026-12-21)

- **The trace of OpenTelemetry without writing it**: without `WithTraceparent`, each request sends the `traceparent` of
  the span of OpenTelemetry in the `ctx` of the operation (`ActiveTraceparent`); the module requires
  `go.opentelemetry.io/otel/trace` (the API, not the SDK).
- A `501` of the gateway (a route it doesn't serve yet) is the code `unsupported`, as in the admin client (it was `internal`).

## 0.11.0 (2026-12-13)

- `admin.WithTransport(admin.MCP)`: the administration through the MCP of management (`/admin/mcp`) instead of REST;
  each method with a tool calls it (`Me` → `admin_me`, `ReadSchema` → `admin_schema_get`, …) and answers the same as
  over REST. The sessions and `Do` stay on REST. A tool that writes without `mcp.adminWrites` in the gateway is the
  code `forbidden`; a method without a tool, `unsupported`. `admin.Tools` and `admin.CallTool` list and call any tool
  of that MCP, on either transport.
- `gateway.ToolResult` and `gateway.RPCError`: the result of a tools/call and a JSON-RPC error of an MCP server of
  the gateway, as the MCP transports read them.
- MCP: the `Details` of an error come from its `structuredContent.details`; a result whose `structuredContent` has
  fields of other types than those of an error (a `status` that is text) is no longer an error of the transport.

## 0.10.0 (2026-12-13)

- Typed queries: `gateway.Typed(repository, NewQProduct)` with the metamodel of the entity (`dgw build -l go` writes
  it in `metamodel.go`, gateway ≥ 9.6), its clauses `Filter`, `Include`, `Having`, `Map`, `Sort`, `Page`, and `List`,
  `First`, `Execute`, `DeleteAll`, `UpdateAll`, `TypedList[R]`; the expressions of λORM in the package `query`. The
  values go to the data of the query as variables, never into its text.
- `Whoami`, `Queries` and `Schema.Typings` over WebSocket and MCP, and the interactive transactions over MCP (the
  gateway ≥ 9.6, where every operation of a schema is a tool).
- `WithBasic(user, password)` (or `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`): a user of the gateway and its
  password, sent as `Authorization: Basic`; a token goes before them.
- The interactive transactions of the gateway (≥ 9.6, over http(s) and ws(s)): `client.Transaction(ctx, options,
  func(tx) error)` commits when the work returns nil and rolls back when it returns an error or panics, as
  `orm.transaction` of @lambdaorm/lib; `client.Begin` gives the `Transaction` (`Execute`, `ExecuteInTx[T]`,
  `ExecuteScript`, `Commit`, `Rollback`).
- `WithTraceparent(func(ctx context.Context) string)` (`TraceparentFunc`): the context of the trace (W3C) of each
  request, read from the ctx of the operation (with OpenTelemetry, `trace.SpanContextFromContext(ctx)`); over HTTP in
  the header `traceparent` (and the handshake of a WebSocket), over a WebSocket (JSON-RPC, MCP) in the
  `params._meta.traceparent` of each message. `""` is none; a trace never fails a request. The gateway (≥ 9.6)
  continues it.
- `Error.Category`, `Entity` and `Action`: what kind of failure of the database it is, the same for every dialect
  (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`), and
  the entity and action of the sentence that failed (gateway ≥ 9.6). The code `unique` / `foreign_key` comes from the
  category when there is one; the codes of the database are the fallback.

## 0.9.0 (2026-12-11)

- `admin.BuildRequest.Jpa`: the classes of java and kotlin with the annotations of JPA.

## 0.8.0 (2026-12-11)

- `Repository[T]` (`NewRepository[T](client, "Countries", RepositoryOptions{})`): the repository of an entity, the
  methods of λORM's (`Insert`, `BulkInsert`, `Update`, `Merge`, `Upsert`, `Delete`, `BulkDelete`, `BulkMerge`, `List`,
  `Execute`), with its results read into `T`, the type `dgw build -l go` generates. `Query()` builds a query by its
  clauses as texts of λORM (`Filter`, `Include`, `Having`, `Map`, `Sort`, `Page`) and runs it with `Execute`, `List`,
  `First`, `DeleteAll`, `UpdateAll`, `Insert` or `BulkInsert`. `Ptr` for the optional fields of a model.
- `admin`: `Command`, a command from its preview to its result (the preview, the run and the wait for its job; a job
  that failed is a `*gateway.Error`), and `BuildRequest.Namespace`.

## 0.7.0 (2026-12-10)

- The package `admin` (`github.com/lambda-orm/data-gateway/packages/client-go/admin`): the transport management of a
  gateway, the API of dgw. Its sessions (`Login` with `Basic`, `APIKey` or `Bearer`, which keeps the token and sends it
  in `X-Data-Gateway-Session`; `Logout`, `Current`, `Sessions`, `Revoke`, `RevokeCredential`), `Me` (`/admin/me`) and
  `Do` for the other routes of `/admin`. A failure is a `*gateway.Error`; a route the gateway doesn't have yet (501)
  is `CodeUnsupported`.
- `admin`: the workspaces (`Workspaces`, `CreateWorkspace`, `RemoveWorkspace`), the `lambdaORM.yaml` (`ReadSchema`,
  `WriteSchema` with its version, `Validate`, `PatchSchema`, `References`) and the variables (`Variables`,
  `SetVariables`).
- `admin`: the commands of λORM as jobs: `Commands`, `Preview` (`CommandRequest`), `Run` (`RunRequest`), `Jobs`, `Job`,
  `WaitJob`.
- `admin`: `Build` (`BuildRequest`: the code of a schema, its files and their text) and `Structure` (what λORM reads
  of the databases of a source or of the stage).
- `Error.Details`: what the gateway adds to some errors (a 412 brings the version and the text there are now); a 412
  is `CodeConflict`, a 428 `CodeInvalid`.
- `Version` is 0.7.0.

## 0.6.0 (2026-12-10)

- The module is `github.com/lambda-orm/data-gateway/packages/client-go`, in the monorepo, without a mirror: `go get github.com/lambda-orm/data-gateway/packages/client-go@v0.6.0` (its tags are
  `packages/client-go/v<version>`). The mirror `github.com/lambda-orm/data-gateway-client-go` has no new versions.
- `Version` is 0.6.0.

## 0.5.0 (2026-12-08)

- `Stream`: a read in streaming (Data Gateway ≥ 8.2), its rows a batch at a time as the gateway reads them, over REST
  (`POST /execute` with `Accept: application/x-ndjson`) and WebSocket (`query.stream`); `Close` before its end stops
  the read in the gateway (the request is aborted, or `query.cancel`). `QueryOptions.BatchSize`. On MCP, `unsupported`.

## 0.4.0 (2026-12-04)

- What the Data Gateway 8 has and the client didn't: `General.Ping` (on MCP, MCP's own `ping`), `General.Schemas` (the
  schemas of the gateway, on a connection to its root), `Schema.Typings` (the TypeScript declarations of the domain), and
  `Files` (`List`, `Upload`, `URL`: the files of some properties, `docs/FILES_AND_PANELS.md`). Typings, schemas and the
  files are on REST and WebSocket; on MCP they fail with the code `unsupported`.
- The status 415 (a file of a type its storage doesn't take, `FileTypeError`) is the code `invalid`.
- `Version` is 0.4.0 (it said 0.3.0).

## 0.3.0 (2026-12-02)

- The queries of the projects of a schema (λORM 6, Data Gateway 7): a query is run by its full name `<project>.<query>`
  (`Northwind.categoryByName`); on MCP its tool is `query_<project>__<query>` (a tool name has no dot). A name without a
  dot is the same as before.

## 0.2.0 (2026-11-30)

- The options `IncludeNull` and `IncludeEmpty` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The Go client of the Data Gateway: `gateway.Connect` with the five transports chosen by the scheme of the connection
  string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API as
  `@lambdaorm/data-gateway-client-node` (`Execute`, `ExecuteInto[T]`, `ExecuteScript`, `ExecuteQueued`, `Plan`,
  `Metadata`, `Query`, `Queries`, `Approval`, `Subscribe`, `On`, `Schema.*`, `Stage.*`, `General.*`, `Whoami`), the
  errors with the codes of the conformance suite, and the suite in green on the five transports.
