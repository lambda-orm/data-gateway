---
'@lambdaorm/data-gateway-client-node': minor
---

The rows come in binary over `http(s)://` with a gateway that has them (`application/vnd.lambdaorm.rows`, `docs/ROWS_FORMAT.md`), in `execute`, the named queries, the repositories and the interactive transactions: the large reads and the includes take from 20 to 40 % less time, with less memory; one row in each call, the same. The values are the ones of the JSON (the dates are still texts), and an older gateway answers JSON, as before. The reads in streaming, the scripts, WebSocket and MCP are still JSON.
