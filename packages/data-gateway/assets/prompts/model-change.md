---
title: Propose a change of the model
description: Designs a change of the domain, says what it touches, the changes of the databases and the data it needs; applies nothing without an OK
arguments:
  - name: change
    description: What should change, in plain words
    required: true
tools: [schema_search, schema_describe, model_get, model_references]
---
Design this change of the model of this schema, and **don't apply it**:

{{change}}

1. Read what there is: `schema_search` and `schema_describe` for the entities near the change, and `model_get` for how the
   file is written (its names, its abstract entities, its comments). `lambdaorm://guide/schema` explains the file.
   What is asked may already exist under another name: say so.
2. Design it the way the model already does things: the same naming, the same kind of key, the same base entities, a
   description on everything new, `length` on texts, an enum when the values are a closed list.
3. See what it touches: `model_references` of each element renamed or removed (relations, mappings, indexes, views), and
   the saved queries that use it (`queries_list`, `workbench_list`).
4. Look at the data when the change depends on it, with `orm_execute`: a field that becomes required and has empty rows,
   a shorter length, a new unique key with repeated values, a new relation with orphans.

Answer with:

- **The change**, as the list of `model_patch` calls that would make it, in order.
- **What it touches**: queries, views, mappings and code that stop working or must be reviewed.
- **The databases**: the tables and columns it creates, changes or drops, and what loses data. This is what you expect,
  not a preview: `command_preview` of `push` shows the real DDL only once the model has changed.
- **The data**: what must be filled or cleaned, and whether that goes before or after.
- **What you are not sure about**, and the alternative you left out with its reason.

Then stop. Only when a person says yes to this proposal: the `model_patch` calls one by one, then `command_preview` of
`push` for them to read. The `command_run` needs its own yes.
