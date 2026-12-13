# Changelog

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
