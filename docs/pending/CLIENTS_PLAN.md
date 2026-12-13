# The clients of the gateway: plan (ROADMAP.md, "Gateway Clients")

What the roadmap asks of the clients, what is there (2026-12-13), and the phases to get the rest. Ticket #132.

**Released (2026-12-13)**: data-gateway 9.6.0 (Docker Hub), client-node 0.8.0 (npm), client-go 0.10.0 (tag),
client-rust 0.6.0 (crates.io), client-csharp 0.7.0 (NuGet), client-java 0.7.0 and the JPA providers 0.2.0 (Maven
Central), client-python 0.1.0 (PyPI), dgw 0.6.0 (tag and binaries). Labs on them in data-gateway-labs `main`.

**Labs**: every language has 01–06 and 10–13 (data-gateway-labs branch `feature/labs-complete`), and Java has
20-jpa (an `EntityManager` on `data-gateway-jpa-3.2`) and 21-spring-data-jpa (Spring Boot 3 on its starter).

**What is left**:
- JPA 0.2.1: the ids `IDENTITY` of a cascade at the `persist` (branch `fix/jpa-cascade-identity`, found by 20-jpa).
- client-node: the functions of λORM in a lambda (`count`, `desc`…) are not exported, and one imported is written
  `(0, x_1.count)(…)`, which `lambdaText` doesn't clean (the lab 06 declares them with `declare function`); a
  repository query can't show its text (`normalize` needs λORM); `having` only before `map` in the typings of
  `Queryable`.
- A type for the results of the text queries in Rust (`Query::execute_as`) and Python (a factory in `execute`).
- The admin clients over the MCP of management (none reaches it); whether the writes of that MCP go on by default.

## Where each item is

| Item of the roadmap | There | Missing |
| --- | --- | --- |
| api / authentication: bearer, apikey, basic | gateway: `apikey`, `basic` (local users), `jwt` (bearer); the admin clients (Node, Go, C#, Java) take the three; dgw `login --user / --api-key-env / --token-env`; the six clients of data take `basic` (R1) | (R3 done: client-rust has its admin client) |
| api / cli: login, logout, queries, scripts direct or from files | dgw: `login`, `logout`, `execute`, `query <name>`, `script`, `@file` and `-` for queries, scripts and data | (done; OIDC of dgw on hold by decision) |
| api / generate code for the languages | `gateway build -l node\|go\|csharp\|java\|kotlin\|rust\|python` (+ `--jpa`), `dgw build`, with the metamodels of the typed queries (R4, R6) | — |
| nodejs: lambdas or text, all of what @lambdaorm/lib did | client-node: queries as text or as a lambda (`queryText`), plan, metadata, model, parameters, constraints, scripts, streams, named queries, subscriptions, stages, files, repositories | (R1 done: `transaction(async tx => …)` and `basic`) |
| java / JPA provider | `client-java/jpa` 0.2.0 on Maven Central: TCK 1984/2130, the Spring lab (`lab/spring-jpa`) | a lab in data-gateway-labs |
| java, csharp, go / queryBuilder | `Repository<T>` and `Query<T>` whose clauses are text (`filter("p => p.price > min")`); typed queries with the metamodels of `build -l java\|csharp\|go` (R4): `repository.query(QProduct::new)`, `repository.Query(p => new QProduct(p))`, `gateway.Typed(repository, NewQProduct)` | (done) |
| java, csharp, go / management | `AdminClient` (Java, C#), `admin` (Go): login, workspaces, schema, variables, commands, jobs, build, structure | (done; the MCP of management below) |
| rust / queryBuilder, management | client-rust: execute, script, streams, metadata, schema, stages, transactions, `Repository<T>` and `Query<T>`, `admin::AdminClient` (R3), typed queries with the API of `lambdaorm::builder` (R4), its code by `-l rust` (R6), labs 01–06 | labs 10–13 |
| python / queryBuilder (like SQLAlchemy, with the functions of λORM), management | `packages/client-python` 0.1.0 on PyPI (R5), its code by `-l python` (R6), labs 01–06 | labs 10–13 |
| mcp / every endpoint a tool | data: `orm_*` (execute, script, call, plan, metadata, model, parameters, constraints), `transaction_*`, `queries_list`, `query_<name>`, `schema_*` (with typings), `stage_*`, `gateway_whoami`, `gateway_ping`, `gateway_version`, `gateway_health` (R2); the clients reach them | (done: the MCP of management at `/admin/mcp`, its writes behind `mcp.adminWrites`); the admin clients don't reach it |

## Phases

- **R1. Authentication and transactions in every client of data** (done): `basic(user, password)` beside the API key and the
  token (Node, Go, C#, Java, Rust); interactive transactions (`/transactions`) where they are not (Node:
  `client.transaction(async tx => …)` as the lib; Go, C#, Rust), in the conformance suite.
- **R2. MCP: every endpoint a tool** (done): the data tools missing (whoami, typings, queries, call, transactions)
  and an MCP of management on the `management` port (`/admin/mcp`: its tools are the endpoints of `/admin`, by the
  permissions of the credential). The clients' MCP transport takes the new tools.
- **R3. Rust: repositories and management** (done): `Repository<T>` and `Query<T>` as the other clients, and `AdminClient`.
- **R4. Typed query builders** (one design, each language its idiom): the generated metamodel of the entities (its
  properties and relations, typed) and a builder whose expressions write the text of λORM, so that a query has no
  text and the IDE completes it. It writes only what λORM has (no new functions nor clauses).
  - Java: `Products.query().filter(p -> p.price.gt(min)).include(p -> p.category).sort(p -> p.name.desc())`;
    C#: LINQ-like lambdas (`Expression<Func<…>>` translated) or the same fluent form; Go: `products.Price.Gt(min)`;
    Rust: macros or the fluent form; Python: operators like SQLAlchemy (`Products.price > min`, `select(Products)
    .where(…)`).
  - Java first (with a lab), then C#, Go, Rust; the metamodel by `gateway build -l <lang>`.
  - Java (done): `io.github.lambdaorm.gateway.query` (`Expr`, `Condition`, `NumberExpr`, `StringExpr`, `DateExpr`,
    `EntityPath`, `ListPath`, `Projection`, `Many`, `Fn`, `Var`) and `TypedQuery`; `build -l java` writes
    `Q<Entity>.java` (not with `jpa`: JPA has its own metamodel). Values go to the data as variables (`_v1`…), never
    into the text. Lab `labs/java/06-typed-query` (data-gateway-labs branch `feature/typed-queries`), run with the
    gateway built from this branch and lambdaorm-rust `feature/client-metamodels`.
  - Kotlin (done): it uses the Java client; `build -l kotlin` writes `Metamodel.kt` (Kotlin classes on `EntityPath`,
    relations as functions: `countries.query(::QCountry).filter { it.name.startsWith("A") }`). Lab
    `labs/kotlin/06-typed-query`.
  - C# (done): the same design in its idiom, `LambdaOrm.DataGateway.Typed` with operators (`p.Price > 10 &
    !p.Discontinued`; `==` is `Eq`, so as not to change the equality of objects) and relations as properties
    (`p.Category.Name`); `build -l csharp` writes `Metamodel.cs`. Lab `labs/csharp/06-typed-query`. LINQ
    (`Expression<Func<…>>`) was left out: it would accept what λORM doesn't have and fail only when it runs.
  - Go (done): the package `query` (expressions by embedding: `Number`, `String`, `Date`, `Condition`, `Value`,
    `Entity`, `List[E]`, `Projection`) and `gateway.Typed(repository, NewQProduct)` (Go has no type parameters on
    methods); metamodels are structs, properties as fields and relations as methods; `build -l go` writes
    `metamodel.go`. Lab `labs/go/06-typed-query`.
  - Rust (done, the builder): λORM in Rust already has one, `lambdaorm::builder` (F11), and `lambdaorm build -l
    rust` writes its metamodel (`pub struct Countries; impl Entity`, `Field`/`Relation` constants, typed by the type
    of Rust: comparing different types doesn't compile). The module `typed` of client-rust is that API, so a query is
    written the same embedded or through the gateway; its one difference, the values go to the data as variables. A
    repository runs them (`fetch`, `fetch_as`, `run`, `count`). Its metamodels and models come with `-l rust` (R6).
- **R5. Python client**: `packages/client-python` (REST, WebSocket, MCP; the conformance suite; `Repository`, the
  builder of R4, `AdminClient`), on PyPI; its code by `gateway build -l python`.
  - Done (0.1.0, not published): synchronous, Python ≥ 3.10, `urllib` and `websockets` ≥ 12; the five transports;
    the suite gives the same 183/35 as the Go runner on the Rust gateway (the 35 are the gateway's: files,
    subscriptions, error names, context) and 309/309 on the Node gateway 8.3.0. Rows are dicts (camelCase), or
    the dataclasses of `model.py` through the factory of the repository. Typed queries in `lambdaorm_gateway.typed`:
    the operators of Python, `func` (only functions λORM has, checked against expr3 and lambdaorm), values as `_vN`.
    A relation's target that has a property named `filter`, `map`, `sort` or `include` can't be reached through the
    relation (those are its clauses).
  - Decisions to confirm: the PyPI name `lambdaorm-data-gateway-client` (as the crate); synchronous only (an
    `asyncio` client could come later); an invalid connection string raises `ValueError`, as Go's `parse`.
- **R6. Code generation**: `-l rust`, `-l python`, and the metamodels of R4 for each language.
  - Python (done): `model.py` (a dataclass per entity, snake_case, `from_json`/`to_json` with the names of the JSON;
    the metamodels, relations by `lambda` so each role folder of `allRoles` keeps its own), `<entity>_repository.py`
    (a `Repository` with the dataclass as factory) and `__init__.py`. Checked live on northwind.
  - Rust (done): `model.rs` (serde structs, all fields `Option`, relations to one boxed; the metamodels, named as the
    entity, `<Name>Meta` when it is the name of its type), `<entity>_repository.rs` (a newtype on `Repository<T>` with
    `Deref`, the user's once written) and `mod.rs` (rewritten). Checked against the conformance gateway: northwind's
    code compiles (`Orders.details` → `OrdersDetails`) and its typed queries run. Lab `labs/rust/06-typed-query`.
- **R7. Labs** (data-gateway-labs): every language; Java with JPA and with the query builder.
  - Done: 06-typed-query in Java, C#, Go, Rust, Kotlin and Python; 01–05 in Rust and Python (the values of their
    queries in variables, where the Go labs still write them in the text). Pending: a JPA lab (it needs
    data-gateway-jpa on Maven Central).
  - Found by the labs, to decide: neither the Rust `Query::execute` (text clauses) nor the Python `client.execute` /
    `execute_script` answer a type (`execute_as` in Rust, a factory in Python), as Go's `ExecuteInto` does.

## Decisions to confirm

- The writes of the MCP of management (`admin_schema_put`, `admin_command_run`, …) are off unless
  `mcp.adminWrites: true`, keeping DATA_GATEWAY.md §11.6 ("an agent proposes the change; a person applies it"). The
  roadmap asks for every endpoint as a tool: whether they should be on by default.
- The form of the builder in each language (R4), seen in its first lab.
- Transactions are tools of MCP (decided for "every endpoint a tool"): an agent that opens one and doesn't close it
  holds it until it is idle for `transactions.idleTimeout`, within `maxPerCredential`; `mcp.tools.exclude:
  [transaction_*]` takes them away.
