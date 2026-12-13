---
"@lambdaorm/data-gateway-client-node": minor
---

The functions of λORM, typed, for the lambdas of the queries (`count`, `sum`, `avg`, `desc`, `upper`, `round`,
`year`…): the client writes their text, the gateway runs them. What tsc and esbuild write for an import in a lambda
(`(0, lib_1.count)(…)`, `model_1.Countries`) is taken away in every clause (`cleanLambda`). `normalize()` of a query
of a repository gives its text of λORM instead of an error.
