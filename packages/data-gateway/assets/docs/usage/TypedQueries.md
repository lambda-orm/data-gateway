# Typed queries {#typed-queries}

A query is a text of λORM, but it doesn't have to be written as one. Through a Data Gateway there are two ways to have
the compiler check the queries of an application:

- the **typed queries of a repository**: built with the model or the metamodel of an entity, which
  [`dgw build`](../clients/cli/index.md) writes for each language;
- the **named queries** of a project of the schema: the gateway runs them by their name, and `dgw build` writes, for
  Node.js, the type of their result and a typed function for each one.

## Typed queries of a repository {#typed-queries-of-a-repository}

In Node.js, the lambdas of the `query()` of a repository are typed by the model of `dgw build` (`QryCountry`,
`QryState`): the compiler checks every property. A lambda is sent as its text, so the names in it that are not of the
entity (`letter`, `minimum`) are variables of λORM: their values go in the data of `execute`, never into the text.

```typescript
import { connect, count, desc } from '@lambdaorm/data-gateway-client-node'
import { CountryRepository } from './countries/domain/repositoryCountry'
import { StateRepository } from './countries/domain/repositoryState'

declare const letter: string
declare const minimum: number

const client = await connect('http://localhost:9291/lab', { apiKey: process.env.LAB_API_KEY })
const countries = new CountryRepository(client)
const states = new StateRepository(client)

const byLetter = countries.query()
	.filter(p => p.name.startsWith(letter))
	.map(p => ({ country: p.name, code: p.iso3 }))
	.sort(p => p.country)
console.log(byLetter.normalize())            // its text of λORM, as the gateway receives it
const rows: { country: string, code: string }[] = await byLetter.execute({ letter: 'A' })

const totals = await states.query()
	.having(p => count(p.id) > minimum)
	.map(p => ({ country: p.country.name, states: count(p.id) }))
	.sort(p => desc(p.states))
	.execute({ minimum: 30 })
```

In Java, `dgw build -l java` writes the metamodel of each entity next to its class (`QProduct.java`), and
`repository.query(QProduct::new)` builds the query with it. Every value it meets goes to the data as a variable:

```java
var expensive = products.query(QProduct::new)
	.filter(p -> p.price.gt(minPrice).and(p.category().name.eq("Beverages")))
	.include(p -> p.category())
	.sort(p -> Many.of(p.category().name, p.price.desc()))
	.page(1, 20)
	.list();
// Products.filter(p => p.price > _v1 && p.category.name == _v2).include(p => p.category)…
```

The other clients have the same, with the metamodel that `dgw build` writes for them:
`products.Query(p => new QProduct(p))` in [C#](../clients/csharp/index.md), `gateway.Typed(repository, domain.NewQProduct)`
in [Go](../clients/go/index.md), the metamodel with the operators of the language in [Python](../clients/python/index.md), and the
module `typed` in [Rust](../clients/rust/index.md). The expressions are those of λORM only: comparisons, `and`, `or`, `not`,
`in`, `between`, the functions of texts, numbers and dates, and the aggregates. The metamodels need the gateway 9.6 or
later.

## Named queries {#named-queries}

A query can be an element of a [project](../schema/SchemaDefinition-Application.md#queries) of the schema, with a name.
A client (or an AI agent) then uses a curated query instead of writing its own, and never sees its text:

```yaml
# projects/iot.yaml
name: Iot
content:
  - name: deviceWithType
    type: query
    description: a device with its type and category
    signature: Iot.deviceWithType(code:string)
    body: 'Devices.filter(p => p.code == code).include(p => p.deviceType.include(t => t.category))'
```

They are checked when the schema loads: the name must be an identifier, once in the application, and the query must
compile. The `signature` gives the [name](../schema/SchemaDefinition-Application.md#names) it is called by
(`Iot.deviceWithType`) and its parameters, which must be the ones of the query and get its types. Without a namespace,
or without a signature, the query is global: `deviceWithType`.

The gateway serves them by their name ([named queries](../data-gateway/Rest.md#named-queries)):

```sh
dgw queries                                  # the ones the credential can use, with their parameters and model
dgw query Iot.deviceWithType -v code=d1
curl -s -X POST http://localhost:9291/lab/queries/Iot.deviceWithType -H "Content-Type: application/json" \
  -H "X-Api-Key: $LAB_API_KEY" -d '{ "data": { "code": "d1" } }'
```

In the clients, `queries()` and `query(name, data, options)`.

### Their types in Node.js {#their-types-in-nodejs}

`dgw build` (the language `node`) writes `queries.ts` next to `model.ts`: the type of the result of each query and a
class per namespace whose methods run them on the connection to the gateway. The file is rewritten on every build; with
`--view`, the types are the ones the [view](../schema/Views.md) (or its [role](../schema/Roles.md)) sees.

```ts
/** a device with its type and category */
export interface IotDeviceWithType {
  code: string
  brand: string | null          // not required: it may have no value
  status: Status                // the enum of model.ts
  deviceType: {                 // an include of one row: it may be missing
    code: string
    category: { code: string; name: string } | null
  } | null
}
export interface IotDeviceWithTypeParams { code?: string }
/** The queries of the namespace Iot, with the type of their result */
export class IotQueries {
  constructor (client: DataGatewayClient, options?: QueryOptions)
  deviceWithType (params?: IotDeviceWithTypeParams): Promise<IotDeviceWithType[]>   // client.query("Iot.deviceWithType", …)
}
```

```ts
import { connect } from '@lambdaorm/data-gateway-client-node'
import { IotQueries } from './domain/queries'

const client = await connect('http://localhost:9291/lab', { apiKey: process.env.LAB_API_KEY })
const queries = new IotQueries(client, { stage: 'default' })
const devices = await queries.deviceWithType({ code: 'd1' })   // IotDeviceWithType[]
```

There is a class per namespace (`IotQueries`); the global queries are in `Queries`, and their types have no prefix
(`DeviceWithType`). How the types are built:

- A property that is `required` or part of the primary key is never `null`; any other field, computed ones included,
  can be `null`.
- A property with an enumeration of the domain has the enum type of `model.ts`.
- An include of one row can be `null`; an include of a list is an array, never `null`.
- `json` is `any` and `vector` is `number[]`.

## Where the types come from {#where-the-types-come-from}

The types come from the model of a query: for each field its `name` and `type`, whether it always has a value
(`required`), its `enum`, and the fields of the includes in `children` (the type of a list ends in `[]`). Every client
gives it with `model(query)` and its parameters with `parameters(query)`, and `dgw model` and `dgw parameters` print
them. See [Query metadata](../queries/Metadata.md).

## Labs {#labs}

`06-typed-query` of each client: the queries of a repository written with the model or the metamodel, checked by the
compiler, with includes with their own clauses, aggregates with having, and deletes. For example
[node/06-typed-query](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/node/06-typed-query),
[java/06-typed-query](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/java/06-typed-query) and
[python/06-typed-query](https://github.com/lambda-orm/data-gateway-labs/tree/main/labs/python/06-typed-query).
