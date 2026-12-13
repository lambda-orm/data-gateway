---
"@lambdaorm/data-gateway-client-node": minor
---

`user` and `password` (options of `connect`, or `DATA_GATEWAY_USER` and `DATA_GATEWAY_PASSWORD`): a user of the gateway
and its password, sent as `Authorization: Basic`. The interactive transactions of the gateway (≥ 9.6), as
`orm.transaction` of @lambdaorm/lib: `transaction(async tx => …)` commits when the work ends and rolls back when it
throws; `begin()` gives the `Transaction` (`execute`, `executeScript`, `commit`, `rollback`). Over http(s), ws(s) and MCP.
`whoami()`, `queries()` and `schema.typings()` over WebSocket and MCP too (the gateway ≥ 9.6).
