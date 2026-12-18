---
title: Write the query of each case
description: For each folder of the workbench with a diagram and no query, writes, checks and saves a query with its main relations and its significant fields
arguments:
  - name: folder
    description: Only the cases in this folder of the workbench (optional, all by default)
tools: [schema_describe, orm_plan, orm_execute, workbench_list, workbench_get, workbench_save]
---
Each case of this schema is a folder of the workbench with a diagram. Write a query for each case that has none, so that a
person sees the case with its data.
{{#folder}}
Only the cases in this folder and the ones inside it: {{folder}}
{{/folder}}

1. `workbench_list`: the folders with a diagram, and which of them already have a query. Leave those as they are.
2. For each case, `workbench_get` its diagram and `schema_describe` its entities. Pick the **root**: the entity the others
   hang from, the one a person would name the case after.
3. Write `Root.include(p => [...]).map(p => ({ ... }))`:
   - its main relations, one or two levels, not every relation the model has;
   - only the fields a person looks at: numbers, names, statuses, dates, amounts. No audit columns, no JSON documents, no
     personal data that the case doesn't need;
   - the `map` of a child keeps its key to the parent, or its rows can't be put under it;
   - sorted by number or date when there is one, the newest first.
4. Run each one with `orm_execute` and `.page(1, 3)`. With no rows, check it with `orm_plan`, and say it was not seen with
   data.
5. Save each one that works with `workbench_save` in the folder of its case: `kind: "query"`, `mode: "query"`, a name that
   says what it shows, and a description in one sentence.

End with a table: the case, its query, its root, and whether it ran with rows, ran with none, or failed and why.
