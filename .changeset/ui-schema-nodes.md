---
'@lambdaorm/ui': minor
---

What its host adds inside each schema of a connection: `schemaAdministration` of a connection of the `Workspace` (and
`schemaNodes` of the `Explorer`), nodes after its projects, as those of `administration` (one with children unfolds, one
without opens). The IDE puts there the Security of each schema: its roles and its permissions
(`docs/DATA_GATEWAY_AUTHORIZATION.md`).

The domain of a schema in the explorer says the view of λORM of the credential there when it is not `default`:
**domain (sales)** (its whoami, read when the schema unfolds and again on Refresh).

A mapping of the explorer opens its view (`MappingView`): a tab with its entities, each with its table and, unfolded,
its properties with their columns and types (a filter by entity, table, property or column); another with the diagram
of its tables, a column by property that says the property it maps. **Edit** opens its form. `QueryApiPort.mapping`
reads it as λORM completes it (`GET /{schema}/mappings/{name}`).
