# Changelog

## 0.2.0 (2026-11-30)

- The options `includeNull(…)` and `includeEmpty(…)` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The Java client of the Data Gateway: `GatewayClient.connect` with the five transports chosen by the scheme of the
  connection string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API
  as the Node and Go clients (`execute`, `executeScript`, `executeQueued`, `plan`, `metadata`, `query`, `queries`,
  `approval`, `subscribe`, `on`, `schema()`, `stage()`, `general()`, `whoami`), results as `JsonNode` or as your types,
  the `GatewayException` with the codes of the conformance suite, and the suite in green on the five transports. Java
  17, Jackson.
