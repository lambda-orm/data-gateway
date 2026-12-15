---
"@lambdaorm/ui": minor
---

Trace of a query: a check "trace" (off by default) in Execute, next to run, execute queued and save to file. Checked, run asks the gateway for `options.trace` and a tab Trace appears between Plan and History with what λORM did for the query (its compilation, connections, sentences, includes, transactions) as a tree with their times, live while a read in streaming runs, and the detail of a span (its sentence, its parameters). `TraceView`, `RestQueryApi.stream(…, onTrace)` and the domain of the trace are exported. Unchecked, nothing changes.
