# Introspect

This page explains introspect, which updates the schema from the structure of a JSON data file and then pushes the changes to the sources (databases), and how to run it with `dgw introspect` or from an application.
Use it to start a model from data you already have (an export, the answer of an API) instead of writing the entities by hand.

Introspect:

1. Deduces the entities, properties and relations from the data and adds them to the schema file.
2. Runs a [push](SchemaSynchronization-Push.md) of the entities it creates or changes (not of the whole stage), so the databases of the stage get the new tables and columns.

The data is not imported; to import it too, use [incorporate](SchemaSynchronization-Incorporate.md).

A key is inferred only from a name that says so (`id`, `<entity>Id`, `code`, `<entity>Code`, `key`, `uuid`, `name`) or
from a property that is unique in 100 values or more: a latitude or a phone code that happens to be unique in a few rows
is not a key. Rows without a key get an `id`, and an object without one (a position, an address) becomes a `json`
property. With `--source S`, the new entities go to the source `S`; one that the conditions of the
stage route to another source is an error.

## dgw

The gateway runs introspect on the workspace of the schema, as a job of its
[management](../data-gateway/Admin.md#the-commands) port: it shows the preview (how the `lambdaORM.yaml` changes, the
rows of the data and the sentences of the push) and asks before running it.

```sh
dgw introspect -d @countries.json -n Countries
```

| Option | Description |
|--------|-------------|
| `-d`, `--data` | The data: a JSON, `@file` or `-` (stdin). Required. |
| `-n`, `--name` | Name of the root entity. Required. |
| `--stage` | Name of the stage (default: the default stage of the role). |
| `--source` | The source of the new entities. |
| `--dry-run` | Show the preview and change nothing. |
| `--yes`, `-y` | Run it without asking (a pipeline). |

`dgw introspect` updates `lambdaORM.yaml` with the structure of the data in `countries.json`, with `Countries` as the root entity, and pushes the changes.
Like push, it writes the model of the stage and the DDL applied to each source in the `orm_state` folder:

```sh
├── countries.json
├── lambdaORM.yaml
└── orm_state
    ├── default-model.json
    └── <source>
        └── V<yyMMddHHmmss>__push.sql
```

DDL applied (MySQL):

```sql
CREATE TABLE IF NOT EXISTS CountriesLanguages (id INTEGER  AUTO_INCREMENT,languageCode VARCHAR(4) NOT NULL ,countryName VARCHAR(32) NOT NULL ,CONSTRAINT CountriesLanguages_PK PRIMARY KEY (id));
ALTER TABLE CountriesLanguages ADD CONSTRAINT CountriesLanguages_UK UNIQUE (countryName,languageCode);
CREATE TABLE IF NOT EXISTS Languages (code VARCHAR(4) NOT NULL ,name VARCHAR(16) NOT NULL ,CONSTRAINT Languages_PK PRIMARY KEY (code));
CREATE TABLE IF NOT EXISTS Regions (code VARCHAR(2) NOT NULL ,name VARCHAR(32) NOT NULL ,CONSTRAINT Regions_PK PRIMARY KEY (code));
CREATE TABLE IF NOT EXISTS Timezones (GmtOffset INTEGER  ,name VARCHAR(32) NOT NULL ,position JSON NOT NULL ,countryName VARCHAR(32) NOT NULL ,CONSTRAINT Timezones_PK PRIMARY KEY (name));
CREATE TABLE IF NOT EXISTS Countries (name VARCHAR(32) NOT NULL ,phoneCode INTEGER NOT NULL ,priority INTEGER NOT NULL ,regionCode VARCHAR(2) NOT NULL ,CONSTRAINT Countries_PK PRIMARY KEY (name));
ALTER TABLE CountriesLanguages ADD CONSTRAINT CountriesLanguages_countries_FK FOREIGN KEY (countryName) REFERENCES Countries (name);
ALTER TABLE CountriesLanguages ADD CONSTRAINT CountriesLanguages_languages_FK FOREIGN KEY (languageCode) REFERENCES Languages (code);
ALTER TABLE Timezones ADD CONSTRAINT Timezones_countries_FK FOREIGN KEY (countryName) REFERENCES Countries (name);
ALTER TABLE Countries ADD CONSTRAINT Countries_region_FK FOREIGN KEY (regionCode) REFERENCES Regions (code);
```

See the [CLI lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/12-introspect).

## From an application

`createAdmin` of the [Node client](../clients/node/index.md) runs introspect on the management of the gateway, with the data and the name of the root entity:

```typescript
import { apiKey, createAdmin } from '@lambdaorm/data-gateway-client-node'
import fs from 'fs'

(async () => {
	const admin = createAdmin('http://localhost:9292')
	await admin.login(apiKey(process.env.LAB_API_KEY!))
	try {
		const data = JSON.parse(fs.readFileSync('countries.json', 'utf-8'))
		// the preview: the diff of the lambdaORM.yaml, the rows and the sentences of its push
		const preview = await admin.preview('lab', 'introspect', { stage: 'default', data, name: 'Countries' })
		console.log(preview.diff, preview.sentences)
		const job = await admin.command('lab', 'introspect', { stage: 'default', data, name: 'Countries' })
		console.log(job.status)
	} catch (e) {
		console.log(e)
	} finally {
		await admin.logout()
	}
})()
```

As a result:

- The `lambdaORM.yaml` file is updated with the structure deduced from the data.
- The databases of the stage are updated with the new schema.
- The model of the stage and the applied DDL are written in the `orm_state` folder.

`dgw introspect --dry-run -o json` only answers what it would do, and writes, pushes and imports nothing: the diff
of the `lambdaORM.yaml`, the rows `incorporate` would import and the sentences of the push.

See the [Node lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/12-introspect).
