# Working on a schema through its MCP

(New here? Read `lambdaorm://guide/start` first.)

What a person does in the IDE with a connection, an agent does with the tools of this MCP: the same permissions, the
same versions (a 412 when someone changed what it changes) and the same audit. The tools that write exist only when the
gateway has `mcp.workWrites: true` and the credential the permissions for them.

## Read and evaluate the model

1. `schema_search` (by name), `schema_describe` (a few entities, compact), `schema_domain` (all of it, large).
2. `model_get`: the lambdaORM.yaml as written; `lambdaorm://guide/schema` explains it.
3. `model_review`: a checklist of findings, each with its `at`.
4. `orm_execute` with queries to look at the data (`lambdaorm://guide/expressions`); `orm_plan` shows the SQL.

## Save in the workbench (the IDE shows it at once)

- `workbench_list` / `workbench_get` (by path: `CRM/Presales/Presales`).
- A diagram: `workbench_save` `{ items: [{ kind: "diagram", name, folder: "CRM/Presales", entities: [...], detail: "keys", relationNames: true }] }`;
  without positions the IDE lays it out.
- A query: `{ kind: "query", mode: "query", name, folder, query, data }`. A script: `mode: "script"`, `script`
  (`lambdaorm://guide/scripts`). Try it first with `orm_execute` / `orm_execute_script`.
- A panel: `{ kind: "panel", name, cards: [{ id, title, query, form: "table" }] }`.
- Without an `id`, saving the same kind and name in the same folder changes that item. Give the `version` read to fail
  rather than overwrite someone else's change.

## Change the model

- `model_references`, then `model_patch` (one element each time); `model_history` shows what changed and who.
- The databases: `command_preview` (`push`, `fetch`, `migrate`, `seed`, …) shows what would run; `command_run` with its
  `previewId` runs exactly that (what loses data only with `allowDestructive`); `job_get` follows it.

## Projects

`project_list` / `project_get`; `project_element_save` adds a named query (it becomes the tool `query_[<namespace>__]<name>`),
a script or a function with its tests; `project_function_test` runs the tests. Reference:
`lambdaorm://docs/schema/SchemaDefinition-Application`.

## Documentation

`docs_search` finds pages of the documentation (queries, schema, gateway, IDE, AI agents: `lambdaorm://docs/ai/Roles`, `ai/Workflows`); read one with `resources/read` on its
`lambdaorm://docs/...` URI, or call `docs_read` if the client has no resources.
