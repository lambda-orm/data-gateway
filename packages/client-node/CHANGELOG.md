# @lambdaorm/data-gateway-client-node

## 0.17.0

### Minor Changes

- 02a98f2: The rows come in binary over `http(s)://` with a gateway that has them (`application/vnd.lambdaorm.rows`, `docs/ROWS_FORMAT.md`), in `execute`, the named queries, the repositories and the interactive transactions: the large reads and the includes take from 20 to 40 % less time, with less memory; one row in each call, the same. The values are the ones of the JSON (the dates are still texts), and an older gateway answers JSON, as before. The reads in streaming, the scripts, WebSocket and MCP are still JSON.

## 0.16.0

### Minor Changes

- d135879: **License:** from this version, the Apache License 2.0, instead of the Elastic License 2.0. The versions before keep theirs. Its dependency `@lambdaorm/base` is still under the Elastic License 2.0.

## 0.15.0

### Minor Changes

- 221a140: **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License. `@lambdaorm/base` from 6.2.1, which is under the Elastic License too.

## 0.14.0

### Minor Changes

- 6a0d55c: Less time in each call over `http(s)://`: they go by `node:http`, with its connections open, instead of `fetch`; and the data of a call is written as JSON once. It is still `fetch` for a stream, when the program changed `fetch` or its dispatcher (a proxy, its certificates, a mock of the tests), with `NODE_USE_ENV_PROXY`, and to follow a redirection. An instrumentation of OpenTelemetry sees these calls as the ones of `http`.

## 0.13.0

### Minor Changes

- 05d9185: `bulkDelete` of a repository answers the number of rows deleted (`Promise<number>`), as `delete` does. It works from the gateway 9.38.7; before, it was always an error.

## 0.12.0

### Minor Changes

- 3e3f5ac: The trace of OpenTelemetry without writing it: without the option `traceparent`, each request sends the `traceparent` of the active span when `@opentelemetry/api` is installed (`activeTraceparent`, an optional peer dependency).

## 0.11.0

### Minor Changes

- 7df4e18: `metadata(query, options?)` gives the whole metadata of a query as `QueryMetadata` (gateway ≥ 9.11, permission `metadata.read`): by sentence its source, mapping, sentence, clauses as written and as resolved, the filters of the mapping and the view, how each field is read and written, and what runs in memory. It takes the options of the query (stage, view) like `plan`.

## 0.10.1

### Patch Changes

- 8131534: A `501` of the gateway (a route it doesn't serve yet) is the code `unsupported` in the client too, as in the admin
  client (it was `internal`).

## 0.10.0

### Minor Changes

- 791c677: The admin client over the MCP of management: `createAdmin(url, { transport: 'mcp' })` sends each method that has a
  tool to `tools/call` of `{basePath}/admin/mcp` and answers what it answers over REST (REST stays the default). The
  sessions stay on REST and `request` is `unsupported` on mcp; a tool that writes, missing because the gateway lacks
  `mcp.adminWrites`, fails with `forbidden`. `tools()` and `callTool(name, args)` list and call the tools of management
  on both transports.

## 0.9.0

### Minor Changes

- 3007c1a: The functions of λORM, typed, for the lambdas of the queries (`count`, `sum`, `avg`, `desc`, `upper`, `round`,
  `year`…): the client writes their text, the gateway runs them. What tsc and esbuild write for an import in a lambda
  (`(0, lib_1.count)(…)`, `model_1.Countries`) is taken away in every clause (`cleanLambda`). `normalize()` of a query
  of a repository gives its text of λORM instead of an error.

## 0.8.0

### Minor Changes

- a16a62d: `user` and `password` (options of `connect`, or `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`): a user of the gateway
  and its password, sent as `Authorization: Basic`. The interactive transactions of the gateway (≥ 9.6), as
  `orm.transaction` of @lambdaorm/lib: `transaction(async tx => …)` commits when the work ends and rolls back when it
  throws; `begin()` gives the `Transaction` (`execute`, `executeScript`, `commit`, `rollback`). Over http(s), ws(s) and MCP.
  `whoami()`, `queries()` and `schema.typings()` over WebSocket and MCP too (the gateway ≥ 9.6).
- fae76cc: `traceparent` (an option of `connect`): the context of the trace (W3C) of each request, a function asked on every
  request in the context of the caller; over HTTP (REST, MCP) in the header `traceparent` (and the handshake of a
  WebSocket), over a WebSocket (JSON-RPC, MCP) in the `params._meta.traceparent` of each message, a copy of the params.
  When it gives none or throws, nothing is sent: a trace never fails a request. The gateway (≥ 9.6) continues it.
- edab718: `GatewayError.category`, `entity` and `action`: what kind of failure of the database it is, the same for every dialect
  (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`), and the
  entity and action of the sentence that failed (gateway ≥ 9.6). The code `unique` / `foreign_key` comes from the category
  when there is one; the codes of the database are the fallback.

## 0.7.0

### Minor Changes

- 2ec8d52: The administration of a gateway (its management port), the same API as the package admin of the Go client: `createAdmin(url)`,
  its sessions (`login` with `basic`, `apiKey` or `bearer`, `logout`, `current`, `sessions`, `revoke`, `me`), the workspaces
  and their lambdaORM.yaml (`workspaces`, `createWorkspace`, `readSchema`, `writeSchema`, `patchSchema`, `references`,
  `variables`…), the commands of λORM on a stage as jobs (`preview`, `run`, `jobs`, `waitJob`, and `command`: a command from
  its preview to its result), `build` and `structure`. `GatewayError.details`; a 412 is `conflict`, a 428 `invalid`.

### Patch Changes

- 60a33be: A query written as a lambda that uses a function of λORM (`include`, `bulkInsert`, `deleteAll`…) failed with "function:
  include not found": its text was parsed by 3xpr, which doesn't know them. Now the client takes its body as it is
  (`lambdaText`), without the module tsc puts before an import (`model_1.Countries`), and the gateway parses it.

## 0.6.0

### Minor Changes

- c775124: `stream(query, data?, options?)`: a read in streaming, its rows as the gateway reads them (`for await`), over REST
  (NDJSON) and WebSocket (`query.stream`), with `options.batchSize`; breaking the loop stops the read in the gateway.
  `streamBatches()` gives them a batch at a time. Needs a gateway ≥ 8.2.

## 0.5.0

### Minor Changes

- cab49b6: What the Data Gateway 8 has and the client didn't: `general.ping()` (on MCP, MCP's own `ping`), `general.schemas()` (the
  schemas of the gateway, on a connection to its root), `schema.typings()` (the TypeScript declarations of the domain) and
  `files` (`list()`, `upload(entity, property, { name, type, size })`, `url(entity, property, key)`: the files of some
  properties). Typings, schemas and the files are on REST and WebSocket; on MCP they fail with the code `unsupported`. The
  status 415 (`FileTypeError`) is the code `invalid`.

## 0.4.0

### Minor Changes

- 61e36ed: With `@lambdaorm/base` 6 and the gateway 8 (λORM lib 7): a query is called by the name its signature says,
  `[<namespace>.]<query>` (`Northwind.categoryByName`), or by its name when it is global (`categoryByName`); on MCP `query()`
  calls the tool `query_[<namespace>__]<query>` (`query_categoryByName`).

### Patch Changes

- a987c1d: Depends on `@lambdaorm/base` ^5.1.0.

## 0.3.0

### Minor Changes

- 0909ac1: The queries of the projects of a schema (λORM 6): run by their full name `<project>.<query>` (`Northwind.categoryByName`);
  on MCP, the tool `query_<project>__<query>` (a tool name has no dot). Depends on `@lambdaorm/base` 5.
- 1d506e2: λORM's client for Node, in the place of `@lambdaorm/client` (deprecated): `Repository`, `ReadRepository` and
  `WriteRepository` with the methods of λORM's (`insert`, `update`, `list`, `first`, `query()`…) on a connection to the
  gateway, with the `stage` and the `view` of their queries; `Queryable`, `OneToMany`, `ManyToOne`, `OneToOne` and the
  options and metadata of a query exported from `@lambdaorm/base`, for the model of a domain.

### Patch Changes

- 0132a96: With `@lambdaorm/base` 4.5.0 (its types: `fetch` answers `diff`, `read()` gives `precision` and `scale`).

## 0.2.0

### Minor Changes

- 80440c8: `client.approval(id)` and `isApprovalPending(result)`: a write that waits for a person to approve it (gateway 4.3,
  `docs/MUTATION_APPROVAL.md`) answers `{ approval, status: 'pending', expiresAt }` at once; `approval(id)` tells its state
  (pending, done with its result, failed, rejected, expired), on every transport.
- eb41fad: `@lambdaorm/base` ^4.0.0 (its types of the λORM the gateway runs, with the views with roles).
- 23887f8: `client.queries()` lists the queries of `application.queries` that the credential can use (their parameters and
  model) and `client.query(name, data)` runs one by its name, on every transport (on MCP, the tool `query_<name>`): the
  named queries of the gateway 4.1.0 (`docs/NAMED_QUERIES.md`).
- b153e2d: `client.subscribe({ entity } | { query, data } | { name, data }, listener)` over a `ws(s)://` connection: the writes
  of an entity, or a query run again when what it reads changes (the subscriptions of the gateway, `docs/SUBSCRIPTIONS.md`);
  it answers the subscription, the first result of a query and `unsubscribe()`.
- 9e83577: `token` can be a function that gives it (`token: () => idp.accessToken()`): it is asked for on every request of REST
  and MCP over HTTP, and on opening a WebSocket, so the token of an identity provider can be refreshed (the JWT of the
  gateway 4.1.0, `docs/JWT.md`).

### Patch Changes

- 6804c59: `@lambdaorm/base` ^3.11.1 (its types of the λORM the gateway 4.1.0 runs).
- 14c62df: `@lambdaorm/base` 4.1.0: `QueryOptions` has `includeNull` and `includeEmpty` (λORM ≥ 5 leaves out of a read the properties null, "" or []).
- d552889: The package can be imported from an ES module (`import { connect } from '@lambdaorm/data-gateway-client-node'`): its
  `exports` said only `require`, so `import` failed with `ERR_PACKAGE_PATH_NOT_EXPORTED`.

## 0.1.1

### Patch Changes

- Updated dependencies [37a1e21]
  - @lambdaorm/base@3.6.0

## 0.1.0

### Minor Changes

- 5edab28: `schema.search(text)` and `schema.describe(entities)`: a large schema as compact text, on the five transports.
- 6145069: The Node client of the λORM Data Gateway. `connect(url, options)` chooses the transport by the scheme of the
  connection string: `http(s)://` the REST API, `ws(s)://` JSON-RPC over WebSocket (with notifications),
  `mcp+http(s)://` MCP Streamable HTTP, `mcp+sse(s)://` the legacy MCP HTTP+SSE, `mcp+ws(s)://` MCP over WebSocket. The
  same API on the five (`execute`, `executeScript`, `executeQueued`, `plan`, `metadata`, `schema.*`, `stage.*`, …) and
  one `GatewayError` whose `code` (`invalid`, `forbidden`, `not_found`, `unique`, `foreign_key`, `truncated`, …) is the
  same whichever transport the error came by. The credential goes apart (`apiKey`, `token`, or `DATA_GATEWAY_API_KEY` /
  `DATA_GATEWAY_TOKEN`), never in the URL. It passes the conformance suite of the gateway on the five transports.
- 2923a57: The errors of a query for a name that doesn't exist carry the closest names as data, `suggestions: [{ name: 'nme',
didYouMean: ['name'] }]` (SchemaError and SintaxisError), for a client to offer them. The data gateway answers them on
  REST, WebSocket and MCP, and the Node client's GatewayError has them.

### Patch Changes

- Updated dependencies [2923a57]
- Updated dependencies [d1decf3]
- Updated dependencies [8ecbb98]
  - @lambdaorm/base@3.5.0
