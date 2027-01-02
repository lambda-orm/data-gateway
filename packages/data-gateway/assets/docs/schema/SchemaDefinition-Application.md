# Application

The `application` of a schema is a list of **projects**. Each project is in its own file and has **folders** and
**elements**: queries, scripts, listeners, tasks and three kinds of functions that extend the language of λORM.

```yaml
# lambdaORM.yaml
application:
  projects:
    - name: Crm
      file: projects/crm.yaml
```

```yaml
# projects/crm.yaml
name: Crm
description: the customers
content:
  - name: warmUp
    type: task
    on: start
    expression: console("Crm started")
  - name: Customers
    type: folder
    content:
      - name: byName
        type: query
        description: the customers with a name
        signature: Crm.byName(name:string)
        body: Customers.filter(p => p.name == name)
      - name: audit
        type: listener
        on: [insert, update]
        condition: entity == "Customers"
        after: orm.execute("AuditLogs.insert()", { entityName: entity, refId: data.id })
      - name: fullName
        type: dialectFunction
        description: the full name of a person
        signature: Crm.fullName(person:PersonalName):string
        dialects:
          base: concat(person.title, " ", person.firstname, " ", person.lastname)
        tests:
          - name: simpleName
            execute: 'Crm.fullName({ title: "Sr", firstname: "Juan Carlos", lastname: "Perez" })'
            expected: Sr Juan Carlos Perez
```

## Projects

| Key         | Description                                                                                         | Required |
|-------------|-----------------------------------------------------------------------------------------------------|:--------:|
| name        | An identifier: the prefix of its listeners and tasks (`Crm.audit`). Not the name of an entity, an enum, a view, nor `orm`. | yes |
| file        | The file of the project (YAML or JSON): relative to the schema's file, absolute or a URL.            |          |
| content     | The elements, written in the schema instead of a file.                                              |          |
| description | What the project is for.                                                                            |          |

- The file of a project has `name` (the same as in the schema), `description` and `content`.
- The schema keeps only the reference, `{ name, file }`: the gateway reads the content from the file, in the
  workspace of the schema.
- A `${…}` inside a project is its text, not an environment variable.

## Elements

Every element has `name`, `type` and `description`. Folders only organize: they are not part of any name, and a name is
once in its project. A name has no `__` (it is for λORM). A query, a script or a function is called by the name of its
signature ([Names](#names)).

| type                     | What it is                                                               |
|--------------------------|--------------------------------------------------------------------------|
| `folder`                 | `content`: more elements.                                                |
| `query`                  | A query with a name ([Queries](#queries)).                              |
| `script`                 | A script of 3xpr with a name, run in one transaction ([Scripts](#scripts)). |
| `dashboard`              | `cards`, `variables` and `refresh`: a page of charts for the IDE ([Dashboards](../ide/Projects.md#dashboards)). λORM keeps it and doesn't run it. |
| `listener`               | Expressions run before or after a sentence ([Listeners](#listeners)).    |
| `task`                   | An expression run when the ORM starts or ends ([Tasks](#tasks)).         |
| `expressionFunction`     | A function of 3xpr, for the expressions of the schema ([Expression functions](#expression-functions)). |
| `dialectFunction`        | A function used inside a query, solved by the database ([Dialect functions](#dialect-functions)). |
| `transformationFunction` | Rows of an entity as rows of another ([Transformation functions](#transformation-functions)). |

The elements load in the order of the projects and of their content (depth first): the tasks run, and the listeners are
subscribed, in that order.

## Names

A query, a script or a function is called by the name its signature says, with a namespace
or global (in λORM 6 it was always `<project>.<name>`):

| Signature | Called as |
|-----------|-----------|
| `geo.distance(a:Coordinates,b:Coordinates):number` | `geo.distance(…)` |
| `distance(a:Coordinates,b:Coordinates):number` | `distance(…)`: global |
| A query without a signature | its name: global |

- The namespace is one identifier (`a.b.distance` is not a signature) and free: it doesn't have to be the name of the
  project, and the elements of several projects can share it. It is not the name of an entity (also abstract), an enum
  nor `orm`: `Customers.x` would read as something of the entity. It may be the name of
  a view (`crm.byName` with a view `crm`): a query doesn't name a view before a dot.
- The name of the signature, without the namespace, is the one of the element.
- A name is once in the application: `the function geo.distance is defined twice (in the projects Crm and Sales)`. The
  queries and the scripts (both run with `orm.executeQuery`) apart from the functions.
- A global function doesn't take the name of a function of 3xpr (`distance`, `concat`, …):
  `concat: 3xpr has a function with that name: give it another name or a namespace (geo.concat)`.
- Listeners and tasks, which nobody calls, are still `<project>.<name>`. The errors of an element still say where it
  is: `<project>.<name>`.

## Queries

| Key         | Description                                                                                        | Required |
|-------------|----------------------------------------------------------------------------------------------------|:--------:|
| body        | The query expression; its variables are its parameters.                                            | yes      |
| signature   | `[namespace.]name(param:type, …)[:Entity]`: its [name](#names), the parameters of the body with their types and, optional, its result: an entity of the domain, checked against the entity its body starts from. Without it the query is global by its name and its parameters are inferred. |          |
| description | What the query returns; it goes to the comment of its type.                                        |          |

- The queries compile when the schema loads (`Invalid queries: Crm.byName: …`); with a `signature`, its parameters are
  the ones of the body.
- `dgw query Crm.byName -d '{"name":"Acme"}'` (`POST /queries/Crm.byName`, `gateway.query` of the [clients](../clients/index.md)) runs a query by its name: `Crm.byName` with the
  signature `Crm.byName(name:string)`; `byName` without a namespace or without a signature.
- `dgw build` writes `queries.ts`: for each namespace a class (`CrmQueries`, `Queries` for the global ones) with a
  method per query, and the types of their results and parameters. See [Typed queries](../usage/TypedQueries.md).

### A query inside another query

A query with a signature is called by its name at the start of another query, with its
arguments, and the rest of the query is added to its body:

```ts
// signature: Crm.byName(name:string):Customers   body: Customers.filter(p => p.name == name)
await gateway.execute('Crm.byName(name).filter(p => p.country == country).include(p => p.orders)', { name: 'Acme', country: 'USA' })
// runs: Customers.filter(p => p.name == name && p.country == country).include(p => p.orders)
```

- Its body runs with the arguments in the place of its parameters (constants, parameters of the query, fields of an
  object: `person.name`).
- `filter`, `having` and `include` are added to those of its body; `map`, `first`, `last`, `distinct`, `sort` and
  `page` take the place of its own.
- After it only the clauses of a read: nothing is written through it. It goes at the start (inside another query it is
  an error), and a query can't call itself, directly or through others.
- It is expanded when the query compiles, so it is cached as any other query.
- A [script](#scripts) calls it as a value, in the script's transaction: `count(Crm.byName(name))`; `orm.executeQuery`
  works inside a script too.
- A query or a script can't have the name of a function.

## Scripts

```yaml
- name: rename
  type: script
  description: renames a user and gives how many users have that name
  signature: Crm.rename(id:integer,username:string):integer
  body: |
    orm.execute("Users.update(p => { username: username }).filter(p => p.id == id)", { id: id, username: username });
    rows = orm.execute("Users.filter(p => p.username == username).map(p => p.id)", { username: username });
    count(rows)
  tests:
    - name: one
      data: { id: 1, username: carla }
      expected: 1
```

| Key         | Description                                                                                        | Required |
|-------------|----------------------------------------------------------------------------------------------------|:--------:|
| signature   | `[namespace.]name(param:type, …)[:type]`: its [name](#names), its parameters and, optional, the type of its result. | yes |
| body        | A script of 3xpr over the parameters, with `orm.execute`, variables, `if`, `for`, `throw` and `return`. | yes |
| tests       | At least one: `name`, `data` (its parameters), `expected`, and `tolerance` (the most a number may differ). | yes |
| description | What the script does; it goes to the comment of its method.                                        |          |

- A [script](../usage/Script.md) with a name: its `orm.execute` calls run in **one transaction** (also across sources;
  commit at the end, rollback when anything fails). Its value is the one of its last statement, or of `return`.
- It runs by its name, as a query: `dgw query Crm.rename -d '{"id":2,"username":"beto"}'` (`POST /queries/Crm.rename`). A query and a script don't share a name.
- Its `body` compiles when the schema loads (`Invalid scripts: Crm.rename: …`).
- **A script is blocked until its tests pass**: `Crm.rename hasn't passed its tests: run orm.executeTests`. Each test
  runs with its `data` on the stage, in a transaction that **always rolls back**: it doesn't change the data (see
  [Tests](#tests)).
- `dgw build` writes a method for it in the class of its namespace, with the type of its parameters and of its
  result (`any` without `:type`).

## Listeners

| Key           | Description                                                                                   | Required | Default |
|---------------|-----------------------------------------------------------------------------------------------|:--------:|:-------:|
| on            | Categories of sentence that trigger it: `select`, `insert`, `upsert`, `update`, `delete`…     | yes      |         |
| condition     | The listener only runs when this expression is true.                                          |          |         |
| before        | Expression run before the sentence.                                                           |          |         |
| after         | Expression run after the sentence.                                                            |          |         |
| error         | Expression run when the sentence fails.                                                       |          |         |
| transactional | `false` runs the listener outside the sentence's transaction.                                 |          | true    |

At least one of `before`, `after` and `error`. See [Listener](SchemaExample-Listener.md) for how listeners run and the
arguments they receive.

## Tasks

| Key        | Description                                                          | Required |
|------------|----------------------------------------------------------------------|:--------:|
| on         | `start`: when the gateway loads the schema; `end`: when it closes it. | yes |
| expression | Expression to run.                                                   | yes      |
| condition  | The task only runs when this expression is true.                     |          |

## Functions

The three kinds of functions have:

| Key           | Description                                                                                       | Required |
|---------------|---------------------------------------------------------------------------------------------------|:--------:|
| signature     | `[namespace.]name(param:type, …):type`: its [name](#names). The types: `string`, `number`, `integer`, `decimal`, `boolean`, `date`, `dateTime`, `time`, `json`, `object`, `any`, an entity (also abstract) or an enum; `T[]` is a list. | yes |
| tests         | At least one: `name`, `execute` (an expression that calls the function), `expected`, and `tolerance` (the most a number may differ). | yes |
| deterministic | Informative: λORM never folds a call into a constant while compiling.                             |          |

A function is called by the name of its signature: `Crm.fullName(p)`. **A function is blocked until its tests pass** (see
[Tests](#tests)).

### Expression functions

```yaml
- name: distance
  type: expressionFunction
  description: the distance between two coordinates, in km
  signature: Geo.distance(a:Coordinates,b:Coordinates):number
  body: |
    dLat = radians(b.lat - a.lat);
    dLong = radians(b.long - a.long);
    h = power(sin(dLat / 2), 2) + cos(radians(a.lat)) * cos(radians(b.lat)) * power(sin(dLong / 2), 2);
    km = 6371.0088 * 2 * atan2(sqrt(h), sqrt(1 - h));
    if (a.alt != null && b.alt != null) {
      dAlt = (b.alt - a.alt) / 1000;
      return sqrt(km * km + dAlt * dAlt);
    }
    km
  tests:
    - name: madridToToledoWithAltitude
      execute: 'Geo.distance({ lat: 40.4168, long: -3.7038, alt: 650 }, { lat: 39.8628, long: -4.0273, alt: 529 })'
      expected: 67.461
      tolerance: 0.001
```

- `body` is a script of 3xpr over the parameters: its value is the one of its last statement, or of `return`.
- It is used in the expressions of the schema and of the projects: tasks, listeners, `default`, `readValue`,
  `writeValue`, constraints, conditions, filters of views. **Not inside a query**: `Geo.distance is an
  expressionFunction: it can't run in a query`.
- It runs synchronously: its body doesn't call an async function (`orm.execute`). It can call other functions of the
  projects, but not in a cycle.

### Dialect functions

```yaml
- name: fullName
  type: dialectFunction
  signature: Crm.fullName(person:PersonalName):string
  dialects:
    base: concat(person.title, " ", person.firstname, " ", person.lastname)
    PostgreSQL: "{person.firstname} || ' ' || upper({person.lastname})"
  tests:
    - name: simpleName
      execute: 'Crm.fullName({ title: "Sr", firstname: "Juan Carlos", lastname: "Perez" })'
      expected: Sr Juan Carlos Perez
```

- Used **inside a query** and solved by the database: `Customers.map(p => { name: Crm.fullName(p) })`.
- `base` is an expression of the functions the dialects already have, over the parameters. A template of a dialect
  (`MySQL`, `MariaDB`, `PostgreSQL`, `SqlServer`, `Oracle`, `SQLjs`, `MongoDB`) is its own text, with the parameters
  or their paths as `{person.firstname}`, `{value}`. On a dialect: its template, or `base`, or
  `Function Crm.fullName is not supported by Oracle`.
- **Blocked on each dialect until its tests pass there.** A dialect where it fails doesn't keep it from the others. In
  memory (a query across sources) its `base` runs in 3xpr.
- An argument that is an object gives the paths of its parameter (`person.title`, …):

| Argument | Example | What reaches the database |
|----------|---------|---------------------------|
| The row | `Crm.fullName(p)` | its columns |
| A relation of one | `Orders.filter(p => Crm.fullName(p.customer) == x)` | the columns of the relation (the usual `JOIN`) |
| An object written in the query | `Crm.fullName({ title: "Dra", firstname: p.firstname, lastname: p.lastname })` | the expression of each key |
| A parameter | `Crm.fullName(person)` with `{ person: { title: "Sr", … } }` | parameters |
| A constant | `Crm.fullName({ title: "Sr", … })` | constants |

- A number written in the query has the type of its parameter: `10` of a `decimal` is written `10.0` (an integer
  would be an integer division on PostgreSQL and SQL Server).

### Transformation functions

```yaml
- name: User2Person
  type: transformationFunction
  description: a user as a person
  signature: Crm.User2Person(user:Users):Person      # Person in domain.abstracts
  body: 'user => { firstname: user.username, lastname: "User", email: user.email, id: concat("user_", user.id) }'
  tests:
    - name: ana
      execute: Crm.User2Person(Users.filter(p => p.id == 1))
      expected: [{ firstname: ana, lastname: User, email: ana@lab.io, id: user_1 }]
```

- Rows of an entity as rows of another (an abstract one, without a mapping):
  `Crm.User2Person(Users.filter(p => p.countryCode == "ar"))`.
- **Agnostic of the dialect and of the source**: the databases bring the rows it transforms (with their filters, sort,
  page and includes, also of another source) and λORM applies its body **in memory**, with 3xpr; each value has the
  type of its property in the entity it gives.
- In an `include`, by the relation of the entity of the rows: `Invoices.include(p => Crm.User2Person(p.user))` brings
  `Invoices.include(p => p.user)` (the relation `Invoices → Users`) and transforms each `user` into a `Person`.
- It goes at the root of a query or in an include of the root. Its rows don't have a `map` or a `groupBy` of their own.
- Its `body` is the projection of a row (`row => { property: value, … }`) with exactly the properties of the entity it
  gives. It can use expression functions and dialect functions with a `base` (they run in 3xpr).
- The plan (`dgw plan`, `POST /plan`) gives the sentences of what the databases bring and `inMemory: ['transform by Crm.User2Person']`;
  the model (`dgw model`), the properties of the entity it gives.

## Tests

- [`dgw test`](../clients/cli/index.md) (`-f Crm.fullName`, `-f Crm`), the command `test` of management,
  runs the tests of the functions and the scripts (all of them, or the ones given by name, namespace or project): each
  function after the ones of the functions it calls: in 3xpr (`dialect: '3xpr'`) the expression
  functions, the `base` of the dialect functions and the transformations, and the dialect functions on a source of each
  dialect of the stage. It returns, by function and dialect, `{ function, dialect, passed, date, error, tests }`.
- Until they pass, a function gives `Crm.fullName hasn't passed its tests on SQLjs: run orm.executeTests`, or
  `… failed its tests on SQLjs (<date>): <test>: expected …, got …`.
- The results are kept in `<paths.state>/application-tests.json` with the hash of the definition of the function and of
  the ones it calls: when any of them changes, it is blocked again until its tests run. A deployment carries that file
  or runs the tests before using the functions.
- A test of a dialect function runs on each dialect as the `selectExpression` of its dialect (`SELECT {0} AS value`;
  Oracle `… FROM DUAL`; MongoDB an aggregation on `$documents`, MongoDB ≥ 5.1); the one of a `boolean` function, on SQL
  Server and Oracle, as `CASE WHEN {0} THEN 1 ELSE 0 END`. What the database gives is read with the type of the result
  of the signature (`1` is `true` for a `boolean`).
- A test of a script runs with its `data` on the stage, in a transaction that always rolls back; its report has
  `dialect: 'script'`. Until they pass: `Crm.rename hasn't passed its tests: run orm.executeTests`, or
  `Crm.rename failed its tests (<date>): <test>: expected …, got …`. Its results are kept in
  `<paths.state>/scripts-tests.json` with the hash of its definition: when it changes, it is blocked again.

## Migration

λORM 7 calls a query or a function by the name of its
signature: until then it was always `<project>.<name>`. To keep the names:

- Write the project as the namespace of each signature: `fullName(person:PersonalName):string` →
  `Crm.fullName(person:PersonalName):string`.
- Give each query called as `<project>.<name>` a signature with it: `Crm.byName(name:string)`. A query without a
  namespace is global: `byName`.
- `dgw build` writes a class per namespace (`<Namespace>Queries`, `Queries` for the global ones), not per project.
- Listeners and tasks don't change.
