---
title: Explain an entity
description: What an entity is, its fields, its relations both ways, its rules and what its data looks like, in plain words
arguments:
  - name: entity
    description: The entity (or a word to find it)
    required: true
tools: [schema_search, schema_describe, orm_execute]
---
Explain this entity of the schema to someone who doesn't know it: {{entity}}

1. If there is no entity with exactly that name, find it with `schema_search` and say which one you took.
2. `schema_describe` it: its key, its properties, its relations. Then look the other way, at the entities that point to
   it: its `[]` relations, and what `schema_search` finds by its name.
3. Its rules: `orm_constraints` for what a write checks, `schema_enums` for the values of its enums.
4. Its data, with small `orm_execute` queries: how many rows, how many by status or type, the oldest and the newest if
   it has dates,
   and 3 rows with only the fields that matter. Leave personal data out of the examples.

Then write, in this order:

- **What it is**, in one or two sentences a person of the business would understand.
- **The fields that matter**, grouped by meaning (identity, status, amounts, dates), not the whole list. Name the audit
  or technical ones in one line.
- **How it is connected**: what it belongs to, what belongs to it, and what can't exist without it.
- **Its rules**: required fields, enums with what each value means, constraints.
- **What the data says**: the counts, and anything odd (a field always empty, a status nobody uses).
- **Two or three queries** to work with it, that you ran.

Tell apart what the model says from what you deduce from the names or the data.
