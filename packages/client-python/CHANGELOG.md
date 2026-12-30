# Changelog

## 0.8.0 (2026-12-30)

- **License:** from this version, the Apache License 2.0, instead of the Elastic License 2.0. The versions before keep theirs.

## 0.7.0 (2026-12-30)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.

## 0.6.0 (2026-12-30)

- **The connections over HTTP stay open** and are used again (REST, MCP and the administration): each request opened one, and closed
  it. Less time in each call, much less over `https://` or with a network between. Without another dependency; by a proxy of the
  environment, as before. They are of the process, up to 64 without a request for each host, and 30 seconds.

## 0.5.0 (2026-12-25)

- **`bulk_delete` of a repository answers the number of rows deleted** (`int`), as `delete` does. It works from the gateway
  9.38.7; before, it was always an error.

## 0.4.0 (2026-12-21)

- **The trace of OpenTelemetry without writing it**: without `traceparent`, each request sends the `traceparent` of
  the active span when `opentelemetry-api` is installed (`active_traceparent`, the extra `opentelemetry`).
- A `501` of the gateway (a route it doesn't serve yet) is the code `UNSUPPORTED`, as in the admin client (it was `INTERNAL`).

## 0.3.0 (2026-12-13)

- The admin client over the MCP of management: `AdminClient(url, transport="mcp")` sends each method that has a tool
  through `tools/call` of `{basePath}/admin/mcp` and answers what REST answers; the sessions stay on REST, `do` raises
  `UNSUPPORTED`, and a tool that writes on a gateway without `mcp.adminWrites` raises `FORBIDDEN`. `tools()` and
  `call_tool(name, arguments)`, on either transport. The error of a tool of MCP keeps the `details` of the gateway.

## 0.2.0 (2026-12-13)

- `factory=` in `execute`, `execute_script` and `query` of the client and of a transaction, and in `execute` and `run`
  of a repository and `execute` of its queries: each row made into a value of the program (`Total.from_json`,
  `lambda row: Total(**row)`), or the result itself when it is not a list; Go's `ExecuteInto`.

## 0.1.0 (2026-12-13)

- The Python client of the λORM Data Gateway (PyPI `lambdaorm-data-gateway-client`, package `lambdaorm_gateway`),
  the API of the Go client: `connect()` on the five transports (REST, JSON-RPC over WebSocket, MCP Streamable HTTP,
  MCP HTTP+SSE, MCP over WebSocket), the credential by `api_key`, `token`, `basic=(user, password)`, `token_fn` or
  `DATA_GATEWAY_*`, `traceparent`; `execute`, `execute_script`, `stream` (NDJSON and `query.stream`), interactive
  transactions (`begin` as a context manager, `transaction(work)`), `call_procedure`, `execute_queued`, `plan`,
  `metadata`, `model`, `parameters`, `constraints`, named queries, approvals, `whoami`, the schema, the stages, the
  gateway, the files, subscriptions and notifications; `GatewayError` with the `ErrorCode` of the conformance suite;
  `Repository` and `Query`; `lambdaorm_gateway.admin.AdminClient`, the client of the management port. Synchronous,
  Python ≥ 3.10, `websockets` ≥ 12 its one dependency. It passes the conformance suite (`conformance/run.py`).
- Typed queries (`lambdaorm_gateway.typed`): the metamodels `gateway build -l python` writes, with the operators of
  Python and the functions of λORM (`func`), its values as variables of the data; `Repository.run`, `fetch`, `count`.
