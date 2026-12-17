# Synchronization

This page summarizes the commands that keep the schema and the databases of a stage in step.

Synchronization works in both directions: from the schema to the sources (databases), and from the sources to the
schema file (`lambdaORM.yaml`). The [Data Gateway](../index.md) runs each operation on the workspace of the schema, with
its connections, as a job of its [management](../data-gateway/Admin.md#the-commands) port: from
[dgw](../clients/cli/index.md) (`dgw push`, `dgw pull`…), from the [IDE](../ide/Administration.md) or over its API. An
operation that changes the databases or the schema shows a preview first and runs exactly what it showed.

| Operation   | dgw                | Direction                    | Changes the schema | Changes the databases |
|-------------|--------------------|------------------------------|:------------------:|:---------------------:|
| push        | `dgw push`         | schema → databases           | no                 | yes                   |
| pull        | `dgw pull`         | databases → schema           | yes                | no                    |
| fetch       | `dgw fetch`        | compares both                | no                 | no                    |
| read        | `dgw read`         | reads the databases as they are | no              | no                    |
| introspect  | `dgw introspect`   | data file → schema → databases | yes              | yes                   |
| incorporate | `dgw incorporate`  | data file → schema → databases, then imports the data | yes | yes      |
| migrate     | `dgw migrate`      | history → databases (goes back to a version) | no      | yes                   |
| seed        | `dgw seed`         | data files of the stage → databases | no          | yes                   |
| drop        | `dgw drop`         | drops the tables of the stage | no                | yes                   |

dgw needs the URL of management and a session (`dgw profile set … --admin-url …`, `dgw login`); `--stage` chooses the
stage (without it, the default stage of the role). In a terminal it shows the preview and asks; `--yes` runs it without asking (a
pipeline) and `--dry-run` shows it and runs nothing.

```sh
dgw profile set lab --url http://localhost:9291/lab --admin-url http://localhost:9292 --api-key-env LAB_API_KEY
dgw login
dgw fetch --stage default || dgw push --stage default --yes
```

## Some sources or entities

`fetch`, `push`, `drop`, `pull`, `introspect` and `incorporate` can work on part of a stage: `--source` takes one
source of the stage, and `--entities` some entities of the model (a table the model doesn't have, by its name).

```sh
dgw push --source sales
dgw drop --entities AuditLogs --confirm default
dgw fetch --entities Orders
```

What is out of the scope is neither read nor changed, and keeps its `orm_state`. A drop of an entity also drops the
foreign keys of other tables that point to it, without touching their data; a push of an entity creates its foreign
keys to a table out of the scope only when the database has it. A source that is not in the stage is an error.
`dgw read --source sales` reads one source.

## Push

Push updates the sources (databases) with the schema: `dgw push`.

Push compares the model with the databases themselves: it creates missing tables, adds and alters columns, renames the columns declared with `previousMapping`, and never drops what exists only in the database. A change that can lose data stops it unless `--allow-destructive` is given. `dgw push --dry-run` shows the DDL, source by source, without applying it.

[More information](SchemaSynchronization-Push.md)

## Pull

Pull updates the schema with the structure of the sources (databases): `dgw pull`. What was written by hand in the schema (relations, listeners, stages) is kept. By default it also removes from the schema what the databases no longer have; `dgw pull --keep` removes nothing.

[More information](SchemaSynchronization-Pull.md)

## Fetch

Fetch shows the differences between the sources and the schema, without applying any change: `dgw fetch`. The result is empty when the databases are in step with the model, and the command exits with code 1 when there are differences (useful in CI).
To see the databases as they are (tables, columns with their native type, keys, indexes and relations), use `dgw read`. Each mapping it gives says, in `dbSchema`, the schema of the database it read (see [Engines](Engines.md#stage-commands)).

[More information](SchemaSynchronization-Fetch.md)

## Introspect

Introspect updates the schema from the structure of a JSON data file and then pushes the changes to the sources (databases): `dgw introspect`.

[More information](SchemaSynchronization-Introspect.md)

## Incorporate

Incorporate does the same as introspect and then imports the data of the file into the sources (databases): `dgw incorporate`.

[More information](SchemaSynchronization-Incorporate.md)

## Migrations

Each push writes its DDL and the DDL that undoes it. With `infrastructure.migrations`, the database keeps the history of its migrations, and `dgw migrate` lists them or goes back to a version.

[More information](SchemaSynchronization-Migrations.md)

## Seed

Seed inserts the data a stage starts with (`stages[].seed`): `dgw seed`, usually after a `dgw push`. It only inserts the rows that are not there yet, so it can be run again.

[More information](SchemaSynchronization-Seed.md)
