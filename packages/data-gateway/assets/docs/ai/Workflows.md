# Working with an agent

What a person does in the IDE, an agent does with the tools: the same permissions, the same versions (a `412` when
someone changed what it changes) and what it saves shows at once in the IDE. These are the usual jobs, with the role
each needs and the tools it uses. Ask in plain words; the agent finds the tools.

## Before anything

1. `gateway_whoami`: who it is, its roles and its permissions in the schema.
2. `docs_read lambdaorm://guide/start`, which leads to the others: `guide/expressions` for the queries, `guide/work` for the
   rest of the jobs.
3. `schema_search` / `schema_describe` for the entities of the job; `model_get` for the whole `lambdaORM.yaml`.

## Answer a question with the data

*"How many orders did each country have last month?"* — `agent-analyst`

- `schema_search "order"` → `schema_describe ["Orders", "Customers"]` → `orm_execute`
  `Orders.filter(p => p.orderDate >= from).map(p => ({ country: p.customer.country, orders: count(1) }))`, with
  `data: { from: "2026-11-01" }` (an aggregate in `map` groups by the rest: [Grouping](../queries/Grouping.md)).
- `orm_plan` shows the SQL when the result is surprising. A long result comes cut to `mcp.maxRows`: page or aggregate.
- Personal data comes masked; that is the point of the role.

## Evaluate a model

*"Review the model of CRM and tell me what is wrong"* — `agent-developer` (reads), `agent-modeler` (to fix)

1. `model_review`: findings with their place and severity — relations to entities or properties that don't exist,
   entities without a primary key, empty enums, properties without a description, texts without `length`, personal
   data not marked (`piiUnmarked`).
2. `model_get` and `schema_describe` to look further; `orm_execute` to see the data behind a doubt.
3. A report: what to change and why. With your OK, `model_patch` of each change (one element each time, rejected if it
   leaves the schema invalid), `model_references` before a rename or a removal, `model_history` after.

## Bring the databases in step

*"Push the change to the stage default"* — `agent-modeler`

1. `command_list`: the commands and stages it may run.
2. `command_preview { command: "push", stage: "default" }`: the sentences, what is destructive, a `previewId`.
3. Read them (or have the agent show them to you); then `command_run { command: "push", previewId }`, and `job_get`
   until it ends.
4. A preview that loses data (a dropped column, a `drop`) can't run with an agent role: it has no `destructive`. A person
   runs it, from the IDE ([Administration](../ide/Administration.md)).

The other commands the same way: `pull` / `introspect` to bring the structure of the databases into the model,
`migrate`, `seed`, `import`.

## Draw a diagram

*"Make a diagram of Installations with its relations in the folder ERP/Work orders"* — `agent-developer`

- `schema_describe` of the entities → `workbench_save`:

```json
{ "items": [ { "kind": "diagram", "name": "Installations", "folder": "ERP/Work orders",
               "entities": ["Installations", "Customers", "Locations", "WorkOrders"],
               "detail": "keys", "relationNames": true } ] }
```

- Without positions the IDE lays it out when it opens it. `detail`: `all`, `keys`, `pk` or `name`.

## Save a query or a script

*"Save a script that closes the expired opportunities"* — `agent-developer`

1. Try it inside a transaction: `transaction_begin` → `orm_execute_script` with its argument `transaction` →
   look at the result → `transaction_rollback`.
2. `workbench_save` `{ kind: "query", mode: "script", name, folder, script }` (a query: `mode: "query"`, `query`,
   `data`).
3. A person opens it in the IDE and runs it.

## Add a named query

*"Add a named query customersByCountry"* — `agent-developer`

- `orm_model` / `orm_parameters` / `orm_plan` to try it → `project_element_save` in a project → it becomes the tool
  `query_customersByCountry` (`query_<namespace>__customersByCountry` if its signature has a namespace), for this agent and every other one with access, and a REST route for
  applications. Functions are saved with their tests; `project_function_test` runs them.

## Tune a slow query

*"Why is the list of devices slow?"* — `agent-performance`

- `orm_plan` (the sentences by source) and `orm_metadata`; the trace of the request; `schema_mappings` and the
  indexes of the entity → a proposal (an index, a mapping, a source) → `model_patch` → `command_preview` of the `push`
  that creates the index → `command_run`.

## Decide what the agents see

*"Mark the personal data of the domain and make the analyst unable to see the vectors"* — `agent-security`

- `model_agents_view` if the schema has no view `agents` → `model_review` (`piiUnmarked`) → `model_patch` of each
  property (`pii: email`, `name`, `phone`, `id`…) → the properties to hide, `exclude: true` in the view `agents`
  ([Roles](Roles.md#the-view-agents)).

## Good practice

- **One agent, one role, one key**; the smallest role that does the job. `agent-admin` only while setting things up.
- **Ask for a report first**, a change after: "tell me what you would change" before "change it".
- **Read the preview** of every command before it runs, and keep `destructive` for people.
- **Watch it** in *Sessions* ([Sessions](Sessions.md)); cut it by disabling its key.
- **Keep the keys out of files**: an environment variable in the client (`${KEY}` in `.mcp.json`), a secret in the
  gateway's deployment.
- **Reconnect the client** (`/mcp` in Claude Code) after a change of its role or of the gateway: the list of tools is
  read when it connects.
