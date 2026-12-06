---
'@lambdaorm/data-gateway-client-node': minor
---

`stream(query, data?, options?)`: a read in streaming, its rows as the gateway reads them (`for await`), over REST
(NDJSON) and WebSocket (`query.stream`), with `options.batchSize`; breaking the loop stops the read in the gateway.
`streamBatches()` gives them a batch at a time. Needs a gateway ≥ 8.2.
