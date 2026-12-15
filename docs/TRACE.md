# The trace of an execution (`options.trace`)

`options.trace: true` in an `execute` of the gateway in Rust (≥ 9.15, on λORM ≥ 0.1.11) gives, besides its result,
what λORM did for it: a tree of spans with their times. It is for who runs the query (the IDE, a developer looking at
a slow or wrong query), not for a collector: it does not depend on `observability` nor on OpenTelemetry. The Node
gateway does not have it.

Without `options.trace` nothing changes: no span is created, no attribute is computed, the answer is the same and so
is its cost (λORM checks a task-local once per sentence; see "Cost" below).

## The spans

| name | what | attributes |
| --- | --- | --- |
| `execute` | the expression (the root; one inside another when λORM runs a query first, across sources) | `expression`, `stage`, `view`, `rows` (at its end), `stream` |
| `compile` | its compilation, or the compiled query from the cache | `cacheHit`, `entity`, `action` |
| `connection` | a connection taken from a pool (its time is the wait) | `source`, `parallel` (one more, for includes) |
| `sentence` | a sentence sent to a source: its time includes its includes | `entity`, `action`, `source`, `dialect`, `sentence`, `parameters`, `rows` |
| `includes` | the includes of the rows of a level | `includes`, `parents`, `mode` (`spread`, `parallel`, `sequential`) |
| `transaction` | a transaction (a write of an aggregate, listeners) | `result` (`commit`) |
| `cursor`, `fetch` | the cursor of a read in streaming and each batch it fetches | `cursor`, `size`, `rows` |

A span: `{ id, parent?, name, startMs, durationMs?, attributes, error? }` (`startMs` since the trace started). Of a
long list of `parameters` (the ids of an include) only its first 20 values go, and how many more there are.

## The answers

- **JSON**: `{ "result": <what execute gives>, "trace": [spans] }`. A failure is the usual error with
  `details.trace`.
- **NDJSON** (`Accept: application/x-ndjson`, a read in streaming): among the rows, a line per event as it happens —
  `{"@trace":{"event":"start", …span}}` and `{"@trace":{"event":"end","id":…,"durationMs":…,"attributes":{…}}}` —
  then `{"@end":…}`. The root is an `execute` with `stream: true`.
- **WebSocket** (`query.stream`): the notifications `query.trace` (`{ id, event }`) among `query.rows`.

```bash
curl -s -H 'X-Api-Key: …' -H 'content-type: application/json' $GW/northwind/execute \
  -d '{"query":"Orders.include(p => p.details)","options":{"trace":true}}'
```

## The IDE

In Query, the tab Execute has a check **trace** (off by default) next to run, execute queued and save to file. Checked,
run asks for the trace and a tab **trace** appears between Plan and History: the spans as a tree with their time as a
bar, live while it runs (the read in streaming), and the detail of the one chosen (its sentence, its parameters).

## Cost

λORM (`lambdaorm::trace`) keeps the trace in a task-local that only `Tracer::run` sets. Without it each point that
could trace checks it (`trace::active()`, a read of a thread-local) and goes on as before: the attributes are built
only inside a trace, and no future is boxed nor wrapped.
