# LambdaOrm.DataGateway.Client

The C# client of the [λORM Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/). One API, five transports:
the scheme of the connection string chooses REST, WebSocket or MCP, and the same query gives the same result, and the
same error the same code, whichever you use. The same API as the Node and Go clients.

```sh
dotnet add package LambdaOrm.DataGateway.Client
```

.NET 8 or later. No dependencies: `HttpClient`, `ClientWebSocket` and `System.Text.Json`.

```csharp
using LambdaOrm.DataGateway;

await using var gw = await GatewayClient.ConnectAsync("http://localhost:8080/northwind",
    new GatewayOptions { ApiKey = Environment.GetEnvironmentVariable("GATEWAY_KEY") });
var products = await gw.ExecuteAsync<List<Product>>(
    "Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
    new { minPrice = 50 });

record Product(string Name, double Price);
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

| `GatewayOptions` | Environment | |
| --- | --- | --- |
| — | `DATA_GATEWAY_URL` | the connection string when `ConnectAsync` gets `null` |
| `ApiKey` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or the header of `ApiKeyHeader`) |
| `Token` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer <token>` |
| `User`, `Password` | `DATA_GATEWAY_USER`, `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic`; a token goes before them |
| `TokenProvider` | | `Func<CancellationToken, Task<string>>`, asked for on every request (and on opening a WebSocket): the token of an identity provider, refreshed |
| `Headers` | | any other header |
| `Timeout` | | how long each operation can take (default 30 s); the `CancellationToken` of each call can end it before |
| `Stage` | | the stage of every query, unless its options say another |
| `TruncatedRows` | | MCP: a list cut at the `mcp.maxRows` of the gateway gives its cut rows (`{ rows, truncated, … }`) instead of the error `truncated` |
| `HttpClient` | | the `HttpClient` of REST and MCP over HTTP (by default one of the connection) |

## The API

Every operation is `async` and takes an optional `CancellationToken`. A `GatewayClient` is safe to use from several
threads. `data` is any object (`new { minPrice = 50 }`, a record, a dictionary, a `JsonNode`), written in camelCase.

| | |
| --- | --- |
| `ExecuteAsync(query, data, options)` → `JsonNode?`, `ExecuteAsync<T>(…)` | runs a query: its rows, or what an insert, update or delete answers |
| `StreamBatchesAsync(query, data, options)`, `StreamAsync<T>` | a read in streaming (gateway ≥ 8.2, http(s) and ws(s)): an `IAsyncEnumerable` of its batches (or of its rows, decoded) as the gateway reads them, `QueryOptions.BatchSize` rows each; leaving the `await foreach` before its end stops the read in the gateway |
| `ExecuteScriptAsync(script, data, options)`, `ExecuteScriptAsync<T>` | a script of λORM in one transaction (the gateway needs `scripts.enabled`) |
| `TransactionAsync(async tx => …, options)`, `BeginAsync(options)` | an interactive transaction of the gateway (≥ 9.6, `transactions.enabled` and the action `transaction`; over http(s), ws(s) and MCP): `tx.ExecuteAsync`, `ExecuteAsync<T>`, `ExecuteScriptAsync` see what it wrote; committed when the work ends, rolled back when it throws (`await using` a `Transaction` rolls back one not ended) |
| `ExecuteQueuedAsync(query, topic, data, chunk, options)` | queues a query to run in the background |
| `PlanAsync(query, options)` | the sentences it would run, without running them |
| `MetadataAsync`, `ModelAsync`, `ParametersAsync`, `ConstraintsAsync` (`query`) | what the query reads, returns and needs |
| `QueriesAsync()`, `QueryAsync(name, data, options)`, `QueryAsync<T>` | the queries of the projects of the schema (`[<namespace>.]<query>`) and running one by its name |
| `ApprovalAsync(id)`, `GatewayClient.IsApprovalPending(result)` | a write that waits for a person to approve it |
| `Schema.GetAsync`, `.VersionAsync`, `.DomainAsync`, `.EntitiesAsync`, `.EntityAsync`, `.EnumsAsync`, `.EnumAsync`, `.SourcesAsync`, `.SourceAsync`, `.MappingsAsync`, `.MappingAsync`, `.EntityMappingAsync`, `.StagesAsync`, `.StageAsync`, `.ViewsAsync` | the schema as the gateway loaded it |
| `Schema.SearchAsync(text)`, `Schema.DescribeAsync(entities)` | a large schema as compact text |
| `Stage.ExistsAsync`, `Stage.ExportAsync`, `Stage.ImportAsync` | the data of a stage |
| `Schema.TypingsAsync()` | the declarations of TypeScript of the domain (REST and WebSocket) |
| `General.VersionAsync()`, `General.HealthAsync()`, `General.PingAsync()` | the gateway |
| `General.SchemasAsync()` | the schemas of the gateway and their state, on a connection to its root (`http://localhost:8080`; REST and WebSocket) |
| `Files.ListAsync()`, `Files.UploadAsync(entity, property, new FileUploadRequest { Name, Type, Size })`, `Files.UrlAsync(entity, property, key)` | the files of some properties: URLs signed to upload and read them (REST and WebSocket) |
| `WhoamiAsync()` | the credential and its permissions (REST; WebSocket and MCP with a gateway ≥ 9.6) |
| `SubscribeAsync(new SubscribeTarget { Entity = … } \| { Query = …, Data = … } \| { Name = … }, listener)` | the writes of an entity, or the result of a query when it changes (WebSocket) |
| `On(event, listener)` | `queue.completed`, `queue.failed`, `schema.statusChanged` (WebSocket); dispose what it answers to stop |
| `DisposeAsync()` | closes the connection (`await using`) |

The listeners of `On` and `SubscribeAsync` run on the thread that reads the socket: they must not block.

## Typed queries

`repository.Query(p => new QProduct(p))` builds a query with the metamodel of the entity, checked by the compiler.
It writes the same text of λORM as `Query()`, and every value it meets goes to the data of the query as a variable,
never into the text:

```csharp
using LambdaOrm.DataGateway.Typed;

var expensive = await products.Query(p => new QProduct(p))
    .Filter(p => p.Price > minPrice & p.Category.Name.Eq("Beverages"))
    .Include(p => p.Category)
    .Sort(p => Many.Of(p.Category.Name, p.Price.Desc()))
    .Page(1, 20)
    .ListAsync();
// Products.filter(p => p.price > _v1 && p.category.name == _v2).include(p => p.category)…

var byCategory = await products.Query(p => new QProduct(p))
    .Having(p => Fn.Count() > 5)
    .Map(p => Projection.Of("category", p.Category.Name).And("products", Fn.Count()).And("avg", p.Price.Avg()))
    .ExecuteAsync<List<Row>>();
```

The expressions (`LambdaOrm.DataGateway.Typed`) are the ones of λORM only: comparisons (`>`, `>=`, `<`, `<=`, `Eq`,
`Ne`), `&`, `|`, `!`, `In`, `Between`, `IsNull`, `Like`, `StartsWith`, `Includes`, the functions of texts, numbers
and dates, `+ - * /`, and the aggregates. `Var.Of("name")` is a variable of the data given to `ExecuteAsync(data)`.
A relation to many takes its own clauses in an include: `p => p.Details.Filter(d => d.Quantity >= 10).Include(d =>
d.Product)`.

`dgw build -l csharp` (gateway ≥ 9.6) writes the metamodels next to the model: `Metamodel.cs`.

## Errors

Every operation that fails throws a `GatewayException`. Its `Code` is the same on the five transports:

```csharp
try
{
    await gw.ExecuteAsync("Categories.insert()", new { name = "Beverages" });
}
catch (GatewayException e) when (e.Code == ErrorCode.Unique)
{
    // already exists: e.Name, e.Status, e.DbCode, e.Suggestions
}
```

| `ErrorCode` | When |
| --- | --- |
| `Invalid` | the query, the model or a value is wrong (`SchemaError`, `SintaxisError`, `ValidationError`, …; a file of a type its storage doesn't take) |
| `Unauthorized`, `Forbidden` | no valid credential; the credential lacks the permission |
| `NotFound` | a name the schema doesn't have, or a script's `throw { status: 404 }` |
| `Unique`, `ForeignKey`, `Conflict` | the database refused it: a unique key, a foreign key, another conflict |
| `Timeout`, `TooLarge`, `RateLimited`, `Unavailable`, `Internal` | the gateway couldn't do it (`Timeout` also when the timeout of the connection ran out; a cancel of your token stays an `OperationCanceledException`) |
| `Truncated` | MCP: the list was cut at `mcp.maxRows` |
| `Unsupported` | the operation is not on that transport (`On` and `SubscribeAsync` outside WebSocket, `SchemasAsync` and `Files` on MCP) |
| `Transport` | the connection failed |

`code.Text()` is the code as the other clients write it (`not_found`, `foreign_key`, …).

## Tests

```sh
scripts/dotnet.sh test                                # without a gateway
scripts/dotnet.sh run --project conformance           # the conformance suite (packages/conformance) on the five transports
```

`scripts/dotnet.sh` is `dotnet`, or the SDK in Docker when it is not installed. Every case of the conformance suite of
the gateway runs on the five transports with this client, against a real gateway (`scripts/ci-local.sh clients` in the
repository).

## Publishing

On [NuGet](https://www.nuget.org/packages/LambdaOrm.DataGateway.Client) (`dotnet pack` and `dotnet nuget push`,
`DEPLOY.md` of the repository). Developed in the monorepo `lambda-orm/data-gateway`: issues and pull requests go there.

## License

[MIT](https://opensource.org/licenses/MIT)
