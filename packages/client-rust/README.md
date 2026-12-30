# lambdaorm-data-gateway-client

The Rust client of the [λORM Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/). One API, five
transports: the scheme of the connection string chooses REST, WebSocket or MCP, and the same query gives the same
result, and the same error the same code, whichever you use. The same API as the Node and Go clients.

```sh
cargo add lambdaorm-data-gateway-client serde_json tokio --features tokio/full
cargo add serde --features derive
```

Rust ≥ 1.80, on [tokio](https://tokio.rs). Its dependencies: `reqwest` and `tokio-tungstenite` (with rustls),
`serde`, `serde_json`, `url`.

```rust
use lambdaorm_gateway::{Client, Options};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
struct Product {
    name: String,
    price: f64,
}

let gw = Client::connect("http://localhost:8080/northwind", Options::new().api_key(std::env::var("GATEWAY_KEY")?)).await?;
let products: Vec<Product> = gw
    .execute_as(
        "Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
        json!({ "minPrice": 50 }),
        None,
    )
    .await?;
gw.close().await;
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

| `Options` | Environment | |
| --- | --- | --- |
| — | `DATA_GATEWAY_URL` | the connection string when `connect` gets `""` |
| `.api_key(key)` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or the header of `.api_key_header`) |
| `.token(token)` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer <token>` |
| `.basic(user, password)` | `DATA_GATEWAY_USER`, `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic`; a token goes before them |
| `.token_fn(\|\| async { … })` | | the token asked for on every request (and on opening a WebSocket): one of an identity provider, refreshed |
| `.header(name, value)` | | any other header |
| `.timeout(duration)` | | how long each operation can take (default 30 s) |
| `.stage(stage)` | | the stage of every query, unless its options say another |
| `.truncated_rows()` | | MCP: a list cut at the `mcp.maxRows` of the gateway gives its cut rows (`{ rows, truncated, … }`) instead of the error `truncated` |

## The API

Every operation is `async`. A `Client` can be cloned and used from several tasks: the clones share the connection.
`data` is anything `Serialize` (`json!({ … })`, a struct, `()` for nothing).

| | |
| --- | --- |
| `execute(query, data, options)` → `Value`, `execute_as::<T>(…)` | runs a query: its rows, or what an insert, update or delete answers |
| `stream(query, data, options)` → `RowStream` | a read in streaming (gateway ≥ 8.2, http(s) and ws(s)): `next_batch()` / `next_batch_as::<T>()` give its rows a batch at a time as the gateway reads them, `options.batch_size` rows each; dropping it or `close()` before its end stops the read in the gateway |
| `execute_script(script, data, options)`, `execute_script_as::<T>` | a script of λORM in one transaction (the gateway needs `scripts.enabled`) |
| `transaction(options, \|tx\| async move { … })`, `begin(options)` | an interactive transaction of the gateway (≥ 9.6, `transactions.enabled` and the action `transaction`; over http(s), ws(s) and MCP): `tx.execute`, `execute_as`, `execute_script` see what it wrote; committed when the work returns `Ok`, rolled back on an error |
| `execute_queued(query, topic, data, chunk, options)` | queues a query to run in the background |
| `plan(query, options)` | the sentences it would run, without running them |
| `metadata`, `model`, `parameters`, `constraints` (`query`) | what the query reads, returns and needs |
| `queries()`, `query(name, data, options)`, `query_as::<T>` | the queries of the projects of the schema (`[<namespace>.]<query>`) and running one by its name |
| `approval(id)`, `is_approval_pending(&result)` | a write that waits for a person to approve it |
| `schema().get()`, `.version()`, `.domain()`, `.entities()`, `.entity(name)`, `.enums()`, `.enum_(name)`, `.sources()`, `.source(name)`, `.mappings()`, `.mapping(name)`, `.entity_mapping(m, e)`, `.stages()`, `.stage(name)`, `.views()` | the schema as the gateway loaded it |
| `schema().typings()` | the declarations of TypeScript of the domain (REST and WebSocket) |
| `schema().search(text)`, `schema().describe(&[…])` | a large schema as compact text |
| `stage().exists(s)`, `.export(s)`, `.import(s, data)` | the data of a stage |
| `general().version()`, `general().health()`, `general().ping()` | the gateway (`ping` without checking the schema) |
| `general().schemas()` | the schemas of the gateway and their state, on a connection to its root (`http://host:port`, REST and WebSocket) |
| `files().list()`, `.upload(entity, property, &FileUploadRequest { name, kind, size })`, `.url(entity, property, key)` | the properties that keep files, and URLs signed to upload one or read it (REST and WebSocket) |
| `whoami()` | the credential and its permissions (REST; WebSocket and MCP with a gateway ≥ 9.6) |
| `subscribe(SubscribeTarget::Entity(…) \| Query { … } \| Name { … }, listener)` | the writes of an entity, or the result of a query when it changes (WebSocket) |
| `on(event, listener)` | `queue.completed`, `queue.failed`, `schema.statusChanged` (WebSocket) |
| `close()` | closes the connection |

The listeners of `on` and `subscribe` run on the task that reads the socket: they must not block.

## Repositories

`Repository::<T>::new(&client, "Countries", RepositoryOptions { view, stage })` is the repository of an entity: the
methods of λORM's Repository, each one a query of λORM the gateway runs with the permissions of the credential, its
rows read into `T` (a struct that derives `Serialize` and `Deserialize`).

```rust
let countries = Repository::<Country>::new(&client, "Countries", RepositoryOptions::default());
let argentina = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first(json!({ "iso3": "ARG" })).await?;
let page = countries.query().sort("p => p.name").page(1, 20).list(json!({})).await?;
countries.update(&country, &[]).await?;
```

| Method | What it does |
| --- | --- |
| `insert`, `bulk_insert`, `update`, `merge`, `upsert`, `delete`, `bulk_delete`, `bulk_merge` | the write of an entity (or several), with the relations of `include` |
| `list(data)`, `execute(".filter(…)", data)` | every entity; a query given after the name of the entity |
| `query()` → `filter`, `include`, `having`, `map`, `sort`, `page` | a query by its clauses (texts of λORM); `text()` is the query; it runs with `execute`, `execute_as::<R>` (its result into a type of its own: the rows of a `map`), `list`, `first`, `delete_all`, `update_all(set, data)`, `insert`, `bulk_insert` |

## Typed queries

The module `typed` builds the queries of λORM with the types of Rust, for the queries the gateway runs: the
metamodel of each entity has its properties and relations as constants, and a comparison between different types, or
a field of another entity in a filter, doesn't compile. A repository runs them:

```rust
use lambdaorm_gateway::typed::{count, select, var, Entity};

let rows = products
    .fetch(
        &Products::filter(Products::PRICE.gt(var("min")) & Products::CATEGORY.field(Categories::NAME).eq("Beverages"))
            .include([Products::CATEGORY.into()])
            .sort([Products::PRICE.desc()])
            .page(1, 20),
        json!({ "min": 10.0 }),
    )
    .await?;
// Products.filter(p => ((p.price > min) && (p.category.name == _v1))).include(p => p.category)…

let totals: Vec<Row> = products
    .fetch_as(
        &Products::map(select().named("category", Products::CATEGORY.field(Categories::NAME)).named("products", count(Products::ID)))
            .having(count(Products::ID).gt(5)),
        (),
    )
    .await?;
let deleted = products.count(&Products::delete_all().filter(Products::PRICE.lt(1.0)), ()).await?;
```

The values a query meets go to its data as variables (`_v1`, `_v2`…), never into its text. The metamodel (`pub struct
Products; impl Entity for Products { const NAME … }` and its `Field` and `Relation` constants) is the one
`dgw build -l rust` writes for this crate.

## Management

`lambdaorm_gateway::admin::AdminClient` is the client of the `management` port, as the admin clients of Go, C#,
Java and Node: `login(Credential::basic | api_key | bearer, ClientInfo)` opens a session that every other request
carries (`with_session(token)` uses one already open), `logout`, `sessions`, `revoke`; and the administration:
`me`, `workspaces`, `create_workspace`, `remove_workspace`, `read_schema`, `write_schema`, `patch_schema`,
`validate`, `references`, `variables`, `set_variables`, `build`, `structure`, `commands`, `preview`, `run`, `jobs`,
`job`, `wait_job`, and `command` (its preview when it changes the databases, the run, its job until it ends).

```rust
let mut admin = AdminClient::new("https://admin.example.com")?;
admin.login(Credential::basic("modeler", &password), ClientInfo::default()).await?;
let job = admin.command("northwind", "push", &CommandRequest::default(), RunRequest::default()).await?;
admin.logout().await?;
```

### Over the MCP of management

`with_transport(AdminTransport::Mcp)` sends the methods that have a tool to the MCP of management
(`POST {basePath}/admin/mcp`, with the session) and answers what they answer over REST; the default is
`AdminTransport::Rest`. `tools()` (the tools, with their input schemas) and `call_tool(name, args)` (the result of one)
use that MCP with either transport. The tools that write exist only when the gateway has `mcp.adminWrites: true`:
without it, their methods fail with `ErrorCode::Forbidden` and a message that names `mcp.adminWrites`.

```rust
let mut admin = AdminClient::new("https://admin.example.com")?.with_transport(AdminTransport::Mcp);
admin.login(Credential::basic("modeler", &password), ClientInfo::default()).await?; // REST
let file = admin.read_schema("northwind").await?; // admin_schema_get
let check = admin.call_tool("admin_sources_check", json!({ "schema": "northwind" })).await?;
```

| Method | Over MCP |
| --- | --- |
| `me`, `workspaces` | `admin_me`, `admin_workspaces` |
| `create_workspace`, `remove_workspace` | `admin_workspace_create`, `admin_workspace_remove` (`mcp.adminWrites`) |
| `read_schema`, `write_schema`, `patch_schema` | `admin_schema_get`, `admin_schema_put`, `admin_schema_patch` (the last two `mcp.adminWrites`) |
| `validate`, `references` | `admin_validate`, `admin_references` |
| `variables`, `set_variables` | `admin_variables`, `admin_variables_set` (`mcp.adminWrites`) |
| `build` | `admin_build` (`write: true` needs `mcp.adminWrites`) |
| `structure` | `admin_structure` |
| `commands`, `preview`, `run` | `admin_commands`, `admin_command_preview`, `admin_command_run` (`mcp.adminWrites`) |
| `jobs`, `job` (and `wait_job`, `command`) | `admin_jobs`, `admin_job` |
| `login`, `logout`, `current`, `sessions`, `revoke`, `revoke_credential` | stay on REST: the session is `POST /sessions` |
| `send` | `ErrorCode::Unsupported`: use `call_tool` |

The tools with no method of their own (`admin_files`, `admin_file_content`, `admin_sources_check`,
`admin_connection_test`, `admin_expressions`, `admin_expression_check`) are reached with `call_tool`.

## Errors

Every operation that fails returns a `lambdaorm_gateway::Error`. Its `code` is the same on the five transports:

```rust
match gw.execute("Categories.insert()", json!({ "name": "Beverages" }), None).await {
    Err(e) if e.is(ErrorCode::Unique) => println!("already exists"),
    Err(e) => println!("{} {:?} {} {:?} {:?}", e.code, e.name, e.status, e.db_code, e.suggestions),
    Ok(inserted) => println!("{inserted}"),
}
```

| `ErrorCode` | When |
| --- | --- |
| `Invalid` | the query, the model or a value is wrong (`SchemaError`, `SintaxisError`, `ValidationError`, …) |
| `Unauthorized`, `Forbidden` | no valid credential; the credential lacks the permission |
| `NotFound` | a name the schema doesn't have, or a script's `throw { status: 404 }` |
| `Unique`, `ForeignKey`, `Conflict` | the database refused it: a unique key, a foreign key, another conflict |
| `Timeout`, `TooLarge`, `RateLimited`, `Unavailable`, `Internal` | the gateway couldn't do it (`Timeout` also when the timeout of the connection ran out) |
| `Truncated` | MCP: the list was cut at `mcp.maxRows` |
| `Unsupported` | the operation is not on that transport (`on` and `subscribe` outside WebSocket, `files` on MCP) |
| `Transport` | the connection failed |

`code.as_str()` is the code as the other clients write it (`not_found`, `foreign_key`, …).

## Tests

```sh
cargo test                              # without a gateway
cargo run --example conformance         # the conformance suite (packages/conformance) on the five transports
```

Every case of the conformance suite of the gateway runs on the five transports with this client, against a real
gateway (`scripts/ci-local.sh clients` in the repository).

## Publishing

On [crates.io](https://crates.io/crates/lambdaorm-data-gateway-client) (`cargo publish`, `DEPLOY.md` of the
repository). Developed in the monorepo `lambda-orm/data-gateway`: issues and pull requests go there.

## License

[Elastic License 2.0](https://www.elastic.co/licensing/elastic-license): free to use, modify and redistribute, also in commercial products and in
production; not to provide it to third parties as a hosted or managed service. The versions published before under the MIT License keep it.
