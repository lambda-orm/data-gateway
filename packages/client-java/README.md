# io.github.lambda-orm:data-gateway-client

The Java client of the [λORM Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/). One API, five
transports: the scheme of the connection string chooses REST, WebSocket or MCP, and the same query gives the same
result, and the same error the same code, whichever you use. The same API as the Node and Go clients.

```xml
<dependency>
  <groupId>io.github.lambda-orm</groupId>
  <artifactId>data-gateway-client</artifactId>
  <version>0.13.0</version>
</dependency>
```

or with Gradle, `implementation("io.github.lambda-orm:data-gateway-client:0.13.0")`. Java 17 or later; HTTP and
WebSocket by `java.net.http`, JSON by [Jackson](https://github.com/FasterXML/jackson-databind) (its only dependency).

```java
import com.fasterxml.jackson.core.type.TypeReference;
import io.github.lambdaorm.gateway.GatewayClient;
import io.github.lambdaorm.gateway.GatewayOptions;

record Product(String name, double price) {}

try (GatewayClient gw = GatewayClient.connect("http://localhost:8080/northwind",
		GatewayOptions.builder().apiKey(System.getenv("GATEWAY_KEY")).build())) {
	List<Product> products = gw.execute(
		"Products.filter(p => p.price > minPrice).map(p => ({ name: p.name, price: p.price })).sort(p => desc(p.price)).page(1, 3)",
		Map.of("minPrice", 50), null, new TypeReference<List<Product>>() {});
}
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

| `GatewayOptions.builder()` | Environment | |
| --- | --- | --- |
| — | `DATA_GATEWAY_URL` | the connection string when `connect` gets `null` |
| `.apiKey(key)` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or the header of `.apiKeyHeader`) |
| `.token(token)` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer <token>` |
| `.basic(user, password)` | `DATA_GATEWAY_USER`, `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic`; a token goes before them |
| `.tokenSupplier(() -> …)` | | the token asked for on every request (and on opening a WebSocket): one of an identity provider, refreshed |
| `.header(name, value)` | | any other header |
| `.timeout(duration)` | | how long each operation can take (default 30 s) |
| `.stage(stage)` | | the stage of every query, unless its options say another |
| `.truncatedRows()` | | MCP: a list cut at the `mcp.maxRows` of the gateway gives its cut rows (`{ rows, truncated, … }`) instead of the error `truncated` |
| `.httpClient(client)` | | the `java.net.http.HttpClient` (by default one of the connection, HTTP/1.1) |

## The API

The operations block until the gateway answers (or the timeout): with virtual threads, as many as you need. A
`GatewayClient` is safe to use from several threads; close it (`try (…)`). `data` is a `Map`, a record, a POJO or a
`JsonNode`; a result is a `JsonNode`, or a type of yours with a `Class` or a `TypeReference`.

| | |
| --- | --- |
| `execute(query, data, options)` → `JsonNode`, `execute(…, Product.class)`, `execute(…, new TypeReference<List<Product>>() {})` | runs a query: its rows, or what an insert, update or delete answers |
| `forEachRow(query, data, options, row -> …)` | runs a query and gives its rows one at a time, once the answer is complete: a large result is not in memory at once as JSON; it returns null, or the result when it is not a list |
| `readRows(query, data, options, row -> …)` | the same, each row given while the others arrive: the fastest for a large result; an error of the connection may come after some rows |
| `stream(query, data, options)` → `RowStream` | a read in streaming (gateway ≥ 8.2, http(s) and ws(s)): `nextBatch()` / `nextBatch(type)` give its rows a batch at a time as the gateway reads them, `QueryOptions.batchSize(n)` rows each; `close()` (try-with-resources) before its end stops the read in the gateway |
| `executeScript(script, data, options)`, `executeScript(…, type)` | a script of λORM in one transaction (the gateway needs `scripts.enabled`) |
| `executeQueued(query, topic, data, chunk, options)` | queues a query to run in the background |
| `plan(query, options)` | the sentences it would run, without running them |
| `metadata`, `model`, `parameters`, `constraints` (`query`) | what the query reads, returns and needs |
| `queries()`, `query(name, data, options)`, `query(…, type)` | the queries of the projects of the schema (`[<namespace>.]<query>`) and running one by its name |
| `approval(id)`, `GatewayClient.isApprovalPending(result)` | a write that waits for a person to approve it |
| `schema().get()`, `.version()`, `.domain()`, `.entities()`, `.entity(name)`, `.enums()`, `.enumOf(name)`, `.sources()`, `.source(name)`, `.mappings()`, `.mapping(name)`, `.entityMapping(m, e)`, `.stages()`, `.stage(name)`, `.views()` | the schema as the gateway loaded it |
| `schema().typings()` | the declarations of TypeScript of the domain (REST and WebSocket) |
| `schema().search(text)`, `schema().describe(List.of(…))` | a large schema as compact text |
| `stage().exists(s)`, `.export(s)`, `.importData(s, data)` | the data of a stage |
| `general().version()`, `general().health()`, `general().ping()` | the gateway (`ping` on MCP is MCP's own) |
| `general().schemas()` | the schemas of the gateway and their state, on a connection to its root (`http://host:8080`; REST and WebSocket) |
| `files().list()`, `.upload(entity, property, new FileUploadRequest(name, type, size))`, `.url(entity, property, key)` | the files of some properties: URLs signed by the gateway to upload and read them (REST and WebSocket) |
| `whoami()` | the credential and its permissions (REST; WebSocket and MCP with a gateway ≥ 9.6) |
| `subscribe(SubscribeTarget.entity(…) \| .query(…, data) \| .named(…, data), listener)` | the writes of an entity, or the result of a query when it changes (WebSocket) |
| `on(event, listener)` | `queue.completed`, `queue.failed`, `schema.statusChanged` (WebSocket); close what it answers to stop |
| `close()` | closes the connection |

The listeners of `on` and `subscribe` run on the thread that reads the socket: they must not block.

### Large results

- With a gateway that has [the rows in binary](../../docs/ROWS_FORMAT.md), over `http://` and `https://`, the client asks for them by itself and reads
  your classes straight from the bytes. With another one it is JSON, as always.
- An object that is in several rows (the customer of its orders) comes once. A **record** is then the same object in all of them;
  a class that can change is one for each row, unless `GatewayOptions.builder(url).sharedObjects()` says they can be shared.
- The dates of `java.time` (`LocalDate`, `LocalDateTime`, `Instant`, `OffsetDateTime`, `ZonedDateTime`, `LocalTime`) need no module of
  Jackson. A field with `@JsonDeserialize(using = LocalDateDeserializer.class)` works, but it is slower: it takes the date as a text.
- `objectMapper(mapper)` reads and writes your classes with a mapper of yours.
- Over `http://`, without a proxy or an `HttpClient` of yours, the requests of up to 16 KB go on sockets the client keeps open: a small
  read takes half the time. The others go by `java.net.http`.

## Typed queries

`repository.query(QProduct::new)` builds a query with the metamodel of the entity, checked by the compiler. It writes
the same text of λORM as `query()`, and every value it meets goes to the data of the query as a variable, never
into the text:

```java
var expensive = products.query(QProduct::new)
	.filter(p -> p.price.gt(minPrice).and(p.category().name.eq("Beverages")))
	.include(p -> p.category())
	.sort(p -> Many.of(p.category().name, p.price.desc()))
	.page(1, 20)
	.list();
// Products.filter(p => p.price > _v1 && p.category.name == _v2).include(p => p.category)…

var byCategory = products.query(QProduct::new)
	.having(p -> Fn.count().gt(5))
	.map(p -> Projection.of("category", p.category().name).and("products", Fn.count()).and("avg", p.price.avg()))
	.list(Row.class);
```

The expressions (`io.github.lambdaorm.gateway.query`) are the ones of λORM only: comparisons, `and`, `or`, `not`,
`in`, `between`, `isNull`, `like`, `startsWith`, `includes`, the functions of texts, numbers and dates, and the
aggregates. `Var.of("name")` is a variable of the data given to `execute(data)`. A relation to many takes its own
clauses in an include: `p -> p.details().filter(d -> d.quantity.ge(10)).include(d -> d.product())`.

`dgw build -l java` (gateway ≥ 9.6) writes the metamodel of each entity next to its class: `QProduct.java`.

## Administration

`AdminClient` is the management port of a gateway (`http(s)://host:port[/basePath]`), the API of dgw and the IDE:
`login(credential)` (`AdminClient.basic`, `apiKey`, `bearer`) opens a session and the client sends it with each request.
By REST (the default), or by the MCP of management (`POST /admin/mcp`, gateway ≥ 9.6) with `AdminTransport.MCP`: each
method calls the tool of its endpoint and answers the same as over REST.

```java
AdminClient admin = new AdminClient("https://admin.example.com", AdminTransport.MCP);
admin.login(AdminClient.apiKey(System.getenv("ADMIN_KEY")));
JsonNode workspaces = admin.workspaces();
AdminClient.Job job = admin.command("iot/v1", "push", Map.of("stage", "dev"));
```

| Method | REST | MCP |
| --- | --- | --- |
| `login`, `logout` | `POST /sessions`, `DELETE /sessions/current` | the same REST routes (the session is opened there) |
| `me()` | `GET /admin/me` | `admin_me` |
| `workspaces()` | `GET /admin/workspaces` | `admin_workspaces` |
| `readSchema(schema)` | `GET …/schema` | `admin_schema_get` |
| `variables(schema)` | `GET …/variables` | `admin_variables` |
| `preview(schema, command, request)` | `POST …/commands/{command}/preview` | `admin_command_preview` |
| `run(schema, command, request)` | `POST …/commands/{command}` | `admin_command_run` (needs `mcp.adminWrites`) |
| `job(schema, id)`, `waitJob` | `GET …/jobs/{id}` | `admin_job` |
| `command(schema, command, request, run)` | preview, run and job | the same, by their tools |
| `build(schema, request)` | `POST …/build` | `admin_build` (`write: true` needs `mcp.adminWrites`) |
| `structure(schema, source, stage)` | `GET …/structure` | `admin_structure` |
| `request(method, path, body)` | any route | `UNSUPPORTED`: the MCP of management has no tool for it |
| `tools()`, `callTool(name, arguments)` | the MCP of management | the MCP of management |

`tools()` lists the tools the gateway offers (name, title, description, the schema of their arguments) and
`callTool(name, arguments)` calls one by its name, on both transports. The tools that write (`admin_command_run`,
`admin_schema_put`, `admin_variables_set`, …) exist only when the gateway has `mcp.adminWrites: true` (false by
default): without it, calling one is `FORBIDDEN`, with a message that names `mcp.adminWrites`.

## Errors

Every operation that fails throws a `GatewayException` (unchecked). Its `code()` is the same on the five transports:

```java
try {
	gw.execute("Categories.insert()", Map.of("name", "Beverages"), null);
} catch (GatewayException e) {
	if (e.is(ErrorCode.UNIQUE)) {
		// already exists: e.name(), e.status(), e.dbCode(), e.suggestions()
	}
}
```

| `ErrorCode` | When |
| --- | --- |
| `INVALID` | the query, the model or a value is wrong (`SchemaError`, `SintaxisError`, `ValidationError`, …) |
| `UNAUTHORIZED`, `FORBIDDEN` | no valid credential; the credential lacks the permission |
| `NOT_FOUND` | a name the schema doesn't have, or a script's `throw { status: 404 }` |
| `UNIQUE`, `FOREIGN_KEY`, `CONFLICT` | the database refused it: a unique key, a foreign key, another conflict |
| `TIMEOUT`, `TOO_LARGE`, `RATE_LIMITED`, `UNAVAILABLE`, `INTERNAL` | the gateway couldn't do it (`TIMEOUT` also when the timeout of the connection ran out) |
| `TRUNCATED` | MCP: the list was cut at `mcp.maxRows` |
| `UNSUPPORTED` | the operation is not on that transport (`on` and `subscribe` outside WebSocket, `schemas` and `files()` on MCP) |
| `TRANSPORT` | the connection failed |

`code().text()` is the code as the other clients write it (`not_found`, `foreign_key`, …).

## JPA

[`data-gateway-jpa-3.1` and `data-gateway-jpa-3.2`](jpa/README.md) (in `jpa/`, artifacts of their own) are providers of
Jakarta Persistence on this client: the `EntityManager` of an application runs queries and scripts of λORM, and the
commit writes in one script.

## Tests

```sh
scripts/mvn.sh test                                   # without a gateway
scripts/mvn.sh test-compile exec:java@conformance     # the conformance suite (packages/conformance) on the five transports
```

`scripts/mvn.sh` is `mvn`, or Maven in Docker when it is not installed. Every case of the conformance suite of the
gateway runs on the five transports with this client, against a real gateway (`scripts/ci-local.sh clients` in the
repository).

## Publishing

On [Maven Central](https://central.sonatype.com/artifact/io.github.lambda-orm/data-gateway-client)
(`mvn -P release deploy`, `DEPLOY.md` of the repository). Developed in the monorepo `lambda-orm/data-gateway`: issues
and pull requests go there.

## License

[Elastic License 2.0](https://www.elastic.co/licensing/elastic-license): free to use, modify and redistribute, also in commercial products and in
production; not to provide it to third parties as a hosted or managed service. The versions published before under the MIT License keep it.
