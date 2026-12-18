---
title: Start working on this schema
description: What λORM and the gateway are, the first calls, the query language and where the rest is (lambdaorm://guide/start), with the entities of this schema and, if given, the task
arguments:
  - name: task
    description: What the agent has to do (optional)
---
{{>guide/start}}

---

{{entities}}

{{#task}}
Your task: {{task}}

Follow the guide above: find the names with schema_search / schema_describe, check queries with orm_plan, and say what you ran and changed.
{{/task}}
{{^task}}
Read the guide above, call gateway_whoami, and say in a few lines what you can do here and what you need to know to start.
{{/task}}
