---
"@lambdaorm/data-gateway-client-node": patch
---
A query written as a lambda that uses a function of λORM (`include`, `bulkInsert`, `deleteAll`…) failed with "function:
include not found": its text was parsed by 3xpr, which doesn't know them. Now the client takes its body as it is
(`lambdaText`), without the module tsc puts before an import (`model_1.Countries`), and the gateway parses it.
