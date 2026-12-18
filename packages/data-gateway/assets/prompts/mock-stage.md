---
title: Create a stage with sample data
description: A stage with a single database that holds every entity, with sample rows in all of them, to try queries and applications without touching the real data
arguments:
  - name: name
    description: The name of the new stage
    required: true
  - name: dialect
    description: The dialect of its database (optional, the main one of the schema by default)
  - name: rows
    description: How many rows per entity, more or less (6 by default)
    default: "6"
tools: [schema_domain, schema_stages, schema_sources, schema_mappings, model_get, model_patch, command_preview, command_run, stage_import, orm_execute]
---
Create a stage named `{{name}}` with **one** source that holds every entity of the domain, and about {{rows}} sample rows in
each one.
{{#dialect}}
The dialect of its database: {{dialect}}.
{{/dialect}}
{{^dialect}}
The dialect of its database: the one most entities use today.
{{/dialect}}

**Never write in another stage.** In `orm_execute` and `orm_plan` the stage goes inside `options`
(`options: { "stage": "{{name}}" }`); without it the query runs on the default stage. Before the first write, check with
`orm_plan` that the `source` it answers is the new one.

## 1. The stage

1. `schema_stages` and `schema_sources`: what there is. `schema_mappings`, `schema_domain` and `model_get` are megabytes in a
   large schema: ask `schema_mappings` for one entity (`mapping` and `entity`), and the other two only if you can keep the
   answer in a file and read it by parts; if not, go entity by entity with `schema_describe`. If `{{name}}` already exists, stop and
   ask.
2. You need an empty database (or an empty schema in one) and the variable with its connection. You can't create them: ask
   the person for the name of the variable, never for its value.
3. With `model_patch`: a mapping with every entity (it can extend the one there is; an entity stored in a document database
   needs its table here), the source and the stage. Two entities can't share a table.
4. `command_preview` of `push` for the stage `{{name}}`. Check that it only creates, and only in the new source; show it and
   wait for an OK; then `command_run` with its `previewId`.

## 2. The data

Generate it. Copy from another stage only if the person asks: its rows may be personal data.

- Work from `schema_describe` (or `schema_domain` in a file): types, lengths, required fields, enums, constraints (`orm_constraints`), relations.
- Values that make sense for the name of the property and its type: an email, a phone with its country code, a city, an
  amount. Invented people and companies, with domains such as `example.com`.
- Ranges in order (a start before its end), totals that add up, statuses that agree with the dates, unique keys without
  repeats, ids of the type of their column.
- A relation takes the key of a row that exists in the sample. Use every value of the enums that matter, so each screen has
  something to show.

Load it with `stage_import`: `{ "stage": "{{name}}", "data": { "entities": [{ "entity": "...", "rows": [...] }] } }`, the
composite children inside their parent's rows. It sorts the entities, cuts the cycles of optional relations and replaces the
generated ids. Start with a few related entities; then the rest by groups, each after the groups it refers to. When a row is
refused, fix how you generate it, not only that row.

## 3. Check

Count the rows of every entity in the stage `{{name}}`: none empty. Run two or three queries with `include` across the main
relations. End with the number of entities and rows, what you changed in the model, and any entity left empty with its
reason.
