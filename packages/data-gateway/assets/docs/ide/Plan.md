# Plan

What λORM does with a query, without running it: the sentence it sends to each source, how each field is read from
its column, the filters that the mapping and the view add and what runs in memory. It is a tab of a
[query](Queries.md), next to **execute**.

**plan** is a tab of the query, between **execute** and **history** (query mode only). Opened, it asks the gateway for
the plan of the query as it is, with its options; it asks again when the query or its options change, half a second
after you stop typing (not at every key). It sends no data and runs nothing. It needs `read`.

It has two sub-tabs (the browser remembers the one chosen):

- **Diagram**: what λORM does with the query, in swimlanes, left to right:

    | Lane | What it has |
    | --- | --- |
    | **domain** | a table by sentence (the root and each include, joined to its parent by its relation), as the [wizard](QueryWizard.md) draws a query: the properties of its map as rows, with their expressions and what is done to them beyond the query (`readExp`, a mask of the view, `writeExp`, `default`); below them its filter (and the filters the view adds, named by their origin), sort and page |
    | **mapping** | the table of its mapping, each property joined by a line to its column; the filters the mapping adds, by their origin |
    | **dialect** | the sentence that runs: the SQL broken at its clauses, or the pipeline of MongoDB as JSON |
    | **source** | the source it runs on |
    | **in memory** | what λORM does after the sentences, in memory |

    A table, a row or a section chosen shows its detail on the right; a property and its column are lit together. The
    wheel zooms, dragging moves it, **zoom out**, **zoom in** and **fit** are in its bar.

- **YAML**: the same, as YAML, with **copy** and **download**.

The mappings, the expressions of each field and the filters and masks of the view are the whole metadata of the query:
they need `metadata.read` (data-gateway ≥ 9.11). Without it, or with an older gateway, the plan shows only its
sentences and sources, and a line above says why (`"reader" has no metadata.read: only the plan is shown…`). A query
with an error shows it, as the [result](Queries.md#the-result) does, with **use …** when the gateway suggests a name.

![The tab Plan: its diagram, a sentence chosen](images/ide-query-plan.png)

## What it asks the gateway {#gateway}

| What | Request | Needs |
| --- | --- | --- |
| the sentences and their sources | [`POST /plan`](../data-gateway/Rest.md#plan): `{ entity, dialect, source, sentence, children?, inMemory? }` | `read` |
| the mappings, the fields and the filters | [`POST /metadata`](../data-gateway/Rest.md#metadata) | `metadata.read` (data-gateway ≥ 9.11) |

The YAML of the sub-tab is what they answer. The same plan is `dgw plan`, `orm_plan` over MCP and `query.plan` over
WebSocket ([the operations](../data-gateway/Rest.md#summary)).
