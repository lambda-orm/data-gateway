---
"@lambdaorm/data-gateway-client-node": minor
---

`metadata(query, options?)` gives the whole metadata of a query as `QueryMetadata` (gateway ≥ 9.11, permission `metadata.read`): by sentence its source, mapping, sentence, clauses as written and as resolved, the filters of the mapping and the view, how each field is read and written, and what runs in memory. It takes the options of the query (stage, view) like `plan`.
