# Infrastructure {#infrastructure}

This page is the reference of the `infrastructure` section of the schema: the mappings, the sources, the stages, the views
and their roles, and the optional services. The whole file and its other sections are in
[Definition](SchemaDefinition.md).

| Key           | Description                                                                 |
|---------------|-----------------------------------------------------------------------------|
| mappings      | How the entities are mapped to the tables or collections of the databases (or the routes of an API). |
| sources       | The databases (or REST APIs) and their connections.                         |
| stages        | Scenarios that decide which source each entity is read from and written to, and the data they start with. |
| views         | Ways of seeing the domain: only some entities and properties, masked or computed properties, filtered rows, and roles that read and write them. |
| paths         | Folders where generated files, the ORM state and the logs are written.      |
| outbox        | The changes of the data written in the same transaction, for a dispatcher to deliver them. |
| migrations    | The history of the migrations in the database, for `dgw migrate`.     |
| crossSource   | The limit of rows of a query whose fields come from several sources.        |
| observability | Logs, metrics and traces with OpenTelemetry (see [Observability](Observability.md)). |
| queue         | Kafka queue (not available yet). |

When some of them are omitted, λORM completes them:

- Without `mappings`, an empty mapping is created (named after the source when there is only one source).
- A source without `mapping` uses the first mapping.
- Without `stages`, a stage called `default` with the first source is created.
- The view `default`, which is the domain without restrictions, always exists.

## Mapping {#mapping}

A mapping defines how the entities are stored in the tables or collections of a database.
Entities and properties that are not listed are mapped to a table or column with the same name.

| Key      | Description                                                | Required |
|----------|------------------------------------------------------------|:--------:|
| name     | Name of the mapping.                                       | yes      |
| entities | Entity mappings.                                           |          |
| extends  | Name of a mapping whose entity mappings this one inherits. |          |
| procedures | The names in the database of the [procedures and functions](SchemaDefinition-Domain.md#procedure), and of their parameters. | |

### Entity Mapping {#entity-mapping}

| Key        | Description                                                  | Required | Default         |
|------------|--------------------------------------------------------------|:--------:|:---------------:|
| name       | Name of the entity.                                          | yes      |                 |
| mapping    | Name of the table or collection in the database; on an Http source, its route (`/invoices`). |  | the entity name |
| abstract   | The entity mapping is only used as a base for others.        |          |                 |
| extends    | Name of the entity mapping this one inherits from.           |          |                 |
| sequence   | Name of the sequence used to generate the values.            |          |                 |
| filter     | Expression that filters the records of the table, for every view. It can read the [context](Context.md). |  |  |
| http       | On an Http source, what differs from the REST convention (see [A REST API as a source](HttpSource.md)). |  |  |
| grpc       | On a Grpc source, what differs from the AIP convention (see [A gRPC API as a source](GrpcSource.md)). |  |  |
| mcp        | On an Mcp source, the tools of the entity (see [An MCP server as a source](McpSource.md)). |  |  |
| properties | Property mappings.                                           |          |                 |

#### Abstract and extends in Entity Mapping {#abstract-and-extends-in-entity-mapping}

Abstract entity mappings are useful as a base for other entity mappings.
This example defines the abstract entity mapping **Locations**, and the concrete entities extend it, so the three of them are stored in the table `TBL_LOCATIONS`.

```yaml
...
infrastructure:
  mappings:
    - name: default
      entities:
        - name: Locations
          abstract: true
          mapping: TBL_LOCATIONS
          properties:
            - name: code
              mapping: CODE
            - name: type
              mapping: TYPE
            - name: name
              mapping: NAME
        - name: Countries
          extends: Locations
        - name: States
          extends: Locations
        - name: Cities
          extends: Locations
...
```

An entity mapping also takes, without saying `extends`, the property mappings and indexes of the entity mappings named
like the domain entities its entity extends, when the mapping has them: an entity mapping `Audited` with the columns of
its properties gives them to every entity of the mapping that extends `Audited` in the domain. The table (`mapping`)
is inherited only when the entity mapping says `extends`.

Since `@lambdaorm/base` 6.2.0 the chain of the domain is followed to the end: if `Brands` extends `Catalog`, which
extends `Audited`, and the mapping has `Audited` but not `Catalog`, `Brands` still gets the columns of `Audited`. An
abstract in between needs no entity mapping, not even an empty one. The columns come only from the entity's own mapping
and the mappings it extends: a mapping without `Audited` keeps the names of the properties.

#### Filter in Entity Mapping {#filter-in-entity-mapping}

The filter of an entity mapping is added to every select, update and delete of the entity, to the joins by a relation and to the includes.
This example reads the users of the **user_entity** table that belong to a given **realmId**.

```yaml
...
infrastructure:
  mappings:
    - name: default
    - name: keycloak
      entities:
        - name: Users
          mapping: user_entity
          filter: realmId == "${REALM_ID}"
          properties:
            - name: username
              mapping: username
            - name: firstname
              mapping: first_name
            - name: lastname
              mapping: last_name
            - name: email
              mapping: email
            - name: created
              mapping: created_timestamp
              readMappingExp: millisecondToDate(created/1000)
            - name: realmId
              length: 255
              mapping: realm_id
...
```

`${REALM_ID}` is replaced once, when the schema loads. To filter by who runs each query, use `context` instead (`filter: realmId == context.realm`); see [Context and row filters](Context.md).

### Property Mapping {#property-mapping}

| Key             | Description                                                                         | Required | Default           |
|-----------------|-------------------------------------------------------------------------------------|:--------:|:-----------------:|
| name            | Name of the property.                                                               | yes      |                   |
| mapping         | Name of the column in the database (or of the field in the API).                    |          | the property name |
| readMappingExp  | Read expression, resolved in the source.                                            |          |                   |
| dbType          | Column type used by push (DDL), instead of the one deduced from the property type.  |          |                   |
| previousMapping | Previous name of the column: push renames the column instead of adding a new one.   |          |                   |

#### Column type in Property Mapping {#column-type-in-property-mapping}

**dbType** sets the column type used by every DDL that creates or alters the column (`push`, `push -o`).
Use it to choose a type that the property type alone does not give, for example an instant with milliseconds or a binary JSON on PostgreSQL:

```yaml
infrastructure:
  mappings:
    - name: catalog
      entities:
        - name: Products
          mapping: products
          properties:
            - name: settings
              mapping: settings
              dbType: jsonb
            - name: createdAt
              mapping: created_at
              dbType: timestamptz(3)
```

#### Rename a column with previousMapping {#rename-a-column-with-previousmapping}

To rename a column without losing its data, set the new name in **mapping** and the current one in **previousMapping**.
Push then generates `ALTER TABLE … RENAME COLUMN icon TO icon_name` (SqlServer `sp_rename`) instead of adding a new column.

```yaml
infrastructure:
  mappings:
    - name: catalog
      entities:
        - name: Categories
          mapping: categories
          properties:
            - name: icon
              mapping: icon_name
              previousMapping: icon
```

Remove **previousMapping** once the rename has been applied in every database. Renaming a table is not supported.

#### Read expression in Property Mapping {#read-expression-in-property-mapping}

The expression in **readMappingExp** is resolved in the source, and its result is returned in read queries.
In this example the column `created_timestamp`, stored in milliseconds, is returned as a date:

```yaml
infrastructure:
  mappings:
    - name: default
    - name: keycloak
      entities:
        - name: Users
          mapping: user_entity
          filter: realmId == "${REALM_ID}"
          properties:
            ...
            - name: created
              mapping: created_timestamp
              readMappingExp: millisecondToDate(created/1000)
            - name: realmId
              length: 255
              mapping: realm_id
...
```

## Source {#source}

A source is a database (or a REST API, a gRPC API or an MCP server) and its connection.

| Key        | Description                                                              | Required | Default           |
|------------|--------------------------------------------------------------------------|:--------:|:-----------------:|
| name       | Name of the source.                                                      | yes      |                   |
| dialect    | Dialect: one of the [dialects of λORM](Engines.md#dialects), by kind (`MySQL`, `PostgreSQL`, `SQLjs`, `MongoDB`, `Http`, `Grpc`, `Mcp`…). | yes |  |
| mapping    | Name of the mapping used by the source.                                  |          | the first mapping |
| connection | Connection: an object, a JSON text or an environment variable that holds it. Without it the source is *disconnected*: its entities can be modelled and planned, not executed. |  |                   |
| description | What it is, for people (the IDE shows it).                              |          |                   |

The connection is the one of the driver of each engine:

| Dialect          | Connection                                                                                       |
|------------------|--------------------------------------------------------------------------------------------------|
| MySQL, MariaDB   | `{ host, port, user, password, database }` (options of [mysql2](https://www.npmjs.com/package/mysql2), such as `multipleStatements`) |
| PostgreSQL       | `{ host, port, user, password, database }` (options of [pg](https://www.npmjs.com/package/pg))   |
| SqlServer        | `{ server, authentication: { type: default, options: { userName, password } }, options: { port, database, encrypt } }` ([tedious](https://www.npmjs.com/package/tedious)) |
| Oracle           | `{ connectString, user, password }` ([oracledb](https://www.npmjs.com/package/oracledb))          |
| MongoDB          | `{ url, database }`                                                                              |
| SQLjs (SQLite)   | The path of the file, or `{ file }`; `{}` or `":memory:"` for a database in memory               |
| Http             | `{ url, headers, timeout, auth, forward }` (see [A REST API as a source](HttpSource.md))         |
| Grpc             | `{ url, proto, includeDirs, service, tls, metadata, timeout, auth, forward }` (see [A gRPC API as a source](GrpcSource.md)) |
| Mcp              | `{ url, headers, timeout, auth, forward }`, or `{ command, args, env }` (see [An MCP server as a source](McpSource.md)) |

Each engine with a server keeps the connections of a source in a pool, whose size and timeouts also go in the
connection (`max`, `connectionTimeoutMillis`, `poolMax`, …): see [Connections and pools](Engines.md#connections-and-pools).

SQLite runs inside the process of the gateway, without a server: `file` in the connection is its file (a missing file starts empty), and without it the database lives in memory. Each write out of a transaction and each commit are written to the file, so a gateway that stops doesn't lose them.

### Set connection in Source {#set-connection-in-source}

The connection can be defined with an environment variable or directly in the schema.
Writing it in the schema is not recommended, because of security and because the connection usually changes from one environment to another; use it only for a temporary local test.

Using an environment variable:

```yaml
...
infrastructure:
  sources:
    - name: test
      dialect: MySQL
      mapping: test
      connection: ${CNN_MYSQL}
...
```

In the schema:

```yaml
...
infrastructure:
  sources:
    - name: test
      dialect: MySQL
      mapping: test
      connection:
        host: localhost
        port: 3306
        user: test
        password: test
        database: test
...
```

A SQLite file:

```yaml
infrastructure:
  sources:
    - name: main
      dialect: SQLjs
      connection: data/shop.sqlite
```

## Stage {#stage}

A stage is a scenario: its rules decide which source each entity uses.
A query runs on the stage given in its options; without one, it runs on the first stage.

| Key     | Description                                                                  | Required |
|---------|------------------------------------------------------------------------------|:--------:|
| name    | Name of the stage.                                                           | yes      |
| description | What the stage is for.                                                   |          |
| sources | Source rules.                                                                | yes      |
| seed    | Data files the stage starts with, relative to the schema, applied in order (see [Seed](SchemaSynchronization-Seed.md)). |  |

### Source Rule {#source-rule}

| Key       | Description                                    | Required | Default |
|-----------|------------------------------------------------|:--------:|:-------:|
| name      | Name of the source.                            | yes      |         |
| condition | Boolean expression that selects the source.    |          | true    |

### Condition on Source Rule {#condition-on-source-rule}

**condition** decides on which source a query or a DDL sentence runs.
The variables available in the expression are:

| Variable | Description                                    | Value                                                                  |
|----------|------------------------------------------------|------------------------------------------------------------------------|
| entity   | Entity of the sentence                         | name of the entity                                                     |
| action   | Action of the sentence                         | `select`, `insert`, `bulkInsert`, `update`, `upsert`, `delete`, `createEntity`, … |
| category | Category of the sentence                       | `select`, `insert`, `upsert`, `update`, `delete`, `create`, `alter`, `drop`, … |
| type     | Type of the sentence                           | `dql`, `dml`, `ddl`                                                    |
| read     | The sentence reads                             | boolean                                                                |
| write    | The sentence writes                            | boolean                                                                |
| dml      | The sentence is a query (DQL or DML)           | boolean                                                                |
| ddl      | The sentence is DDL                            | boolean                                                                |

The rules are evaluated in the order they are defined, and the first source whose condition is true is used.
The condition cannot read the [context](Context.md): the route is decided when the query is compiled, and it is cached.

In the following example, the entity **Users** uses the source **keycloak**, and all the other entities use the source **main**.

```yaml
...
infrastructure:
  stages:
    - name: default
      sources:
        - name: main
          condition: entity != "Users"
        - name: keycloak
          condition: entity == "Users"
```

### Catch-all source {#catch-all-source}

A source rule without **condition** is a catch-all: since the first matching source wins, it only receives the entities that no previous source took.
This applies to queries (DML) as well as to push and the other stage commands (DDL), so the catch-all source does not get the tables of the entities assigned to other sources.
Put it last.

```yaml
infrastructure:
  stages:
    - name: default
      sources:
        - name: keycloak
          condition: entity == "Users"
        - name: main
```

## View {#view}

A view is a way of seeing the domain: only the entities it lists and some of their properties, masked or computed
properties, filtered rows and, optionally, roles that say what each one reads and writes.
A query uses the view given in the `view` option (`view` or `view.role`); without it, it uses `default.owner`, the
whole domain. When the schema doesn't have the view `default`, λORM assumes it with all the entities and the role
`owner`. [Views](Views.md) and [Roles](Roles.md) explain them in depth.

| Key      | Description                                                                 | Required |
|----------|-----------------------------------------------------------------------------|:--------:|
| name     | Name of the view (without `.`).                                             | yes      |
| description | What the view is for.                                                      |          |
| pii      | What the view does with every property of the domain that has `pii`: `mask`, `hash` or `exclude`. |  |
| file     | The file of the workspace where the view and its roles are kept (`views/crm.yaml`), in place of being written here ([Views](Views.md#file)). |  |
| entities | The entities the view includes. Without `entities`, all those of the domain. |          |
| roles    | The [roles](#role) of the view. With roles, a query must name one (`view.role`). |      |

In the following example, the **support** view includes the devices and the users, masks `apiKey`, shows `created`
without the time and doesn't include `email`; the **collector** view includes only the entities of the devices
(`Device*`), and the **admin** view, without entities, sees the whole domain.

```yaml
infrastructure:
  views:
    - name: support
      entities:
        - name: Devices
          properties:
            - name: "*"
            - name: apiKey
              readExp: '"***"'
        - name: Users
          properties:
            - name: "*"
            - name: created
              readExp: date(created)
            - name: email
              exclude: true
    - name: collector
      entities:
        - name: Device*
    - name: admin
```

A view can give its own description to an entity (`entities[].description`), to a property (`description` of a
property of the view, by its name) and to a relation (`entities[].relations: [{ name, description }]`); what it
doesn't say keeps the one of the domain. A view that only describes reads and writes as the domain. See
[Descriptions](Views.md#descriptions).

### Entity View {#entity-view}

| Key        | Description                                                                        | Required |
|------------|------------------------------------------------------------------------------------|:--------:|
| name       | Name of an entity, or a pattern with `*` (`*`, `Device*`, `*Files`).               | yes      |
| description | The description of the entity in this view, instead of the one of the domain.     |          |
| childs     | `true`: also includes the child entities (the targets of its `manyToOne` relations; recursively through the composite ones). On a pattern, the children of each entity it finds. |  |
| filter     | The rows of the entity in the view: a condition on its properties and the [context](Context.md), added to every sentence on it. |  |
| properties | The properties it includes. Without `properties`, all those of the domain.         |          |
| relations  | `[{ name, description }]`: the description of a relation of the entity in this view. |       |

An entity that the view doesn't list doesn't exist in it: any sentence on it is a `ViewError`.

### Property View {#property-view}

| Key         | Description                                                                                 | Required |
|-------------|---------------------------------------------------------------------------------------------|:--------:|
| name        | Name of a property of the domain, a pattern with `*` (`"*"` for all), or a new property.    | yes      |
| exclude     | The property does not exist in this view, even if a pattern includes it.                    |          |
| default     | With `exclude`: the value every insert in the view writes in the hidden property.           |          |
| readExp     | Read expression, resolved in the source: masks a property of the domain, or computes a new one. |      |
| type        | Type of a new property (`string` by default).                                               |          |
| length      | Length of a new property.                                                                   |          |
| description | Description of the property in this view (of the domain, instead of its own, or a new one). |       |

With `properties`, the entity has only the properties it lists; the primary key and the properties of the relations
the view keeps are there too, unless the view excludes them by their name (see [Views](Views.md)).

#### Exclude in Property View {#exclude-in-property-view}

A property with **exclude** cannot be accessed when this view is used.

```yaml
infrastructure:
  views:
    - name: support
      entities:
        ...
        - name: Users
          properties:
            - name: "*"
            - name: email
              exclude: true
      ...
```

#### Read expression in Property View {#read-expression-in-property-view}

With **readExp**, the result of the expression is returned in read queries instead of the stored value, and filters and sorts use it too.
In this example `created` is returned as a date, without the time:

```yaml
infrastructure:
  views:
    - name: support
      entities:
        ...
        - name: Users
          properties:
            - name: "*"
            - name: created
              readExp: date(created)
      ...
```

### Role {#role}

A role of a view says which entities, rows and properties of the view it reads and writes. What it doesn't name
doesn't exist for it. See [Roles](Roles.md).

| Key      | Description                                                                 | Required |
|----------|-----------------------------------------------------------------------------|:--------:|
| name     | Name of the role (without `.`). The view `default` must have the role `owner`. | yes   |
| description | What the role is for. A role doesn't describe its entities or properties: that is of the view (a `SchemaError`). |  |
| extends  | Another role of the same view, whose entities it takes.                     |          |
| entities | The entities of the view it accesses.                                       |          |

| Key of an entity | Description |
|------------|-------------|
| name       | Name of an entity of the view, or a pattern with `*`. |
| read       | `true`: it can read it. |
| write      | `true`: it can write it. |
| readExp    | The rows it reads: a condition on the properties of the entity and the context. Implies `read`. |
| writeExp   | The rows it writes. Implies `write`; without it, the `readExp` is used. |
| properties | The properties it accesses, each with `name` (or a pattern), `read`, `write`, `readExp` (the mask of the role; implies `read`) and `writeExp` (the rows in which it writes the property; implies `write`). Without `properties`, all those of the view. See [Roles](Roles.md#readexp-and-writeexp-of-a-property). |

```yaml
infrastructure:
  views:
    - name: crm
      entities:
        - { name: Companies, childs: true }
        - { name: Customers }
      roles:
        - name: admin
          entities:
            - { name: "*", read: true, write: true }
        - name: company
          entities:
            - { name: Companies, readExp: 'id == context.companyId', write: true }
            - { name: Customers, readExp: 'companyId == context.companyId' }
```

## Paths {#paths}

Folders, relative to the folder of the schema, where generated files, the ORM state and the logs are written.

| Key    | Description                                                                         | Default     |
|--------|-------------------------------------------------------------------------------------|:-----------:|
| src    | Source code folder.                                                                 | `src`       |
| domain | Folder, inside `src`, where `dgw build` writes the model and repositories.   | `domain`    |
| state  | Folder of the ORM state (model of each stage, DDL scripts applied by push and their undo). | `orm_state` |
| logs   | Folder of the logs written to files, such as the history of the schema.             | `logs`      |

```yaml
infrastructure:
  paths:
    src: src
    domain: domain
    state: orm_state
    logs: logs
```

## Outbox {#outbox}

With `outbox`, every write it covers leaves an event (entity, action, keys, who and the transaction, without the written data) in the entity `LambdaOrmOutbox`, **in the same transaction** as the change, so a dispatcher can deliver it even if the process stops before notifying anyone.
λORM adds the entity to the domain and `push` creates its table.

| Key         | Description                                                                                     | Default |
|-------------|-------------------------------------------------------------------------------------------------|:-------:|
| entities    | The entities whose writes go to the outbox.                                                     | all     |
| actions     | The actions: `insert`, `update`, `delete`, `upsert`, `bulkInsert`, `bulkMerge`, `bulkDelete`.   | all     |
| condition   | A condition on the change (`entity`, `action`, `keys`, `source`, `actor`…).                     |         |
| maxAttempts | The attempts of a dispatcher before an event is marked `dead`.                                  | 10      |

```yaml
infrastructure:
  outbox:
    entities: [Orders, Customers]
    actions: [insert, update, delete]
    condition: 'action != "delete" || entity == "Orders"'
    maxAttempts: 10
```

λORM writes the events in `LambdaOrmOutbox`, in the transaction of the write. The gateway doesn't deliver them yet: its `outbox` section is ignored with a warning; see [Changes of the data and outbox](../usage/DataEvents.md).

## Migrations {#migrations}

With `migrations: {}`, λORM adds the entity `LambdaOrmMigrations` to the domain, and each `push` records in it, per source, what it did and how to undo it. That history is what `dgw migrate` uses to go back to a version. See [Migrations](SchemaSynchronization-Migrations.md).

```yaml
infrastructure:
  migrations: {}
```

## Cross source {#cross-source}

A query whose `map`, `sort` or `having` reads fields of an entity in another source is solved partly in memory. To sort, group or page in memory it brings at most `maxRows` rows (10000 by default), and it fails with a `CrossSourceError` when there are more, instead of returning a partial result. `options.maxRows` changes it for one query. See [Queries across sources](../queries/CrossSource.md).

```yaml
infrastructure:
  crossSource:
    maxRows: 50000
```

## Observability {#observability}

`observability` configures logs, metrics and traces with OpenTelemetry. See [Observability](Observability.md).

## Queue {#queue}

`infrastructure.queue` configures a Kafka queue, with its consumers and the function `queue.send(topic, messages)` of the expressions. It is **not available yet**: the queued executions answer `501`.

| Key       | Description                                                                                  |
|-----------|----------------------------------------------------------------------------------------------|
| config    | Kafka client configuration ([kafkajs](https://kafka.js.org/docs/configuration)).             |
| consumers | Consumers: each one has a `name`, a consumer `config`, a `subscribe` (topic) and an `execute` expression run for every message, with the variables `message`, `topic` and `partition`. |

In this example every message of the topic `insights-sync` is executed on the `insights` stage:

```yaml
infrastructure:
  queue:
    config: $QUEUE_CONFIG
    consumers:
      - name: syncInsights
        config:
          groupId: group1
        subscribe:
          topic: insights-sync
          fromBeginning: true
        execute: orm.execute(message.query, message.data, {stage:"insights"})
```
