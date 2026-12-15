---
"@lambdaorm/ui": minor
---

The diagram of the view Plan has the swimlanes domain, mapping, dialect and source, and draws a query as the wizard does: a table by sentence (the root and each include, joined to its parent by its relation) with the properties of its map as rows and its filter (and those the view adds), sort and page below; beside it the table of its mapping, each property joined by a line to its column; the sentence of its dialect (SQL broken at its clauses, a pipeline as JSON); its source; what runs in memory. A table, a row or a section chosen shows its detail on the right; a property and its column are lit together. `planTables` and `planLayout` replace `planDiagram`.
