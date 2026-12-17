# Explorer

On the left, the connections and the schemas of each one: their application, their domain, their infrastructure and
what is saved in their workbench. It is where everything starts: a click opens an entity, a query, a diagram or a form
in a tab on the right.

## Its tree

```text
λORM Data Gateway ▾   Connections 1         ⟳ · + New connection
northwind  http://data-gateway:9090         ⟳ Refresh
├─ Administration                           Users · Security · Activity · Observability · Persist · Tools
└─ Schemas                                  New schema · Export · Import
└─ /  crm.company · default                 its tab: view, stage, commands, about, history   ⟳
   ├─ application  +                        its YAML; its projects              (application.read)
   │  └─ crm  +                             a project: its folders and elements
   │     ├─ geo  +                          a folder
   │     │  └─ ƒ geo.distance               a function, by the name it is called
   │     ├─ customersOf                     a query
   │     └─ onOrder                         a listener
   ├─ domain                                Config (its YAML) · Diagram
   │  ├─ Abstracts  +                       the abstract entities the others extend
   │  ├─ Entities  +                        filter · each entity: Properties (n), Relations (n)
   │  └─ Enums  +
   ├─ infrastructure
   │  ├─ in
   │  │  ├─ views  +                        each view: Entities, Roles  +       (infrastructure.read)
   │  │  ├─ source code  </>                the code built, by language          (sourceCode.read)
   │  │  │  └─ TypeScript · node            ⤓ .zip · ↻ build again · 🗑 delete
   │  │  └─ state                                                               (state.read)
   │  │     └─ data                         the files of data/
   │  └─ out
   │     ├─ config                          lambdaORM.yaml, projects/crm.yaml    (config.read)
   │     ├─ mappings  +                                                         (infrastructure.read)
   │     ├─ sources  +
   │     ├─ stages  +                       each stage: ◇ its diagram
   │     └─ variables (.env)
   └─ workbench  +                          projects, folders, queries and diagrams
```

![The explorer](images/ide-explorer.png)

Each connection is one tree: its **Administration** ([Connections](Connections.md#administration)) and its
**Schemas**. Since IDE 1.9.0 a schema has four nodes, in lowercase as λORM names them: **application**, **domain**,
**infrastructure** and **workbench** (the folder **Metadata** is gone). **infrastructure** has two, each with its icon
(an arrow into a folder, one out of it): **in** (views, source code, state) and **out** (config, mappings, sources,
stages, variables).

Next to each schema, the role of λORM and the stage the session works with there (`crm.company · default`,
data-gateway 6.0), chosen in its [tab](Administration.md#the-schema-tab); choosing another reads the tree of the schema
again, as that role sees it. The **Abstracts** of a domain come first, by name: since IDE 1.6.0 they are read from the
domain the gateway gives (`domain.abstracts`, data-gateway 6.0), with only `read`; with an older gateway, from the
`lambdaORM.yaml`, with `domain.read`. Their **+** opens a new entity that starts abstract. What needs a permission
doesn't show without it: with only `read`, a schema has its **domain** and its **workbench**. The **+** of
**Abstracts**, **Entities** and **Enums** (with `domain.write`), and of **mappings**, **sources**, **stages**, **views**
and the **Roles** of a view (with `infrastructure.write`) opens the form of a new one
([Administration](Administration.md#forms)). The **+** of **application**, of a project and of a folder of a project
(with `application.write`) adds a project or an element ([Application](Application.md)).

**A node with a form that unfolds** (a schema, its domain, an entity, a view, a project, a node of the administration
with a page): a click on its name opens its form, and only its chevron unfolds or folds it. A double click opens it
too.

| Row | A click | Its buttons |
| --- | --- | --- |
| a connection | its name opens its page ([Connections](Connections.md)) | ⟳ refresh |
| **Administration** | unfolds what its credential may administer of the gateway ([Connections](Connections.md#administration)) | |
| a schema | opens its tab ([Administration](Administration.md#the-schema-tab)); its chevron unfolds it | ⟳ refresh it |
| **application** | opens the application as YAML, read only until **Edit** ([Application](Application.md)); its chevron unfolds its projects | **+** a new project |
| a project | opens its file (or the application, when the project is written in the `lambdaORM.yaml`); its chevron unfolds its folders and elements | **+** a folder or an element |
| a folder of a project | unfolds it | **+** a folder or an element |
| a query, a script, a listener, a task, a function | opens its [form](Application.md#forms); a query, a script and a function show by the name they are called (`geo.distance`), a function with the icon of its kind | |
| **domain** | opens the domain in two tabs, **Config** (its YAML, read only: never the sources, the connections or the rest of the configuration) and **Diagram** ([Diagrams](Diagrams.md#the-diagram-of-the-domain)); its chevron unfolds it | |
| an entity | opens its [view](Entities.md); its chevron unfolds it | |
| an abstract entity (**Abstracts**) | opens its view, as an entity's ([Entities](Entities.md#abstract)); its chevron unfolds it (its properties and relations) | |
| a property of an entity | nothing: **PK** or **FK** when it is a key, the icon of its type (the whole type as its tooltip) and its name, in bold for the primary key (IDE 1.15.0) | |
| a relation of an entity | opens the entity it reaches (`customer → Customers · N — 1`) | ↗ open it |
| a view | opens its form ([Administration](Administration.md#views-and-roles)); its chevron unfolds its **Entities** and **Roles** | |
| an entity of a view | opens the entity (a name of the domain); a pattern (`Case*`) only says what it includes | |
| a role of a view | opens its form ([Administration](Administration.md#views-and-roles)) | |
| a code of **source code** | unfolds its files | ⤓, ↻, 🗑 ([Administration](Administration.md#source-code)) |
| a file of **data** or of a code | opens it, read only | |
| **config** | unfolds the `lambdaORM.yaml` and the file of each project of the application; each opens in its editor ([Administration](Administration.md#the-yaml)) | |
| a mapping | opens its view: **Config**, **List**, **Diagram** ([Administration](Administration.md#mappings)) | |
| a source | opens its [view](Sources.md) (before IDE 1.8.0, its form) | |
| an enum, a stage | opens its form ([Administration](Administration.md#forms)) | a stage: ◇ its [diagram](Administration.md#the-diagram-of-a-stage) |
| **variables (.env)** | opens them ([Administration](Administration.md#variables)) | |
| a folder, a query, a diagram of **workbench** | opens it ([Workbench](Projects.md)) | **+** in a folder, ✎ edit, 🗑 delete |

A schema that didn't start shows muted, with its state and its reason (or `The gateway gives no reason: see its log`),
its **lambdaORM.yaml** to fix it and, with `schema.admin`, 🗑 to remove it; one whose new version didn't start shows ⚠
while the previous one serves. Since IDE 1.9.0 a schema whose configuration has an error opens anyway: its tree is there
as always, the element in error is marked with ⚠, and so are the nodes above it; its form says what is wrong on the
part where it is, to fix it from there.

**Refresh.** The schemas are read again by themselves, and at once when the gateway announces a change. ⟳ reads again
what changed elsewhere (by another IDE, the CLI, someone editing the files): on the root, every connection; on a
connection, its schemas, their domains and what is saved; on a schema, only that one.

## The filter of the entities

The box over the entities (`Filter: entity, property, Entity.field`) keeps those whose name, or the name of one of their
properties or relations, has the text: `21 of 192`, or `Nothing matches`. The properties and relations that matched
show under their entity, even folded. `Orders.customer` looks for the relation `customer` of `Orders`. Escape clears
it.

## Keyboard

| Key | Does |
| --- | --- |
| Tab | moves between rows |
| → / ← | unfolds / folds |
| Enter | opens the row (or unfolds it) |

## Its width

Drag its edge to resize it (between 180 and 720 px); a double click on the edge fits it to the names. From the keyboard,
on the edge: ← and → change it by 20 px (with Shift, 60), Enter fits it. The button ◫ at the left of the tabs hides and
shows it. The width is remembered.

## The tabs

| Tab | Opened from | Title |
| --- | --- | --- |
| a query | **+** of the tabs, **Query** of an entity, a saved query, the wizard | `Query 1`, the entity, the name of the saved query |
| an entity | a row of an entity | its name |
| a diagram | a saved diagram | its name |
| the domain | a click on **domain** | `Domain (YAML) /` |
| an element of a project, the file of a project | its row | `crm.customersOf`, `crm.yaml` |
| a schema | a row of a schema | `Schema /` |
| its YAML, an element, a stage diagram | the [administration](Administration.md) rows | `lambdaORM.yaml /`, `Orders`, `New in Entities`, `Stage default`… |
| a file | a file of data or of a code | its name |
| a connection, preferences, tools | the connection, the menu | `Connection: northwind`, `Preferences`, `REST API · northwind`… |

- **+** opens a query tab on the connection of the active tab, on its first schema that is ready; **×** closes a tab;
  up to 20 tabs.
- A right click on a tab: **Close**, **Close others**, **Close all** (since IDE 1.9.0 the **⋯** of the bar is gone).
- A **•** after the title marks changes not saved.
- With several connections, the title says which one: `Orders · production`.
- With no tab open: `Open a query, an entity or a diagram from the explorer, or start a query with +.`

**Where it was.** The open tabs (with the text of each query as it was typed, and the diagrams not saved yet), the
active one and what was unfolded in the explorer are kept in the browser: a reload, or the next day, starts where it
was.
