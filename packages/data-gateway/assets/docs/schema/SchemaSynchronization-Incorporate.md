# Incorporate

This page explains incorporate, which updates the schema from a JSON data file, pushes the changes to the sources (databases) and imports the data, and how to run it with `dgw incorporate` or from an application.
Use it to load a data file into a database in one step, with the model deduced from the data.

Incorporate:

1. Deduces the entities, properties and relations from the data and adds them to the schema file, as [introspect](SchemaSynchronization-Introspect.md) does.
2. Runs a [push](SchemaSynchronization-Push.md) of the entities it creates or changes, so the databases of the stage get the new tables and columns.
3. Imports the data into the databases.

## dgw

The gateway runs incorporate on the workspace of the schema, as a job of its
[management](../data-gateway/Admin.md#the-commands) port: it shows the preview (how the `lambdaORM.yaml` changes, the
rows of the data and the sentences of the push) and asks before running it.

```sh
dgw incorporate -d @countries.json -n Countries
```

| Option | Description |
|--------|-------------|
| `-d`, `--data` | The data: a JSON, `@file` or `-` (stdin). Required. |
| `-n`, `--name` | Name of the root entity. Required. |
| `--stage` | Name of the stage (default: the default stage of the role). |
| `--source` | The source of the new entities. |
| `--dry-run` | Show the preview and change nothing. |
| `--yes`, `-y` | Run it without asking (a pipeline). |

Files generated in the `orm_state` folder:

```sh
├── orm_state
│   ├── default-data.json
│   ├── default-model.json
│   └── <source>
│       └── V<yyMMddHHmmss>__push.sql
```

- `<stage>-model.json`: the model of the stage.
- `<stage>-data.json`: the state of the import.
- `<source>/V<yyMMddHHmmss>__push.sql`: the DDL applied to the source.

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

See the [CLI lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/cli/13-incorporate).

## From an application

`createAdmin` of the [Node client](../clients/node/index.md) runs incorporate on the management of the gateway, with the data and the name of the root entity:

```typescript
import { apiKey, createAdmin } from '@lambdaorm/data-gateway-client-node'
import fs from 'fs'

(async () => {
	const admin = createAdmin('http://localhost:9292')
	await admin.login(apiKey(process.env.LAB_API_KEY!))
	try {
		const data = JSON.parse(fs.readFileSync('countries.json', 'utf-8'))
		// the preview: the diff of the lambdaORM.yaml, the rows and the sentences of its push
		const preview = await admin.preview('lab', 'incorporate', { stage: 'default', data, name: 'Countries' })
		console.log(preview.diff, preview.sentences)
		const job = await admin.command('lab', 'incorporate', { stage: 'default', data, name: 'Countries' })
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
- The data is imported into the databases.

See the [Node lab](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/13-incorporate).
