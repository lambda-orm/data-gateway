# Schema Use

This page shows how to write a simple schema in YAML or JSON, how to generate the model and repositories from it with dgw, and how the gateway loads it so an application can use it.

## Simple configuration example

The same schema, with one entity mapped to the table `TBL_COUNTRIES` of a MySQL database, written in YAML and in JSON.

**Configuration in YAML:**

```yaml
domain:
  entities:
    - name: Countries
      primaryKey: ["iso3"]
      uniqueKey: ["name"]
      properties:
        - name: name
          required: true
        - name: iso3
          length: 3
          required: true
infrastructure:
  mappings:
    - name: mapping1
      entities:
        - name: Countries
          mapping: TBL_COUNTRIES
          properties:
            - name: iso3
              mapping: ISO3
            - name: name
              mapping: NAME
  sources:
    - name: source1
      dialect: MySQL
      mapping: mapping1
      connection: ${CNN_MYSQL}
```

**Configuration in JSON:**

```json
{
  "domain": {
    "entities": [
      {
        "name": "Countries",
        "primaryKey": ["iso3"],
        "uniqueKey": ["name"],
        "properties": [
          { "name": "iso3", "required": true, "type": "string", "length": 3 },
          { "name": "name", "required": true, "type": "string" }
        ]
      }
    ]
  },
  "infrastructure": {
    "mappings": [
      {
        "name": "mapping1",
        "entities": [
          {
            "name": "Countries",
            "mapping": "TBL_COUNTRIES",
            "properties": [
              { "name": "iso3", "mapping": "ISO3" },
              { "name": "name", "mapping": "NAME" }
            ]
          }
        ]
      }
    ],
    "sources": [
      {
        "name": "source1",
        "mapping": "mapping1",
        "dialect": "MySQL",
        "connection": "${CNN_MYSQL}"
      }
    ]
  }
}
```

## Build source code

When the schema is created or changed, the model and the repositories are generated with `dgw build`: the gateway
generates the code of the schema it serves, and dgw writes it in the folder of `--out` (see [dgw](../clients/cli/index.md)).

```sh
dgw build --out src/domain              # Node: model.ts and a repository per entity
dgw build -l java --out src/main/java   # or go, csharp, kotlin, python, rust
```

`-m` generates only the model and `-r` only the repositories; by default both are generated. `--write` also leaves
them in the `src` folder of the workspace (see [Paths](SchemaDefinition-Infrastructure.md#paths)).

For Node, the model file, `model.ts`, has a class, a query interface and a queryable for each entity:

```typescript
export class Country {
	iso3?: string
	name?: string
}
export interface QryCountry {
	iso3: string
	name: string
}
export let Countries: Queryable<QryCountry>
```

A repository file is generated for each entity, for example `repositoryCountry.ts`, for the [Node client](../clients/node/index.md). Add your own code to it:

```typescript
import { Repository, DataGatewayClient, RepositoryOptions } from '@lambdaorm/data-gateway-client-node'
import { Country, QryCountry } from './model'
export class CountryRepository extends Repository<Country, QryCountry> {
	constructor (client: DataGatewayClient, options: RepositoryOptions = {}) {
		super('Countries', client, options)
	}
	// Add your code here
}
```

With `--view <name>`, `build` generates the model and the repositories of that [view](Views.md), or of a [role](Roles.md) with `--view <view>.<role>`: only its entities and properties, and repositories that use it.
When the projects of the schema have [queries](SchemaDefinition-Application.md#queries), `build` also writes `queries.ts`, with a class per namespace, the type of the result of each query and a method that runs it (see [Typed queries](../usage/TypedQueries.md)).

## Set schema

The [Data Gateway](../index.md) loads the schema from a workspace: a folder with its `lambdaORM.yaml` (and its `.env`,
`orm_state`, projects and data), named in its [configuration](../data-gateway/Configuration.md) and published at a
route:

```yaml
# data-gateway.config.yaml
orm:
  schemas:
    - path: countries                 # the route of the schema: http://localhost:8080/countries
      workspace: /workspace/countries # the folder of its lambdaORM.yaml
```

An application doesn't load the schema: it connects to the route of the schema with a [client](../clients/index.md) and
runs its queries there. In this example a query is executed with the Node client:

```typescript
import { connect } from '@lambdaorm/data-gateway-client-node'
(async () => {
	const gateway = await connect('http://localhost:8080/countries', { apiKey: process.env.GATEWAY_KEY })
	try {
		const countries = await gateway.execute(`Countries.map(p=>{name:p.name,code:p.iso3})
                                                  .sort(p=> desc(p.name))
                                                  .page(1,10)`)
		console.log(countries)
	} catch (error) {
		console.log(error)
	} finally {
		await gateway.close()
	}
})()
```
