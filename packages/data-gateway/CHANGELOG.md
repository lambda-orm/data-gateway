# Changelog

All notable changes to this project will be documented in this file.

## Versions

### 9.53.0 (2027-01-02)

- **The configuration can be kept in more places than git**: Spring Cloud Config (only read), S3, Azure Blob, Google Cloud Storage, FTP, SFTP
  or a directory (`repository.type`), compressed (`compress`) and encrypted (`encrypt`) if wanted.
- **The gateway can start from its repository**: with `repository.loadOnStart`, or without any file, with the variables `DATA_GATEWAY_REPOSITORY_*`
  of its deployment. If the repository doesn't answer, it starts with the last good copy.
- **The values of the variables in a vault** (`vault`): HashiCorp Vault or OpenBao, AWS Secrets Manager, Azure Key Vault or Google Secret Manager.
  It is opened first, so that the credential of the repository can be in it, and read again from time to time: a schema whose variable changed is
  loaded again, without a restart.
- **Queries of MySQL and MariaDB no longer connect each time** (λORM 0.4.0): the connections and the prepared statements are kept. In λORM alone, a
  query by key went from 487 to 43 µs in MySQL and from 423 to 46 µs in MariaDB. SQLite also keeps its prepared statements.
- Less time to compile a query and to evaluate the expressions that run in the gateway.
- **An integer that doesn't fit its column is an error** in PostgreSQL and Cassandra: before, the largest one of the column was written, and the answer
  had the one sent. Those of 64 bits over 2^53 no longer lose their last digits.
- **An import in MongoDB keeps the composite children inside their document**: before, they were documents of their own. Children whose parent is not in
  the data are an error.
- A text of a query that looks like a mark of a template (`{1}`) is still a text.
- `upsert` looks for the row by the key of its target in all the dialects with `MERGE`: before, only in SQL Server and Oracle.

### 9.52.2 (2026-12-30)

- λORM 0.3.12, without changes in what it does: the first version of λORM published by GitHub Actions, as the image of the gateway.

### 9.52.1 (2026-12-30)

- The image has the licenses of what it carries of others in `/licenses`: its crates, Oracle Instant Client, Debian.
- λORM 0.3.11: the logos of some known products whose license doesn't allow them here are now an icon of their own.

### 9.52.0 (2026-12-30)

- **The root of each transport, in a browser, is a page to try it**: Swagger UI in `http`; every method of `webSocket`, with its parameters, an example and
  its answer; and the tools, resources and prompts of each schema in `mcpHttp` and `mcpWebSocket`, as a list or as cards. The credential is written in the page, or the IDE that
  opened it gives it, and stays in its memory. Who doesn't accept `text/html` gets what it got before.
- **The MCP of management also by WebSocket and by HTTP+SSE**: `ws://…/admin/mcp`, and `GET /admin/sse` with
  `POST /admin/messages`, with the session of management; they close when it ends. `GET /admin` tells them (`mcp`).
- The page of `mcpHttp` with `?transport=sse` goes by its HTTP+SSE (`legacySse`).
- **Swagger shows the events of `subscribe` as they come**, in a panel that closes the stream: before, it waited for an end that never came. With
  `?tag=subscriptions` it has only that operation.
- **`transports.<t>.publicUrl`**: where who is outside reaches the transport. `GET /transports` tells it, with `page`, and the IDE opens it.
- `asyncapi.json` has the methods of the WebSocket with their parameters and an example (`x-methods`).
- **The documentation an agent reads** (`docs_search`, `docs_read`, `lambdaorm://docs/…`) is the one of the wiki of today: the options the gateway
  doesn't read yet are marked, the defaults are those of the code, and it has the procedures and functions, `POST /call`, the interactive transactions
  by REST and the methods of WebSocket that it lacked. Nine pages more: the domain and the infrastructure of the `lambdaORM.yaml`, views and roles, and
  the security, the RAG and the examples of the AI agents.
- **Fixed in the guides of the agents**: `upsert` goes by the primary key, the relation of an order to its customer is `oneToMany`, and a named query
  is the tool `query_[<namespace>__]<name>`.

### 9.51.0 (2026-12-30)

- **Limits by role**, besides `maxRows`: `maxTotalRows`, the rows of a read with those of its includes (`422 TooManyRowsError`); `maxBytes`, the largest answer (`413 ResponseTooLargeError`); `maxQueriesPerMinute`, of each user and by every
  transport together (`429 TooManyQueriesError`, with `Retry-After`); and `timeout`, the most time of a query (`504 TimeoutError`). `whoami` tells them.
- **Of several roles in a schema, the least restrictive limit applies**, also `maxRows`: before, that of the role it was working with. If one of its
  roles doesn't have a limit, the user has none.
- **A query that passes its time ends in the database too** (PostgreSQL, MySQL, MariaDB, SQL Server, Oracle): before, it went on to its end and
  kept its connection, and a few of them left the others without any.
- `Retry-After` says the seconds to wait when they are known.
- **Answers up to 40 ms sooner**: the last piece of an answer waited until the client acknowledged the one before, which Linux delays. The connections
  of the gateway now send each piece at once (`TCP_NODELAY`).
- λORM 0.3.10.

### 9.50.0 (2026-12-29)

- **A view can exclude the primary key, and any other key** (λORM 0.3.9): `{ name: id, exclude: true }`. λORM still uses it to join the
  includes, but it isn't returned and it can't be named in a query. A write by that key, or with includes joined by it, is an error. Who
  subscribes to that entity gets no notice of the writes that carry keys. Before, the whole schema was rejected.
- **The rows in binary** (`Accept: application/vnd.lambdaorm.rows`, `docs/ROWS_FORMAT.md`) of `execute`, `queries/{name}`, the reads in
  streaming and those of an interactive transaction: 100 000 rows of 16 columns are 11 MB instead of 37 of JSON, and they are sent while they are
  encoded. Only for who asks for it: the clients of Java, Go, C# and Rust do. Without that `Accept` nothing changes.
- **A large `execute` of PostgreSQL is encoded while its rows come from the database**, and each part of them is freed: they are no longer all in
  memory. In binary the client gets the first ones at once; in JSON the answer waits for the end, to keep its status, its `ETag` and its
  `Content-Length`. Not in the reads with includes, nor in the named queries and the transactions.
- A small answer in JSON is written without passing by another thread.

### 9.49.0 (2026-12-28)

- **The rows of a query to files of a storage, by MCP**: `export_storages` and `export_query`, for results too large for an agent to read. They need the
  action `export`, and the second one `mcp.workWrites`.

### 9.48.0 (2026-12-28)

- **Encrypted and signed backups**, the same for every engine (λORM 0.3.8): `encryption` of a storage, with the public keys, the key that signs and
  whether nothing is kept without encryption. `encrypt` when starting one; `identity`, its private key, when restoring it: it isn't kept.
- **The encryption by storage, by path or by source**: a path has its own `encryption`, or `false`; the `backup` of a source says `encrypt`; and each
  backup can change it. What the storage requires can't be loosened below.
- **The compression can be chosen**: `none`, `gzip` or `zstd`, with its level, by storage, path, source or backup. Without choosing it, gzip as before.
- **Each backup says with what it was made**: `compression`, and `encryption` with its algorithm and the reference of the keys that open it;
  `by`, who asked for it, and `elapsedMs`, how long it took.
- **The signature is checked before the database is touched**: a backup that was changed, or that somebody else made, isn't restored. In a storage with
  `encryption`, one from before needs `unsigned: true` and the action `destructive`.
- **The rows of a query to files of a storage** (`POST /{schema}/exports`): one or several, split by rows or by size, compressed and encrypted as the storage
  and its path say. The gateway writes them, without going through the browser. It needs the new action `export` of a role; those with `'*'` have it.
- By MCP the backups are started, encrypted or not; no tool takes a private key.

### 9.47.0 (2026-12-28)

- **Passwords that rotate without a restart**: a folder of secrets of the deployment (`DATA_GATEWAY_SECRETS_DIR`, `/run/secrets` by default), a file for each
  variable. When one changes, only the schemas that use it are loaded again; when a database refuses the password, the folder is read at once
  and a query is run again. The folder wins over the environment and the `.env`: **a gateway that already has a `/run/secrets` uses it**.
- **Where each variable has its value** (`GET /admin/settings/variables`), of the configuration and of each schema, never the value.
- **Storages** (`storages`): a folder, an FTP or an S3 with its paths, said once. A source says `backup: { storage, path, folder }`: a path of the storage, and a folder inside it, both optional.
- **The settings of the gateway** in the administration (`/admin/settings`): its configuration read and written, a git repository for it
  (`repository`), and `pull`, `push`, `download` and `upload` of all its files, showing first what changes.
- **The action `settings`** of a role of the administration. Its configuration whole also needs `roles`.
- The image has `git`.

### 9.46.0 (2026-12-28)

- **Where the backups of a source go is of the source** (`backup: { type: file | ftp | s3, … }`), beside its connection: it is said also when the
  connection is a variable. Its values can be variables of the `.env`. The `backup` of a connection still works.

### 9.45.0 (2026-12-28)

- **Backups of the sources**, and their restore: to a folder of the gateway, an FTP or an S3 (`backup` in the connection of the source), through
  its connection, without tools of the engine. Started, followed, stopped, resumed, cancelled, restored and deleted by REST
  (`/{schema}/sources/{source}/backups`, in the Swagger), by WebSocket (`backups.*`) and by MCP (`backup_*`).
- **Backups of a stage**: all its sources in parallel and with the same id, started, stopped, resumed and cancelled together
  (`/{schema}/stages/{stage}/backups`, `stageBackups.*`, `stage_backup_*`).
- **The actions `backup` and `restore`** of a role; what loses data also needs `destructive`. A role with all the actions (`'*'`) has them.
- The WebSocket of management tells `backup.started` and `backup.finished` (of a stage, `stageBackup.*`), and a listener of a project can be
  `on: [backup, restore, stageBackup]`.

### 9.44.0 (2026-12-28)

- **The roles of an identity provider with names of its own**: `principal.roles.map` of `adapter: jwt` says which roles of the gateway each one gives
  (`map: { shop_admin: [shop.shop.support, admin] }`). One that isn't in the map is taken with its own name, as before.
- **The keys of a provider reached at an internal address**: `jwksHost: issuer` asks `jwksUri` as the public address of the issuer, for one
  that answers no other.

### 9.43.0 (2026-12-27)

- **22 public sources among the known schemas**: databases (Ensembl, Rfam, RNAcentral, UCSC, FlyBase), APIs (World Bank, USGS, GBIF, UniProt,
  openFDA…) and MCP servers (Microsoft Learn, AWS Knowledge) that anyone can use, with their connection and without a mock.
  `GET /admin/known-schemas` marks them with `public`, and `GET /admin/known-schemas/{name}` gives their `connection`.
- **A known MCP server keeps its tools and parameters** when the wizard adds it: they were lost.
- λORM 0.3.4: `items` of a source takes a place in a list, for the APIs that answer `[page, rows]`.

### 9.42.0 (2026-12-27)

- **A source of an engine without tables to read** (`Redis`, `Cassandra`, `Elasticsearch`, `Prometheus`…) can be added by the wizard:
  `POST /admin/schema-wizard/preview` with `onlySource: true` adds it with its mapping and its place in the stage, without entities.
- **The test of a connection works with every engine**: one that isn't asked in SQL was sent a `SELECT 1`. Now its server is
  reached, by its url, its endpoint or its host; `FerretDB` is pinged as MongoDB.
- λORM 0.3.3, with the stores of telemetry (`Loki`, `Tempo`, `Prometheus`…), and the driver of `Cassandra` and `ScyllaDB`, that wasn't in it.

### 9.41.0 (2026-12-26)

- **The workbench is kept in a file for its root and one for each project** (`workbench/workbench.yaml`, `workbench/projects/<name>.yaml`), as the
  application of a schema and its projects; it was a file by item. What there is is still read, and the first change turns it into this, with
  the same ids: a gateway before this one doesn't read it then. A file with something that isn't understood is never written.
- **The performance tests are kept in the workbench**, and their reports in `workbench/.reports/` (`/admin/workbench/reports`): they were only in
  the browser. `GET /admin/workbench` says which `kinds` it keeps. In the MCP, `performanceTest` in `workbench_save`, `_list` and `_get`.
- A diagram saved keeps the order of its fields and the ones it hides: they were lost.

### 9.40.0 (2026-12-26)

- **A source removed with what is only its own**: `GET /admin/workspaces/{route}/sources/{source}/related` says which entities,
  mapping, views, roles and projects nothing else uses, and `POST …/remove` removes the source, its rules in the stages and
  what the body chooses (`views`, `projects`, `entities`, `mapping`), all in one write or nothing.

### 9.39.1 (2026-12-25)

- **Different queries, one after another, no longer wait for the state of the gateway**: each time a connection changed of query,
  what it was doing was written to the state before the answer (with the SQLite of the volume, some 12 ms each, one at a
  time). It is written apart, every 10 s at most, with the last one.

### 9.39.0 (2026-12-25)

- **The known products can be tried with their sample data (mock)**, without the product nor a connection: `known.dialect: "Mock"`
  in the routes of the wizard, and `POST /admin/workspaces/{schema}/known-mock`, which makes its SQLite in `data/mock` of the
  workspace. `/admin/known-schemas` says which have it (`Mock` in `dialects`), and with how many entities (`mock`). The IDE offers
  it from 1.39.0.

### 9.38.8 (2026-12-25)

- λORM 0.3.2.
- **`page`, `first` and `last` inside an include are a `400` that says so**: they would be of the rows of all the parents, not of each
  one.

### 9.38.7 (2026-12-25)

- λORM 0.3.1.
- **`Entity.bulkDelete()` deletes a list of rows by their keys** and answers how many: the clients and the IDE offered it, and it was
  always an error. With more than one row it runs in a transaction; it applies the filter of the writes of a role.
- **The text of `includes`, `startsWith` and `endsWith` is literal on SQL**: a `%` or a `_` in it was a wildcard. `like` doesn't change.
- **Deleting a row that others reference is a `409` with the category `foreign_key` on SQL Server too**: it was a `500`.
- What a dialect doesn't have is a `400`, not a `500`.
- **SQL Server: `push` creates `NVARCHAR` and `DATE` columns** (a character out of the code page of the database was lost, and a date
  after 2079 was an error). A table that already exists doesn't change.
- **An insert of a key that already exists is a `409`** on the engines that keep a document by row (Redis, etcd, CouchDB, Elasticsearch,
  Solr, DynamoDB, Couchbase, Cosmos DB): it replaced the row. On them, a script reads what it wrote, and `distinct`, `having` and
  the sort by an aggregate work.
- **A `bulkInsert` is split by the most parameters its engine takes** (MySQL, MariaDB, SQLite, libSQL, H2, CrateDB); on Oracle it takes
  a property with a reserved name.
- MongoDB: the relation of a relation (`p.product.category.name`) was empty; an aggregate of no rows is a row.
- libSQL: `push` creates the foreign keys, and a read can pass 10 MB. Dates up to 9999-12-31.
- A request that fails unexpectedly answers a `500` with its message, on every transport: the connection was cut, and a
  message of a WebSocket had no answer.

### 9.38.6 (2026-12-25)

- **λORM 0.3.0. It fixes a security failure in how an expression is read: updating is advisable.** An expression has a limit
  of nested levels and of chained operators; past it, it is a `400` (a list of values goes in an `in`).
- **A parenthesis, a bracket or a quote that is not closed is a `400`**: the query that ran was another one.
- **`!in(p.x, list)` with an empty list gives every row** on every engine; on SQLite, MySQL, MariaDB and H2 it gave none, and on
  SQL Server it was an error.
- **`between` includes its two ends** also on MongoDB and in memory.
- A boolean as a condition (`filter(p => p.active)`) on SQL Server and MongoDB; the values of an enum, `count(p.x)` and the texts
  that are null on MongoDB; `toNumber` with decimals on MySQL and MariaDB.
- **`pull` no longer changes the types of the model** when the column is the one its dialect creates: a `boolean` became an
  `integer` on MySQL and MariaDB, a `json` a text on MariaDB, SQL Server, H2 and Oracle, an `integer` a `decimal` on Oracle.
- **The import of a stage**: a cycle of relations is cut at an entity that is part of it, an id is translated only once when two
  relations share their column, and a counter that is not the key takes the number that the database generated.
- A query with a subquery over an entity with a `json` property was an error; the filter of a view that is only a boolean
  property works.
- `fetch` and `pull` on SQLite: the foreign keys it can't add are not differences, and its keys don't become `autoIncrement`.

### 9.38.5 (2026-12-24)

- **λORM 0.2.1. It fixes security failures: updating is advisable**, above all when some role has the action `script`, or
  writes to a source that is neither SQL nor MongoDB.
- **A script has the permissions of who runs it**: every sentence of it uses the view, the context and the limits of its
  role, and only the stages of its role (`403` with another). On another stage it also has its context, so a
  `writeValue: context.username` works there.
- **The filters of a role and a view apply whole to every write**, in every kind of source.
- **A query that is not well written is a `400`** (`SintaxisError`): a `sort` as in JavaScript, an operator without its operand.
- An update that leaves a row as it was, on MySQL and MariaDB, is no longer a `403` for a role with a filter.

### 9.38.4 (2026-12-24)

- **λORM 0.2.0**: the schemas of known products are in a library of their own, `lambdaorm-schemas`. `/admin/known-schemas` and
  the wizard of a source give the same ones.
- A source over Prometheus or VictoriaMetrics whose mapping has several metrics (`*`) can use `rate`, and Tempo and
  VictoriaTraces give the start of a span in nanoseconds (λORM 0.1.25).

### 9.38.3 (2026-12-24)

- **λORM 0.1.24. It fixes a security failure in the filters of the roles and the views: updating from an earlier version is
  advisable.**
- **A parameter a query uses and its `data` doesn't have is a `400`** (`ValidationError`) with its name and the similar one
  that came (`the parameter price … did you mean prize?`), by every transport: it was taken as a null, so an update emptied
  the property and a filter gave no rows. A null is given as null (`{ "price": null }`); an optional filter is
  `isNull(country) || p.country == country`, and its parameter goes in the `data` also when it is not used
  (`{ "country": null }`): a query that left it out has to give it. An insert and a whole entity (`update()`, `update(entity)`) can still leave an
  optional property out.
- **The filters of a role, a view and a mapping** compare the value of the row, also over a property the view hides or masks. A
  name in them that is neither a property nor `context.*` is an error when the schema loads.
- **`default`, `writeValue` and the constraints** apply to what `insert(entity)` and a parameter with another name write, and to a
  literal or an expression. What was stored before without its `writeValue` stays as it is until it is written again.
- **MongoDB**: an update with another property or an expression, a filter with `!`, and a value with a `$` in any place.
- **`bulkInsert` computes its expressions**, and the vectors as a parameter work on PostgreSQL and MariaDB.
- **The tools of the MCP of a schema** (`orm.schemas[].mcp.tools`) are the ones it offers and the ones it runs: its `include`
  takes the place of the global one, and its `exclude` is added to it.

### 9.38.2 (2026-12-23)

- **A `default` without quotes** (`default: 0`) in the `lambdaORM.yaml` is a string also for the wizard of a source, the
  project of a known product and the preview of `generate`, as λORM takes it when it reads the file: they answered
  "invalid type: integer `0`, expected a string".
- **Authorize of Swagger** (`/doc`) and `/openapi.json` offer the credentials the configuration takes: the API key in its
  header, a token, a user and its password. They always said a bearer token.
- **The documentation an agent reads** (`docs_search`, `docs_read`) is the wiki of today: the new IDE, the known products,
  the wizard of a source, and an MCP server as a source.

### 9.38.1 (2026-12-23)

- **The `description` of a stage** in the `lambdaORM.yaml` stays when pull, introspect or incorporate write it, as that of
  a source.

### 9.38.0 (2026-12-23)

- **A view with its roles in a file of its own** (`infrastructure.views: [{ name: crm, file: views/crm.yaml }]`, λORM ≥
  0.1.23), as the projects have theirs. A schema whose view has no file, or a wrong one, doesn't load. The changes of
  the model (`PATCH`, `model_patch`, `admin_schema_patch`) see each view complete and write it where it is: with a new
  `file` it moves there, without it it goes back to the `lambdaORM.yaml`. `GET …/schema?complete=true` and `model_get`
  give the views complete; `GET|PUT …/view-file?file=` is the text of one (`infrastructure.read`, `.write`). A copy of a
  workspace takes the files of its views. A file is of one view or of one project only: who edits the queries of a
  project can't change what a role reads.
- **An entity or a property renamed is renamed in the roles of the views too** (and a property in the views): the change was
  rejected, because the role named one that was not there. They are also in who uses it.
- **An MCP server as a source** (the dialect `Mcp`, λORM ≥ 0.1.22): its tools are the operations of the entities, and 16 known
  products are read that way (`gitea_mcp`, `grafana_mcp`, `netbox_mcp`…). A server by stdio needs `LAMBDAORM_MCP_STDIO=true`.
- **A schema from a database** (docs/SOURCE.md §11), for the wizard of the IDE: `POST /admin/schema-wizard/structure`
  (the tables of a connection that is not saved, or of a source) and `POST /admin/schema-wizard/preview` (the
  `lambdaORM.yaml` with the tables and columns chosen; nothing is written). `POST /admin/workspaces` takes `text` and
  `variables` (its `.env`).
- **A source of a REST API from its OpenAPI document** (or Swagger 2.0; docs/SOURCE.md §11.2): `openapi: { url }` or
  `{ text }` in the body of the wizard, also with emojis in its texts (that of GitHub). Its lists are the entities, with their fields, parameters, keys and routes (λORM ≥
  0.1.22).
- **A source of a known product** (docs/SOURCE.md §11): `GET /admin/known-schemas` and `/{name}`, `known` in the body of the
  wizard (its structure comes from the known schema, and its connection may be left for later), and
  `POST /admin/schema-wizard/project`: every query of its project planned on the entities and properties chosen, with why
  one can't be. `POST …/projects` takes the `content` of the project.
- **The command `test` also checks the queries** (`queries: true`): every query of the projects planned on the stage, without
  its database; the result is then `{ functions, queries }`. Without it, it answers as before.
- A copy of a schema (`copyOf`) has the files of its projects: without them it did not load.
- **`entityPrefix`** in the wizard: what the names of all the entities of a new source start with.
- **The `.env` of a schema without restarting**: a connection whose variable the gateway doesn't have in its environment
  takes it from the `.env` of the schema when the schema loads. One the environment has still wins.
- **`GET /admin/workspaces/{schema}/stages/{stage}/routing`** (it answered 501): each source of the stage with its
  condition and the entities it takes. Without it the IDE did not know the stages of a source: its commands were off,
  and there was no diagram of a stage.
- **Several changes of a schema in one write**: `PATCH /admin/workspaces/{schema}/schema` takes `{ patches: [ … ] }`, applied
  in order: all of them, or none.
- **The `description` of a source** in the `lambdaORM.yaml` stays when pull, introspect or incorporate write it (λORM
  does not have it and it was taken out).
- λORM 0.1.23 (from 0.1.20): a view with its roles in a file of its own; 389 known products, of them 169 read by their API
  and 16 by their MCP server; MySQL and SQLite quote more reserved words; in MySQL the date zero is read as null and only
  `TINYINT(1)` is a boolean.

### 9.37.1 (2026-12-21)

- **The workbench with a copy of an item**: two files of `workbench/` with the same id (a copy, or a seed copied again
  over a folder that was renamed) were two items with one id: the tree of the IDE showed them twice, brought back what
  had been moved, and a click on one opened the other. The second is now a problem of the workbench, not an item (a
  folder that is a copy, with what it holds).

### 9.37.0 (2026-12-21)

- **OpenTelemetry** (L73, L74), configured by the standard `OTEL_*` variables (the section `observability` is optional
  and they win over it); without an endpoint nothing is exported, `OTEL_SDK_DISABLED=true` turns it all off:
  - **traces by OTLP**: a `SERVER` span per HTTP request (`POST /{schema}/execute`, with `http.route`), WebSocket message
    (`query.execute`) and MCP call (`tools/call orm_execute`), child of the caller's `traceparent` (the header, or
    `params._meta.traceparent`); λORM's spans under it (`lambdaorm.execute` and a `CLIENT` span per sentence with
    `db.system.name`, `db.namespace`, `db.operation.name`, `db.collection.name`, `db.query.summary`, never the values
    of the parameters), the reads in streaming too. The sampler respects the caller's decision (`parentbased_*`);
  - **metrics by OTLP** and at **`/metrics`** (it answered empty): `http.server.request.duration` and λORM's
    (`db.client.operation.duration`, `lambdaorm.query.duration`…), in Prometheus as
    `http_server_request_duration_seconds`, `db_client_operation_duration_seconds`…;
  - **logs**: each line by OTLP linked to its span, and `logger.format: json`, the log data model of OpenTelemetry on
    stdout;
  - exporting never holds a query: bounded queues, sent from threads of their own; a collector that is down doesn't
    slow the requests.
- **The audit of the writes** (`audit.enabled`, now on by default; `audit.includeData`): a JSON line `type: audit` on
  stdout for each `execute` that writes (named queries and interactive transactions too), script and stage import, with
  the credential, the actions and entities, the rows, the time, the result and the `traceId`; with an endpoint, a log
  record `audit` in the trace of its request.
- `observability.exporter.headers` in the file stops the start: the tokens of the exporter go only in
  `OTEL_EXPORTER_OTLP_HEADERS`.
- **λORM 0.1.20**: the endpoint of each signal, the sampler, the resource and the interval of the metrics of the
  configuration; `db.query.summary`; the names of Prometheus with the suffix of their unit.

### 9.36.0 (2026-12-19)

- **λORM 0.1.19**: a grouped query that sorts or filters by the alias of an aggregate of its map
  (`map(p => ({ total: sum(p.total) })).sort(p => desc(p.total))`, `having(p => p.total > 10)`) works: the sort used the
  property of the entity with the alias' name (an error in Postgres, the wrong order in SQLite), and the having named
  the alias, which Postgres doesn't see there.

### 9.35.0 (2026-12-19)

- **λORM 0.1.18**: many queries with several includes at once no longer hang until they time out: with every connection
  of the pool held by a query that waited for another to read its includes, none ended. A query now takes another
  connection only if one is free, and reads its includes one after the other otherwise.

### 9.34.0 (2026-12-19)

- **λORM 0.1.17**: an `update` with an include inside an include of compositions
  (`Properties.update().include(p => p.thresholdBands.include(b => b.values))`) saves the children of the children too;
  it lost them without an error.

### 9.33.0 (2026-12-18)

- **Queries across sources**: a `map`, a `sort`, a `having` or a `filter` with a field of a relation of another source
  (`p.country.name`) no longer fails with *Not exists entity* or *not found mapping*: the gateway built it as a JOIN to
  know if it reads or writes, before λORM split it. `plan` gives the sentence of each source and `inMemory`.
- The prompts `from-sql` and `mock-stage` ask for the mapping of one entity, not for all of them.

### 9.32.0 (2026-12-18)

- **Prompts of the MCP of a schema**, one for each job that repeats, for any schema: `ask`, `explore-entity`, `from-sql`,
  `model-change`, `case-queries` and `mock-stage`, besides `start`. Each one is a file of `assets/prompts/` (a header and
  a template): a new prompt is a new file. `prompts/list` gives the ones whose tools the credential has; `prompts/get`
  answers `-32602` when a required argument or a tool is missing.

### 9.31.0 (2026-12-18)

- **λORM 0.1.16**: `stage import` leaves out the rows of an entity the schema doesn't have, as before 0.1.15 (it
  failed with *Entity Employees not found*; 9.30.0 had no image because of it).

### 9.30.0 (2026-12-18)

- **λORM 0.1.15**: `stage import` (and the seed) inserts each entity in its own step, composite children too (taken
  out of their parent's rows, once even when they come under two parents), ordered by what they reference, and only the
  entities that bring rows; so a cycle through composite children is ordered or cut like a direct one (it failed with
  *cannot be sorted by their relations*).
- The example of the MCP tool `stage_import` gives the data as `stage_export` returns it
  (`{ "entities": [{ "entity", "rows" }] }`; it said `{ "Countries": [] }`, which failed with *missing field entities*).

### 9.29.0 (2026-12-18)

- **λORM 0.1.14**: `stage import` (and the seed) imports entities whose relations make a cycle: the optional relations
  that cut it are inserted null and set once every row is in (it failed with *cannot be sorted by their relations*); a
  cycle of required relations fails naming each relation once. `stage delete` uses the same order.

### 9.28.0 (2026-12-18)

- **λORM 0.1.13**: a string in a `json` property that is not JSON text is written as the JSON string it is (`dry` →
  `"dry"`; it failed in Postgres with *invalid input syntax for type json*), so what is read from a json column can be
  written back; the check of the `enum` of an optional property with no value passes (it failed with *invalid value for
  property*).

### 9.27.0 (2026-12-18)

- **`context.username` is the name of the user**: the context of λORM of every request carries `username` (who calls,
  unless its identity already says it), as the documentation said: a `default: context.username` or
  `writeValue: context.username` of the schema (the audited `createdBy` / `updatedBy`) was left null, and an insert
  into an entity with `updatedBy` required failed (`Cannot be null property updatedBy`).

### 9.26.0 (2026-12-17)

- **A way in for an agent that knows nothing of λORM**: the guide `lambdaorm://guide/start` (what λORM and the gateway
  are, the first five calls, the query language in one box with SQL → λORM, where everything else is, the rules), first
  in the resources and in `docs_search`; the instructions of the MCP send the agent to it first.
- **The prompt `start`** in the MCP of each schema (`prompts/list`, `prompts/get`; capability `prompts`): the guide, the
  names of the entities of the schema and, with the argument `task`, the task. In Claude Code, `/mcp__<server>__start`.

### 9.25.0 (2026-12-17)

- The documentation for the agent synced with the wiki (the IDE's AI › MCP › Resources).

### 9.24.0 (2026-12-17)

- **The documentation of the AI agents** for the agent itself: the pages of the new section *AI agents* of the wiki
  (connecting an agent, its tools, the roles and users of the agents, sessions, how to work) served as
  `lambdaorm://docs/ai/<page>`, in `docs_search` and `docs_read` (`section: "ai"`).

### 9.23.0 (2026-12-17)

- **Every connection among the sessions** (docs/DATA_GATEWAY_SESSIONS_PLAN.md §7.1): besides the logins of management,
  every client that connects with its credential to REST, WebSocket or MCP (an AI agent too) is listed in
  `GET /sessions?all=true` while it is active, with its user, its roles, its transport, its client (the `clientInfo`
  of MCP's initialize), its key and what it called last. Its token is random and never given; the limit of sessions
  per credential doesn't count them.

### 9.22.0 (2026-12-17)

- **The AI agents come with every gateway** (docs/AI_MCP_TOOL_WORK.md §10, docs/DATA_GATEWAY_AUTHORIZATION.md §3.4.1):
  in each schema the roles `agents.security`, `agents.modeler`, `agents.developer`, `agents.performance` and
  `agents.analyst`; the role of the administration `agent_admin`; and the users `agent-<role>` and `agent-admin`,
  without a key unless `DATA_GATEWAY_AGENT_<ROLE>_KEY` gives one (or it is created in the administration). The
  configuration overrides one by naming it; `authorization.agents: false` and `orm.schemas[].authorization.agents:
  false` turn them off. A schema created in management gets them.
- **The view `agents`** (every entity, read only, `pii: mask`, one role per kind of agent): a new workspace is born with
  it; `model_agents_view` and `POST /admin/workspaces/{path}/agents-view` add it to one without. A role of a view the
  schema doesn't have reads nothing but keeps its actions (before: every call failed, "View: agents not found").
- **`model_review` warns of a view that masks the personal data when no property is marked `pii`** (`piiUnmarked`).

### 9.21.0 (2026-12-17)

- **Every MCP tool in the permissions**: `GET /admin/access` gains `tools` (every tool of the MCP of a schema and of
  management: its server, title, the permissions that show it, whether it writes and what the configuration must say
  too: `mcp.workWrites`, `mcp.adminWrites`, `scripts.enabled`, `transactions.enabled`, `freeQueries`) and
  `toolsByPermission`. The IDE lists them on its page of permissions.
- **Roles for AI agents** (docs/AI_MCP_TOOL_WORK.md §10): the template of a view `agents` (`pii: mask`) and five
  roles (security, modeler, developer, performance, analyst) with what each may do besides reading.
- `command_preview` no longer says that `fetch` has a preview: its `command` lists only the ones that change the
  databases or the model; the ones that only read (`fetch`, `version`, `export`, `migrations`, `test`) run with
  `command_run`.

### 9.20.0 (2026-12-17)

- **The tools of work in the MCP of a schema** (docs/AI_MCP_TOOL_WORK.md): what the IDE does with a connection, for an
  agent with only the schema's MCP (its key in a header, no session): its workbench (`workbench_list`, `workbench_get`,
  `workbench_save`, `workbench_remove`: folders, queries, scripts, diagrams, panels), its model (`model_get`,
  `model_patch`, `model_references`, `model_validate`, `model_history`), its projects (`project_list`, `project_get`,
  `project_create`, `project_element_save`, `project_element_rename`, `project_element_remove`,
  `project_function_test`) and the commands on its databases (`command_list`, `command_preview`, `command_run` with the
  preview's `previewId`, `job_list`, `job_get`). They run the code of management: the same permissions, versions (412)
  and audit. Each with examples and its `outputSchema`. The ones that write only with **`mcp.workWrites: true`** (off by
  default).
- **The documentation for an agent, in the MCP of a schema**: short guides (`lambdaorm://guide/work`, `…/schema`,
  `…/scripts`, next to `…/expressions`) and the English pages of the wiki (`lambdaorm://docs/<section>/<page>`:
  queries, schema, usage, gateway, IDE), embedded in the binary (offline, of the version that answers;
  `scripts/sync-docs.py` copies them). As resources and as two read-only tools for every credential: `docs_search`
  (the best pages for a text, with the lines where it is) and `docs_read` (a whole page).
- **`model_review`**: a deterministic checklist of the domain, each finding with its place (`at`) and severity —
  relations to entities or properties that don't exist, unknown enums (error); no primary key, empty enums (warning);
  no description, texts without a length, relations without a target, unused enums (info).

### 9.19.1 (2026-12-17)

- **The output schemas of the MCP tools are flat**: every definition written in place (no `$ref` / `$defs`) and no
  `anyOf` / `allOf`, so that any client reads every field without resolving references (the IDE showed none for
  `schema_entities`, `schema_enums`, `schema_sources`, `schema_mappings`, `schema_stages`, `orm_plan`, `admin_job`,
  `admin_command_run`, nor the fields of a list of definitions). A tool that answers all or one by name has both in
  one object: the list under its key and the fields of one item. A test checks every schema is flat.

### 9.19.0 (2026-12-17)

- **Every tool of both MCPs (a schema's and the administration's) declares its `outputSchema`** in `tools/list`: what it
  answers, each field described, with `examples`, so that an agent knows what it gets before it calls. A named query's
  comes from its model (its fields and those of its includes). The schemas are open (never `additionalProperties:
  false`) and require only what is always there.
- A tool with an output schema always answers `structuredContent` in that shape, whatever its size (MCP asks for it): a
  value that is not an object goes under a key of its own (`orm_execute` and named queries `{ rows }` / `{ row }`,
  `orm_execute_script` `{ rows }` / `{ value }`, `orm_model` `{ fields }`, `schema_views` `{ views }`, a list of
  `schema_entities` `{ entities }`, `admin_jobs` `{ jobs }`, …). The text content is unchanged (the value as REST gives
  it): the clients keep reading it. Tests check that every tool has one and that its examples fit it.

### 9.18.0 (2026-12-17)

- **Every tool of both MCPs (a schema's and the administration's) has several examples** in its input schema: JSON
  Schema `examples` (the requests) and `x-examples` (`[{ name, description, request }]`), over the entities of the schema
  (its first entity, its key, a text field, a relation, an enum) and, in the administration, the first schema the
  credential reads. A named query has one, with a value for each parameter. A test checks that every example fits the
  input schema of its tool.

### 9.17.0 (2026-12-17)

- `GET /transports` tells `mcpWebSocket` too (as the gateway in Node) and, on `mcpHttp`, `legacySse`: the IDE lists
  them in its Endpoints.
- The OpenAPI documents `GET /{schema}/subscribe` (tag `subscriptions`): its parameters and its events
  (`text/event-stream`); `GET /transports` says `ssePath` on `http`.

### 9.16.0 (2026-12-16)

- **The connections and the transaction of an execution** (λORM 0.1.12): `options.maxConnections` and
  `options.maxConnectionsPerSource`, the connections it takes at once (of all its sources, of each one: the first of
  each source always; more, to read the includes in parallel, only if they fit); `options.transactional`, `true` in a
  transaction (a read too), `false` without one (each sentence commits on its own, a script too); without it, as
  before.
- **A script takes its `timeout`, `maxIterations` and `rollback`** from its options (`POST /script`): the first two
  never more than `scripts.timeoutMs` / `scripts.maxIterations`; before, the gateway always used its limits.

### 9.15.0 (2026-12-16)

- **The trace of an execution** (`options.trace`, docs/TRACE.md, λORM 0.1.11): `execute` also gives what λORM did for
  it, as a tree of spans with their times (the expression, its compilation, the connections, each sentence with its
  includes, the transactions, the cursor of a read in streaming): as JSON `{ result, trace }` (a failure, in
  `details.trace`), in streaming the lines `{"@trace": event}` among the rows as they happen, by WebSocket the
  notifications `query.trace`. Without `options.trace` nothing changes.

### 9.14.0 (2026-12-15)

- **The users and the roles from the administration** (docs/DATA_GATEWAY_AUTHORIZATION.md §8), as the IDE manages
  them: `GET /admin/users`, `PUT /admin/users/{name}`, `POST …/keys` (a new API key, its value shown once),
  `DELETE` and `POST …/revert`; the same for `/admin/roles/{name}` (of the administration) and
  `/admin/schemas/{schema}/roles/{view.role}` (what the gateway adds to a role of λORM of a schema); `GET /admin/access`,
  `/admin/scopes`, `/admin/changes` and `/admin/state`. They are kept in the state of the gateway over those of the
  YAML (a removed one of the YAML stays removed, revert goes back to it), with passwords and keys only as their
  hashes, every change recorded with who, when, before, after and its reason (never a secret). Nobody gives itself
  what it doesn't have, and some role of the administration keeps the action `roles`. Every replica reads them again
  when they change (`state.refresh`, 30 s by default). The creator of a workspace keeps `default` of it.
- Fix: forgetting the state of the IDE of one credential (`PUT /admin/session` with `state: null`) removed the one
  of every credential: the delete of the state of the gateway had no filter.

### 9.13.0 (2026-12-15)

- **The history of a schema**: every change of the administration (the whole `lambdaORM.yaml`, an element of it, the
  `.env`, the file of a project, a new project, an element of a project) goes to `<paths.logs>/changes.jsonl` as an
  event `schema.change` with who, the target, the element before and after, the JSON Patch and the versions, the
  format of λORM and of the gateway of Node; `GET /admin/workspaces/{schema}/history` reads it, the newest first
  (`since`, `target`, `kind`, `limit`, `cursor`), the changes the gateway of Node wrote too. A change of the
  `lambdaORM.yaml` leaves its version in `schema.hash`, for λORM not to take it as a change from outside.
- **The state of the IDE survives a restart**: `GET|PUT /admin/session` (the tabs of each credential, with their
  drafts) keeps it in the state of the gateway (`dg_ui_states`, created by the push of the start), where the sessions
  are: SQLite in the volume, or `state.source` shared by every replica. Without a state (sessions in memory), in
  memory as before.
- **The projects of the application** in the administration, as the explorer of the IDE uses them:
  `GET|POST /admin/workspaces/{schema}/projects` (a new one in its file and in `application.projects`),
  `GET|PUT …/projects/{name}` and `GET|PUT …/project-file?file=` (the file of a project, with `If-Match`: 412 when it
  changed), `POST|PUT|DELETE …/project-elements` and `POST …/project-elements/rename` (a folder, a query, a script, a
  listener, a task or a function added, changed, renamed or removed, keeping the comments of the file; a renamed one
  takes the new name in its signature and in the calls of its tests) and `POST …/function-tests`. A change is kept
  only if the schema starts with it and, of a function or a script, its tests pass: else the file is put back and the
  answer is 422 (`SchemaStartError`, `FunctionTestsError` with the reports).

### 9.12.0 (2026-12-15)

- **The workbench**: `GET /admin/workbench` reads what is saved in each workspace (`workbench/`: folders, queries,
  scripts, diagrams and panels, one file each) and `PUT /admin/workbench` and `POST /admin/workbench/remove` save, move,
  rename and delete them, with the version of each item (412 when it changed since it was read) and the lock of the
  workspace (`.lambdaorm.lock`, the one of the gateway of Node). The files are the ones the gateway of Node writes, so
  the IDE shows the queries and diagrams saved with it. A new workspace has its `workbench/`.

### 9.11.0 (2026-12-15)

- **The whole metadata of a query** (λORM 0.1.10, `Orm::describe`): `POST /{schema}/metadata` (`query.metadata` of the
  WebSocket, `orm_metadata` of MCP) gives, besides what it gave, by sentence its source, mapping and table, the sentence
  it runs, its clauses as written and as resolved, the filters the mapping and the view add (with their origin), and
  how each field is read and written (`column`, `readMappingExp`, `readExp`, the mask of the view, `writeExp`,
  `default`), for reads and writes. It needs the new action **`metadata.read`** of a role (`'*'` and `default` have
  it); `plan`, `model`, `parameters` and `constraints` stay as they were, with `read` (docs/pending/METADATA.md).

### 9.10.2 (2026-12-15)

- λORM 0.1.9: `push` on tables that already exist adds what the model has and they don't: their unique key (unless
  the database has it as a unique index), their indexes and their foreign keys, compared by their columns as `fetch`
  does; an entity with `constraints` no longer stops it. On PostgreSQL the reading of a database sees a unique index
  that a foreign key of another table uses, and on MongoDB the indexes of an empty collection.

### 9.10.1 (2026-12-15)

- λORM 0.1.8: an enum and each of its values have `description` (an enum that extends another inherits its values, each
  with its own, not the one of the enum). The typings (`/{schema}/typings`) and the `model.ts` of `build` have them as
  JSDoc, and the models of the other languages as their doc comments.

### 9.10.0 (2026-12-15)

- The descriptions of the domain as JSDoc in the typings (`/{schema}/typings`): the editor of queries shows them on
  hover over an entity, a property or a relation.
- λORM 0.1.7: the code of `build` has them as the doc comments of each language: JSDoc in `model.ts` (the class, its
  `Qry` interface and its `Queryable`), and the comments of Go, C#, Java, Kotlin, Rust and Python in their models.

### 9.9.0 (2026-12-15)

- λORM 0.1.6: **descriptions**. An entity, a property and a relation of the domain have `description`, and so do a view
  and a role. A view gives its own to an entity (`entities[].description`), a property (by its name) or a relation
  (`entities[].relations: [{ name, description }]`); what it doesn't say keeps the one of the domain. The domain of a
  view (`/entities`, MCP `schema_domain`, `schema_entities`) has them. A role gives none (a schema error), and a view
  that only describes reads and writes as the domain.

### 9.8.2 (2026-12-15)

- λORM 0.1.5: a member of the entity written without the variable of the arrow (`part.name` for `r.part.name`) is a
  `SintaxisError` that suggests the variable (`did you mean r.part.name?`); before, it was a parameter that read null,
  with no join.

### 9.8.1 (2026-12-14)

- λORM 0.1.4: the SQLite it bundles is 3.54 (rusqlite 0.41), without CVE-2026-119375 (a database file with its `-wal`
  written by a less trusted party).

### 9.8.0 (2026-12-14)

- λORM 0.1.3 (lambdaorm, lambdaorm-base, expr3, h3lp, lambdaorm-cli): a to-one include is read once per query (a cache
  in memory per read, `options.includeCacheSize`, default 200 000, 0 = off), and rows are decoded and joined with
  fewer copies (tpch lab: C1 14.9 → 10.0 s, the same answers byte by byte).
- The answer of a read (`execute`, `query`) is written in pieces of 1 MB and sent as they are, with its
  `Content-Length`; its ETag is hashed while it is written and the result is freed after answering, not before (a read
  of 2 M rows: seconds less).
- It passes the conformance suite (`packages/conformance`) on its five transports, with the subscriptions and every
  client; `data-gateway-image.yml` runs it before pushing the image.
- **Files** (docs/FILES_AND_PANELS.md): `files` (global or `orm.schemas[].files`) with storages `s3` (SigV4 in the query
  string: AWS, MinIO, R2…) and `azureBlob` (service SAS), and the properties that keep their keys. `GET /files`,
  `POST /files/{entity}/{property}/upload` (`{ name, type, size }`: its type and its size within what the storage
  takes, `FileTypeError` 415, `FileTooLargeError` 413; the key made by the gateway) and
  `GET /files/{entity}/{property}/url?key=` (only a key a row of its view has); over WebSocket `files.list`,
  `files.upload`, `files.url`.
- **Subscriptions** (docs/SUBSCRIPTIONS.md): `GET /subscribe?entity=… | ?query=…&data=… | ?name=…` as Server-Sent
  Events, and `subscribe.entity`, `subscribe.query`, `unsubscribe` over WebSocket: `data.changed` of an entity (its
  keys, only those the view of who subscribed sees), `query.changed` with the new result (run again at most once per
  200 ms, sent only when it changed), `subscription.failed`.
- The transports `mcpWebSocket` (MCP on a WebSocket at `{schema}/mcp`) and, with `transports.mcpHttp.legacySse`, the
  HTTP+SSE of MCP (`GET {schema}/sse`, `POST {schema}/messages?sessionId=`).
- The keys of the context a client chooses (`orm.schemas[].authorization.context`: `{ query, ttl }`) in
  `options.context`: checked by their query (as default.owner, with the context of the identity), kept ttl seconds;
  403 `ForbiddenError` for a value that is not of who calls.
- A write with a credential that only reads is 403 `ForbiddenError` (the permission it lacks), as in the Node gateway;
  a refusal within its permission (a row out of its `writeExp`) stays λORM's `AuthorizationError`.
- `options.batchSize` of a read in streaming out of 1..10000 is 400 `ValidationError` (it was clamped).
- The named queries on an entity the view of who calls excludes are not listed (nor tools of MCP).

### 9.7.0 (2026-12-13)

- **Test of the connections** (docs/SOURCE.md §10), for the form of a source in the IDE:
  `POST {basePath}/admin/workspaces/{schema}/sources/check` (`{ stage?, sources?, timeout? }`) opens a connection of
  the sources of the schema with the pools it serves with (λORM's `check_connections`) and answers
  `{ checks: [{ source, ok, ms, error? }] }` (`infrastructure.read`);
  `POST {basePath}/admin/workspaces/{schema}/sources/test` (`{ dialect, connection, name?, timeout? }`) opens once a
  connection that is not saved, with its `${VARIABLES}` solved as λORM solves those of the schema (and from the `.env`
  of the schema, saying when the gateway doesn't have one yet), asks the server something (`SELECT 1`, MongoDB's
  `ping`, a TCP connection to the host of an API) and closes it: `{ ok, ms, dialect, error?, note? }`
  (`infrastructure.write`: it opens a connection where it is told). The timeout is 10 s by default, 60 s at most; a
  missing SQLite file is not created. The MCP of management has them as `admin_sources_check` and
  `admin_connection_test` (this one only with `mcp.adminWrites`).

### 9.6.0 (2026-12-13)

- `build -l java` writes the metamodel of each entity (`QProduct.java`: its properties as expressions of their type,
  its relations as methods) for the typed queries of the Java client (`repository.query(QProduct::new)`); not with
  `jpa`. `build -l csharp` writes `Metamodel.cs`, the metamodels of the C# client (`repository.Query(p => new
  QProduct(p))`), and `build -l go` writes `metamodel.go`, those of the Go client (`gateway.Typed(repository,
  NewQProduct)`).
- `build -l kotlin` writes `Metamodel.kt` (not with `jpa`): the metamodels of the typed queries of the Java client
  from Kotlin (`repository.query(::QProduct)`).
- `build -l python`: the code of the Python client, `model.py` (a dataclass per entity, with `from_json` and `to_json`
  for the names of the JSON, and its metamodel for the typed queries), a `<entity>_repository.py` per entity and
  `__init__.py`.
- `build -l rust`: the code of the Rust client, `model.rs` (a serde struct per entity and its metamodel for the typed
  queries, the one of `lambdaorm build -l rust` on `lambdaorm_gateway::typed`), a `<entity>_repository.rs` per entity
  on the `Repository` of the client, and `mod.rs`; the MCP of management (`admin_build`) takes it too.
- The MCP of management: `POST {basePath}/admin/mcp` on the `management` port (with the session of `/sessions`), each
  endpoint of `/admin` a tool with the same permissions (`admin_workspaces`, `admin_schema_get`, `admin_commands`,
  `admin_command_preview`, `admin_build`, `admin_structure`, `admin_validate`, …). The tools that write
  (`admin_schema_put`, `admin_schema_patch`, `admin_variables_set`, `admin_command_run`, the workspaces) only with
  `mcp.adminWrites: true`: by default an agent proposes a change and a person applies it.

- Every operation of a schema is a tool of its MCP: `orm_call` (the procedures), `transaction_begin`,
  `transaction_commit`, `transaction_rollback` (and `transaction` in `orm_execute` and `orm_execute_script`, with
  `transactions.enabled`), `queries_list`, `schema_typings`, `gateway_whoami`, `gateway_ping`. `general.whoami` over
  WebSocket, as `GET /whoami`.

- The procedures and functions of the databases the schema declares (G3, L10 of λORM): `POST /call/{name}`
  (`{ parameters, options }` → `{ out, rows, value }`) and `procedure.call` over WebSocket, with the action `call` of a
  role (a new one: the others don't change), on the source the stage says, by the names of its mapping. A declared
  function is also usable in a query, by its name. No SQL of the client: only what the schema declares.

- The schema a client generates (G10, for the schema generation of JPA): the command `generate`
  (`POST /admin/workspaces/{schema}/commands/generate/preview` with `{ stage, view?, schema: { entities, mappings },
  action }`, then its run with the `previewId`) puts the entities in the domain of the `lambdaORM.yaml` and their
  mappings in the mapping of each source of the stage, and applies their DDL there (`create` push, `drop`,
  `drop-and-create`); its preview gives the diff and the SQL (`create`, `drop`: the whole DDL of the entities; `push`,
  `dropExisting`: what running it does). `action: none` only shows. Only the owner role of the schema
  (`<schema>.default.owner`) runs it. A command added: the others don't change.

- Interactive transactions (G1): with `transactions: { enabled: true }` (off by default; `idleTimeout` 30s,
  `maxLifetime` 5m, `maxPerCredential` 5, `maxTotal` 100) and the action `transaction` of a role, `POST /transactions`
  (`{ stage?, view? }` → `{ id, stage, view, expiresAt }`) opens one; `execute` and `script` run in it with the header
  `X-Data-Gateway-Transaction` (on WebSocket, `params.transaction`; `transaction.begin`, `.commit`, `.rollback`), and
  `POST /transactions/{id}/commit` or `/rollback` end it. Only the credential that opened it sees it (another: 404);
  its stage and view are those of its begin (another: 400); one statement at a time (another meanwhile: 409); idle
  or too old, rolled back. Not on MCP. On λORM's own transaction (L11).

- The context of a trace of W3C (G9): each request is a span under the `traceparent` of who calls (the HTTP header,
  also of the handshake of a WebSocket, or the `params._meta.traceparent` of a JSON-RPC or MCP message) or of a new
  trace; HTTP answers it in `traceresponse`, and the log lines of the request end with `trace=<trace id>`. With
  `logger.level: debug`, each HTTP request is a line with its method, path, status and time.

- `GET /sources` (and `schema.sources`, `schema_sources`) gives what the engine of each source can do,
  `capabilities: { transactions, locks, joins, sequences }` (from its dialect), and the `entities` the stage of who
  calls reads from it: a client checks an operation the source can't do before sending it (the provider of JPA, a
  pessimistic lock on MongoDB) and says why, instead of the opaque error of the source.

- An error of the database has its `category`, the same for every dialect (`unique`, `foreign_key`, `not_null`,
  `check`, `lock_timeout`, `deadlock`, `serialization`, `query_timeout`), and the `entity` and `action` (`insert`,
  `update`, `delete`, `select`) of the sentence that failed: in the body of REST, the `data` of JSON-RPC and the
  `structuredContent` of MCP. The category comes from the code of the database, or from its message when the code
  doesn't say it (MySQL `23000`, SQLite) or there is none: an error inside a script, which λORM gives as text (L16),
  is classified too, with the status of its category (409, 400 for `not_null` and `check`, 504 for `query_timeout`)
  instead of 500.

- `GET /sources` (and `schema.sources`, `schema_sources`) gives the `mapping` of each source with its name and dialect
  (never its connection): with `/mappings/{mapping}/{entity}`, a client knows the tables and columns of the entities of
  its stage (the provider of JPA maps classes of `@Table` and `@Column` to them).

- `GET /entities`, `/entities/{entity}` and `/domain` (and `schema.entities`, `schema.entity`, `schema.domain` over
  WebSocket) take a `view` (`?view=public.writer`): the domain of that view, if the credential may use it (the
  entities it has, the properties it shows), not only the one of the connection. A client that works in a view (an
  EntityManager of JPA) reads by it what it can include.

### 9.4.0 (2026-12-11)

- `build` with `jpa` (`dgw build -l java --jpa`, java and kotlin): the classes carry the annotations of JPA that
  the providers `data-gateway-jpa-3.1` and `-3.2` read (`@Entity(name)`, `@Id`, `@GeneratedValue`, `@OneToMany`,
  `@ManyToOne`, `@OneToOne`; a relation `composite` with `cascade = ALL` and `orphanRemoval`, EAGER if it is a list).
  On lambdaorm-rust #5.
- The wildcards of the actions of a role (`['*']`, `['stage.*']`) are expanded among the actions of its kind of role
  (of the administration or of a schema): a role with `*` had none of them. `/admin/me` shows the actions they give.
- A session of management opened by the anonymous (when management had no authentication) is revoked when it asks
  for a credential: it kept working, with none of the actions of the administration.

### 9.3.0 (2026-12-11)

- `build` (and `dgw build -l`) generates the code for the clients of Go, C#, Java and Kotlin (`language` go, csharp,
  java, kotlin): the model of the domain (a struct or a class per entity, with its relations, and the values of the
  enums as constants) and a repository per entity on the `Repository` of the client, in the package or namespace of
  `namespace` (by default, the one of `paths.domain`). On lambdaorm-rust #4.
- A script that throws a status (`throw { status: 422, message: "…" }`) answers that status, its message and its
  `name` (`ScriptError` by default): it was a 500 whose message was the JSON of the value.

### 9.2.0 (2026-12-10)

- `build` (and `dgw build`) generates the code of an application that consumes the gateway: `model.ts` imports from
  `@lambdaorm/data-gateway-client-node`, the repositories take its `DataGatewayClient`
  (`new CountryRepository(client)`) and the queries of `queries.ts` run by their name with `client.query`. It was the
  code of `@lambdaorm/lib`, deprecated (lambdaorm-rust #3).

### 9.1.1 (2026-12-10)

On λORM in Rust with two fixes the labs of dgw found (lambdaorm-rust #2):

- A query across sources lost the includes of a composite child: the details of an order in MongoDB came without
  their product, in another database.
- An import whose listeners write (`orm.execute`, such as the replication of a stage in another) failed with
  "orm.execute runs inside a script or a transaction": they write in the transaction of the import now.

### 9.1.0 (2026-12-10)

- **The state of the gateway** (docs/GATEWAY_STATE.md): a schema of λORM of its own, `state.source` (`dialect`:
  SQLite, PostgreSQL, MySQL, MariaDB, SqlServer, Oracle; `connection`), by default SQLite in
  `<orm.workspacePath>/.data-gateway/state.sqlite`; its tables (`dg_…`) created on start by `push`.
- **The sessions of management in the state**: they survive a restart, and every replica on the same database (a
  PostgreSQL) shares them: a revocation is seen at once by HTTP in any replica, and by a WebSocket of events within
  5 s; `connected` is a socket in any replica. `transports.management.sessions.store: memory` keeps them in the
  replica as before (also without `state.source` nor `orm.workspacePath`).
- **Passwords as scrypt hashes** (`scrypt$<salt>$<hash>`, the format of `@lambdaorm/data-gateway-node`), verified once
  and remembered (Basic sends the password on every request).
- Fixed: an `authentication` with `methods:` and without `adapter: methods` (as the documentation writes it) was read
  as `adapter: none`, so every request came in as anonymous.
- **Workspaces in management**: `POST /admin/workspaces` (template `empty` or `copyOf`, `name`, `description`)
  creates one under `orm.workspacePath` and serves its schema at once; `DELETE /admin/workspaces/{schema}?confirm=`
  moves it to `.trash` and stops serving it (the action `schema.admin`). Its creator gets the sections of its schema
  until a restart.
- **One element at a time**: `PATCH /admin/workspaces/{schema}/schema` (`set`, `add`, `remove`, `rename` with what
  points to the element, `expected` for two people on one schema), `POST …/references`; the `lambdaORM.yaml` is written
  only where it changed, keeping its comments, order and style (byte-identical when nothing changes).
- `PUT /admin/workspaces/{schema}/variables`: sets and removes variables of the `.env` (never answers a value) and
  reloads the schema.
- **The commands of λORM as jobs** (docs/CLI.md §3.2): `GET /admin/workspaces/{schema}/commands`, `POST
  …/commands/{command}/preview`, `POST …/commands/{command}` (202 and the job), `GET …/jobs`, `GET …/jobs/{id}`:
  `version`, `fetch`, `export` (`save` in `data/`), `import`, `push`, `drop`, `migrations`, `migrate`, `seed`, `test`,
  `pull` (`keep`, `columns`, `names`, `tablePrefix`), `introspect`, `incorporate`, with `source` and `entities` where
  they apply. Those that change the databases or the `lambdaORM.yaml` run only what their preview showed (`previewId`,
  once, 10 minutes, the same file); `allowDestructive` needs the action `destructive`. One at a time per schema (409
  `BusyError`); `job.started` and `job.finished` on the events of management; the record of each one in
  `orm_state/jobs/`. `pull`, `introspect` and `incorporate` write the `lambdaORM.yaml` only where it changed.
- **The code of a schema**: `POST /admin/workspaces/{schema}/build` (`language: node`, `model`, `repositories`, `view`,
  `allRoles`; `content`: the text of each file; `write`: in the workspace, the model rewritten and a repository only
  when it is not there) and `GET …/build.zip`, under `<paths.src>/node/<paths.domain>`, as `lambdaorm build`
  (`sourceCode.write`). No package is installed.
- **`adapter: jwt`** (also among `methods`): the tokens of an identity provider, as `@lambdaorm/data-gateway-node`
  (`issuer`, `audience`, `jwksUri` or its discovery, `secret` for HS256, `algorithms`, `clockTolerance`,
  `principal.name`, `principal.roles.claim`, `context`); RS, PS, ES256/384, HS and EdDSA, the JWKS cached and read
  again for a new `kid`; an issuer that doesn't answer is a 503. A session opened with a JWT lasts as long as the token;
  `POST /sessions/current/renew` with a new token of the same user extends it (same id, token and sockets).
- `GET /admin/workspaces/{schema}/sources/{source}/structure` and `GET …/structure` (every source of the stage): what
  λORM reads of the databases, in a stage (`infrastructure.read`).

### 9.0.1 (2026-12-10)

- On lambdaorm-rust after its hexagonal architecture (ports and adapters by context, as `@lambdaorm/lib`): the same
  behavior and API; the image is now built by `data-gateway-image.yml` from a checkout of lambdaorm-rust's `main`.

### 9.0.0 (2026-12-10)

The λORM Data Gateway on λORM in Rust (`lambdaorm`, `lambdaorm-base`, `expr3` 0.1.0 from a local checkout of
lambdaorm-rust). It takes the name `data-gateway` (`packages/data-gateway`, image `flaviorita/data-gateway`) and
continues its versions from 9.0.0; the gateway on Node, up to 8.2.1 published as `flaviorita/data-gateway`, becomes
`packages/data-gateway-node` (`@lambdaorm/data-gateway-node`, image `flaviorita/data-gateway-node`).

The configuration of `@lambdaorm/data-gateway-node` and its transports `http`, `webSocket`, `mcpHttp` and
`management` (sessions, `/admin` for the data-gateway-ide, `/events`), authentication `none` and `local`, the
authorization by roles and views of λORM. What is not done yet: docs/pending/DATA_GATEWAY.md.

- The rows of a read go straight from λORM's values to JSON bytes (no `serde_json` tree in between), off the runtime.
- A read in streaming serializes each batch in a task of its own while λORM reads the next one (two batches ahead).
- mimalloc as the allocator: on a read of 270 000 rows, −120 ms, and freeing the result 149 → 62 ms.
- Every port of a transport from a variable (`$DATA_GATEWAY_*_PORT`), as in `@lambdaorm/data-gateway-node`, so that
  the two gateways run side by side (`lab/two-gateways`, `lab/tpch`).
