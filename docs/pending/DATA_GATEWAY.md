# data-gateway (Rust): pending

`packages/data-gateway` serves the transports of `packages/data-gateway-node` on λORM in Rust, enough for the
data-gateway-ide to connect, browse and query a schema, edit its `lambdaORM.yaml`, and for the clients and MCP. What
the Node gateway does and this one doesn't yet, by priority.

## Build and release

- ~~The crates of λORM in Rust on crates.io~~: done (2026-12-14), no `.cargo/config.toml` nor checkout of lambdaorm-rust.
- ~~CI~~: done. `ci.yml` has a job with cargo (fmt, clippy, test; no `package.json`: the package is not in the pnpm
  workspace).
- ~~The conformance suite before pushing the image~~: done (2026-12-14). `data-gateway-image.yml` runs
  `scripts/ci-local.sh clients <image>` (the tables with `CONFORMANCE_CLI_IMAGE=flaviorita/data-gateway-node:8.3.0`):
  the reference runner (341 on the five transports), the subscriptions and every client.

## Transports

- ~~`mcpWebSocket`; the legacy SSE of MCP~~: done (2026-12-14). Stateful MCP (`Mcp-Session-Id`): not yet.
- ~~`subscribe` (REST SSE and `subscribe.*` over WebSocket)~~: done (2026-12-14), in memory per replica (no valkey).
- `/metrics` (Prometheus) and the traces (OTLP): `/metrics` answers an empty text. The context of a trace is already
  continued (9.6, G9): a `traceparent` (HTTP header, or `params._meta` of a JSON-RPC/MCP message) or a new trace, the
  `traceresponse` of each HTTP answer and `trace=<id>` in the log lines of the request; its spans are not exported yet.
- ~~`traceparent` in the clients other than Java~~: done (Node `connect({ traceparent })`, Go `WithTraceparent`,
  Rust `Options::traceparent`, C# `GatewayOptions.Traceparent`); the `admin` package of Go has its own client, without it.
- `X-Forwarded-For` with `trustedProxies`; `rateLimit`; `server.maxConcurrent` and `server.maxStreams`; compression.

## Authentication and authorization

- `jwt`: not yet run against the Keycloak of the conformance suite (`packages/conformance/oidc`); keys with `expiresAt`
  checked as Node does.
- The administration of roles and users (`/admin/roles`, `persist`).

## Administration (`/admin`, 501 today)

- `projects`, `project-elements`, `project-file`, `function-tests`.
- The creator of a workspace gets the sections of its schema only until a restart (Node gave it the owner role,
  persisted): that goes with the administration of roles.
- A schema is valid if it is YAML, has the shape of a schema and λORM loads it: λORM in Rust has no validator of the
  whole schema like core's (an unknown type of a property is accepted).
- The commands as jobs: no `job.output` (what a job writes while it runs: only `job.started` and `job.finished`), no
  audit beyond `orm_state/jobs/` and the log; the jobs are in memory (a restart forgets them, its records stay).
- `pull` writes the schema as λORM serializes it: what equals a default goes away (`type: string`, the default
  `length`), also from lines the user wrote; the merge only keeps comments and style.
- `files.zip`, `stages/{stage}/routing`, `history`; `build` only for `node` (no `rust`), and the model is not rebuilt by
  itself when a new version of the schema starts (Node's `refreshModel`).
- `workbench` saving (`PUT`, `remove`): it reads an empty one.
- Writing files of `data/` and `src/`.

## Runtime

- `state`: only the sessions are in it (`Sessions`, `SessionConnections`); the UI state, the workbench, the history,
  the roles and the approvals are still in memory, and `state.mapping` / `state.refresh` are not read. `cluster` /
  valkey: not done (the replicas share the sessions through the database of the state).
- `queue` (`execute-queued`), `outbox`, `approvals`, `cache`: 501 or ignored with a warning. ~~`files`~~: done
  (2026-12-14), URLs signed for S3 (SigV4) and Azure Blob (SAS).
- Watching the workspaces (reload when `lambdaORM.yaml` changes on disk): only a write through `/admin` reloads.
- The variables of each schema in its own environment (one process: they share it).
