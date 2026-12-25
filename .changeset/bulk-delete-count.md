---
'@lambdaorm/data-gateway-client-node': minor
---

`bulkDelete` of a repository answers the number of rows deleted (`Promise<number>`), as `delete` does. It works from the gateway 9.38.7; before, it was always an error.
