# Changelog

All notable changes to this project will be documented in this file.

## Versions

### 9.0.1 (2026-12-10)

- On lambdaorm-rust after its hexagonal architecture (ports and adapters by context, as `@lambdaorm/lib`): the same
  behavior and API; the image is now built by `data-gateway-image.yml` from a checkout of lambdaorm-rust's `main`.

### 9.0.0 (2026-12-10)

The λORM Data Gateway on λORM in Rust (`lambdaorm`, `lambdaorm-base`, `expr3` 0.1.0 from a local checkout of
lambdaorm-rust). It takes the name `data-gateway` (`packages/data-gateway`, image `flaviorita/data-gateway`) and
continues its versions from 9.0.0; the gateway on Node, up to 8.2.1 published as `flaviorita/data-gateway`, becomes
`packages/data-gateway-node` (`@lambdaorm/data-gateway-node`, image `flaviorita/data-gateway-node`).

The configuration of `@lambdaorm/data-gateway-node` and its transports `http`, `webSocket`, `mcpHttp` and
`management` (sessions, `/admin` for the data-gateway-ide, `/events`), authentication `none` and `local`, the
authorization by roles and views of λORM. What is not done yet: docs/pending/DATA_GATEWAY.md.

- The rows of a read go straight from λORM's values to JSON bytes (no `serde_json` tree in between), off the runtime.
- A read in streaming serializes each batch in a task of its own while λORM reads the next one (two batches ahead).
- mimalloc as the allocator: on a read of 270 000 rows, −120 ms, and freeing the result 149 → 62 ms.
- Every port of a transport from a variable (`$DATA_GATEWAY_*_PORT`), as in `@lambdaorm/data-gateway-node`, so that
  the two gateways run side by side (`lab/two-gateways`, `lab/tpch`).
