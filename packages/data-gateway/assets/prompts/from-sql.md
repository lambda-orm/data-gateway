---
title: Translate SQL to λORM
description: Turns a SQL statement into the λORM query that does the same, checks it against the SQL λORM would run and runs it if it only reads
arguments:
  - name: sql
    description: The SQL statement
    required: true
tools: [schema_search, schema_describe, schema_mappings, orm_plan]
---
Translate this SQL into a λORM query over the entities of this schema:

```sql
{{sql}}
```

1. Find which entity each table is, and which property each column is: the SQL has the names of the database, the query
   needs those of the domain. `schema_search` finds the ones with the same name and `schema_describe` gives the
   relations the joins go through. When a name is not enough, `schema_mappings` with `mapping` **and** `entity` pairs the
   names of one entity; without them it brings every mapping, and in a large schema that is megabytes.
2. Write the query (`lambdaorm://guide/expressions`):
   - a `JOIN` over a relation of the model is not written: navigate it (`p.customer.name`) or `include` it;
   - there is no `GROUP BY`: the fields of `map` next to an aggregate are the group; `HAVING` is `having`;
   - `LIMIT` / `OFFSET` is `page(number, size)`, from 1;
   - the literals of the SQL go in `data`, with a name.
3. Check it with `orm_plan` and compare its SQL with the original: the same tables, the same kind of join (an `INNER JOIN`
   drops the rows a `LEFT JOIN` keeps), the same filter, group and order. Say any difference that changes the result.
4. If it only reads, run it with `orm_execute` and a small `page`. If it writes, **don't run it**: give the query and
   what it would change.

When something can't be said in one query (a window, a `UNION`, a join with no relation in the model), say so and give
the closest way: a script (`lambdaorm://guide/scripts`), or the relation the model lacks.

Answer with the query, its `data`, a short table of what became what (table → entity, column → property), and the
differences you found.
