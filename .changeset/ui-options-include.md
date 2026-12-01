---
'@lambdaorm/ui': patch
---

The options of a query have "keep null" (`includeNull`) and "keep empty" (`includeEmpty`): λORM ≥ 5 leaves out of a read the properties null, "" or [], these keep them; also in the summary of the options.
