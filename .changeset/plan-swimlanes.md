---
"@lambdaorm/ui": minor
---

The diagram of the view Plan has swimlanes, left to right in the order λORM goes through a query: **query** (the query, its sentences and their clauses as written), **domain** (each field with its property and its `readExp`, `writeExp`, `default`), **view** (the filters and the masks of the view), **mapping** (the table, the filters of the mapping, the column and `readMappingExp` of each field), **source** (the sentence that runs and its source) and **in memory**. A field goes through the lanes that do something with it. `LayoutInput.nodes[].partition` puts a box in a column of the layered layout.
