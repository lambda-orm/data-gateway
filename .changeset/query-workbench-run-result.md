---
'@lambdaorm/ui': patch
---

The query workbench: its tabs are Data, Options and Execute (it was Result). Execute reads run | result plan metadata model parameters constraints: run (execute is now run, and execute queued) executes and shows its rows in result; plan, metadata, model, parameters and constraints are views, each asks λORM when chosen, and result shows the rows of the last run again without running it. Parameters shows the parameters λORM says the query asks for (it still completes the data, but no longer switches to the tab Data).
