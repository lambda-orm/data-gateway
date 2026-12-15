---
"@lambdaorm/ui": minor
---

The view Plan of the query workbench shows everything λORM does with a query (docs/pending/METADATA.md): `QueryPlanView`, with a sub-tab Diagram (the query, its sentences with their clauses, the filters of the mapping and the view, the fields with their `readExp`/`writeExp`/masks, the mappings and the sources, what runs in memory; a box chosen shows its detail on the right) and a sub-tab YAML. Plan is the only view of the workbench: `metadata`, `model`, `parameters` and `constraints` leave `Operation` (breaking for apps that passed them in `operations`); the parameters fill the data from a button of the tab Data, and the validation while typing uses `/parameters`. `QueryApiPort.metadata` takes the options of the query. Without `metadata.read` (or with an older gateway) Plan shows the plan alone and says why.
