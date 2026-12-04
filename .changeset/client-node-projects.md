---
'@lambdaorm/data-gateway-client-node': minor
---

With `@lambdaorm/base` 6 and the gateway 8 (λORM lib 7): a query is called by the name its signature says,
`[<namespace>.]<query>` (`Northwind.categoryByName`), or by its name when it is global (`categoryByName`); on MCP `query()`
calls the tool `query_[<namespace>__]<query>` (`query_categoryByName`).
