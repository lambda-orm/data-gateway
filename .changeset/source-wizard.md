---
"@lambdaorm/ui": minor
---

A wizard in the sources of a schema takes entities from a database, step by step in a tab (the source or a new connection, its tables, their columns, the changes of the `lambdaORM.yaml`). `AdminApiPort` has `wizardStructure` and `wizardPreview`. The structure of a source is read as the gateway in Rust answers it.

In the form of a connection each field can come from a variable of its own (`${ }`), its value kept in the `.env`.
