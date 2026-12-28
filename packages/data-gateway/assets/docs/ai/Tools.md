# Tools

The MCP of a schema has **73 tools** (one more for each named query), in families. **An agent sees only the
ones its credential may use**: the list it gets from `tools/list` depends on its roles and on the configuration of the
gateway. Every tool has an input schema, an output schema and examples, so the model knows what to send and what it
gets back.

The list is also in the IDE, *Administration › Security › Permissions*: each permission with the tools
it shows. Use it to decide what to give a role.

## Who sees a tool {#who-sees-a-tool}

A tool is listed when **all** of these hold:

1. **Its credential has one of its permissions** (column *Permission*) in the schema: `read` and `write` come from the
   view of its role (it reads or writes some entity), the rest are the `actions` of its role
   ([Actions](../data-gateway/Security.md#permissions)). *Every credential*: `docs_search`, `docs_read`.
2. **The configuration offers it** (column *Needs*):
    - `mcp.workWrites: true` for the tools of work that write (workbench, model, projects, `command_run`);
    - `freeQueries` (default `true`): with `false` the agent has no free queries, only the named ones and the schema;
    - `scripts.enabled`, `transactions.enabled` for scripts and transactions;
    - `mcp.tools.include` / `exclude` (global or per schema) narrow the list by name.
3. Then, when it is called, **the request is authorized** as any other: the action on that stage, the access of its view
   to each entity, its `maxRows`. A tool listed can still answer `403` for an entity or a stage its role doesn't have.

The hints `readOnlyHint` and `destructiveHint` tell the client which tools change data, so it can ask before; they
don't block anything.

## The tools of a schema

### Query the data {#query}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `orm_execute` | runs a query (a select, or an insert/update/delete if its role writes) | `read`, `write` | yes | `freeQueries` |
| `orm_execute_script` | runs a 3xpr script (several queries, logic) | `script` | yes | `freeQueries`, `scripts.enabled` |
| `orm_call` | calls a procedure or function the schema declares | `call` | yes |  |
| `transaction_begin` | opens an interactive transaction (its id goes in `options.transaction`) | `transaction` | yes | `freeQueries`, `transactions.enabled` |
| `transaction_commit` | commits it | `transaction` | yes | `freeQueries`, `transactions.enabled` |
| `transaction_rollback` | rolls it back | `transaction` | yes | `freeQueries`, `transactions.enabled` |
| `queries_list` | the named queries of the projects | `read` |  |  |
| `query_<project>__<name>` | one tool per named query, its parameters as arguments | `read`, `write` |  | a named query |

### Look at a query without running it {#review}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `orm_plan` | the sentences a query would run, by source | `read` |  | `freeQueries` |
| `orm_metadata` | where each field is read and written | `metadata.read` |  |  |
| `orm_model` | the shape of its result | `read` |  |  |
| `orm_parameters` | the parameters it takes | `read` |  |  |
| `orm_constraints` | the constraints it checks | `read` |  |  |

### Read the schema {#schema}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `schema_search` | entities, properties and relations by part of their name | `read` |  |  |
| `schema_describe` | up to 30 entities, compact | `read` |  |  |
| `schema_entities` | the entities, or one | `read` |  |  |
| `schema_domain` | the whole domain (large) | `read` |  |  |
| `schema_get` | the whole schema | `read` |  |  |
| `schema_typings` | the TypeScript types of the domain | `read` |  |  |
| `schema_enums` | the enums | `read` |  |  |
| `schema_sources` | the sources | `read` |  |  |
| `schema_mappings` | the mappings | `read` |  |  |
| `schema_views` | the views | `read` |  |  |
| `schema_stages` | the stages | `read` |  |  |
| `schema_version` | its version | `read` |  |  |

### Stages {#stages}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `stage_exists` | whether a stage's databases exist | `read` |  |  |
| `stage_export` | every row of a stage | `read` |  |  |
| `stage_import` | loads rows into a stage | `stage.import` | yes |  |

### The rows of a query to files {#exports}

| Tool | What it does | Permission | Writes | Needs |
| --- | --- | --- | --- | --- |
| `export_storages` | the storages it can leave them in | `export` |  |  |
| `export_query` | runs a query and leaves its rows in files of a storage; it answers when it ends | `export` and `read` | yes | `mcp.workWrites` |

### Backups {#backups}

Of a source that says where they go ([Backups](../data-gateway/Rest.md#backups)). They run in the gateway: the
tool answers at once, and `backup_get` says how it goes. An [encrypted](../data-gateway/Rest.md#backup-encryption) backup is
restored by a person, in the IDE or by REST: no tool takes a private key.

| Tool | What it does | Permission | Writes | Needs |
| --- | --- | --- | --- | --- |
| `backup_list` | the backups of a source and where they go | `backup` |  |  |
| `backup_get` | how a backup or a restore goes | `backup` |  |  |
| `backup_start` | starts one | `backup` | yes | `mcp.workWrites` |
| `backup_stop` | stops it, keeping what it finished | `backup` | yes | `mcp.workWrites` |
| `backup_resume` | goes on with a stopped one | `backup` | yes | `mcp.workWrites` |
| `backup_cancel` | stops it and deletes what it wrote | `backup` (of a restore, `restore`) | yes | `mcp.workWrites` |
| `backup_restore` | restores one | `restore`; with `replace`, also `destructive` | yes | `mcp.workWrites` |
| `backup_delete` | deletes one | `backup` and `destructive` | yes | `mcp.workWrites` |
| `stage_backup_list` | the backups of a whole stage | `backup` |  |  |
| `stage_backup_get` | how it goes, with each of its sources | `backup` |  |  |
| `stage_backup_start` | starts all its sources in parallel, with the same id | `backup` | yes | `mcp.workWrites` |
| `stage_backup_stop` | stops them all, keeping what each one finished | `backup` | yes | `mcp.workWrites` |
| `stage_backup_resume` | goes on with those that aren't completed | `backup` | yes | `mcp.workWrites` |
| `stage_backup_cancel` | cancels them all; nothing is kept | `backup` | yes | `mcp.workWrites` |
| `stage_backup_delete` | deletes it, of all its sources | `backup` and `destructive` | yes | `mcp.workWrites` |

### The gateway {#gateway}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `gateway_whoami` | its user, roles, permissions, view and stage | `read` |  |  |
| `gateway_ping` | ping | `read` |  |  |
| `gateway_version` | the version of the gateway | `read` |  |  |
| `gateway_health` | its health | `read` |  |  |

### The documentation {#docs}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `docs_search` | searches the guides and the documentation | every credential |  |  |
| `docs_read` | reads a page of them | every credential |  |  |

### The workbench {#workbench}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `workbench_list` | the items: queries, scripts, diagrams, panels, folders | `read`, `workbench.write` |  |  |
| `workbench_get` | one item, by id or path (`CRM/Presales/Orders`) | `read`, `workbench.write` |  |  |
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
| `project_list` | the projects | `config.read`, `application.read` |  |  |
| `project_get` | a project and its elements | `config.read`, `application.read` |  |  |
| `project_create` | creates a project | `application.write` | yes | `mcp.workWrites` |
| `project_element_save` | a named query, script or function, with its tests | `application.write` | yes | `mcp.workWrites` |
| `project_element_rename` | renames one (and what names it) | `application.write` | yes | `mcp.workWrites` |
| `project_element_remove` | removes one | `application.write` | yes | `mcp.workWrites` |
| `project_function_test` | runs the tests of the functions | `application.write` | yes | `mcp.workWrites` |

### Commands on the databases {#commands}

| Tool | What it does | Permission (any) | Writes | Needs |
| --- | --- | --- | --- | --- |
| `command_list` | the commands and which ones the credential may run | `ddl`, `config.read` |  |  |
| `command_preview` | what `push`, `pull`, `migrate`, `seed`, `import`, `drop`… would run, and a `previewId` | `ddl`, `config.read` |  |  |
| `command_run` | runs exactly a preview | `ddl`, `destructive`, `write` | yes | `mcp.workWrites` |
| `job_list` | the jobs of the commands | `ddl`, `config.read` |  |  |
| `job_get` | the state and result of one | `ddl`, `config.read` |  |  |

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

| Tool | Title | Permission (any) | Writes |
| --- | --- | --- | --- |
| `admin_me` | Who am I | every credential |  |
| `admin_workspaces` | Workspaces | every credential |  |
| `admin_workspace_create` | Create a workspace | `schema.admin` | yes (`mcp.adminWrites`) |
| `admin_workspace_remove` | Remove a workspace | `schema.admin` | yes (`mcp.adminWrites`) |
| `admin_schema_get` | Schema | `config.read`, `domain.read`, `infrastructure.read`, `application.read` |  |
| `admin_schema_put` | Write the schema | `config.write` | yes (`mcp.adminWrites`) |
| `admin_schema_patch` | Change the schema | `domain.write`, `infrastructure.write`, `application.write`, `config.write` | yes (`mcp.adminWrites`) |
| `admin_references` | References | `config.read`, `domain.read`, `infrastructure.read`, `application.read` |  |
| `admin_variables` | Variables | `infrastructure.read` |  |
| `admin_variables_set` | Set variables | `infrastructure.write` | yes (`mcp.adminWrites`) |
| `admin_files` | Files | `state.read`, `sourceCode.read` |  |
| `admin_file_content` | File content | `state.read`, `sourceCode.read` |  |
| `admin_commands` | Commands | `ddl`, `config.read` |  |
| `admin_command_preview` | Preview a command | `ddl`, `config.read` |  |
| `admin_command_run` | Run a command | `ddl`, `destructive`, `config.write`, `write` | yes (`mcp.adminWrites`) |
| `admin_jobs` | Jobs | `ddl`, `config.read` |  |
| `admin_job` | Job | `ddl`, `config.read` |  |
| `admin_build` | Build the code | `sourceCode.read` |  |
| `admin_structure` | Structure of the databases | `infrastructure.read` |  |
| `admin_sources_check` | Check the connections | `infrastructure.read` |  |
| `admin_connection_test` | Test a connection | `infrastructure.write` | yes (`mcp.adminWrites`) |
| `admin_validate` | Validate a schema | `config.read` |  |
| `admin_expressions` | Expression language | every credential |  |
| `admin_expression_check` | Check an expression | every credential |  |
