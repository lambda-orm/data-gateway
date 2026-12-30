# data-gateway-client-go

The Go client of the [λORM Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/). One API, five transports:
the scheme of the connection string chooses REST, WebSocket or MCP, and the same query gives the same result, and the
same error the same code, whichever you use. The same API as the Node client
([`@lambdaorm/data-gateway-client-node`](../client-node/README.md)).

```sh
go get github.com/lambda-orm/data-gateway/packages/client-go
```

Go ≥ 1.22. Its only dependency is [`github.com/coder/websocket`](https://github.com/coder/websocket).

```go
import gateway "github.com/lambda-orm/data-gateway/packages/client-go"

type Product struct {
	Name  string  `json:"name"`
	Price float64 `json:"price"`
}

gw, err := gateway.Connect(ctx, "http://localhost:8080/northwind", gateway.WithAPIKey(os.Getenv("GATEWAY_KEY")))
if err != nil {
	return err
}
defer gw.Close()
products, err := gateway.ExecuteInto[[]Product](ctx, gw,
	"Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
	map[string]any{"minPrice": 50}, nil)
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
| — | `DATA_GATEWAY_URL` | the connection string when `Connect` gets `""` |
| `WithAPIKey(key)` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or the header of `WithAPIKeyHeader`) |
| `WithToken(token)` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer <token>` |
| `WithBasic(user, password)` | `DATA_GATEWAY_USER`, `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic`; a token goes before them |
| `WithTokenFunc(f)` | | the token asked for on every request (and on opening a WebSocket): one of an identity provider, refreshed |
| `WithHeader(name, value)` | | any other header |
| `WithTimeout(d)` | | how long each operation can take (default 30 s); the `ctx` of each call can end it before |
| `WithStage(stage)` | | the stage of every query, unless its options say another |
| `WithHTTPClient(client)` | | an `http.Client` of the program: its proxy, its certificates or its pool. Without it, one shared by all the connections, that keeps up to 256 free connections for each gateway |
| `WithTruncatedRows()` | | MCP: a list cut at the `mcp.maxRows` of the gateway gives its cut rows (`{ rows, truncated, … }`) instead of the error `truncated` |

## The API

Every operation takes a `context.Context`. A `*Client` is safe for concurrent use.

| | |
| --- | --- |
| `Execute(ctx, query, data, *QueryOptions)`, `ExecuteInto[T](ctx, c, …)` | runs a query: its rows, or what an insert, update or delete answers |
| `Stream(ctx, query, data, *QueryOptions)` | a read in streaming (gateway ≥ 8.2, http(s) and ws(s)): its rows a batch at a time (`Next`, `Batch`, `Decode`, `Err`, `Close`) as the gateway reads them, `QueryOptions.BatchSize` rows each; `Close` before its end stops the read in the gateway |
| `ExecuteScript(ctx, script, data, *ScriptOptions)`, `ExecuteScriptInto[T]` | a script of λORM in one transaction (the gateway needs `scripts.enabled`) |
| `Transaction(ctx, *TransactionOptions, func(tx *Transaction) error)`, `Begin` | an interactive transaction of the gateway (≥ 9.6, `transactions.enabled` and the action `transaction`; over http(s), ws(s) and MCP): `tx.Execute`, `ExecuteInTx[T]`, `tx.ExecuteScript` see what it wrote; committed when the work returns nil, rolled back on an error or a panic |
| `ExecuteQueued(ctx, query, topic, data, chunk, *QueryOptions)` | queues a query to run in the background |
| `Plan(ctx, query, *QueryOptions)` | the sentences it would run, without running them |
| `Metadata`, `Model`, `Parameters`, `Constraints` (`ctx, query`) | what the query reads, returns and needs |
| `Queries(ctx)`, `Query(ctx, name, data, *QueryOptions)`, `QueryInto[T]` | the queries of the projects of the schema (`[<namespace>.]<query>`) and running one by its name |
| `Approval(ctx, id)`, `IsApprovalPending(result)` | a write that waits for a person to approve it |
| `Schema.Get`, `.Version`, `.Domain`, `.Entities`, `.Entity`, `.Enums`, `.Enum`, `.Sources`, `.Source`, `.Mappings`, `.Mapping`, `.EntityMapping`, `.Stages`, `.Stage`, `.Views` | the schema as the gateway loaded it |
| `Schema.Search(ctx, text)`, `Schema.Describe(ctx, entities)` | a large schema as compact text |
| `Stage.Exists`, `Stage.Export`, `Stage.Import` | the data of a stage |
| `General.Version(ctx)`, `General.Health(ctx)` | the gateway |
| `Whoami(ctx)` | the credential and its permissions (REST; WebSocket and MCP with a gateway ≥ 9.6) |
| `Subscribe(ctx, SubscribeTarget{Entity: …} \| {Query: …, Data: …} \| {Name: …}, listener)` | the writes of an entity, or the result of a query when it changes (WebSocket) |
| `On(event, listener)` | `queue.completed`, `queue.failed`, `schema.statusChanged` (WebSocket) |
| `Close()` | closes the connection |

The listeners of `On` and `Subscribe` run on the goroutine that reads the socket: they must not block.

## Typed queries

`gateway.Typed(repository, domain.NewQProduct)` builds a query with the metamodel of the entity, checked by the
compiler (package `query`). It writes the same text of λORM as `Query()`, and every value it meets goes to the data
of the query as a variable, never into the text:

```go
rows, err := gateway.Typed(products.Repository, domain.NewQProduct).
	Filter(func(p domain.QProduct) query.Condition {
		return p.Price.Gt(minPrice).And(p.Category().Name.Eq("Beverages"))
	}).
	Include(func(p domain.QProduct) query.Expr { return p.Category() }).
	Sort(func(p domain.QProduct) query.Expr { return query.Many(p.Category().Name, p.Price.Desc()) }).
	Page(1, 20).
	List(ctx)
// Products.filter(p => p.price > _v1 && p.category.name == _v2).include(p => p.category)…

totals, err := gateway.TypedList[Row](ctx, gateway.Typed(products.Repository, domain.NewQProduct).
	Having(func(p domain.QProduct) query.Condition { return query.Count().Gt(5) }).
	Map(func(p domain.QProduct) query.Projection {
		return query.Project("category", p.Category().Name).And("products", query.Count())
	}))
```

The expressions are the ones of λORM only: `Eq`, `Ne`, `Gt`, `Ge`, `Lt`, `Le`, `And`, `Or`, `Not`, `In`, `Between`,
`IsNull`, `Like`, `StartsWith`, `Includes`, the functions of texts, numbers and dates, `Plus`, `Minus`, `Times`,
`Div`, and the aggregates. `query.Var("name")` is a variable of the data given to `Execute(ctx, data)`. A relation
to many takes its own clauses in an include: `p.Details().Filter(func(d domain.QDetail) query.Condition { … })`.

`dgw build -l go` (gateway ≥ 9.6) writes the metamodels next to the model: `metamodel.go`.

## Management (package `admin`)

`github.com/lambda-orm/data-gateway/packages/client-go/admin` is the client of the `management` port of the gateway:
its sessions and its administration (`/admin`), the API dgw uses.

```go
c, _ := admin.New("https://admin.example.com")
_, err := c.Login(ctx, admin.Basic("modeler", password), admin.ClientInfo{App: "my-tool"})
file, err := c.ReadSchema(ctx, "iot/v1")
```

By default it goes over REST. `admin.WithTransport(admin.MCP)` sends it through the MCP of management
(`POST {basePath}/admin/mcp`, stateless: no `initialize` first) with the same session: each method with a tool calls
it and answers the same type as over REST.

| Method | Over MCP |
| --- | --- |
| `Me` | `admin_me` |
| `Workspaces`, `CreateWorkspace`, `RemoveWorkspace` | `admin_workspaces`, `admin_workspace_create`¹, `admin_workspace_remove`¹ |
| `ReadSchema`, `WriteSchema`, `PatchSchema`, `References`, `Validate` | `admin_schema_get`, `admin_schema_put`¹, `admin_schema_patch`¹, `admin_references`, `admin_validate` |
| `Variables`, `SetVariables` | `admin_variables`, `admin_variables_set`¹ |
| `Commands`, `Preview`, `Run`, `Jobs`, `Job`, `WaitJob`, `Command` | `admin_commands`, `admin_command_preview`, `admin_command_run`¹, `admin_jobs`, `admin_job` |
| `Build` | `admin_build` (with `Write`¹); the text of the files only with `Content`, as over REST |
| `Structure` | `admin_structure` |
| `Login`, `Logout`, `Current`, `Sessions`, `Revoke`, `RevokeCredential`, `Do` | REST always (`POST /sessions` opens the session) |
| `Tools(ctx)`, `CallTool(ctx, name, args)` | `tools/list`, `tools/call` of any tool, on either transport |

¹ A tool that writes: the gateway has it only with `mcp.adminWrites: true` (off by default); without it the method
answers the code `forbidden`, its message naming `mcp.adminWrites`. A method with no tool answers `unsupported`.

## Errors

Every operation that fails returns an `*gateway.Error`. Its `Code` is the same on the five transports:

```go
_, err := gw.Execute(ctx, "Categories.insert()", map[string]any{"name": "Beverages"}, nil)
if gateway.IsCode(err, gateway.CodeUnique) {
	// already exists
}
var e *gateway.Error
if errors.As(err, &e) {
	fmt.Println(e.Code, e.Name, e.Status, e.DBCode, e.Suggestions)
}
```

| `Code` | When |
| --- | --- |
| `invalid` | the query, the model or a value is wrong (`SchemaError`, `SintaxisError`, `ValidationError`, …) |
| `unauthorized`, `forbidden` | no valid credential; the credential lacks the permission |
| `not_found` | a name the schema doesn't have, or a script's `throw { status: 404 }` |
| `unique`, `foreign_key`, `conflict` | the database refused it: a unique key, a foreign key, another conflict |
| `timeout`, `too_large`, `rate_limited`, `unavailable`, `internal` | the gateway couldn't do it (`timeout` also when `WithTimeout` or the `ctx` ran out: `errors.Is(err, context.DeadlineExceeded)`) |
| `truncated` | MCP: the list was cut at `mcp.maxRows` |
| `unsupported` | the operation is not on that transport (`On` and `Subscribe` outside WebSocket, `Files` on MCP) |
| `transport` | the connection failed |

`Name` is the name the gateway gave the error, `Status` its HTTP status, `DBCode` the code of the database, and
`Suggestions`, for a name of the query that doesn't exist, the closest ones (`[{Name: "nme", DidYouMean: ["name"]}]`).

## Tests

```sh
go test ./...                  # the transports against fake gateways (httptest), no Docker
go run ./conformance           # the conformance suite (packages/conformance) on the five transports
```

Every case of the conformance suite of the gateway runs on the five transports with this client, against a real
gateway (`scripts/ci-local.sh clients` in the repository).

## Publishing

Go has no registry: `go get` downloads the code of the repository of the module path. The module is this directory
of the monorepo `lambda-orm/data-gateway`, and a version is its tag `packages/client-go/v<version>` (DEPLOY.md).

## License

[Elastic License 2.0](https://www.elastic.co/licensing/elastic-license): free to use, modify and redistribute, also in commercial products and in
production; not to provide it to third parties as a hosted or managed service. The versions published before under the MIT License keep it.
