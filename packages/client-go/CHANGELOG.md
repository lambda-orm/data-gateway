# Changelog

## Unreleased

- For the gateway 7.0 (λORM 6): a named query is a query of a project, by its full name `<project>.<query>`; on MCP
  the query calls the tool `query_<project>__<query>` (a tool name has no dots).

## 0.2.0 (2026-11-30)

- The options `IncludeNull` and `IncludeEmpty` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The Go client of the Data Gateway: `gateway.Connect` with the five transports chosen by the scheme of the connection
  string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API as
  `@lambdaorm/data-gateway-client-node` (`Execute`, `ExecuteInto[T]`, `ExecuteScript`, `ExecuteQueued`, `Plan`,
  `Metadata`, `Query`, `Queries`, `Approval`, `Subscribe`, `On`, `Schema.*`, `Stage.*`, `General.*`, `Whoami`), the
  errors with the codes of the conformance suite, and the suite in green on the five transports.
