# @lambdaorm/data-gateway-client-node

[![npm version](https://img.shields.io/npm/v/@lambdaorm/data-gateway-client-node.svg)](https://www.npmjs.com/package/@lambdaorm/data-gateway-client-node)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)

The Node client of the [λORM Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/). One API, five transports:
the scheme of the connection string chooses REST, WebSocket or MCP, and the same query gives the same result, and the
same error the same code, whichever you use. It is λORM's client for Node: it takes the place of `@lambdaorm/client`
(deprecated, with the service it called), with λORM's queries, repositories and the types of a model.

```sh
npm install @lambdaorm/data-gateway-client-node
```

```ts
import { connect } from '@lambdaorm/data-gateway-client-node'

const gateway = await connect('http://localhost:8080/northwind', { apiKey: process.env.GATEWAY_KEY })
const products = await gateway.execute(
	'Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)',
	{ minPrice: 50 }
)
await gateway.close()
```

## The connection string

| Connection string | Transport of the gateway |
| --- | --- |
| `http://host:8080/northwind`, `https://…` | REST API (`transports.http`) |
| `ws://host:8083/northwind`, `wss://…` | JSON-RPC 2.0 over WebSocket (`transports.webSocket`), with notifications |
| `mcp+http://host:8081/northwind`, `mcp+https://…` | MCP Streamable HTTP (`transports.mcpHttp`) |
| `mcp+sse://host:8081/northwind`, `mcp+sses://…` | MCP HTTP+SSE, the legacy one (`transports.mcpHttp` with `legacySse`) |
| `mcp+ws://host:8082/northwind`, `mcp+wss://…` | MCP over WebSocket (`transports.mcpWebSocket`, not standard) |

The path is the route of the schema (`iot/v1`, after a `basePath` if the gateway has one). The URL can carry
`?timeout=<ms>` and `?stage=<stage>`; a credential in it (`user:pass@`, `?apiKey=`, `?token=`) is an error. The
credential goes in the options, or in the environment:

| Option | Environment | |
| --- | --- | --- |
| — | `DATA_GATEWAY_URL` | the connection string when `connect()` gets none |
| `apiKey` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or the header of `apiKeyHeader`) |
| `token` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer <token>` |
| `user`, `password` | `DATA_GATEWAY_USER`, `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic` (the authentication `local` of `type: basic`); a token goes before them |
| `headers` | | any other header |
| `timeout` | | milliseconds of each operation (default 30000) |
| `stage` | | the stage of every query, unless its options say another |
| `onTruncated` | | MCP: a list cut at the `mcp.maxRows` of the gateway is the error `truncated` (default), or `'return'` its cut rows |

## The API

| | |
| --- | --- |
| `execute(query, data?, options?)` | runs a query: its rows, or what an insert, update or delete answers |
| `stream(query, data?, options?)` | a read in streaming (`for await (const row of …)`), its rows as the gateway reads them, never the whole result in memory; `options.batchSize` (1–10 000) the rows of each batch; breaking the loop stops the read in the gateway; `streamBatches()` a batch at a time. Over `http(s)://` and `ws(s)://`, with a gateway ≥ 8.2 |
| `executeScript(script, data?, options?)` | a script of λORM in one transaction (the gateway needs `scripts.enabled`) |
| `executeQueued(query, topic, data?, chunk?, options?)` | queues a query to run in the background |
| `transaction(work)`, `transaction(options, work)` | runs `work(tx)` in an interactive transaction of the gateway, as `orm.transaction` of @lambdaorm/lib: `tx.execute()` and `tx.executeScript()` see what it wrote; committed when `work` ends, rolled back when it throws. `begin(options?)` gives the `Transaction` to `commit()` or `rollback()` yourself. Over `http(s)://`, `ws(s)://` and MCP, with a gateway ≥ 9.6 (`transactions.enabled`, the action `transaction`) |
| `plan(query, options?)` | the sentences it would run, without running them |
| `metadata(query)`, `model(query)`, `parameters(query)`, `constraints(query)` | what the query reads, returns and needs |
| `schema.entities()`, `schema.entity(name)`, `schema.enums()`, `schema.sources()`, `schema.mappings()`, `schema.stages()`, `schema.views()`, `schema.domain()`, `schema.version()`, … | the schema as the gateway loaded it |
| `schema.search(text)`, `schema.describe(entities)` | a large schema as compact text: entities, properties and relations by part of their name (`Areas.type` only in Areas, the closest names when nothing matches), and some entities in two lines each |
| `stage.exists(stage)`, `stage.export(stage)`, `stage.import(stage, data)` | the data of a stage |
| `general.version()`, `general.health()` | the gateway |
| `whoami()` | the credential and its permissions (REST; WebSocket and MCP with a gateway ≥ 9.6) |
| `on(event, listener)` | `queue.completed`, `queue.failed`, `schema.statusChanged` (WebSocket) |
| `close()` | closes the connection |

Over `http(s)://`, with a gateway that has [the rows in binary](https://github.com/lambda-orm/data-gateway/blob/main/docs/ROWS_FORMAT.md),
`execute` and the named queries ask for them by themselves: the same values as in JSON, in less time. The dates are texts, as in JSON.

A query is the text of a λORM expression, with its variables in `data`; it can also be a function whose text is one:
`gateway.execute(() => Products.filter(p => p.price > 10))`.

## Repositories

`Repository<TEntity, TQuery>` has the methods of λORM's (`insert`, `bulkInsert`, `update`, `updateAll`, `merge`,
`upsert`, `delete`, `bulkDelete`, `bulkMerge`, `deleteAll`, `list`, `distinct`, `first`, `last`, `query()`), each one a
query the gateway runs with the permissions of the credential. `ReadRepository` has only the ones that read and
`WriteRepository` only `insert`, `bulkInsert`, `update` and `delete`, for the entities a role only reads or only writes.
Their options: the `stage` and the `view` of their queries.

```ts
import { connect, Repository, Queryable, OneToMany } from '@lambdaorm/data-gateway-client-node'

interface Customer { id?: string, name?: string, orders?: Order[] }
interface QryCustomer { id: string, name: string, orders: OneToMany<QryOrder> & QryOrder[] }

const gateway = await connect('https://gateway/northwind', { apiKey })
const customers = new Repository<Customer, QryCustomer>('Customers', gateway, { view: 'crm.sales' })
// the variables of the data, declared for the compiler: their values go in the data, never in the text
declare const country: string, id: string
const spanish = await customers.list({ country: 'Spain' }, p => p.country == country, p => p.orders)
const names = await customers.query().filter(p => p.id == id).map(p => p.name).execute({ id: 'ALFKI' })
```

The functions of λORM are exported, typed, to write them in the lambdas (`count`, `sum`, `avg`, `max`, `min`, `asc`,
`desc`, `nvl`, `upper`, `round`, `year`, `addDay`…): the gateway runs them, the client only writes their text (called
outside a query, they throw). `normalize()` of a query of a repository gives its text of λORM, as the gateway
receives it.

```ts
import { count, desc } from '@lambdaorm/data-gateway-client-node'

declare const minimum: number
const query = products.query()
  .having(p => count(p.id) > minimum)
  .map(p => ({ category: p.category.name, products: count(p.id) }))
  .sort(p => desc(p.products))
console.log(query.normalize())   // Products.having(p => count(p.id) > minimum).map(…).sort(p => desc(p.products))
const rows = await query.execute({ minimum: 10 })
```

What a compiler writes for an import in the text of a lambda (`(0, lib_1.count)(p.id)` of tsc in CommonJS,
`model_1.Countries`, `import_x.count` of esbuild) is taken away before the query goes to the gateway (`cleanLambda`).

`Queryable`, `OneToMany`, `ManyToOne`, `OneToOne` and the options and metadata of a query (`QueryOptions`,
`QueryPlan`, `Metadata`…) are exported from here, from `@lambdaorm/base`: a model of the domain needs only this package.

## The administration

`createAdmin(url, options?)` is the client of the `management` port of a gateway (`http(s)://host:port[/basePath]`):
its sessions, the workspaces of its schemas and their `lambdaORM.yaml`, the commands of λORM on a stage as jobs, and
the code of a schema. It goes over the REST API of `/admin` by default; with `{ transport: 'mcp' }` its methods go
through the tools of the MCP of management (`POST {basePath}/admin/mcp`, stateless) and answer the same as over REST.

```ts
import { apiKey, createAdmin } from '@lambdaorm/data-gateway-client-node'

const admin = createAdmin('http://localhost:9292', { transport: 'mcp' })
await admin.login(apiKey(process.env.LAB_API_KEY!))   // the session: always REST
const { text, version } = await admin.readSchema('lab') // the tool admin_schema_get
console.log(await admin.tools())                       // the tools, on both transports
await admin.callTool('admin_expression_check', { expression: 'a > 1', context: 'stageSource' })
```

| Method | Over `mcp` |
| --- | --- |
| `login`, `logout`, `current`, `sessions`, `revoke`, `revokeCredential` | REST (the session is made by `POST /sessions`) |
| `me`, `workspaces` | `admin_me`, `admin_workspaces` |
| `createWorkspace`, `removeWorkspace` | `admin_workspace_create`, `admin_workspace_remove` (\*) |
| `readSchema`, `writeSchema`, `patchSchema` | `admin_schema_get`, `admin_schema_put` (\*), `admin_schema_patch` (\*) |
| `validate`, `references` | `admin_validate`, `admin_references` |
| `variables`, `setVariables` | `admin_variables`, `admin_variables_set` (\*) |
| `commands`, `preview`, `run` | `admin_commands`, `admin_command_preview`, `admin_command_run` (\*) |
| `jobs`, `job` (and `waitJob`, `command` on them) | `admin_jobs`, `admin_job` |
| `build`, `structure` | `admin_build` (\* with `write: true`), `admin_structure` |
| `request(method, path, body?)` | not on mcp: `unsupported` (`callTool` calls any tool) |
| `tools()`, `callTool(name, args?)` | always the MCP of management, on both transports |

(\*) The tools that write are there only when the gateway has `mcp.adminWrites: true` (off by default): without it
they fail with `forbidden`, and the message names `mcp.adminWrites`. An error of a tool has the same `code`,
`errorName`, `status` and `details` as over REST.

## Errors

Every operation that fails throws a `GatewayError`. Its `code` is the same on the five transports:

```ts
import { GatewayError } from '@lambdaorm/data-gateway-client-node'

try {
	await gateway.execute('Categories.insert()', { name: 'Beverages' })
} catch (error) {
	if (error instanceof GatewayError && error.code === 'unique') {
		// already exists
	}
}
```

| `code` | When |
| --- | --- |
| `invalid` | the query, the model or a value is wrong (`SchemaError`, `SintaxisError`, `ValidationError`, …) |
| `unauthorized`, `forbidden` | no valid credential; the credential lacks the permission |
| `not_found` | a name the schema doesn't have, or a script's `throw { status: 404 }` |
| `unique`, `foreign_key`, `conflict` | the database refused it: a unique key, a foreign key, another conflict |
| `timeout`, `too_large`, `rate_limited`, `unavailable`, `internal` | the gateway couldn't do it |
| `truncated` | MCP: the list was cut at `mcp.maxRows` |
| `unsupported` | the operation is not on that transport (`on` outside WebSocket, `files` on MCP) |
| `transport` | the connection failed |

`errorName` is the name the gateway gave the error, `status` its HTTP status, `dbCode` the code of the database, and `suggestions`, for a name of the query that doesn't exist, the closest ones (`[{ name: 'nme', didYouMean: ['name'] }]`).

Every case of the conformance suite of the gateway runs on the five transports with this client, against a real
gateway (`scripts/ci-local.sh clients` in the repository).

## License

[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). The versions published before under another license (MIT, Elastic 2.0) keep it.
The gateway it connects to has its own license.
