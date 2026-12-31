# New source, step by step {#new-source}

A source of a schema is added by a wizard: it takes the entities from the database of a **product λORM knows**
(Keycloak, Grafana, Odoo…), from **any other database**, or from a **REST API** with its OpenAPI document. You choose
the entities and their properties, and see what changes in the `lambdaORM.yaml` before anything is written.

The wizard **only adds**: what the schema already has stays as it is. The database is only read, and nothing is saved
until **Apply**, in the last step. It works on a schema that exists: for a new one, create it empty
([New schema](Administration.md#new-schema-remove-a-schema)) and add its sources to it.

It needs data-gateway ≥ 9.38.0 and a credential with `infrastructure.write` and `config.write`
([permissions](Administration.md)); the step **Project**, also `application.write` (without it, the step doesn't show).

## Opening it {#opening}

- A new source: the **+** of the [bar](index.md#the-bar) → **source**, or the **+** of **infrastructure → out →
  sources** in the [explorer](Explorer.md).
- More entities for a source the schema has: **Entities from a database**, in the tab **Actions** of the
  [source](Sources.md#actions). It starts at the entities: the origin and the connection are those of the source.

It opens in a tab, **New source**. Its steps are the line at the top: the ones done have a check, and a click on one
goes back to it, keeping what was chosen. **Cancel**, **Back** and **Next** (**Apply** in the last one) are on the
right. The tab is not kept with the workspace: closing it, or reloading the page, drops what was chosen.

![The origin of a source](images/ide-source-wizard-origin.png)

| Origin | For | Its steps |
| --- | --- | --- |
| **Known** | the database, the API or the MCP server of a product λORM knows: its entities are ready, and nothing has to be connected | Origin → Version and database → Entities and properties → Project → Connection → Review |
| **Unknown** | any other database, or a REST API with its OpenAPI document (Swagger): its entities are read from it | Origin → Engine → Connection → Entities → Properties → Review |

The link **fill in its form**, under them, opens the [form of a source](Sources.md) for the rest: an API without that
document (`Http`, `Grpc`, `Mcp`), or an empty source.

## A known product {#known}

### 1. The product {#known-product}

The catalogue has the 411 products of [Known products](../schema/KnownSchemas.md), as **Cards** or as a **List**, by
pages of 24, 48 or 96 (both choices are remembered). The search looks in the name, the category and the description of
all of them.

![The catalogue of known products](images/ide-source-wizard-catalog.png)

Each one says its category, what it is, its databases, its version, its license, its site and its repository. A
product can be there more than once: `Keycloak` is read from its database, `Keycloak API` by its REST API, and one with
`MCP` in its name by the tools of its MCP server. Their entities are different. **Mock** marks the ones with sample data, and
**Public** the [ones anyone can use](#known-public).

### 2. Version and database {#known-version}

![The version and the database](images/ide-source-wizard-version.png)

| Field | What it is |
| --- | --- |
| **Version** | the one you have installed: the tables of a product may change from one version to another. The newest one, at first |
| **Connect to** | **Its database** (or its API), or [**Mock**](#known-mock), its sample data |
| **Database** | the engine it is installed on, with how many entities it has there |
| **Name of the source** | the name it will have in the schema |
| **Prefix of its entities** | optional: what the name of every entity of this source starts with (`Keycloak` → `KeycloakUsers`), so that none is called as one of another source. **Use Keycloak, the suggested one** fills it. The tables keep their names |

#### Mock: its sample data {#known-mock}

With **Mock (sample data)**, the source needs neither the product nor a connection: it is a SQLite with made-up data, with
the same entities and the queries of its project. There is no Connection step; **Apply** makes the file in the data folder
of the schema (`data/mock/keycloak-26.8.4.sqlite`) and the source is ready to be queried. It is a file as any other
SQLite: what is written on it stays, and another source of the same product and version uses the same one.

It is offered from the gateway 9.39.0 and the IDE 1.39.0.

#### Public: with its connection {#known-public}

Some are public databases, APIs or MCP servers that anyone can use, with their own data: genomes (Ensembl, UCSC), proteins
(UniProt), earthquakes (USGS), indicators of the countries (World Bank), exchange rates (Frankfurter)… **Public sources**
shows only them. Their step **Connection** is already filled in with the one that whoever runs them publishes, so the
source can be queried as soon as it is applied. They are shared servers that only read, some with a limit of calls:
bound each query, and read their terms in their site.

### 3. Entities and properties {#known-entities}

![Choosing the entities](images/ide-source-wizard-entities.png)

- Tick the tables to take, or **All**. The filter finds them by the table or by the entity (`*` and `+` as in a
  [diagram](Diagrams.md#in-a-diagram)), and **Only the chosen ones** shows what is ticked.
- The entity can be given another name, in its box. Unfolded (**▸**), a table shows its columns: each one can be left
  out or given another name. The primary key always goes.
- **They relate to tables that are not chosen**: a relation to a table that is not taken is left out. **Add them**
  ticks those tables too.
- A name the schema already has can't be taken ([below](#names)).

### 4. Project {#known-project}

Each known product brings a project with example queries, all of them reads. The gateway plans each one on what you
chose: one that uses an entity, a property or a relation that was left out can't be ticked, and says why.

![The queries of the project](images/ide-source-wizard-project.png)

The ones ticked are saved as a project of the [application](Application.md), in a file of its own
(`projects/Keycloak.yaml`), and called by their name (`keycloak.realms()`). None is ticked at first: without any, no
project is created.

### 5. Connection {#known-connection}

**Leave the connection for later** is ticked at first: the source is saved **disconnected**, and the schema can be
modelled, planned and reviewed without its database. It shows so in the explorer and in its view; no command runs on
its database, nor any query on its entities, until its tab **Connection** is completed ([Sources](Sources.md#the-connection)).

![A source without a connection](images/ide-source-disconnected.png)

Unticked, it is the same form as [the one of an unknown database](#unknown-connection).

!!! warning "On the database of a product"
    Use a user of the database that **only reads**, and don't run `push`, `drop` nor `migrate` on it: its tables belong
    to the product. Give the [roles](../schema/Roles.md) of the schema only the entities they need: a product also
    keeps passwords and tokens in its tables.

### 6. Review {#known-review}

![The review of what changes](images/ide-source-wizard-review.png)

What will be written: the entities, with how many properties each one has; what is left out; the queries of the
project; and the diff of the `lambdaORM.yaml` (the rest of the file, and its comments, stay). **Apply** writes it and
closes the tab; the schema reloads with the new source. If the project can't be written, the source already is, and
**Apply** tries only the project again.

## Any other database {#unknown}

### Engine {#unknown-engine}

![The engines](images/ide-source-wizard-engine.png)

The engines λORM was tested with, in cards by pages of 20, 40 or 60. Each one says what it is (relational, documents,
key-value, search, time series, observability…), its **license** and the type of it (open source; source available, with
limits; commercial; an open standard), and what is taken from it. The search looks in all of that.

| It says | What the wizard does |
| --- | --- |
| **Reads its tables** | the steps below: `PostgreSQL`, `MySQL`, `MariaDB`, `SqlServer`, `Oracle`, `SQLite`, `MongoDB`, `LibSQL`, `H2`, `CrateDB`, `Greenplum`, `TimescaleDB`, `GreptimeDB`, `FerretDB` |
| **From its document** | [a REST API](#rest-api) |
| **Only its source** | the engine has no tables that can be read (`Redis`, `Cassandra`, `Elasticsearch`, `Prometheus`…): from its connection it goes to the review, and adds the source with its mapping and its place in the stage. Its entities are written afterwards, in the [schema](Administration.md#forms) |

A click on a card chooses it and goes on; **Choose another**, in the next step, comes back. It is offered from the
gateway 9.42.0.

### Connection {#unknown-connection}

![The connection of a new source](images/ide-source-wizard-connection.png)

The name of the source, the optional **Prefix of its entities** and its connection, with
the [form of its engine](Sources.md#the-connection): each one asks what its own needs. **Test** connects and says in how many ms
(of an engine without tables, that its server is reached).

**The password** (or the token, or the key) never goes to the `lambdaORM.yaml`: it is kept in a variable of the `.env` of the workspace, whose name
the wizard says (`ORM_BILLING_PASSWORD`). When it can't be told apart from the rest (it is inside a URL, or in a
header), the whole connection goes to a variable (`ORM_BILLING_CNX`). A field can also be taken from a variable that is
there, with its button **${ }**.

### Entities {#unknown-entities}

![Its tables](images/ide-source-wizard-tables.png)

The tables of the database, to tick, with the entity each one will be. **Prefix of the tables** is left out of the name
of their entities (`cmn_regions` → `Regions`); **Prefix of its entities** is put before it. When the schema has several
stages, the stage the source goes in is asked too.

**A name that is taken.** <span id="names"></span>When the schema already has an entity with that name, the wizard says
which and doesn't go on: give the source a prefix, or that entity another name.

![A name the schema already has](images/ide-source-wizard-collision.png)

### Properties {#unknown-properties}

![Its columns](images/ide-source-wizard-properties.png)

The tables chosen are on the left, and the columns of one on the right: each column can be left out or given another name, except the primary key,
which always goes.

### Review {#unknown-review}

![What changes in the schema](images/ide-source-wizard-changes.png)

As [the one of a known product](#known-review). Once applied, the entities can be queried: the database already has
their tables, so nothing has to be pushed.

## A REST API {#rest-api}

With the engine **REST API (OpenAPI)** (`Http`), the entities come from the OpenAPI document of the API (OpenAPI 3.x, or Swagger 2.0; JSON or
YAML, up to 10 MB): its URL, or a file with **Choose a file**. The API itself is not called.

![The OpenAPI document of an API](images/ide-source-wizard-openapi.png)

- **Entities:** each `GET` that answers a list (or a page with the list inside), with the `GET` of one by its key. A
  `GET` of one object without a key is an entity of one row.
- **Properties:** the fields of the answer and the parameters of the list. The objects and lists inside are `json`.
- **Relations:** deduced from the names (`customerId` → `Customers`), because the document doesn't say them. Check
  them.
- **What the API doesn't have** (writing, reading by key…) is noted in the mapping: a query that needs it fails with a
  clear error.
- The wizard warns of the lists that come in pages: a query reads one page, so a `count` is of that page.

The connection has the **URL** of the API (it can be empty when the document says it) and its **headers**. The headers go
with the URL of the document only when it is on the same server. How the entities of an API are read and written is in
[A REST API as a source](../schema/HttpSource.md).

## The rule of the stage {#stage}

The sources of a [stage](Administration.md#stages) decide where each entity goes. A source alone in its stage takes
everything. With others, the wizard writes the rule of the new one, `entity.in([...])` with its entities, before the
one that takes the rest. When the rule of a source has another form, it says so and leaves it to you.

## Afterwards {#afterwards}

- The entities and the mapping are elements of the schema like any other: [edit them](Administration.md#forms).
- To take away, or to bring what changed in the database later, use **pull** ([Sources](Sources.md#pull)).
- The new queries are in the project, in the [application](Application.md).
