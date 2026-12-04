---
'@lambdaorm/ui': patch
---

The query workbench: its tabs are Data, Options, Execute and Result. Execute holds the actions, run first (execute is now run), and shows what plan, metadata, model, parameters and constraints answer; Result shows the rows of the last run, which the other actions no longer replace. Parameters shows the parameters λORM says the query asks for (it still completes the data, but no longer switches to the tab Data).
