# Tools

The MCP of a schema has **73 tools** (one more for each named query), in families. **An agent sees only the
ones its credential may use**: the list it gets from `tools/list` depends on its roles and on the configuration of the
gateway. Every tool has an input schema, an output schema and examples, so the model knows what to send and what it
gets back.

The list is also in the IDE, *Administration › Security › Permissions*: each permission with the tools
it shows. Use it to decide what to give a role.

## Who sees a tool {#who-sees-a-tool}

A tool is listed when **all** of these hold:

1. **Its credential has one of its permissions** (*Permission*) in the schema: `read` and `write` come from the
   view of its role (it reads or writes some entity), the rest are the `actions` of its role
   ([Actions](../data-gateway/Security.md#permissions)). *Every credential*: `docs_search`, `docs_read`.
2. **The configuration offers it** (*Needs*):
    - `mcp.workWrites: true` for the tools of work that write (workbench, model, projects, `command_run`);
    - `freeQueries` (default `true`): with `false` the agent has no free queries, only the named ones and the schema;
    - `scripts.enabled`, `transactions.enabled` for scripts and transactions;
    - `mcp.tools.include` / `exclude` (global or per schema) narrow the list by name.
3. Then, when it is called, **the request is authorized** as any other: the action on that stage, the access of its view
   to each entity, its `maxRows`. A tool listed can still answer `403` for an entity or a stage its role doesn't have.

The hints `readOnlyHint` and `destructiveHint` tell the client which tools change data, so it can ask before; they
don't block anything.

## The tools of a schema

If your agent only queries, you need the first three families: query, look at a query, and read the schema.

### Query the data {#query}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `orm_execute` | runs a query (a select, or an insert/update/delete if its role writes) | `read`, `write` | yes | `freeQueries` |
| `orm_execute_script` | runs a 3xpr script (several queries, logic) | `script` | yes | `freeQueries`, `scripts.enabled` |
| `orm_call` | calls a procedure or function the schema declares | `call` | yes |  |
| `transaction_begin` | opens an interactive transaction (its id goes in the argument `transaction`) | `transaction` | yes | `freeQueries`, `transactions.enabled` |
| `transaction_commit` | commits an interactive transaction | `transaction` | yes | `freeQueries`, `transactions.enabled` |
| `transaction_rollback` | rolls an interactive transaction back | `transaction` | yes | `freeQueries`, `transactions.enabled` |
| `queries_list` | the named queries of the projects | `read` |  |  |
| `query_[<namespace>__]<name>` | one tool per named query, its parameters as arguments | `read`, `write` |  | a named query |

### Look at a query without running it {#review}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `orm_plan` | the sentences a query would run, by source | `read` |  | `freeQueries` |
| `orm_metadata` | where each field of a query is read and written | `metadata.read` |  |  |
| `orm_model` | the shape of the result of a query: its fields and their types | `read` |  |  |
| `orm_parameters` | the parameters a query takes, with their types | `read` |  |  |
| `orm_constraints` | the constraints a query checks before it writes | `read` |  |  |

### Read the schema {#schema}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `schema_search` | entities, properties and relations by part of their name | `read` |  |  |
| `schema_describe` | up to 30 entities in a compact form: their properties and their relations | `read` |  |  |
| `schema_entities` | the entities of the domain, or one of them | `read` |  |  |
| `schema_domain` | the whole domain (large) | `read` |  |  |
| `schema_get` | the whole schema | `read` |  |  |
| `schema_typings` | the TypeScript types of the domain | `read` |  |  |
| `schema_enums` | the enums of the domain, or one of them | `read` |  |  |
| `schema_sources` | the sources of the schema, with their name and dialect | `read` |  |  |
| `schema_mappings` | the mappings: from entities to tables and columns | `read` |  |  |
| `schema_views` | the views of the schema | `read` |  |  |
| `schema_stages` | the stages of the schema, with their sources | `read` |  |  |
| `schema_version` | the version of the schema | `read` |  |  |

### Stages {#stages}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `stage_exists` | whether a stage's databases exist | `read` |  |  |
| `stage_export` | every row of a stage | `stage.export` |  |  |
| `stage_import` | loads rows into a stage | `stage.import` | yes |  |

### The rows of a query to files {#exports}

| Tool | What it does | Permission | Writes | Needs |
| --- | --- | --- | --- | --- |
| `export_storages` | the storages where the rows of a query can be left | `export` |  |  |
| `export_query` | runs a query and leaves its rows in files of a storage; it answers when it ends | `export` and `read` | yes | `mcp.workWrites` |

### Backups {#backups}

Of a source that says where they go ([Backups](../data-gateway/Rest.md#backups)). They run in the gateway: the
tool answers at once, and `backup_get` says how it goes. An [encrypted](../data-gateway/Rest.md#backup-encryption) backup is
restored by a person, in the IDE or by REST: no tool takes a private key.

| Tool | What it does | Permission | Writes | Needs |
| --- | --- | --- | --- | --- |
| `backup_list` | the backups of a source and where they go | `backup` |  |  |
| `backup_get` | how a backup or a restore goes | `backup` |  |  |
| `backup_start` | starts the backup of a source, and answers at once with its id | `backup` | yes | `mcp.workWrites` |
| `backup_stop` | stops a backup, keeping what it finished | `backup` | yes | `mcp.workWrites` |
| `backup_resume` | goes on with a stopped backup | `backup` | yes | `mcp.workWrites` |
| `backup_cancel` | stops a backup and deletes what it wrote, or cancels a restore | `backup` (of a restore, `restore`) | yes | `mcp.workWrites` |
| `backup_restore` | restores a backup in its source, or in another of the same dialect | `restore`; with `replace`, also `destructive` | yes | `mcp.workWrites` |
| `backup_delete` | deletes a backup of a source | `backup` and `destructive` | yes | `mcp.workWrites` |
| `stage_backup_list` | the backups of a whole stage | `backup` |  |  |
| `stage_backup_get` | how the backup of a stage goes, with each of its sources | `backup` |  |  |
| `stage_backup_start` | starts the backup of all the sources of a stage in parallel, with the same id | `backup` | yes | `mcp.workWrites` |
| `stage_backup_stop` | stops the backup of a stage, keeping what each source finished | `backup` | yes | `mcp.workWrites` |
| `stage_backup_resume` | goes on with the sources of the backup of a stage that aren't completed | `backup` | yes | `mcp.workWrites` |
| `stage_backup_cancel` | cancels the backup of a stage; nothing is kept | `backup` | yes | `mcp.workWrites` |
| `stage_backup_delete` | deletes the backup of a stage, of all its sources | `backup` and `destructive` | yes | `mcp.workWrites` |

### The gateway {#gateway}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `gateway_whoami` | who the credential is: its user, roles, permissions, view and stage | `read` |  |  |
| `gateway_ping` | checks that the gateway answers | `read` |  |  |
| `gateway_version` | the version of the gateway | `read` |  |  |
| `gateway_health` | the health of the gateway | `read` |  |  |

### The documentation {#docs}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `docs_search` | searches the guides and the documentation | every credential |  |  |
| `docs_read` | reads a page of the guides or of the documentation | every credential |  |  |

### The workbench {#workbench}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `workbench_list` | the items of the workbench: queries, scripts, diagrams, dashboards, folders | `read`, `workbench.write` |  |  |
| `workbench_get` | one item of the workbench, by id or path (`CRM/Presales/Orders`) | `read`, `workbench.write` |  |  |
| `workbench_save` | creates or changes items; the IDE shows them at once | `workbench.write` | yes | `mcp.workWrites` |
| `workbench_remove` | removes items (a folder with what it has) | `workbench.write` | yes | `mcp.workWrites` |

### The model (lambdaORM.yaml) {#model}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `model_get` | the `lambdaORM.yaml` as written, and its version | `config.read`, `domain.read`, `infrastructure.read`, `application.read` |  |  |
| `model_references` | where an element is named (before a rename or removal) | `config.read`, `domain.read`, `infrastructure.read`, `application.read` |  |  |
| `model_review` | findings of the domain, each with its place and severity | `read`, `config.read`, `domain.read` |  |  |
| `model_validate` | validates a `lambdaORM.yaml` without saving it | `config.read` |  |  |
| `model_history` | who changed what in the schema, and when | `config.read` |  |  |
| `model_patch` | one change of one element (`set`, `add`, `remove`, `rename`); not saved if invalid | `domain.write`, `infrastructure.write`, `application.write`, `config.write` | yes | `mcp.workWrites` |
| `model_agents_view` | adds the view `agents` ([Roles](Roles.md#the-view-agents)) | `infrastructure.write` | yes | `mcp.workWrites` |

### Projects {#projects}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `project_list` | the projects of the schema | `config.read`, `application.read` |  |  |
| `project_get` | a project and its elements | `config.read`, `application.read` |  |  |
| `project_create` | creates a project | `application.write` | yes | `mcp.workWrites` |
| `project_element_save` | creates or changes a named query, script or function, with its tests | `application.write` | yes | `mcp.workWrites` |
| `project_element_rename` | renames an element of a project, and what names it | `application.write` | yes | `mcp.workWrites` |
| `project_element_remove` | removes an element of a project | `application.write` | yes | `mcp.workWrites` |
| `project_function_test` | runs the tests of the functions | `application.write` | yes | `mcp.workWrites` |

### Commands on the databases {#commands}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `command_list` | the commands and which ones the credential may run | `ddl`, `config.read` |  |  |
| `command_preview` | what `push`, `pull`, `migrate`, `seed`, `import`, `drop`… would run, and a `previewId` | `ddl`, `config.read` |  |  |
| `command_run` | runs exactly what a preview showed | `ddl`, `destructive`, `write` | yes | `mcp.workWrites` |
| `job_list` | the jobs of the commands | `ddl`, `config.read` |  |  |
| `job_get` | the state and the result of a job | `ddl`, `config.read` |  |  |

- **Free queries.** `orm_execute` reads with `read` and writes with `write`; a role that only reads gets it described
  as "read-only queries with this credential".
- **Named queries** are the safest way to give an agent data: each one is a tool with typed arguments and its own
  limits; with `freeQueries: false` they are all it can run ([MCP](../data-gateway/Mcp.md#named-queries)).
- **The commands**: `command_preview` → read the sentences and what is destructive → `command_run` with the command
  and its `previewId` runs exactly that; losing data needs `allowDestructive` and the action `destructive`. `job_get` follows
  it. No [agent role](Roles.md) has `destructive`: a `drop`, or a `push` that removes columns, runs a person.

## Results and errors

- A result comes as text (JSON) and, when small, as `structuredContent`, following the tool's output schema.
- **Rows are limited** for the model's context: `mcp.maxRows` (default 500). A longer result is cut with
  `truncated: true`, `returned`, `total` and a hint (`.page(1, 500)`, aggregate, filter more). The `maxRows` of the role
  protects the database: a read over it is `TooManyRowsError`.
- An error (syntax, an unknown entity, a constraint, a missing permission) answers `isError: true` with the message,
  its status, the database code and, for a name that doesn't exist, the closest ones, so the model corrects itself.
- Writing over a version someone else changed answers `412` with what changed: the agent reads again and retries.

## Configuration {#configuration}

```yaml
mcp:
  name: data-gateway
  maxRows: 500              # rows a tool gives back to the model
  freeQueries: true         # false: only named queries and the schema
  workWrites: false         # true: the workbench, the model, projects and command_run
  adminWrites: false        # true: the admin_* tools that write (MCP of management)
  tools: { include: [], exclude: [ stage_import ] }
orm:
  schemas:
    - path: northwind
      mcp: { maxRows: 100, freeQueries: false }   # per schema
transports:
  mcpHttp: { port: $DATA_GATEWAY_MCP_HTTP_PORT }
  mcpWebSocket: { port: $DATA_GATEWAY_MCP_WS_PORT }
```

`workWrites` and `adminWrites` are **off by default**: without them an agent reads, evaluates and proposes, and a
person applies. Turn `workWrites` on when the agents should work as a person in the IDE does, and let the roles decide
which of them may write.

## The MCP of management {#management}

Besides the MCP of each schema, the transport `management` (the API of the IDE) has its own, `POST /admin/mcp`, with
the `admin_*` tools over every workspace. It needs **a session** of management (`POST /sessions` with the key, then the
header `X-Data-Gateway-Session`), which a client configured with a fixed header can't open: for an agent, the tools of
work of the schema do the same over the key. Those that write need `mcp.adminWrites: true`.

It is reached by three transports, all on the port of `management` and always on (the last two since 9.52.0):

| Transport | Route |
| --- | --- |
| Streamable HTTP | `POST /admin/mcp` |
| HTTP+SSE (MCP 2024-11-05) | `GET /admin/sse`, whose first event names where to POST the messages (`/admin/messages?sessionId=…`) |
| WebSocket | `ws://…/admin/mcp`; a browser sends its session in the subprotocol `lambdaorm.session.<token>` |

A connection that stays open lives as long as its session: each message renews it, and when it ends (its logout, its
revocation, its inactivity) the stream ends and the WebSocket closes with the code 4401. Those open at once are limited by
`maxConnections` of `management`.

| Tool | What it does | Permission (any) | Writes |
| --- | --- | --- | --- |
| `admin_me` | who the credential is in management: its roles and what they let it do, by schema | every credential |  |
| `admin_workspaces` | the workspaces the credential can see, with their state | every credential |  |
| `admin_workspace_create` | creates a workspace, empty or as a copy of another, and serves it at once | `schema.admin` | yes (`mcp.adminWrites`) |
| `admin_workspace_remove` | stops a schema and moves its workspace to `.trash` | `schema.admin` | yes (`mcp.adminWrites`) |
| `admin_schema_get` | the `lambdaORM.yaml` of a schema, and its version | `config.read`, `domain.read`, `infrastructure.read`, `application.read` |  |
| `admin_schema_put` | writes the whole `lambdaORM.yaml`, if nobody changed it since it was read and it is valid | `config.write` | yes (`mcp.adminWrites`) |
| `admin_schema_patch` | changes one element of the `lambdaORM.yaml` (`set`, `add`, `remove`, `rename`), keeping the rest | `domain.write`, `infrastructure.write`, `application.write`, `config.write` | yes (`mcp.adminWrites`) |
| `admin_references` | where an element of the schema is named (before a rename or removal) | `config.read`, `domain.read`, `infrastructure.read`, `application.read` |  |
| `admin_variables` | the variables of a schema and whether they are set, never their values | `infrastructure.read` |  |
| `admin_variables_set` | sets and removes variables of a schema, and reloads it | `infrastructure.write` | yes (`mcp.adminWrites`) |
| `admin_files` | the files of the workspace of a schema, in a folder | `state.read`, `sourceCode.read` |  |
| `admin_file_content` | the text of a file of the workspace | `state.read`, `sourceCode.read` |  |
| `admin_commands` | the commands of a schema (`fetch`, `push`, `migrate`, `seed`…) and which ones the credential may run | `ddl`, `config.read` |  |
| `admin_command_preview` | what a command would run on the databases: its sentences, and a `previewId` to run exactly that | `ddl`, `config.read` |  |
| `admin_command_run` | runs a command; one that changes the databases runs only what its preview showed | `ddl`, `destructive`, `config.write`, `write` | yes (`mcp.adminWrites`) |
| `admin_jobs` | the jobs of the commands of a schema | `ddl`, `config.read` |  |
| `admin_job` | the state and the result of a job | `ddl`, `config.read` |  |
| `admin_build` | generates the code of the domain for a language: its model and its repositories | `sourceCode.read` |  |
| `admin_structure` | the tables or collections of the sources, as they are in the databases | `infrastructure.read` |  |
| `admin_sources_check` | opens a connection of each source: which ones opened, in how many ms, and why not | `infrastructure.read` |  |
| `admin_connection_test` | tests a connection that is not saved yet: opens it once and closes it | `infrastructure.write` | yes (`mcp.adminWrites`) |
| `admin_validate` | validates the text of a `lambdaORM.yaml` without writing it: its errors and warnings | `config.read` |  |
| `admin_expressions` | the language of the expressions: its functions, operators and types | every credential |  |
| `admin_expression_check` | checks that an expression is valid and uses only the variables of its context | every credential |  |
