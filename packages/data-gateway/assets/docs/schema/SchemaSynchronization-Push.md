# Push

This page explains push, which updates the sources (databases) of a stage with the schema: how it works, and how to run it with `dgw push`, from the IDE or from an application.
Run it after you change the domain or the mappings, so the databases get the new tables and columns.

## How push works

Push reads the databases of the stage (as [fetch](SchemaSynchronization-Fetch.md) does) and generates the DDL that takes them to the model:

- Tables that do not exist are created with their primary key, unique key, foreign keys and indexes. An index with `unique: true` is created as a unique index (`CREATE UNIQUE INDEX`; on MongoDB, a unique index).
- In existing tables, missing columns are added (`ALTER TABLE … ADD`) and columns with another type, length or nullability are altered, with the syntax of each engine (on MySQL and MariaDB the whole definition, so `AUTO_INCREMENT` is kept; on SQL Server the type with its nullability).
- An existing table also gets what the model has and it doesn't: its unique key (unless the database already has it as a unique index), its indexes and its foreign keys, compared by their columns as `fetch` does. So a push on a database that was created by hand, or by another tool, completes it. The `constraints` of an entity are validations of λORM, not DDL: they don't stop push.
- A column declared with `previousMapping` in its property mapping is renamed (`ALTER TABLE … RENAME COLUMN`, SqlServer `sp_rename`) instead of being added. See [Rename a column](SchemaDefinition-Infrastructure.md#rename-a-column-with-previousmapping).
- **Push never drops** anything that exists only in the database (tables, columns). `fetch` reports it, so it can be removed by hand if needed.
- The column types follow the property types and the `dbType` of the property mapping. See [Property types](SchemaDefinition-Domain.md#property-types).
- Each entity goes to the source chosen by the stage rules; a source without condition only gets the entities no other source took.
- With `--source` or `--entities`, push changes only that part of the stage, and writes in
  `orm_state` only its entities; the migration is recorded with its source. The foreign keys of an entity to a table out
  of the scope are created only when the database has that table. See [Some sources or entities](SchemaSynchronization.md#some-sources-or-entities).
- **A change that can lose data stops push**: altering a column to a type that is not wider (`decimal` to `integer`, text to date) or to a shorter text (`string(50)` to `string(20)`). Push lists those changes and fails with a `DestructiveChangeError`; `--allow-destructive` applies them. Making a type or a length wider is not destructive. See [Migrations](SchemaSynchronization-Migrations.md).
- On SQLite, the unique key is a unique index, foreign keys are not created, and a change of the type or the nullability of a column is an error. On MongoDB, which is schemaless, push creates the collections and their indexes; on MongoDB Atlas a vector index is a vector search index (see [Vectors](../queries/JsonVectorsPoints.md#vectors)). On an Http or Grpc source push does nothing. See [Engines](Engines.md).

Since the comparison is made against the databases, push works the same on any host or CI job: it does not need the `orm_state` folder of a previous push.
The `orm_state` folder is still written, as a record of what was applied.

Renaming a table is not supported.

## dgw

The gateway runs push on the workspace of the schema, as a job of its [management](../data-gateway/Admin.md#the-commands)
port, and shows its sentences before (the preview). Apply the changes:

```sh
dgw push
```

| Option | Description |
|--------|-------------|
| `--stage` | Name of the stage (default: the default stage of the role). |
| `--source` | Only this source of the stage. |
| `--entities` | Only these entities (or tables of the database), separated by commas. |
| `--allow-destructive` | Apply also the changes that can lose data (the action `destructive`). |
| `--dry-run` | Show the sentences and apply nothing (see below). |
| `--yes`, `-y` | Apply them without asking (a pipeline). |
| `--wait` | If the schema is running another command, wait for it to finish. |

To insert the data the stage starts with, run `dgw seed` after the push (see [Seed](SchemaSynchronization-Seed.md)). In
the [IDE](../ide/Sources.md#push), **push…** shows the same preview.

Example of the generated DDL on an empty database:

```sql
CREATE TABLE Countries (name VARCHAR(80) NOT NULL ,iso3 VARCHAR(3) NOT NULL ,CONSTRAINT Countries_PK PRIMARY KEY (iso3));
ALTER TABLE Countries ADD CONSTRAINT Countries_UK UNIQUE (name);
CREATE TABLE States (id INTEGER NOT NULL ,name VARCHAR(80) NOT NULL ,countryCode VARCHAR(3) NOT NULL ,CONSTRAINT States_PK PRIMARY KEY (id));
ALTER TABLE States ADD CONSTRAINT States_UK UNIQUE (countryCode,name);
ALTER TABLE States ADD CONSTRAINT States_country_FK FOREIGN KEY (countryCode) REFERENCES Countries (iso3);
```

After adding a property `phone` to `Customers` and renaming the column `icon` to `icon_name` (with `previousMapping: icon`), a push generates only those changes:

```sql
ALTER TABLE customers ADD phone VARCHAR(32);
ALTER TABLE categories RENAME COLUMN icon TO icon_name;
```

### Generate the DDL without applying it

With `--dry-run`, push shows the DDL of each source but does not apply it. A database in step with the model gives no
sentences.

```sh
dgw push --stage default --dry-run            # the preview: the sentences of each source
dgw push --stage default --dry-run -o json    # the same, as JSON
```

dgw doesn't write the sentences to files: to apply them with your own deploy process, take them from the JSON. The
gateway itself records what each push applied, in `orm_state`.

### Files in orm_state

When push applies the changes, it records them in the `orm_state` folder:

```sh
├── orm_state
│   ├── default-model.json
│   └── main
│       ├── U231122154351__push.sql
│       └── V231122154351__push.sql
```

- `<stage>-model.json`: the model of the stage at the last push.
- `<source>/V<yyMMddHHmmss>__push.sql`: the sentences executed on that source. The version is the date, so the files of two developers do not collide in git.
- `<source>/U<yyMMddHHmmss>__push.sql`: the sentences that undo them (see [Migrations](SchemaSynchronization-Migrations.md)).

Labs:

- [Simple](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/01-simple)
- [Two stages](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/03-two-stages)
- [Northwind](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/05-northwind)
- [Northwind multiple datasources](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/06-northwind-multiples-datasources)
- [Northwind CQRS](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/08-northwind-cqrs)

## From an application

The [Node client](../clients/node/index.md) has the management of the gateway too (`createAdmin`): a preview gives the
sentences without applying them, and `command` applies them:

```typescript
import { apiKey, createAdmin } from '@lambdaorm/data-gateway-client-node'

(async () => {
	// the management port of the gateway, with a session opened with the API key
	const admin = createAdmin('http://localhost:9292')
	await admin.login(apiKey(process.env.LAB_API_KEY!))
	try {
		// the sentences, by source, without applying them
		const preview = await admin.preview('lab', 'push', { stage: 'default' })
		console.log(JSON.stringify(preview.sentences, null, 2))
		// apply them ({ stage: 'default', allowDestructive: true } also applies the changes that can lose data)
		const job = await admin.command('lab', 'push', { stage: 'default' })
		console.log(job.status)
		// only part of the stage: one source or some entities
		await admin.command('lab', 'push', { stage: 'default', source: 'sales' })
	} finally {
		await admin.logout()
	}
})()
```
