# Trace

What λORM did for a query when it ran: its compilation, the connections it took, each sentence it sent to a source
with its includes, the transactions, and in streaming the cursor and each batch, with the time of each one. It is a
tab of a [query](Queries.md), next to **plan**; where [Plan](Plan.md) says what λORM will do, Trace says what it did
and how long it took.

The check **trace** of **execute** (off by default) makes **run** ask for the trace of the query (`options.trace`;
data-gateway ≥ 9.15): what λORM did for it, as spans with their times. Checked, a tab **trace** appears between
**plan** and **history**; unchecked, nothing changes. A gateway that gives no trace says so (`This gateway gave no
trace (it needs a data-gateway in Rust ≥ 9.15).`).

| Part | What it has |
| --- | --- |
| the bar | **total** (the time of the whole), how many **sentences** and **connections**, the **errors** when there are; **expand all**, **collapse all** and **copy** (the spans as JSON) |
| the tree | a row per span: `execute` (the root), `compile`, `connection` (the wait for a connection of a pool), `sentence` (each one sent to a source, with its includes), `includes`, `transaction`, `cursor` and `fetch` (a read in streaming); each with what it says (entity, source, rows…), its time as a bar on the time of the whole, and its duration. ▾ / ▸ fold a span with children |
| the detail | a span chosen: its start and duration, its error, its expression or its sentence, its parameters (of a long list, the first 20 and how many more) and its other attributes |

It is live: while a read in streaming runs, the spans come as they happen (`tracing…`), and those that have not ended
grow. The trace is `options.trace` of [execute](../data-gateway/Rest.md#trace); it changes nothing in the result.

![The tab Trace: the spans of a read with includes, one chosen](images/ide-query-trace.png)

## Reading a trace {#reading}

Each span is inside the one it ran in. For `Orders.include(p => p.details)` (the example of
[execute](../data-gateway/Rest.md#trace)):

```text
execute      Orders.include(p => p.details)               12.4 ms
├ compile    Orders · select · cache                       0.3 ms
└ sentence   Orders · default · 830 rows                  11.7 ms
  ├ connection  default                                    0.3 ms
  └ includes    details · 830 parents · sequential         6.2 ms
    └ sentence  Orders.details · default · 2155 rows       5.9 ms
```

- The `connection` a sentence takes and its `includes` are inside that `sentence`, so the time of a sentence counts
  its includes. The sentence of each include is inside its `includes`, with the ids of its parents as `parameters`.
- A long `connection` is a wait for a free connection of the pool of its source.
- `includes` says how they were read in `mode`: `spread` or `parallel` (on other free connections of the pool, at the
  same time) or `sequential` (one after the other, on the connection of the query, as in a transaction).
- A query across sources has an `execute` inside another: λORM runs the other source first.

The check **trace** and the option **trace** of [Options](Queries.md#options) are one: checking one checks the other.
