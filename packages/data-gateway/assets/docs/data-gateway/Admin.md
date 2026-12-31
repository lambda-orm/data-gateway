# Administration {#administration}

With its `management` port, the gateway and its [UI](../ide/index.md) stop being read only: the schemas are **created, edited and
removed** from them, as YAML or element by element, what is saved (queries, scripts, diagrams) is shared in the
workspaces, and the **commands of the [CLI](../clients/cli/index.md)** run from the UI. Everything is in the volume of the
gateway, one workspace per schema; the gateway notices what changes and serves it without restarting.

Turn it on where people model the schemas (development, a shared modelling environment). In production, when the
schemas come ready in the volume, leave `management` out: the data transports work the same, and nothing can change
the schemas or the structure of the databases through the gateway.

## Turning it on

```yaml
transports:
  management:
    port: 9090               # without a port, no administration (and no IDE)
admin:
  maxFileBytes: 2MB          # the largest file that can be written
orm:
  schemas:
    - path: shop
      authorization:
        roles:                 # what the gateway adds to the roles of λORM of shop
          shop.analyst: { actions: [ workbench.write ] }
          shop.modeler: { stages: [ '*' ], actions: [ config.*, domain.*, infrastructure.*, application.*, ddl, sourceCode.write, workbench.write ] }
authorization:
  roles:                       # the roles of the administration: what is not of a schema
    admin: { actions: [ roles, observability, persist, schema.admin, session.admin, settings ] }
  users:
    modeler: { roles: [ shop.shop.modeler ], keys: [ { name: modeler, value: $MODELER_KEY } ] }
    analyst: { roles: [ shop.shop.analyst ], keys: [ { name: analyst, value: $ANALYST_KEY } ] }
    ops:     { roles: [ admin, shop.default ], keys: [ { name: ops, value: $OPS_KEY } ] }
authentication:
  adapter: local
  type: apikey
```

The administration answers at `/admin` of the [`management` transport](Transports.md#management), with its
authentication; `http` doesn't have it. Its
actions are **never given by default**: a user has them only when one of its [roles](Security.md#roles) gives them
(`<schema>.default` has every one of its schema). Each section of the schema has its own:

| Action | Allows |
| --- | --- |
| `config.read` / `config.write` | the whole `lambdaORM.yaml` of the workspace, its validation and its history / replacing it, `pull`, `introspect`, `incorporate`, the name and description of the schema |
| `domain.read` / `domain.write` | its entities, abstracts and enums / changing them |
| `infrastructure.read` / `infrastructure.write` | its mappings, sources, stages, views and their roles, the variables of its connections, the outbox / changing them |
| `application.read` / `application.write` | its section `application` / changing it: its [projects](#projects), their elements, the tests of their functions |
| `state.read` | the files of `data/` |
| `sourceCode.read` / `sourceCode.write` | the files of `src/` / generating the code of the domain there and removing it |
| `workbench.write` | save queries, scripts, diagrams, panels and performance tests in the workspaces, without touching the schema |
| `ddl` | change the structure of the databases of a stage (`push`, `drop`, `migrate`) |
| `schema.admin` | create and remove workspaces (a role of the administration) |
| `session.admin` | see every [session](Transports.md#sessions) of `management` (who is connected) and revoke them (a role of the administration) |
| `roles` | the [users and roles](#roles), and who may come in (`/admin/access`, `/admin/scopes`) (a role of the administration) |
| `observability` | the [observability](#observability) of the gateway (a role of the administration) |
| `persist` | [where the state is kept](#persist) (a role of the administration) |
| `settings` | (9.47.0) the [settings](#settings) of the gateway, its [storages](#storages) and where its [variables](Configuration.md#secrets) have their value; with `roles` too, its configuration whole (a role of the administration) |

A `.write` gives its `.read`; with some `.read` the schema is seen, and the whole `lambdaORM.yaml` only with
`config.read` (without it, the sections it may read). The names of 5.0 (`schemaRead`, `schemaWrite`, `schemaAdmin`,
`workbenchWrite`, `build`, `sessionAdmin`) stop the gateway, saying the new one ([From 5.0](Security.md#from-5-0)).

With `authentication: none`, nobody administers unless `admin.allowAnonymous: true` (local development only).

## Workspaces in the volume

Every folder under `orm.workspacePath` with a `lambdaORM.yaml` is a schema, and its route is its path (`iot/v1`):

```text
/workspaces/iot/v1/
  lambdaORM.yaml     the schema
  .env               the variables of its connections
  workbench/         what is saved: workbench.yaml, and projects/<name>.yaml for each project
  data/              exports
  src/domain/        the code of build (after 4.0.0: src/<language>/domain/)
  orm_state/         the state of λORM and the record of each command
```

!!! note
    Not available yet: watching the workspaces. A change made through the administration reloads its schema at once;
    a file edited outside the gateway is read when the gateway starts. What follows describes how it is meant to work.

While the gateway runs (`orm.watch`, on by default), it watches them:

- a folder with a `lambdaORM.yaml` that appears is a **new schema**, served on every transport at once;
- a `lambdaORM.yaml` or `.env` whose content changed **reloads its schema blue-green**: the new version starts next to
  the current one, which keeps serving until the new one is ready. If the new one doesn't start (an invalid YAML),
  **the last one that started keeps serving**, and the state of the schema says why (`pending`);
- a folder that goes takes its schema;
- other files (`workbench/`, `data/`) are only notified ([`workspace.changed`](WebSocket.md#notifications)).

The file events are the fast path; a scan every `orm.watch.intervalMs` (5 s) sees what they miss in some mounted
volumes. What changed is decided by the content, not by the event. A file can also be edited outside the gateway (an
editor, `git pull`): the same happens.

## Concurrency

Two people, or a person and an agent, don't overwrite each other:

- every read answers the **version** of what it read and every write says which one it changes; another version is
  a `412` with what there is now, and the UI shows both to choose;
- a form changes **one element** (an entity, a property, a source…): someone else's change to another element doesn't
  collide; to the same element, the form shows what it has now;
- the writes to a workspace go one at a time (a lock file, also across replicas on the same volume) and each file is
  written atomically;
- commands run one at a time per schema.

## The schema

- **As YAML:** the whole `lambdaORM.yaml` in an editor, validated while it is typed (each error at its line), with the
  completion of the keys of each place and of the known values (types, dialects, entities, enums, mappings), saved
  with Ctrl+S.
- **As forms:** each section (entities, enums, sources, mappings, stages) and each element in a form; the properties,
  relations, indexes and values in tables. **Rename** renames what names the element too (relations, keys, indexes,
  mappings, stages, views and their roles); **Remove** first shows who uses it.
- **A view with a file of its own** ([`file`](../schema/Views.md#file)) is changed as the others: the gateway writes it where
  it is. Its text is read and written with `GET` / `PUT …/view-file?file=`.
- What the gateway writes keeps the **comments, the order and the style** of the file: only what changed is new.
- An invalid schema is not written: the validation checks the YAML, the shape, a name repeated in a list, the types
  (a type λORM doesn't know is a warning) and λORM completing the schema, without connecting and without running
  anything of it.

## The connections

The variables a schema names (`connection: ${SHOP_CNX}`) are set in the `.env` of its workspace from the UI (or the
API), which shows which ones the schema names, which ones the `.env` defines and the sources that use them. **A value is
never shown** once it is set. Changing them reloads the schema. A variable can also come from the configuration of
the gateway (`orm.schemas[].env`) or its environment, which wins over the `.env`.

## A source from a database {#schema-wizard}

The [wizard of a new source](../ide/SourceWizard.md) of the IDE works on these routes. Each one answers what it would do, and
writes nothing but `known-mock`, which makes the file of the sample data: the schema is written afterwards, as any other
change.

| Method | Route | | Permission |
| --- | --- | --- | --- |
| `GET` | `/admin/known-schemas` | the [known products](../schema/KnownSchemas.md), each version of one apart (`name`, `version`, `category`, `description`, `license`…; `dialects`, with `Mock` when it has sample data; `public: true`, of a public source) | a session of `management` |
| `GET` | `/admin/known-schemas/{name}?version=` | one: its databases, each with its entities and, of a public source, its `connection`; and `mock`, when it has sample data; without `version`, the newest | a session of `management` |
| `POST` | `/admin/schema-wizard/structure` | the tables of a source, with their columns: of its connection, or of `known: { name, version?, dialect? }`, or of `openapi: { url }` or `{ text }` | `infrastructure.write` (a new schema, `schema.admin`) |
| `POST` | `/admin/schema-wizard/preview` | the `lambdaORM.yaml` with the tables and columns chosen, its diff and its warnings | `config.write`, and `infrastructure.write` with a new connection (a new schema, `schema.admin`) |
| `POST` | `/admin/schema-wizard/project` | the queries of a known product, each planned on what was chosen, with why one can't be | as `preview` |
| `POST` | `/admin/workspaces/{schema}/known-mock` | makes the sample data of `known: { name, version? }`: a SQLite in `data/mock` of the workspace. Answers its `connection`, and `created: false` when it was there | `infrastructure.write` |

`structure` and `preview` take the `schema` they go to and the `source` (`{ name, dialect?, connection? }`, with the
`variables` it uses), or `known` or `openapi`; `preview` also `stage`, `entities`, `columns`, `names`, `tablePrefix` (left
out of the names of the entities) and `entityPrefix` (put before them). `known.dialect: "Mock"` is the sample data of the
product: the source is written with the SQLite of `known-mock`, made before the schema is written. With `onlySource: true`
(9.42.0) `preview` adds the source of a new connection without entities, and doesn't connect to it: for an engine without
tables to read.

## The commands

The commands of the [CLI](../clients/cli/index.md) run in the worker of the schema, with its connections, as **jobs** (one at
a time per schema), from the **Actions** of a [schema, a stage](../ide/Administration.md#the-schema-tab) or a [source](../ide/Sources.md#actions) in the IDE:

| Command | Before running it, the UI shows | Permission |
| --- | --- | --- |
| `version` | — (the versions of the gateway and the schema) | `read` |
| `fetch` | — (it compares the databases with the model) | `read` |
| `export` | — (downloaded, or saved in `data/`, which needs `workbench.write`) | `stage.export` |
| `push` | the sentences by source, and those that can lose data (they run only with `allowDestructive`) | `ddl` |
| `drop` | the sentences; the stage is typed again | `ddl` |
| `import` | the rows of each entity | `stage.import` |
| `pull` | the diff of the `lambdaORM.yaml` | `config.write` |
| `introspect` | the diff and the rows of the data | `config.write` |
| `incorporate` | the diff and the rows; then the schema reloads, `push` creates its tables and the rows are imported | `config.write`, `ddl`, `stage.import` |
| `build` | — (written in `src/`, or downloaded as a `.zip`) | `sourceCode.write` |
| `migrations` | — (the [history of the migrations](../schema/SchemaSynchronization-Migrations.md) of the stage) | `read` |
| `migrate` | the undo of each migration after the `version`, and what of it can lose data | `ddl` |
| `seed` | the files of the [seed](../schema/SchemaSynchronization-Seed.md) of the stage | `stage.import` |
| `test` | — (the tests of the functions and the scripts of the [projects](#projects); `{ functions? }`; with `queries: true`, also that every query of the projects can be planned on the stage, and it answers `{ functions, queries }`) | `config.write` |

A command that changes the databases or the schema runs **exactly the preview that was shown**, once, within 10
minutes, and only while the `lambdaORM.yaml` is the one it was made with (otherwise `409 PreviewRequiredError`); another
command of the same schema while one runs answers `409 BusyError`. Each job leaves its record in
`orm_state/jobs/`; `push`, `drop`, `import`, `migrate` and `seed` are [audited](Security.md#audit). A `push` or a
`migrate` whose preview lists changes that can lose data (a narrower type, a shorter length) runs them only with
`"allowDestructive": true`; without it the job fails with `DestructiveChangeError`. One may take up to
30 minutes.

Over the API, a command is a preview and then a job:

```sh
S="X-Data-Gateway-Session: $TOKEN"
curl -X POST http://data-gateway:9090/admin/workspaces/~/commands/push/preview -H "$S" -H "Content-Type: application/json" -d '{"stage": "default"}'
# {"previewId":"…","stage":"default","sentences":[…],"expiresAt":"…"}
curl -X POST http://data-gateway:9090/admin/workspaces/~/commands/push -H "$S" -H "Content-Type: application/json" -d '{"stage": "default", "previewId": "…"}'
# 202 {"id":"…","command":"push","status":"running",…}
curl http://data-gateway:9090/admin/workspaces/~/jobs/<id> -H "$S"
```

## The projects of the application {#projects}

The [application](../schema/SchemaDefinition-Application.md) of a schema is made of projects, each in its own file
next to the `lambdaORM.yaml` (`projects/northwind.yaml`). A change to the file of a project through the administration
reloads its schema.

- **Its file:** `GET` / `PUT /admin/workspaces/{route}/projects/{name}`, by the name of the project, and
  `…/project-file?file=projects/northwind.yaml`, by its path as `application.projects[].file` says it (only a file the
  `lambdaORM.yaml` declares): its text and its version (`If-Match`; `412` with the current text, `428` without it),
  checked as λORM checks a project (`422` with its issues). `GET …/projects` lists them. With `config.read` /
  `config.write`.
- **A new project:** `POST …/projects` `{ name, file?, description? }` writes its file (`projects/<name>.yaml` by
  default) and its reference in `application.projects`; `409` when the project or the file is there.
- **An element:** `POST …/project-elements` `{ project, folders?, element }` adds a folder, a query, a script, a
  listener, a task or a function to a project or to a folder of it (`409` when its name is in the project); `PUT`
  `{ project, folders?, element, expected? }` replaces one if it is still the one read (`412` with the current one if
  not), with its name and its type. The comments of the file are kept.
- **Renamed**: `POST …/project-elements/rename` `{ project, folders?, name, to, expected? }`. A query, a
  script or a function changes the name of its signature too (its namespace stays) and the calls of its own tests;
  what other elements call by the old name doesn't change. `412` when it changed since it was read, `409` when `to` is
  taken in the project. It answers `{ project, file, version, element, called?, tests? }`.
- **Removed**: `DELETE …/project-elements` `{ project, folders?, name, expected? }` (a folder with what it
  has; `412` as above).
- Adding, changing, renaming and removing need `application.write`.

**A function or a script is saved only if its tests pass.** The file is written, the schema reloads with it and its
tests run by the name its signature says, `[namespace.]name` (a function in 3xpr and on a source of each dialect of the
first stage; a script in a transaction that is rolled back); the answer has their results in `tests`. When the schema
doesn't start or a test fails, the file is put back as it was and the answer is `422`: `FunctionTestsError` with
`details.tests`, or `SchemaStartError`. A rename is checked the same way (the tests by the new name), a removal only
by the schema starting.

**The tests:** `POST …/function-tests` `{ functions?, stage? }` runs the tests of the functions and the scripts of the
projects (by name, `Crm.fullName`, by namespace or by project; all of them when none is said) with λORM's
`executeTests` in the worker of the schema, and answers their results by dialect. λORM keeps them: a function or a
script is blocked until its tests pass (`application.write`). The command `test` runs them as a job.

```sh
S="X-Data-Gateway-Session: $TOKEN"
curl -X POST http://data-gateway:9090/admin/workspaces/~/project-elements/rename -H "$S" -H "Content-Type: application/json" \
  -d '{"project": "Northwind", "name": "customersOf", "to": "customersByCountry"}'
# {"project":"Northwind","file":"projects/northwind.yaml","version":"…","element":"customersByCountry","called":"Northwind.customersByCountry"}
curl -X POST http://data-gateway:9090/admin/workspaces/~/function-tests -H "$S" -H "Content-Type: application/json" \
  -d '{"functions": ["Crm.fullName"]}'
```

The scripts of the projects are saved and tested, but REST, WebSocket and MCP don't serve them yet; the queries are
the [named queries](Rest.md#named-queries).

## What is saved {#workbench}

With `workbench.write`, the projects, folders, queries, scripts, diagrams, panels and performance tests of the explorer are saved in `workbench/` of
each workspace, and everyone with access to the schema sees them (they can be versioned with git next to the schema). Without it, they stay in
the browser. A new workspace has its `workbench/`.

The root names the projects and has what is in none of them; each project is a file, with everything in it:

```yaml
# workbench/workbench.yaml
projects:
  - { name: Sales, file: projects/Sales.yaml }
content:
  - { type: query, name: Countries, id: 1f…, query: Countries }
```

```yaml
# workbench/projects/Sales.yaml
name: Sales
id: 8c…
description: Customers and their orders
content:
  - type: folder
    name: By year
    id: 2a…
    content:
      - { type: query, name: Orders, id: 77…, mode: query, query: "Orders.page(1, 10)", data: "{}", options: "{}" }
  - { type: diagram, name: Model, id: 5b…, entities: [Orders, Customers] }
  - { type: performanceTest, name: Load, id: 9e…, definition: "steps: …" }
```

- They can be written by hand: an element without `id` has its place as its id until it is saved, and `data` and `options` may be YAML. The file of
  a project is any one of `workbench/` the root names; one that no root names isn't read.
- A change writes only the files that have something else. A file with something that isn't understood (it isn't YAML, an element of another type, an
  id that is another's) is shown as a problem and never written: the change that would write it is a `409`.
- **Up to 9.40** there was a file by item (`Sales/By year/Orders.query.yaml`): they are still read, and the first change turns them into this, with the
  same ids. A gateway before 9.41 doesn't read the new files.
- The reports of the performance tests are in `workbench/.reports/`, a file each, the last 50 of each test. They are results: leave them out of git.

| Method | Route | |
| --- | --- | --- |
| `GET` | `/admin/workbench` | what is saved in each workspace the credential sees, each item with its version |
| `PUT` | `/admin/workbench` | items saved, moved or renamed, each with the version it was read with (`412` when it changed since) |
| `POST` | `/admin/workbench/remove` | items removed, with their versions |
| `GET` | `/admin/workbench/reports?schema=&test=` | (9.41.0) the reports of a performance test, the last one first |
| `PUT` | `/admin/workbench/reports?schema=` | keeps one: `{ id, test, report, … }` |
| `POST` | `/admin/workbench/reports/remove?schema=` | `{ test, ids? }`: those, or all of the test |

The writes take the lock of the workspace (`.lambdaorm.lock`), so two writes to one workspace go one at a time.

## Stages and their sources

In a stage, each source has a `condition`, an expression that decides which sentences go to it (the first source whose
condition is true; a last one without a condition takes the rest). The IDE writes it with suggestions and the gateway
checks it while it is typed (`/admin/expressions/check`): a condition that doesn't parse is an error of the schema, a
variable that is not of a sentence (`entity`, `action`, `category`, `type`, `read`, `write`, `dml`, `ddl`) a warning.

## Files and where each one was

- The files of `data/` and `src/` can be listed and read (`/admin/workspaces/{route}/files`), never the `.env`,
  `orm_state/` or a hidden file.
- Where the IDE of each credential was (its tabs and their drafts, what is unfolded) is kept by the gateway in its
  [state](Configuration.md#state) (`GET` / `PUT /admin/session`; `{ "state": null }` forgets it): the SQLite of the
  volume, or the `state.source` shared by every replica. It survives a restart, and a reload or another browser starts
  there. Without a state, it is kept in memory.
- Writing files of `data/` and `src/` from the administration, and downloading them as a zip (`files.zip`), are not
  available yet.

## The history of a schema {#history}

Every change made through the administration (the whole `lambdaORM.yaml`, an element of it, the `.env`, the file of a
project, a new project, an element of a project) is an event `schema.change` in `<paths.logs>/changes.jsonl` of the
workspace: who made it, the target, the element before and after, its JSON Patch and the versions. A value of the
`.env` is never written.

```sh
curl "http://data-gateway:9090/admin/workspaces/~/history?target=domain/entities&limit=20" -H "X-Data-Gateway-Session: $TOKEN"
```

`GET /admin/workspaces/{route}/history` reads it, the newest first: `since` (an ISO time), `target` (what it starts
with, `domain/entities/Orders`), `kind`, `limit` (50 by default, 500 at most) and `cursor` (the next page). It needs
`config.read`.

## Migrations, seed and routing {#since-4-1-0}

Also from the administration: the commands `migrations`, `migrate` and `seed`, and the changes that can lose data in `push`
(above); the [history of a schema](#history); the **routing of a stage** (`…/stages/{stage}/routing`: each source with its
condition and the entities it takes, and the ones no source takes), and `build` per language (`src/<language>/domain/`), with only the model or only the
repositories, a generated code downloaded as a zip or removed.

## Events of the outbox {#since-4-2-0}

!!! note
    Not available yet: these routes answer `501`.

The events of the [outbox](Changes.md#retries-and-dead-events) of a schema: `GET /admin/workspaces/{route}/outbox?status=dead`
lists those that failed too often, with their error (`infrastructure.read`), and
`POST …/outbox/{id}/retry` sends one back to pending (`infrastructure.read` and `ddl`).

## Writes that wait for a person {#since-4-3-0}

!!! note
    Not available yet: these routes answer `501`.

The [writes that wait for a person](Security.md#approvals): `GET /admin/workspaces/{route}/approvals?status=pending`
lists them, each with who asked, its query or script, its data and the sentences it would run; `POST
…/approvals/{id}/approve` runs it as who asked, `…/reject { reason }` drops it. Both need `approve`, and never by who
asked.

## Users and roles {#roles}

<span id="since-4-4-0"></span>With the action `roles`, everything of the [authorization](Security.md#users) is changed from the administration: the
users, the roles of the administration and what the gateway adds to the roles of λORM of each schema, those of the YAML
too. The roles of λORM themselves are changed in the `lambdaORM.yaml` (`infrastructure.write`).

| Method | Route | |
| --- | --- | --- |
| `GET` / `PUT` / `DELETE` | `/admin/users[/{name}]` | the users / one added or changed (`{ config: { roles, context, password, keys }, reason? }`) / removed |
| `POST` | `/admin/users/{name}/keys` | `{ name }`: a new key of the user, shown once |
| `GET` / `PUT` / `DELETE` | `/admin/roles[/{name}]` | the roles of the administration (`{ config: { actions } }`) |
| `GET` / `PUT` / `DELETE` | `/admin/schemas/{path}/roles[/{name}]` | what the gateway adds to a role of λORM of a schema (`{ config: { stages, actions, maxRows, maxTotalRows, maxBytes, maxQueriesPerMinute, timeout, approval } }`); the name is the `view.role` or the view (`crm.company`), the path in one segment (`iot%2Fv1`, `~` the root) |
| `POST` | `…/{name}/revert` | a user or a role back to what the YAML says |
| `GET` | `/admin/changes` | who changed what, when, before and after |
| `GET` | `/admin/scopes` | the roles of λORM (`view.role`), the stages and the entities of each schema served |
| `GET` | `/admin/state` | where the gateway keeps its [state](#persist) (`roles` or `persist`) |

- A `PUT` of a user: a new `password` (its hash is kept; without it, the one it had), `keys` the names of those it
  keeps. The passwords and the keys are kept as hashes; a key is shown only once, when it is created
  (`dgk_…`).
- What comes from the YAML and is changed from the administration is kept in the
  [state of the gateway](Configuration.md#state) (the table `dg_access_items`) and prevails over the YAML, also on
  restarting; what is removed stays removed though the YAML has it. `revert` goes back to the YAML.
- Nobody gives itself a role or an action it doesn't have (`403`), and some role of the administration always keeps the
  action `roles`.
- Every change goes to `/admin/changes` with who, when, before, after and its reason (never a password or a key), and
  reaches the replicas: each one reads them again when they change (within `state.refresh`, 30 s by default). A
  session of `management` takes the roles of its user at each request: a change applies at once, and a user removed
  loses its sessions.
- The creator of a workspace keeps `<schema>.default` of it.

## Who comes in {#access}

- **`GET /admin/me`** (any credential, about itself): its user, how it came in, its roles of the administration and, by
  schema, its role of λORM with its stages, what it reads and writes by entity and its actions. The page of a
  connection of the [IDE](../ide/Connections.md) shows it.
- **`GET /admin/access`** (action `roles`): how one may come in, as the configuration says it: the methods of
  authentication of every level (global, transport, schema), the issuer and the claims of a method `jwt`, and the
  actions of each kind of role. **Never a secret.**

## The observability {#observability}

!!! note
    Not available yet: these routes answer `501`.

With the permission `observability`: `GET /admin/observability` gives the
[observability](Configuration.md#observability) in force and where it comes from; `PUT /admin/observability` `{
config, reason }` replaces sections of it whole (`exporter`, `traces`, `metrics`, `logs`, `explore`), checked as the
YAML (the exporter never carries headers: they go in `OTEL_EXPORTER_OTLP_HEADERS`); `DELETE` goes back to the YAML.

- It is kept in the state of the gateway, over the YAML, with who changed it and why.
- **Applied at once:** the edge restarts and the schema workers whose SDK changes are reloaded blue-green (the requests
  in flight end in the old one), in every replica.

## Where the state is kept {#persist}

!!! note
    `GET /admin/state` works. Changing where the state is kept (`/admin/persist`) is not available yet: these routes
    answer `501`.

`GET /admin/state` (permission `roles` or `persist`) tells where the gateway keeps its
[state](Configuration.md#state) (the SQLite of the volume, a database through λORM, memory), how it is read, how often
the replicas read it again, whether it can be read now, and the `lambdaORM.yaml` of its system schema; the connection
without its secrets. With the permission `persist` it is changed:

- `PUT /admin/persist/connection` `{ dialect, connection, reason }`: another database (`SQLite`, `PostgreSQL`, `MySQL`,
  `MariaDB`, `SqlServer`, `Oracle`; the connection may name variables, `$STATE_DB`).
- `PUT /admin/persist/schema` `{ text, reason }`: the `lambdaORM.yaml` of the state edited, of which only the mapping
  changes (the table of each entity and its columns).
- `DELETE /admin/persist`: back to `state` of the YAML.
- It is kept in `.data-gateway/persist.yaml` of the volume (it needs `orm.workspacePath`), which replaces
  `state.source` and `state.mapping` of the YAML on starting.
- **The state is copied with λORM:** `push` of the tables in the new place, `export` of the current one and `import` in
  the new. A new database that already has a state is refused (`409`); a SQLite that had one is kept aside
  (`.bak-<time>`); if the copy fails, nothing changes. Then the gateway restarts its edge and reloads the schemas with
  the new source; the sessions go on (they were copied), and the old tables are not removed.

## The settings {#settings}

Since 9.47.0. With the action `settings`, under `/admin/settings`. The whole configuration says who the users are: to read or
to replace it, `roles` is needed too (**＋**).

| Method | Route | |
| --- | --- | --- |
| `GET` | `/admin/settings` | the version, where the configuration file is and whether it can be written, the schemas, the sections that wait for the next start (`restart`) and where a credential is written instead of a variable (`plainSecrets`) |
| `GET` / `PUT` | `/admin/settings/config` | ＋ the `data-gateway.config.yaml` / replaced (`{ text, version }`; `412` when it changed). One the gateway wouldn't start with is refused (`422`) |
| `GET` / `PUT` / `DELETE` | `/admin/settings/repository` | the [repository](Configuration.md#repository); `POST …/test` says whether it answers |
| `GET` / `PUT` / `DELETE` | `/admin/settings/vault` | the [vault](Configuration.md#vault); `POST …/test` says the names of its variables, never their values (**not available yet**: a gateway later than 9.52.2) |
| `GET` | `/admin/settings/variables` | the variables of the configuration and of each schema: where each one has its value (`from`: `file` of the [deployment](Configuration.md#secrets), `environment`, `.env` or `null`), when it changed and whether it waits for a restart; never the value |
| `GET` | `/admin/settings/download` | ＋ a `.zip` with every file of the configuration |
| `POST` | `/admin/settings/upload` | ＋ the body is a `.zip` like that one, or a `data-gateway.config.yaml`: answers what would change |
| `POST` | `/admin/settings/pull` | ＋ what the repository would change |
| `POST` | `/admin/settings/apply/{id}` | ＋ writes what `upload` or `pull` showed: all of it or nothing |
| `POST` | `/admin/settings/push/preview`, `/admin/settings/push` | ＋ what would change in the repository / a commit with it (`{ message?, replace? }`) |

These files are the `data-gateway.config.yaml` and, in `schemas/<route>/` (`schemas/_/` the one at the root), the workspace of
each schema: its `lambdaORM.yaml`, its projects and views, `data/`, `src/` and `workbench/`. Never the `.env`, what the
gateway writes for itself (`.data-gateway/`, the state, the logs, the reports), databases, files over 5 MB, nor the users and
roles created in the administration, which are in its [state](#persist).

- **What comes is seen first.** `upload` and `pull` write nothing: they answer the files that change, the variables without a
  value here and what is wrong. `apply` writes exactly that, if nothing changed meanwhile (`409`). What it replaces is kept in
  `.data-gateway/settings/<date>.zip` of the workspaces.
- A schema that doesn't come stays as it is; one that is new is served at once (it needs `orm.workspacePath`).
- **`push` doesn't lose the work of others:** when the repository has changes this gateway hasn't pulled, it answers `409`, unless
  `replace: true`. Nor does it send credentials: one written in a file instead of a variable stops it (`422`, saying where).
- The storages, the repository and the schemas are used at once. The other sections, when the gateway starts again.
- **The file has to be writable.** Mounted `:ro`, as in the examples, it can be read, downloaded and pushed, not changed
  (`409`).

## The storages {#storages}

`GET /admin/storages` answers the [storages](Configuration.md#storages), with the sources that use each one.
`PUT /admin/storages/{name}` creates or changes one, `DELETE` takes it out of the configuration (what it keeps stays there), and
`POST /admin/storages/test` writes a small file, reads it and deletes it. One that a source uses isn't removed, nor renamed, nor
loses that path (`409`). They need `settings`; who has `infrastructure.read` or `backup` sees only the names, to choose one.

## Over MCP

An agent works on a schema with the tools of its MCP: it reads and evaluates the model, changes it (`model_patch`),
saves in the workbench and runs the commands with a preview (`command_preview`, `command_run`), with the permissions of
its role; the tools that write only with `mcp.workWrites: true`. Management has its own MCP, `POST /admin/mcp`, with the
`admin_*` tools (writing with `mcp.adminWrites: true`). See [AI agents](../ai/Tools.md).

## The API

The REST routes are in the [REST API](Rest.md#administration); a workspace is named by its route in one URL segment
(`iot%2Fv1`).
