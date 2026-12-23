---
"@lambdaorm/ui": minor
---

The actions in a tab of their own, each with a short explanation and its button, at their level: `SourceView` has a tab Actions (Compare, push, pull, drop, introspect, incorporate and the wizard); `CommandsPanel` with `stageName` is the panel of a stage (fetch, push, pull, drop, export, import, seed, migrations), and without it, that of the schema (test, build, version), with its `children` as the tab Information.

`SourceView` has the tabs Information (dialect, mapping, description and stages) and Connection, and the buttons of a form (`SchemaForms`) inside `SourceView` or `CommandsPanel` go in the header, next to the tabs.

Edit in the diagram of a `SourceView` (`canEditModel`) edits its model: entities and properties out, properties added, saved in one write (`patchSchemaAll`). `DomainDiagram` has `steady` (the boxes stay when one goes) and `removeLabel`.

`MappingView` takes `form` (the `SchemaForms` of the mapping), read and edited in place, in the place of `admin`, `writable` and `onEdit`; `MappingEditor` edits the tables and columns in a grid.

The view of a source has a tab List, before Diagram: the grid of its mapping, where entities and properties are also taken out and added.
