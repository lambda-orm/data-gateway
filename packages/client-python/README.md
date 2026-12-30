# lambdaorm-data-gateway-client

The Python client of the [λORM Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/). One API, five
transports: the scheme of the connection string chooses REST, WebSocket or MCP, and the same query gives the same
result, and the same error the same code, whichever you use. The same API as the Node, Go, Rust, C# and Java clients.

```sh
pip install lambdaorm-data-gateway-client
```

Python ≥ 3.10. Synchronous (scripts, notebooks, services with threads). Its one dependency is
[websockets](https://websockets.readthedocs.io) (≥ 12), for the transports over WebSocket; HTTP is the standard
library's.

```python
import os
from lambdaorm_gateway import connect

with connect("http://localhost:8080/northwind", api_key=os.environ["GATEWAY_KEY"]) as gw:
    products = gw.execute(
        "Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
        {"minPrice": 50},
    )
```

The values of a query always go in its data, as variables (`minPrice`), never into its text.

## The connection string

| Connection string | Transport of the gateway |
| --- | --- |
| `http://host:8080/northwind`, `https://…` | REST API (`transports.http`) |
| `ws://host:8083/northwind`, `wss://…` | JSON-RPC 2.0 over WebSocket (`transports.webSocket`), with notifications |
| `mcp+http://host:8081/northwind`, `mcp+https://…` | MCP Streamable HTTP (`transports.mcpHttp`) |
| `mcp+sse://host:8081/northwind`, `mcp+sses://…` | MCP HTTP+SSE, the legacy one (`transports.mcpHttp` with `legacySse`) |
| `mcp+ws://host:8082/northwind`, `mcp+wss://…` | MCP over WebSocket (`transports.mcpWebSocket`, not standard) |

The path is the route of the schema (`iot/v1`, after a `basePath` if the gateway has one). The URL can carry
`?timeout=<ms>` and `?stage=<stage>`; a credential in it (`user:pass@`, `?apiKey=`, `?token=`) is an error
(`ValueError`). The credential goes in the options of `connect`, or in the environment:

| `connect(…)` | Environment | |
| --- | --- | --- |
| first argument | `DATA_GATEWAY_URL` | the connection string, when `connect` gets none |
| `api_key=` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or the header of `api_key_header=`) |
| `token=` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer <token>` |
| `basic=(user, password)` | `DATA_GATEWAY_USER`, `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic`; a token goes before them |
| `token_fn=` | | a function asked for the token on every request (and on opening a WebSocket): one of an identity provider, refreshed |
| `traceparent=` | | a function that gives the W3C traceparent of each request (`"00-<trace>-<span>-<flags>"`, `""` for none): over HTTP in the header `traceparent`, over a WebSocket in `params._meta.traceparent`; a trace never fails a request. Without it, the active span of OpenTelemetry |
| `headers=` | | any other headers |
| `timeout=` | | the seconds each operation can take (default 30) |
| `stage=` | | the stage of every query, unless its options say another |
| `truncated_rows=True` | | MCP: a list cut at the `mcp.maxRows` of the gateway gives its cut rows (`{ rows, truncated, … }`) instead of the error `truncated` |

With OpenTelemetry (`pip install "lambdaorm-data-gateway-client[opentelemetry]"`, or `opentelemetry-api` already in the
application), each request sends the `traceparent` of the active span with nothing to write: the gateway's spans are
under the application's.

## The API

`connect()` gives a `Client`: a context manager that closes the connection, safe to use from several threads. Results
are what the gateway answers as JSON (`dict`, `list`, numbers, strings). `data` is anything JSON takes, and
dataclasses, enums, dates, decimals and UUIDs too. `options` is a `QueryOptions` (`stage`, `view`, `context`,
`max_rows`, `include_null`, `include_empty`, `batch_size`, …), a `ScriptOptions` (also `timeout` in ms and
`max_iterations`) or a `dict` with the names of the gateway.

| | |
| --- | --- |
| `execute(query, data, options, factory=)` | runs a query: its rows, or what an insert, update or delete answers; `factory` makes a value of each row (`factory=Total.from_json`), as `execute_script`, `query`, a transaction and a repository (`execute`, `query().execute`, `run`) do |
| `stream(query, data, options)` → `Stream` | a read in streaming (gateway ≥ 8.2, http(s) and ws(s)): iterate it for its batches (`options.batch_size` rows each) or `rows()` for its rows; `close()` (or leaving its `with`) before its end stops the read in the gateway |
| `execute_script(script, data, options)` | a script of λORM in one transaction (the gateway needs `scripts.enabled`) |
| `begin(stage=, view=)` → `Transaction`, `transaction(work)` | an interactive transaction of the gateway (≥ 9.6, `transactions.enabled` and the action `transaction`; over http(s), ws(s) and MCP): `tx.execute`, `tx.execute_script` see what it wrote; as a context manager it commits when its block ends and rolls back when it raises; `transaction(work)` does the same with a function and returns its value |
| `call_procedure(name, parameters, options)` | a procedure or a function of a database that the schema declares (the action `call`): `{ out, outList, rows, value }` |
| `execute_queued(query, topic, data, chunk, options)` | queues a query to run in the background |
| `plan(query, options)` | the sentences it would run, without running them |
| `metadata`, `model`, `parameters`, `constraints` (`query`) | what the query reads, returns and needs |
| `queries()`, `query(name, data, options)` | the queries of the projects of the schema (`[<namespace>.]<query>`) and running one by its name |
| `approval(id)`, `is_approval_pending(result)` | a write that waits for a person to approve it |
| `schema.get()`, `.version()`, `.domain()`, `.entities()`, `.entity(name)`, `.enums()`, `.enum(name)`, `.sources()`, `.source(name)`, `.mappings()`, `.mapping(name)`, `.entity_mapping(m, e)`, `.stages()`, `.stage(name)`, `.views()` | the schema as the gateway loaded it |
| `schema.typings()` | the declarations of TypeScript of the domain |
| `schema.search(text)`, `schema.describe([…])` | a large schema as compact text |
| `stage.exists(s)`, `.export(s)`, `.import_(s, data)` | the data of a stage |
| `general.version()`, `general.health()`, `general.ping()` | the gateway (`ping` without checking the schema) |
| `general.schemas()` | the schemas of the gateway and their state, on a connection to its root (`http://host:port`, REST and WebSocket) |
| `files.list()`, `.upload(entity, property, FileUploadRequest(size, name, type))`, `.url(entity, property, key)` | the properties that keep files, and URLs signed to upload one or read it (REST and WebSocket) |
| `whoami()` | the credential and its permissions (REST; WebSocket and MCP with a gateway ≥ 9.6) |
| `subscribe(entity= \| query=, data= \| name=, data=, listener=)` → `Subscription` | the writes of an entity, or the result of a query when it changes (WebSocket); `subscription.unsubscribe()` |
| `on(event, listener)` → `off()` | `queue.completed`, `queue.failed`, `schema.statusChanged` (WebSocket) |
| `transport`, `close()` | the transport of the connection, and closing it |

The listeners of `on` and `subscribe` run on the thread that reads the socket: they must not block.

```python
from lambdaorm_gateway import QueryOptions, connect

with connect("ws://localhost:8083/northwind", api_key=key) as gw:
    with gw.begin() as tx:
        category = tx.execute("Categories.insert()", {"name": "Drinks"})
        tx.execute("Products.insert()", {"name": "Mate", "categoryId": category["id"], "price": 10})

    with gw.stream("Orders.include(p => p.details)", options=QueryOptions(batch_size=500)) as stream:
        for batch in stream:
            process(batch)
```

## Errors

Every operation that fails raises `GatewayError`, with the same `code` on every transport (the table of the
[conformance suite](../conformance/README.md#errors)):

| `ErrorCode` | When |
| --- | --- |
| `INVALID` | 400, 415 or 422: the query, the model or a value |
| `UNAUTHORIZED` | 401: no credential, or a wrong one |
| `FORBIDDEN` | 403: the credential lacks the permission |
| `NOT_FOUND` | 404: a name the schema doesn't have |
| `UNIQUE`, `FOREIGN_KEY`, `CONFLICT` | 409: a unique key, a foreign key, any other conflict |
| `TIMEOUT` | 408, 504, or the operation took longer than the timeout of the connection |
| `TOO_LARGE`, `RATE_LIMITED`, `UNAVAILABLE`, `INTERNAL` | 413, 429, 503, any other status |
| `TRUNCATED` | MCP: the list was cut at `mcp.maxRows` |
| `UNSUPPORTED` | the operation is not on that transport |
| `TRANSPORT` | the connection failed (refused, closed, a handshake rejected) |

It also has `name` (`SchemaError`, `ValidationError`, …), `status`, `db_code` (Postgres `23505`, MySQL
`ER_DUP_ENTRY`, …), `category` (`unique`, `foreign_key`, `not_null`, `check`, `lock_timeout`, `deadlock`,
`serialization`, `query_timeout`), `entity` and `action` of the sentence that failed in the database, `message`,
`suggestions` (the names that don't exist, with the closest ones), `transport` and `operation`.

```python
from lambdaorm_gateway import ErrorCode, GatewayError

try:
    gw.execute("Categories.insert()", {"name": "Beverages"})
except GatewayError as error:
    if error.code is ErrorCode.UNIQUE:
        ...
```

## Repositories

`Repository(client, "Countries", stage=, view=, factory=)` is the repository of an entity: the methods of λORM's
Repository, each one a query of λORM the gateway runs with the permissions of the credential. `factory` makes an
object of each row (a dataclass: `lambda row: Country(**row)`); without it the rows are dicts. An entity given to a
write may be a dict or a dataclass.

```python
countries = Repository(client, "Countries", factory=lambda row: Country(**row))
argentina = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first({"iso3": "ARG"})
page = countries.query().sort("p => p.name").page(1, 20).list()
countries.update(argentina, "p => p.states")
```

| Method | What it does |
| --- | --- |
| `insert`, `bulk_insert`, `update`, `merge`, `upsert`, `delete`, `bulk_delete`, `bulk_merge` | the write of an entity (or several), with the relations of the includes given after it |
| `list(data)`, `execute(".filter(…)", data)` | every entity; a query given after the name of the entity |
| `query()` → `filter`, `include`, `having`, `map`, `sort`, `page` | a query by its clauses (texts of λORM); `text()` is the query; it runs with `execute`, `list`, `first`, `delete_all`, `update_all(set, data)`, `insert`, `bulk_insert` |

## Typed queries

`lambdaorm_gateway.typed` writes the queries of λORM with Python, like SQLAlchemy: the metamodel of each entity
(`dgw build -l python` writes it in `model.py`), the operators of Python (`== != > >= < <=`, `& | ~`,
`+ - * /`) and the functions of λORM in `func`. The values a query meets go to its data as variables (`_v1`,
`_v2`…), never into its text; `var("name")` is a variable of your data. It only writes what λORM has.

```python
from lambdaorm_gateway.typed import func, query, select, var

from domain import Orders, OrdersDetails, ProductRepository, Products

products = ProductRepository(client)
q = (query(Products)
     .filter((Products.price > var("min")) & Products.category.name.starts_with("C"))
     .include(Products.category)
     .sort(Products.price.desc())
     .page(1, 3))
# Products.filter(p => ((p.price > min) && startsWith(p.category.name, _v1))).include(p => p.category)...
for product in products.fetch(q, {"min": 20}):   # Product, the dataclass of model.py
    print(product.name, product.category.name)

totals = (query(Products)
          .map(select(category=Products.category.name, products=func.count(Products.id)))
          .having(func.count(Products.id) > 10))
rows = products.run(totals)                      # dicts: a map answers its own shape

details = query(Orders).include(
    Orders.details.filter(OrdersDetails.quantity >= 10).include(OrdersDetails.product))
```

`Repository.run(query, data)` answers the result as it comes, `fetch` its rows (made by the factory of the
repository) and `count` the rows of a write (`delete_all(Products).filter(Products.price < 1)`). `and`, `or` and
`not` don't apply to an expression (Python can't overload them): `&`, `|` and `~`, between parentheses.

## Management

`lambdaorm_gateway.admin.AdminClient` is the client of the `management` port, as the admin clients of Go, Rust, C#,
Java and Node: `login(Credential.basic(…) | Credential.api_key(…) | Credential.bearer(…), ClientInfo(app=…))` opens a
session that every other request carries (`X-Data-Gateway-Session`); `logout`, `current`, `sessions`, `revoke`,
`revoke_credential`, `me`; the workspaces and their `lambdaORM.yaml` (`workspaces`, `create_workspace`,
`remove_workspace`, `read_schema`, `write_schema`, `patch_schema`, `validate`, `references`, `variables`,
`set_variables`); the code and the structure (`build`, `structure`); the commands of λORM as jobs (`commands`,
`preview`, `run`, `jobs`, `job`, `wait_job`, and `command`, from its preview to its result). A 412 of `write_schema`
is the code `CONFLICT`, with the version and the text there are now in `details`; a 501 (a route that gateway doesn't
have yet) is `UNSUPPORTED`.

```python
from lambdaorm_gateway.admin import AdminClient, ClientInfo, Credential

admin = AdminClient("https://admin.example.com")
admin.login(Credential.basic("modeler", password), ClientInfo(app="my-tool"))
job = admin.command("northwind", "push", {"stage": "default"})
admin.logout()
```

### Over the MCP of management

`AdminClient(url, transport="mcp")` (the constant `lambdaorm_gateway.admin.MCP`; `"rest"` is the default) sends the
methods that have a tool through `tools/call` of the MCP server of management (`POST {basePath}/admin/mcp`, stateless:
no `initialize`), with the same session or headers, and answers what they answer over REST:

| Method | Over MCP |
| --- | --- |
| `login`, `logout`, `current`, `sessions`, `revoke`, `revoke_credential` | REST (`POST /sessions` creates the session) |
| `me`, `workspaces` | `admin_me`, `admin_workspaces` |
| `create_workspace`, `remove_workspace` | `admin_workspace_create`, `admin_workspace_remove` |
| `read_schema`, `write_schema`, `patch_schema` | `admin_schema_get`, `admin_schema_put`, `admin_schema_patch` |
| `validate`, `references` | `admin_validate`, `admin_references` |
| `variables`, `set_variables` | `admin_variables`, `admin_variables_set` |
| `build`, `structure` | `admin_build` (without `content`, the files without their text, as REST), `admin_structure` |
| `commands`, `preview`, `run`, `jobs`, `job` (and `wait_job`, `command` on them) | `admin_commands`, `admin_command_preview`, `admin_command_run`, `admin_jobs`, `admin_job` |
| `do` | none: the code `UNSUPPORTED` (`call_tool` is the way to the other tools) |

The tools that write (`admin_workspace_create`, `admin_workspace_remove`, `admin_schema_put`, `admin_schema_patch`,
`admin_variables_set`, `admin_command_run`, `admin_connection_test`, and `admin_build` with `write`) exist only when the
gateway has `mcp.adminWrites: true` (off by default): without it they raise the code `FORBIDDEN`, its message naming
`mcp.adminWrites`. On either transport, `tools()` lists the tools of that server (name, description, `inputSchema`)
and `call_tool(name, arguments)` calls one by its name and answers the JSON of its result (`admin_files`,
`admin_file_content`, `admin_sources_check`, `admin_connection_test`, `admin_expressions`,
`admin_expression_check` have no method of their own).

```python
admin = AdminClient("https://admin.example.com", transport="mcp")
admin.login(Credential.api_key(key))
schema = admin.read_schema("northwind")
files = admin.call_tool("admin_files", {"schema": "northwind", "dir": "src"})
```

## Development

`scripts/python.sh` runs Python in a venv in `.venv` (created on first use, with this package in editable mode):

```sh
npm run lint          # compileall and an import check
npm run test          # python -m unittest: the transports against fake servers on 127.0.0.1
npm run build         # python -m build: the wheel and the sdist in dist/
npm run conformance   # the conformance suite (packages/conformance), with its environment up
```

`scripts/python.sh conformance/run.py --transport http,ws,mcp+http --case <text>` runs part of the suite.

## License

[Elastic License 2.0](https://www.elastic.co/licensing/elastic-license): free to use, modify and redistribute, also in commercial products and in
production; not to provide it to third parties as a hosted or managed service. The versions published before under the MIT License keep it.
