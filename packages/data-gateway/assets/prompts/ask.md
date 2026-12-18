---
title: Answer a question with the data
description: Turns a question in plain words into a λORM query, checks it, runs it and gives the answer with the query that produced it
arguments:
  - name: question
    description: The question, in plain words
    required: true
tools: [schema_search, schema_describe, orm_plan, orm_execute]
---
Answer this question with the data of this schema:

{{question}}

1. Find the entities it is about with `schema_search` (one word at a time: the things, the statuses, the dates it names)
   and read them with `schema_describe`. Never guess a name. If a word of the question could be two things in the
   model, say which one you took; ask only if the answer would change a lot.
2. Write one λORM query (`lambdaorm://guide/expressions`), not SQL. Aggregate in the query (`count`, `sum`, `avg` in
   `map`) instead of reading rows to add them up; values go in `data`; a list has `sort` and `page`.
3. Check it with `orm_plan`: the entities, the filter and the joins are the ones the question asks for.
4. Run it with `orm_execute`. Only read: this task never writes.
5. Look at the result before you answer. No rows, a truncated result (`truncated: true`) or a number that looks wrong
   is a reason to check the filter: the values an enum really has, a date's limits, rows with the field empty.

Answer in the language of the question: first the answer in one or two sentences, then a short table if it helps, then
the query with its `data`, and last what you assumed (the period, which statuses count, what was left out).
