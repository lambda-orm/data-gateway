# Explorer

On the left, the connections and the schemas of each one: their application, their domain, their infrastructure and
what is saved in their workbench. It is where everything starts: a click opens an entity, a query, a diagram or a form
in a tab on the right.

## Its tree

```text
northwind  http://data-gateway:9090         ⟳
├─ Administration                           Settings · Security · Storages · Interfaces · Observability · Writes that wait
└─ Schemas                                  the list of them; import and export of their workbench
   └─ northwind  default · default          its tab: view, role, stage, history, actions   ⟳
      ├─ application                        its YAML; its projects              (application.read)
      │  └─ storefront                      a project: its folders and elements
      │     ├─ catalog                      a folder
      │     │  └─ ƒ catalog.discount        a function, by the name it is called
      │     ├─ customersOf                  a query
      │     └─ onOrder                      a listener
      ├─ domain                             Information · Config (its YAML) · Diagram
      │  ├─ Abstracts                       the abstract entities the others extend
      │  ├─ Entities                        filter · each entity: Properties (n), Relations (n)
      │  └─ Enums
      ├─ infrastructure
      │  ├─ in
      │  │  ├─ views                        each view: Entities, Roles          (infrastructure.read)
      │  │  ├─ source code                  the code built, by language         (sourceCode.read)
      │  │  │  └─ TypeScript · node         ⤓ .zip · ↻ build again · 🗑 delete
      │  │  └─ state                                                            (state.read)
      │  │     └─ data                      the files of data/
      │  └─ out
      │     ├─ config                       lambdaORM.yaml, projects/…, views/… (config.read)
      │     ├─ mappings                                                         (infrastructure.read)
      │     ├─ sources
      │     ├─ stages                       each stage: ◇ its diagram
      │     └─ variables (.env)
      └─ workbench                          projects, folders, queries, scripts, diagrams, dashboards and performance tests
```

![The explorer](images/ide-explorer.png)

Each connection is one tree: its **Administration** ([Connections](Connections.md#administration)) and its
**Schemas**. A schema has four nodes, in lowercase as λORM names them: **application**, **domain**, **infrastructure**
and **workbench**. **infrastructure** has two: **in** (views, source code, state) and **out** (config, mappings,
sources, stages, variables).

Next to each schema, the role of λORM and the stage the session works with there (`crm.company · default`), chosen in
its [tab](Administration.md#the-schema-tab); choosing another reads the tree of the schema again, as that role sees it.
What needs a permission doesn't show without it: with only `read`, a schema has its **domain** and its **workbench**.

**Creating.** The **+** of the [bar](index.md#the-bar) creates anything, in the schema of the active tab. The nodes that
hold elements (**application**, a project, **Entities**, **mappings**, **sources**, **workbench**…) have a **+** too, when
the pointer is over them, to create one there. The **+** of **sources** opens the [wizard of a new source](SourceWizard.md).

**A node with a form that unfolds** (a schema, its domain, an entity, a view, a project, a node of the administration
with a page): a click on its name opens its form, and only its chevron unfolds or folds it.

| Row | A click | Its buttons |
| --- | --- | --- |
| a connection | its name opens its page ([Connections](Connections.md)) | ⟳ reads it again |
| **Administration** | unfolds what its credential may administer of the gateway ([Connections](Connections.md#administration)) | |
| **Schemas** | opens the [list of the schemas](Administration.md#the-schemas); its chevron unfolds it | |
| a schema | opens its [tab](Administration.md#the-schema-tab); its chevron unfolds it | ⟳ reads it again |
| **application** | opens the application: **Information** and **Config** ([Application](Application.md)); its chevron unfolds its projects | **+** a new project |
| a project | opens its file (or the application, when the project is written in the `lambdaORM.yaml`); its chevron unfolds it | **+** a folder or an element |
| a folder of a project | unfolds it | **+** a folder or an element |
| a query, a script, a listener, a task, a function | opens its [form](Application.md#forms); a query, a script and a function show by the name they are called (`catalog.discount`) | |
| **domain** | opens the domain: **Information**, **Config** (its YAML, read only) and **Diagram** ([Diagrams](Diagrams.md#the-diagram-of-the-domain)); its chevron unfolds it | |
| an entity | opens its [view](Entities.md); its chevron unfolds it | |
| an abstract entity (**Abstracts**) | opens its view, as an entity's ([Entities](Entities.md#abstract)) | |
| a property of an entity | nothing: **PK** or **FK** when it is a key, the icon of its type (the whole type as its tooltip) and its name, in bold for the primary key | |
| a relation of an entity | opens the entity it reaches (`customer → Customers · N — 1`) | ↗ open it |
| a view, a role of a view | opens its form ([Administration](Administration.md#views-and-roles)) | |
| an entity of a view | opens the entity; a pattern (`Case*`) only says what it includes | |
| a code of **source code** | unfolds its files | ⤓, ↻, 🗑 ([Administration](Administration.md#source-code)) |
| a file of **data** or of a code | opens it, read only | |
| **config** | unfolds the `lambdaORM.yaml` and the file of each project and view that has one; each opens in its editor ([Administration](Administration.md#the-yaml)) | |
| a mapping | opens its view ([Administration](Administration.md#mappings)) | |
| a source | opens its [view](Sources.md); an icon marks one that has no connection yet | |
| a stage | opens its view ([Administration](Administration.md#stages)) | ◇ its [diagram](Administration.md#the-diagram-of-a-stage) |
| an enum | opens its form ([Administration](Administration.md#forms)) | |
| **variables (.env)** | opens them ([Administration](Administration.md#variables)) | |
| a project (its icon, a briefcase), a folder, a query, a script, a diagram, a dashboard of **workbench** | opens it ([Workbench](Projects.md)); dragged, it moves to another folder | **+** in a folder, ✎ edit, 🗑 delete |

A schema that didn't start shows muted, with its state and its reason (or `The gateway gives no reason: see its log`),
its **lambdaORM.yaml** to fix it and, with `schema.admin`, 🗑 to remove it; one whose new version didn't start shows ⚠
while the previous one serves. A schema whose configuration has an error opens anyway: the element in error is marked
with ⚠, and so are the nodes above it; its form says what is wrong on the part where it is, to fix it from there.

**Refresh.** The schemas are read again by themselves, and at once when the gateway announces a change. ⟳ reads again
what changed elsewhere (by another IDE, the CLI, someone editing the files): on a connection, its schemas, their
domains and what is saved; on a schema, only that one.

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
on the edge: ← and → change it by 20 px (with Shift, 60), Enter fits it. The button ◫ of the bar hides and shows it. The
width is remembered.

## The tabs

| Tab | Opened from | Title |
| --- | --- | --- |
| a query, a script | the **+** of the bar, **Query** of an entity, a saved one, the wizard | the name it was given, or the entity |
| an entity | a row of an entity | its name |
| a diagram, a dashboard | a saved one, the **+** | its name |
| the domain | a click on **domain** | `Domain (YAML)` and its schema |
| an element of a project, the file of a project | its row | `storefront.customersOf`, `storefront.yaml` |
| the schemas, a schema | **Schemas**, a row of a schema | `Schemas`, `Schema northwind` |
| its YAML, an element, a stage diagram | the [administration](Administration.md) rows | `lambdaORM.yaml`, `Orders`, `Stage default`… |
| a new source | the **+** → **source** | `New source · northwind` |
| a file | a file of data or of a code | its name |
| a connection, a page of the administration, preferences | the connection, its administration, the menu | `Connection: northwind`, `Sessions · northwind`, `Preferences`… |

- **×** closes a tab; up to 20 tabs. A right click on a tab: **Close**, **Close others**, **Close all**.
- A **•** after the title marks changes not saved; **Save all**, in the bar, saves them.
- With several connections, the title says which one: `Orders · production`.

**Where it was.** The open tabs (with the text of each query as it was typed, and the diagrams not saved yet), the
active one and what was unfolded in the explorer are kept: a reload, or the next day, starts where it was. The wizard
of a new source is the exception: it isn't kept.
