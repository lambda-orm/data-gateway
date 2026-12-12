---
"@lambdaorm/data-gateway-client-node": minor
---

`GatewayError.category`, `entity` and `action`: what kind of failure of the database it is, the same for every dialect
(`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`), and the
entity and action of the sentence that failed (gateway ≥ 9.6). The code `unique` / `foreign_key` comes from the category
when there is one; the codes of the database are the fallback.
