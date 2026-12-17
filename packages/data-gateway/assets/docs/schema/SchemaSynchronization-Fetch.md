# Fetch

This page explains fetch, which shows the differences between the sources (databases) of a stage and the schema without applying any change: what it compares, and how to run it with `dgw fetch` or from an application.
Use it before a push, to see what it would change, or in CI, to detect a database that drifted from the model.

## What fetch compares

Fetch reads the databases of the stage and compares them with the model (drift). The result has one entry per mapping, with the entities that differ:

- tables missing in the database or missing in the model,
- columns missing on one side,
- columns with another type, length or nullability,
- a different primary key,
- foreign keys, the unique key and indexes, compared by their columns: a database made outside λORM, with other
  names, is in step when it has the same keys.

Each entity has its `differences`, in readable text, and `diff`, the same differences as data: one per difference, with
`kind` (`entity`, `column`, `primaryKey`, `uniqueKey`, `index`, `foreignKey`, `field`), `name`, `property`, `state`
(`missing in the model`, `missing in the database`, `differs`), `database` and `model` (both values, such as
`string(60)` and `string(80)`) and `text`. **When the databases are in step with the model, every mapping has no
entities.**

Some differences: `foreign key (customer_id) → customers missing in the database`, `unique key: (code) in the database,
(email) in the model`, `index byName (name) missing in the model`, `index byEmail: unique in the model, not in the
database`.
On MongoDB, which is schemaless, fetch also reports the fields of the documents that the model doesn't have (`field
legacyRef missing in the model`).
On SQLite it reads the structure from `sqlite_master`; on PostgreSQL it reads `geography` and `vector` columns with their type, so they show no false difference.

Example of a result, after adding the property `phone` to `Customers` in the model, on a database that has an index the model doesn't:
- A view of the database is an entity with `view: true`. An identity column (`AUTO_INCREMENT`, `SERIAL`, `IDENTITY`,
  `GENERATED … AS IDENTITY`) is `autoIncrement`. `length` is only a text's, in characters (an `nvarchar(80)` is 80).

```yaml
- name: default
  entities:
    - name: Customers
      mapping: customers
      differences:
        - column phone missing in the database
        - index byEmail (email) missing in the model
      diff:
        - { kind: column, name: phone, property: phone, state: missing in the database, text: column phone missing in the database }
        - { kind: index, name: byEmail, state: missing in the model, database: (email), text: index byEmail (email) missing in the model }
```

Result when the database is in step with the model:

```yaml
- name: default
  entities: []
```

## dgw

The gateway runs fetch on the databases of the stage, as a job of its
[management](../data-gateway/Admin.md#the-commands) port; it changes nothing, so it has no preview:

```sh
dgw fetch --stage default -o yaml
```

| Option | Description |
|--------|-------------|
| `--stage` | Name of the stage (default: the default stage of the role). |
| `-o`, `--output` | Output format: `json`, `yaml`, `table`, `ndjson` or `raw` (without it, a summary in words). |
| `--source` | Only this source of the stage. |
| `--entities` | Only these entities, separated by commas. |

**The command exits with code 1 when there are differences** (and 0 when the databases are in step), so it can be used in CI to detect drift:

```sh
dgw fetch --stage default || echo "the database differs from the model"
```

In the [IDE](../ide/Sources.md), **Compare** runs it on one source. See the [CLI lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/10-fetch).

## Read

`dgw read` (`GET …/structure` of management) gives the mappings of the databases as they are, without comparing
them with the model: tables, columns, keys, indexes and relations. Each property has its native type in `dbType` (in
lower case, as the database names it: `varchar`, `int4`, `timestamptz`, `nvarchar`), its real `length`, and, when the
type has them, `precision` and `scale` (`numeric(10,2)` gives 10 and 2; the precision of a time is the digits of the
fraction of a second: `timestamptz(3)` gives 3, PostgreSQL's `timestamp` 6, MySQL's `datetime` 0).

- The unique key is λORM's `<table>_UK`, or else the only unique constraint; every other unique constraint or unique
  index is an index with `unique: true`, its columns in their order.
- A relation is named after the columns of its foreign key without their id suffix (`customer_id` → `customer`), or
  after the entity it references, in singular (`Customers` → `customer`); the foreign keys λORM created keep their
  relation's name.
- On MongoDB, it gives the fields of each collection.

```yaml
- name: default
  entities:
    - name: Customers
      mapping: customers
      properties:
        - { name: id, mapping: id, type: integer, dbType: int, required: true, autoIncrement: true, primaryKey: true }
        - { name: code, mapping: code, type: string, dbType: varchar, required: true, length: 20 }
        - { name: email, mapping: email, type: string, dbType: varchar, length: 100 }
        - { name: balance, mapping: balance, type: decimal, dbType: decimal, precision: 10, scale: 4 }
        - { name: createdAt, mapping: createdAt, type: dateTime, dbType: datetime, precision: 0 }
      primaryKey: [id]
      uniqueKey: [code]
      indexes:
        - { name: byEmail, fields: [email], unique: true }
```

```sh
dgw read --stage default --source main -o yaml > mapping.yaml
```

`--source` reads one source; without it, every source of the stage.

## From an application

`createAdmin` of the [Node client](../clients/node/index.md) runs fetch on the management of the gateway, and `structure`
reads the mappings of the databases as they are:

```typescript
import { apiKey, createAdmin } from '@lambdaorm/data-gateway-client-node'
import fs from 'fs'

(async () => {
	const admin = createAdmin('http://localhost:9292')
	await admin.login(apiKey(process.env.LAB_API_KEY!))
	try {
		const fetch = await admin.command('lab', 'fetch', { stage: 'default' })
		const differing: any[] = (fetch.result as any[]).flatMap(p => p.entities || [])
		for (const entity of differing) {
			console.log(entity.name, entity.differences)
			// each difference as data: kind, name, property, state, database, model, text
			for (const difference of entity.diff) console.log(difference.kind, difference.state)
		}
		// only some entities (or one source: source: 'sales')
		const orders = await admin.command('lab', 'fetch', { stage: 'default', entities: ['Orders'] })
		// the databases' own mappings
		const database = await admin.structure('lab')
		fs.writeFileSync('./mappings.json', JSON.stringify(database, null, 2))
	} finally {
		await admin.logout()
	}
})()
```

See the [Node lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/10-fetch).
