---
'@lambdaorm/ui': patch
---

The query of a project: its body completes the model (entities, properties, relations, clauses, functions, the parameters of its signature) and loads the schema's typings; its tab Run executes it by its name (POST /{schema}/queries/{name}) with its parameters and a view; its signature warns, before saving, of what λORM 7 refuses (a result type, a namespace that is an entity, an enum or orm, unknown types).
