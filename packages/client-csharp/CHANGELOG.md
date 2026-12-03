# Changelog

## Unreleased

- For the gateway 7.0 (λORM 6): a named query is a query of a project, by its full name `<project>.<query>`; on MCP
  the query calls the tool `query_<project>__<query>` (a tool name has no dots).

## 0.2.0 (2026-11-30)

- The options `IncludeNull` and `IncludeEmpty` (λORM ≥ 5 leaves out of a read the properties null, "" or []; they keep them).

## 0.1.0

- The C# client of the Data Gateway: `GatewayClient.ConnectAsync` with the five transports chosen by the scheme of the
  connection string (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket), the same API
  as the Node and Go clients (`ExecuteAsync`, `ExecuteAsync<T>`, `ExecuteScriptAsync`, `ExecuteQueuedAsync`, `PlanAsync`,
  `MetadataAsync`, `QueryAsync`, `QueriesAsync`, `ApprovalAsync`, `SubscribeAsync`, `On`, `Schema`, `Stage`, `General`,
  `WhoamiAsync`), the `GatewayException` with the codes of the conformance suite, and the suite in green on the five
  transports. .NET 8, no dependencies.
