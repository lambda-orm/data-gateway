# data-gateway (Rust): pending

`packages/data-gateway` serves the transports of `packages/data-gateway-node` on λORM in Rust, enough for the
data-gateway-ide to connect, browse and query a schema, edit its `lambdaORM.yaml`, and for the clients and MCP. What
the Node gateway does and this one doesn't yet, by priority.

## Build and release

- ~~The crates of λORM in Rust on crates.io~~: done (2026-12-14), no `.cargo/config.toml` nor checkout of lambdaorm-rust.
- ~~CI~~: done. `ci.yml` has a job with cargo (fmt, clippy, test; no `package.json`: the package is not in the pnpm
  workspace).
- ~~The conformance suite before pushing the image~~: done (2026-12-14). `data-gateway-image.yml` runs
  `scripts/ci-local.sh clients <image>`: the reference runner (344 on the five transports), the subscriptions and every
  client.
- ~~The conformance suite and OIDC in `ci.yml` on this gateway~~: done (2026-12-16, #259). `ci-local.sh clients` and
  `oidc` build and start `packages/data-gateway` from source with the whole configuration (no case skipped); the
  tables of northwind with the CLI of λORM in Rust (`lambdaorm-cli` of the gateway's version, in
  `packages/conformance/.cli`), not with the image on Node.

## Transports

- ~~`mcpWebSocket`; the legacy SSE of MCP~~: done (2026-12-14). Stateful MCP (`Mcp-Session-Id`): not yet.
- ~~`subscribe` (REST SSE and `subscribe.*` over WebSocket)~~: done (2026-12-14), in memory per replica (no valkey).
- ~~`/metrics` (Prometheus) and the traces (OTLP)~~: done (9.37.0, L73, L74). Traces, metrics and logs by OTLP with
  the `OTEL_*` variables; `/metrics` with the gateway's and λORM's. Not yet:
  - changing the observability from the administration (`/admin/observability`): today the SDK is set once at start
    (`OTEL_*` and a restart); changing it at run time needs λORM first.
  - `/{schema}/metrics` with only that schema's metrics: today it shows every schema's (λORM's carry
    `lambdaorm.schema`; the gateway's HTTP metrics don't).
  - checked against a real Alloy + Tempo + Loki stack (the lab `lab/ilusor/observability` uses a collector and Tempo).
- ~~`traceparent` in the clients~~: done (Node 0.12.0, Go 0.12.0, Rust/C#/Java 0.9.0, Python 0.4.0, dgw 0.7.0): an
  option of each client, and without it the span of OpenTelemetry's context (`TRACEPARENT` in dgw); the `admin`
  package of Go has its own client, without it.
- `X-Forwarded-For` with `trustedProxies`; `rateLimit`; `server.maxStreams`; compression. `server.maxConcurrent` is read
  (`domain/config.rs`) but nothing limits the requests by it.
- ~~`options.trace`~~: done (9.15.0, λORM 0.1.11): `{ result, trace }`, `{"@trace"}` lines in streaming, `query.trace`
  over WebSocket (docs/TRACE.md).

## Authentication and authorization

- ~~`jwt` against the Keycloak of the conformance suite~~: done (`ci-local.sh oidc` runs on this gateway, 2026-12-16).
  Keys with `expiresAt`: not checked yet.
- ~~`audit.enabled` is read but no audit line of the writes is written~~: done (9.37.0): execute that writes, script,
  stage import. Not yet: the sessions of `management` (login, logout) and the commands of the administration.
- `persist`: moving the state of the gateway to another database or mapping from the administration.

## Administration (`/admin`, 501 today)

- A schema is valid if it is YAML, has the shape of a schema and λORM loads it: λORM in Rust has no validator of the
  whole schema like core's (an unknown type of a property is accepted).
- The commands as jobs: no `job.output` (what a job writes while it runs: only `job.started` and `job.finished`), no
  audit beyond `orm_state/jobs/` and the log; the jobs are in memory (a restart forgets them, its records stay).
- `pull` writes the schema as λORM serializes it: what equals a default goes away (`type: string`, the default
  `length`), also from lines the user wrote; the merge only keeps comments and style.
- `files.zip`; ~~`stages/{stage}/routing`~~: done (the view of a source, the diagram of a stage); the model is not rebuilt by itself when a new version of the schema starts
  (Node's `refreshModel`). ~~`build` only for `node`~~: `POST …/build` takes node, go, csharp, java, kotlin, rust and
  python (lambdaorm-base's `ClientLanguage`).
- Writing files of `data/` and `src/`.

## Runtime

- `state`: the sessions, the state of the IDE and the users and roles of the administration are in it (`Sessions`,
  `SessionConnections`, `UiStates`, `AccessItems`, `ConfigChanges`, `StateVersions`); the approvals are still in
  memory; `state.mapping` is not read (a warning at start) and `state.required` is not read at all. `cluster` /
  valkey: not done (the replicas share the sessions through the database of the state).
- `queue` (`execute-queued`), `outbox`, `approvals`, `cache`: 501 or ignored with a warning. ~~`files`~~: done
  (2026-12-14), URLs signed for S3 (SigV4) and Azure Blob (SAS).
- Watching the workspaces (`orm.watch`, reload when `lambdaORM.yaml` changes on disk): not read; only a write through
  `/admin` reloads.
- The variables of each schema in its own environment (one process: they share it).
