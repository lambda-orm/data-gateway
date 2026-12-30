# Changelog

## 0.13.0 (2026-12-30)

- **License:** from this version, the Apache License 2.0, instead of the Elastic License 2.0. The versions before keep theirs.

## 0.12.0 (2026-12-30)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.
- The crate has its `LICENSE`.

## 0.11.0 (2026-12-30)

- **The rows come in binary** over `http(s)://` with a gateway that has them (`application/vnd.lambdaorm.rows`), in `execute_as`, the
  named queries, the transactions and `stream`, straight into the type of the program by its `Deserialize`. The values are the ones
  of the JSON; an older gateway answers JSON, as before.
- **Over `http(s)://` a result is decoded once**, from the bytes of the answer into the type of the program: it was decoded into a
  `serde_json::Value` first. The same in `next_batch_as` of a stream. Less time and much less memory with many rows.
  To have the rows while they arrive, `stream`.

## 0.10.0 (2026-12-25)

- **`bulk_delete` of a repository answers the number of rows deleted** (`i64`), as `delete` does. It works from the gateway
  9.38.7; before, it was always an error.

## 0.9.0 (2026-12-21)

- **The trace of OpenTelemetry without writing it** (the feature `opentelemetry`): without `Options::traceparent`,
  each request sends the `traceparent` of the span of OpenTelemetry's `Context::current()` (`active_traceparent`),
  with `opentelemetry` 0.33.
- A `501` of the gateway (a route it doesn't serve yet) is the code `unsupported`, as in the admin client (it was `internal`).
- A `412` of management (the file changed since it was read) is `conflict` (it was `internal`) and a `428` `invalid`.
- `Error::details`: what the gateway adds to an error, from REST and from a tool of MCP (a `412` of `write_schema`
  brings the version and the text there now), as in the Go client.

## 0.8.0 (2026-12-13)

- `admin::AdminClient::with_transport(AdminTransport::Mcp)`: the methods of the admin client over the tools of the MCP
  of management (`POST {basePath}/admin/mcp`, the gateway ≥ 9.6), with the same answers as over REST; login, logout
  and the sessions stay on REST, `send` is `unsupported`. The tools that write need `mcp.adminWrites` in the gateway:
  without it they fail as `forbidden`. REST stays the default.
- `AdminClient::tools()` and `call_tool(name, args)`: the tools of the MCP of management and the result of one, with
  either transport.

## 0.7.0 (2026-12-13)

- `Query::execute_as::<R>(data)` and `Repository::execute_as::<R>(query, data)`: the result of a query of a repository
  read into a type of its own (the rows of a `map` with aggregates), as `Client::execute_as` does.

## 0.6.0 (2026-12-13)

- Typed queries: the module `typed` is the expression builder of λORM in Rust (`lambdaorm::builder`: `Entity`,
  `Field`, `Relation`, `Expr<T>`, `select()`, `var`, `count`…), and a repository runs its queries (`run`, `fetch`,
  `fetch_as`, `count`). The values go to the data of the query as variables, never into its text.
- `admin::AdminClient`: the client of the `management` port as the admin clients of Go, C#, Java and Node: its
  sessions (`login` with `Credential::basic`, `api_key` or `bearer`, `logout`, `sessions`, `revoke`) and the
  administration (workspaces, schema, patches, variables, build, structure, commands with their preview, jobs).
- `Repository<T>` and `Query<T>`, as the other clients: the methods of λORM's Repository (`insert`, `update`,
  `merge`, `delete`, the bulk ones, `list`) and a query by its clauses (`filter`, `include`, `having`, `map`, `sort`,
  `page`) that runs with `execute`, `list`, `first`, `delete_all`, `update_all`; the rows read into `T`.
- `whoami`, `queries` and `schema().typings()` over WebSocket and MCP, and the interactive transactions over MCP (the
  gateway ≥ 9.6, where every operation of a schema is a tool).
- `Options::basic(user, password)` (or `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`): a user of the gateway and its
  password, sent as `Authorization: Basic`; a token goes before them.
- The interactive transactions of the gateway (≥ 9.6, over http(s), ws(s) and MCP): `client.transaction(options, |tx| async
  move { … })` commits when the work returns `Ok` and rolls back on an error, as `orm.transaction` of @lambdaorm/lib;
  `client.begin(options)` gives the `Transaction` (`execute`, `execute_as`, `execute_script`, `commit`, `rollback`).
- `Options::traceparent(|| …)` (`TraceparentFn`): the context of the trace (W3C) of each request, asked on every
  request; over HTTP (REST, MCP) in the header `traceparent` (and the handshake of a WebSocket), over a WebSocket in the
  `params._meta.traceparent` of each message. None, empty or a function that panics sends nothing: a trace never fails
  a request. The gateway (≥ 9.6) continues it.
- `Error::category`, `entity` and `action`: what kind of failure of the database it is, the same for every dialect
  (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`), and
  the entity and action of the sentence that failed (gateway ≥ 9.6). The code `unique` / `foreign_key` comes from the
  category when there is one; the codes of the database are the fallback.

## 0.5.0 (2026-12-08)

- `Client::stream` → `RowStream`: a read in streaming (Data Gateway ≥ 8.2), its rows a batch at a time
  (`next_batch`, `next_batch_as::<T>`) as the gateway reads them, over REST (`POST /execute` with
  `Accept: application/x-ndjson`) and WebSocket (`query.stream`); dropping it or `close()` before its end stops the
  read in the gateway (the request is dropped, or `query.cancel`). `QueryOptions::batch_size`. On MCP, `unsupported`.
- REST asks for its answers compressed (`Accept-Encoding: gzip, br`, the `gzip` and `brotli` features of `reqwest`) and
  gets them uncompressed: a large result of a gateway with `server.compression` (8.2) travels several times smaller.

## 0.4.0 (2026-12-04)

- `general().ping()` (on MCP, MCP's own `ping`), `general().schemas()` (the schemas of the gateway and their state, on a
  connection to its root: a URL without a schema), `schema().typings()` (the declarations of TypeScript of the domain)
  and the files of some properties, `files().list()`, `.upload(entity, property, &FileUploadRequest)` and
  `.url(entity, property, key)`: URLs signed by the gateway (`docs/FILES_AND_PANELS.md`). Typings, schemas and files on
  REST and WebSocket; on MCP they are the error `unsupported`.
- The status 415 is the code `invalid`, like 400 and 422.

## 0.3.0 (2026-12-02)

- The queries of the projects of a schema (λORM 6, Data Gateway 7): a query is run by its full name `<project>.<query>`
  (`Northwind.categoryByName`); on MCP its tool is `query_<project>__<query>` (a tool name has no dot). A name without a
  dot is the same as before.

## 0.2.0 (2026-11-30)

- The options `include_null` and `include_empty` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The Rust client of the Data Gateway: `Client::connect` with the five transports chosen by the scheme of the
  connection string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API
  as the Node and Go clients (`execute`, `execute_as::<T>`, `execute_script`, `execute_queued`, `plan`, `metadata`,
  `query`, `queries`, `approval`, `subscribe`, `on`, `schema()`, `stage()`, `general()`, `whoami`), the errors with the
  codes of the conformance suite, and the suite in green on the five transports.
