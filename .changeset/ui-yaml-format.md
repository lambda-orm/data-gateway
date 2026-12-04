---
'@lambdaorm/ui': minor
---

Format in the editors of YAML: while a YAML is edited (the lambdaORM.yaml, the file of a project, the application, the
Config of a mapping, a view or a role), its button **Format** (and Shift+Alt+F) writes it well: indented by two, each key
and item on its own line, a short list of scalars or a short object of scalars that is an item of a list kept in one
line; its comments, its order and its values kept (`formatYaml`, with `yaml`, a new dependency). `CodeEditor` takes
`formattable` and `locale`.

A schema that didn't start because of an error opens in the explorer as the others (from its files, its domain the one
its lambdaORM.yaml writes); what λORM found wrong is marked with ⚠ on the element and on the nodes above it, and its
form says it on the part where it is (`schemaProblemsOf`; `AppElementView` takes `problems`).
