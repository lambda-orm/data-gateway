# MCP

!!! tip "AI agents"
    How to connect an agent, every tool, the roles and users of the agents and the sessions: [AI](../ai/index.md).

The gateway is a [Model Context Protocol](https://modelcontextprotocol.io) server, so AI agents (Claude Code and any
MCP client) can explore the domain and query the data with λORM's language. There is **one MCP server per schema**
(`/iot/v1/mcp`): its tools describe that schema's domain, and each version is registered as a separate server in the
client (`iot-v1`, `iot-v2`).

```sh
claude mcp add --transport http iot-v1 http://localhost:8081/iot/v1/mcp --header "X-Api-Key: $KEY"
```

With a single schema at the root: `http://localhost:8081/mcp`.

## Tools

One tool per operation of the schema, **writes included**: an agent can do what an application does, **if its
credential allows it**. The descriptions and input schemas are generated when the schema starts and carry its domain
(entities, properties, relations, enums), so the model knows what to query without a previous call.

| Tool | What it does | Arguments | REST equivalent | Permission | Hint |
| --- | --- | --- | --- | --- | --- |
| `orm_execute` | runs a query (a select, or an insert/update/delete if its role writes) | `query`, `data?`, `options?` | `POST /execute` | `read` (selects) or `write`, by entity | read only with `read`; destructive with `write` |
| `orm_execute_script` | runs a 3xpr script (several queries, logic) | `script`, `data?`, `options?` | `POST /script` | `script` | destructive |
| `orm_call` | calls a procedure or function the schema declares | `name`, `parameters?`, `options?` | `POST /call/{name}` | `call` | destructive |
| `transaction_begin` | opens an interactive transaction (its id goes in the argument `transaction`) | `stage?`, `view?` | `POST /transactions` | `transaction` | writes (`transactions.enabled`) |
| `transaction_commit` | commits an interactive transaction | `id` | `POST /transactions/{id}/commit` | `transaction` | destructive (`transactions.enabled`) |
| `transaction_rollback` | rolls an interactive transaction back | `id` | `POST /transactions/{id}/rollback` | `transaction` | writes (`transactions.enabled`) |
| `orm_execute_queued` | runs a query in the background and sends its result to a topic (not available yet) | `topic`, `query`, `data?`, `chunk?`, `options?` | `POST /execute-queued` | `queue` | destructive |
| `orm_plan` | the sentences a query would run, by source | `query`, `options?` | `POST /plan` | `read` | read only |
| `orm_metadata` | where each field of a query is read and written | `query` | `POST /metadata` | `metadata.read` | read only |
| `orm_model` | the shape of the result of a query: its fields and their types | `query` | `POST /model` | `read` | read only |
| `orm_parameters` | the parameters a query takes, with their types | `query` | `POST /parameters` | `read` | read only |
| `orm_constraints` | the constraints a query checks before it writes | `query` | `POST /constraints` | `read` | read only |
| `queries_list` | the named queries of the projects | — | `GET /queries` | `read` | read only |
| `query_[<namespace>__]<query>` | one tool per named query, its parameters as arguments | the parameters of the query | `POST /queries/{name}` | `read` (or `write` if it writes) | read only, or destructive |
| `schema_get` | the whole schema | — | `GET /schema` | `read` | read only |
| `schema_version` | the version of the schema | — | `GET /schema/version` | `read` | read only |
| `schema_domain` | the whole domain (large) | — | `GET /domain` | `read` | read only |
| `schema_entities` | the entities of the domain, or one of them | `entity?` | `GET /entities[/{entity}]` | `read` | read only |
| `schema_enums` | the enums of the domain, or one of them | `enum?` | `GET /enums[/{enum}]` | `read` | read only |
| `schema_sources` | the sources of the schema, with their name and dialect | `source?` | `GET /sources[/{source}]` | `read` | read only |
| `schema_mappings` | the mappings: from entities to tables and columns | `mapping?`, `entity?` | `GET /mappings…` | `read` | read only |
| `schema_views` | the views of the schema | — | `GET /views` | `read` | read only |
| `schema_stages` | the stages of the schema, with their sources | `stage?` | `GET /stages[/{stage}]` | `read` | read only |
| `schema_typings` | the TypeScript types of the domain | — | `GET /typings` | `read` | read only |
| `schema_search` | entities, properties and relations by part of their name | `text` | `GET /search?q=` | `read` | read only |
| `schema_describe` | up to 30 entities in a compact form: their properties and their relations | `entities` | `GET /describe?entities=` | `read` | read only |
| `export_storages` | the storages where the rows of a query can be left | — | `GET /exports` | `export` | read only |
| `export_query` | runs a query and leaves its rows in files of a storage; it answers when it ends | `query`, `to`, `data?`, `options?`, `name?`, `split?`, `encrypt?`, `compression?` | `POST /exports` (it answers when it ends) | `export`, `read` | writes (`mcp.workWrites`) |
| `backup_list` | the backups of a source and where they go | `source` | `GET /sources/{source}/backups` | `backup` | read only |
| `backup_get` | how a backup or a restore goes | `source`, `id`, `kind?` | `GET /sources/{source}/backups/{id}` | `backup` | read only |
| `backup_start` | starts the backup of a source, and answers at once with its id | `source`, `objects?`, `encrypt?`, `compression?` | `POST /sources/{source}/backups` | `backup` | writes (`mcp.workWrites`) |
| `backup_stop` | stops a backup, keeping what it finished | `source`, `id` | `POST /sources/{source}/backups/{id}/stop` | `backup` | writes (`mcp.workWrites`) |
| `backup_resume` | goes on with a stopped backup | `source`, `id` | `POST /sources/{source}/backups/{id}/resume` | `backup` | writes (`mcp.workWrites`) |
| `backup_cancel` | stops a backup and deletes what it wrote, or cancels a restore | `source`, `id`, `kind?` | `POST /sources/{source}/backups/{id}/cancel` | `backup` | writes (`mcp.workWrites`) |
| `backup_restore` | restores a backup in its source, or in another of the same dialect | `source`, `id`, `target?`, `replace?`, `objects?` | `POST /sources/{source}/backups/{id}/restore` | `restore` | destructive (`mcp.workWrites`) |
| `backup_delete` | deletes a backup of a source | `source`, `id` | `DELETE /sources/{source}/backups/{id}` | `backup`, `destructive` | destructive (`mcp.workWrites`) |
| `stage_backup_list` | the backups of a whole stage | `stage` | `GET /stages/{stage}/backups` | `backup` | read only |
| `stage_backup_get` | how the backup of a stage goes, with each of its sources | `stage`, `id` | `GET /stages/{stage}/backups/{id}` | `backup` | read only |
| `stage_backup_start` | starts the backup of all the sources of a stage in parallel, with the same id | `stage`, `encrypt?`, `compression?` | `POST /stages/{stage}/backups` | `backup` | writes (`mcp.workWrites`) |
| `stage_backup_stop` | stops the backup of a stage, keeping what each source finished | `stage`, `id` | `POST /stages/{stage}/backups/{id}/stop` | `backup` | writes (`mcp.workWrites`) |
| `stage_backup_resume` | goes on with the sources of the backup of a stage that aren't completed | `stage`, `id` | `POST /stages/{stage}/backups/{id}/resume` | `backup` | writes (`mcp.workWrites`) |
| `stage_backup_cancel` | cancels the backup of a stage; nothing is kept | `stage`, `id` | `POST /stages/{stage}/backups/{id}/cancel` | `backup` | writes (`mcp.workWrites`) |
| `stage_backup_delete` | deletes the backup of a stage, of all its sources | `stage`, `id` | `DELETE /stages/{stage}/backups/{id}` | `backup`, `destructive` | destructive (`mcp.workWrites`) |
| `stage_exists` | whether a stage's databases exist | `stage` | `GET /stages/{stage}/exists` | `read` | read only |
| `stage_export` | every row of a stage | `stage` | `GET /stages/{stage}/export` | `stage.export` | read only |
| `stage_import` | loads rows into a stage | `stage`, `data` | `POST /stages/{stage}/import` | `stage.import` | destructive |
| `gateway_version` | the version of the gateway | — | `GET /version` | `read` | read only |
| `gateway_health` | the health of the gateway | — | `GET /health` | `read` | read only |
| `gateway_ping` | checks that the gateway answers | — | `GET /ping` | `read` | read only |
| `gateway_whoami` | who the credential is: its user, roles, permissions, view and stage | — | `GET /whoami` | `read` | read only |
| `admin_schema_get` | the `lambdaORM.yaml` of a schema, and its version | — | `GET /admin/workspaces/{route}/schema` | `config.read` | read only |
| `admin_validate` | validates the text of a `lambdaORM.yaml` without writing it: its errors and warnings | `text` | `POST /admin/validate` | `config.read` | read only |

The `admin_*` tools are those of the MCP of `management` ([Tools](../ai/Tools.md#management)), and the tools of work of a schema (the workbench, the model, projects, commands) are in [Tools](../ai/Tools.md).

- **`tools/list` shows a user only the tools it can use.** Without `script`, `orm_execute_script` doesn't
  appear; when its role writes nothing, `orm_execute` is described as "read-only queries with this credential".
- The hints (`readOnlyHint`, `destructiveHint`) don't block anything: they tell the client which tools change data,
  so it can ask for confirmation. What blocks is the [role and its actions](Security.md#permissions).
- The same rules as REST: `orm_execute_script` fails if scripts are disabled; `orm_execute_queued`, if the schema has
  no queue.
- `mcp.tools.include` / `exclude` (global or per schema) restrict the list further, for example
  `exclude: [ orm_execute_script, stage_import ]` (or `query_[<namespace>__]<query>`).
- The descriptions and the resources carry the domain **of the [role](Security.md#views) of who calls** (its role of λORM): an agent is not told of what it can't see.
- `options` of `orm_execute` and `orm_plan` are those of REST: `includeNull` and `includeEmpty` keep the
  properties that are `null`, `""` or `[]` ([REST](Rest.md#execute)); `view` and `context` as in
  [Security](Security.md#choice).

### Named queries and curated tools {#named-queries}

Each [named query](Rest.md#named-queries) of the schema is a tool
`query_[<namespace>__]<query>`: its description, its parameters as typed arguments and what it returns. An agent calls
a curated query instead of writing one.

- **The name of the tool** is the one the signature of the query says, its dot as `__` (a tool name has no dot):
  `Northwind.customersOf` is `query_Northwind__customersOf`, and a global `customersOf` is `query_customersOf` (λORM 7; in 7.x, `query_<project>__<query>`).
- The scripts of the projects (`type: script`) are not tools yet.

```yaml
mcp:
  freeQueries: false      # without orm_execute, orm_execute_script, orm_execute_queued nor orm_plan
orm:
  schemas:
    - path: shop
      mcp: { freeQueries: false }                         # or per schema
      queries:
        Northwind.customersOf: { maxRows: 100, timeout: 5s }  # the limits of a query
```

With `freeQueries: false` an agent has only the named queries and the tools of the schema (`schema_*`): what it can
run is what the schema declares. The tools are listed in the role of who calls, and a query that writes only to a
role that writes.

### Large schemas

When the domain doesn't fit in the description of `orm_execute` (Ilusor's Cloud: 192 entities, 389 KB as JSON), the
description gives the names of the entities and points to two tools, so the model reads only what it needs:

- `schema_search { text }`: the entities, properties and relations whose name contains the text, one line each
  (`Products.cat` → `Products.categoryId: integer`, `Products.category → Categories`); with no match, the closest
  names (`Prodcts` → `products`, `Products`, `product`).
- `schema_describe { entities }`: up to 30 entities in two lines each, their properties and their relations; a name
  it doesn't know comes in `notFound` with the closest ones.

## Results and errors

- A result is `{ content: [{ type: "text", text: <JSON> }] }`, with `structuredContent` too when it is small.
- **Row limit (`mcp.maxRows`, default 500).** When `orm_execute` or `orm_execute_script` answer a longer list, it is
  cut and the model is told how to ask for less:

  ```json
  { "rows": [ "…500 rows…" ], "truncated": true, "returned": 500, "total": 18234,
    "hint": "The result was cut to 500 rows. Use .page(1, 500) (or a smaller page), aggregate with map/count, or filter the query more." }
  ```

  `orm_execute` reads a read in streaming and stops at `mcp.maxRows + 1` rows, without reading the
  rest: `total` is then what it read, with `atLeast: true` (the result has at least that many).

  ```json
  { "rows": [ "…500 rows…" ], "truncated": true, "returned": 500, "total": 501, "atLeast": true,
    "hint": "The result has more than 500 rows and was cut to 500. Use .page(1, 500) (or a smaller page), aggregate with map/count, or filter the query more." }
  ```

  A write, a query across sources and `orm_execute_script` are cut after they ran, with their whole `total`. It
  applies only to MCP: it protects the model's context. The database is protected by the `maxRows` of the
  [role](Security.md#roles), its `maxBytes` and `server.timeout`.
- A read over the `maxRows` of the role is `TooManyRowsError` (`isError: true`, with
  `details: { entity, maxRows }` and how to ask for less).
- An error of λORM (syntax, an unknown entity, a constraint, a disabled script) or a missing action or access answers
  `isError: true` with the message, so the model can read it and correct the query.
- The error also comes in `structuredContent`: `{ error, status, code?, message, suggestions?, details? }`, the status and the
  database code REST would answer, and for a name that doesn't exist the closest ones.

## Resources

| URI | Content |
| --- | --- |
| `lambdaorm://guide/expressions` | a short guide of the query language (Markdown), to give the model context |
| `lambdaorm://schema/domain` | the whole domain of the schema, JSON |
| `lambdaorm://entities/{entity}` | one entity (template) |

## What an agent can do

An agent's writes can [wait for a person](Security.md#approvals) (`mcp.approval: writes`): the tool
answers at once that the write is pending, and `approval_status` tells, later, whether it was approved and its result.


There is no read-only mode of the transport: what an agent can do is decided by **the roles of its user**. An
agent that only queries gets a user whose role of λORM only reads, without actions: it can run selects but not write,
run scripts, queue or import, by any transport. Besides: `schemas[].transports` to keep a schema out of MCP, `mcp.tools.exclude`, the hints,
and the permissions of the database user (the guarantee underneath). Every write an agent makes is
[audited](Security.md#audit) with the name of its user and `"transport": "mcpHttp"`.

## Transports

### mcpHttp

| Route | Protocol |
| --- | --- |
| `POST/GET/DELETE {basePath}/{schema}/mcp` | Streamable HTTP: Claude Code `--transport http` and current clients |
| `GET {basePath}/{schema}/sse` + `POST {basePath}/{schema}/messages?sessionId=<id>` | HTTP+SSE (deprecated), with `legacySse: true` |
| `GET {basePath}/status` | the state of the transport, the schemas and the open SSE sessions |

Streamable HTTP is stateless by default (`stateful: false`): each `POST` stands alone and any replica answers it.
With `stateful: true` the server is meant to keep a session per client (`Mcp-Session-Id`, up to `maxConnections`),
which needs session affinity with several replicas, as HTTP+SSE does: it is not available yet. The credential goes in
every request.

### mcpWebSocket

An upgrade at `{basePath}/{schema}/mcp` with the subprotocol `mcp`, authenticated in the handshake (a browser sends
the credential in the subprotocols, as in the [WebSocket API](Transports.md#websocket)); JSON-RPC 2.0 messages with the
MCP methods (`initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, …). It is not a
standard MCP transport: it is offered for clients and gateways that support it on their own. Its AsyncAPI document is
at `GET {basePath}/asyncapi` (and `/asyncapi.json`).

```json
→ { "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "orm_execute", "arguments": { "query": "Products.filter(p => p.price > 50).map(p => p.name)" } } }
← { "jsonrpc": "2.0", "id": 1, "result": { "content": [ { "type": "text", "text": "[\"Côte de Blaye\", \"Thüringer Rostbratwurst\"]" } ] } }
```
