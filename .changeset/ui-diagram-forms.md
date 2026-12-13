---
"@lambdaorm/ui": minor
---

The bar of a diagram of entities: its filters (entities and properties) in the form of a **Filter** icon, applied by
its **Apply** (a dot on the icon while one is applied); **show** and the names of the relations in the form of an
**Options** icon. A box selected in a saved diagram opens a panel on its right to choose the fields it shows, kept with
the diagram by entity (`SavedDiagram.hiddenFields`, `DomainDiagram` `hiddenFields`/`onHiddenFieldsChange`). Each row
of a box shows the icon of the kind of its type (`TypeIcon`, `typeKind`: string, number, boolean, date, json, enum,
key) with the whole type as its tooltip, instead of `string(80)`; the diagram of a mapping says the column as text.
