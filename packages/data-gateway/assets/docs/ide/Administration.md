# Administration

Through the `management` port, a credential with the permissions of administration edits the schemas from the IDE:
their `lambdaORM.yaml` as YAML or as forms, the variables of their connections, the commands of the CLI on their
stages (push, pull, import…), the code of their domain, and new schemas. It is the way to model a schema and apply it
to the databases without a terminal or a deploy. What the gateway does with each change is explained in
[Administration](../data-gateway/Admin.md).

Since IDE 1.6.0 (data-gateway 6.0) the permissions of the administration go by section of the schema, each to read
and to write; a `.write` gives its `.read` too. A credential with some `.read` sees the schema in the administration.
They are actions of the roles of a schema; `schema.admin` is of the roles of the administration
([Connections](Connections.md#roles), [Security](../data-gateway/Security.md#roles)):

| Permission | Allows, in the IDE |
| --- | --- |
| `config.read` | the row **config** of **infrastructure → out** (the whole `lambdaORM.yaml`, without secrets, and the file of each project of the application); the **About** and the **History** of a schema |
| `config.write` | **Edit** in the YAML (the `lambdaORM.yaml`, the file of a project) and in the **About**; **pull**, **introspect**, **incorporate** and the command **test** |
| `domain.read` / `domain.write` | the forms of the entities, abstracts and enums; with write, their **+**, **Edit**, **Rename** and **Remove** |
| `infrastructure.read` / `infrastructure.write` | in **infrastructure**, the **views** and their roles (in **in**), the **mappings**, **sources**, **stages** and **variables (.env)** (in **out**); with write, their **+**, **Edit**, **Rename** and **Remove**, and the values of the variables |
| `application.read` / `application.write` | the row **application**, its projects and their elements ([Application](Application.md)); with write, its **Edit**, its **+**, the forms of the elements (**Edit**, **Rename**, **Delete**) |
| `state.read` | the row **state** of **infrastructure → in** (the files of `data/`) |
| `sourceCode.read` / `sourceCode.write` | the row **source code** of **infrastructure → in**; with write, **build**, and building again or deleting a code |
| `ddl` | **push**, **drop**, **migrate** (and **incorporate**, with `config.write` and `stage.import`) |
| `stage.import` | **import**, **seed**, **incorporate** |
| `workbench.write` | **export → data/**; saving in the [workbench](Projects.md) of the gateway |
| `schema.admin` | **New schema**, **Remove** a schema |

Before IDE 1.6.0 they were `schemaRead`, `schemaWrite`, `schemaAdmin`, `build`, `stageImport`, `stageExport`,
`workbenchWrite` and `sessionAdmin` (now `stage.export`, `session.admin`…); a gateway 6.0 doesn't start with the old
names in its configuration.

The schemas are read again every 5 seconds (every 60 while the events of the gateway arrive): one added, removed or
reloaded shows without reloading the page, and a new version that didn't start shows ⚠ with its reason while the
previous one serves. A change made by someone else is announced with who made it and **Refresh**
([Sessions](Connections.md#sessions)).

## The schema tab {#the-schema-tab}

A click on a schema opens **Schema name**: a toolbar with the **View**, the **Stage** and the commands, then its
**About**, its **History**, and the **Last commands**.

**View** and **Stage** (data-gateway 6.0) choose what this session works with in the schema: one of the roles of λORM
of the credential there (`view.role`, by name; the first one when none is chosen) and a stage of that role (its first
one by default). The choice is kept in the session of the IDE and applies to everything it asks of the schema: the
queries, the domain, the commands. Choosing one reads the tree of the schema again, as that role sees it, and the
explorer shows it next to the schema (`crm.company · default`). See
[choosing the view and the role](../schema/Roles.md) and [roles](../data-gateway/Security.md#roles).

The commands are icons; the pointer over one says what it does. A command the credential can't run is disabled.

| Command | What it does | Before running |
| --- | --- | --- |
| **fetch** | compares the model with the databases of the stage | runs at once: `No differences: the databases are in step with the model` |
| **export** | the data of the stage, to download (`northwind-default.json`, **Download**) | runs at once |
| **export → data/** | the data of the stage, to `data/` of the workspace | runs at once |
| **import…** | an export file into the stage | asks for the file, then shows the rows it will write |
| **push…** | applies the model to the databases (creates and alters tables) | shows the sentences, by source, and those that can lose data (data-gateway 4.1.0) |
| **pull…** | brings the databases into the model | shows how `lambdaORM.yaml` will change |
| **drop…** | removes the tables of the stage | shows the sentences; you type the name of the stage to confirm |
| **introspect…** | creates an entity from a data file | asks for the file and the entity, then shows how `lambdaORM.yaml` will change |
| **incorporate…** | creates an entity from a data file and imports its rows | asks for the file and the entity, then shows the change and the rows |
| **build…** | generates the code of the domain ([below](#source-code)) | the language and what it generates |
| **migrations** | the history of the migrations of the stage (data-gateway 4.1.0): version, source, applied or undone, when and who; **go back here** on an applied version runs **migrate** | runs at once |
| **migrate…** | goes back to a version: the undo of each later migration | shows the sentences of the undo, by migration |
| **seed…** | inserts the rows of the seed files of the stage that are not there yet (data-gateway 4.1.0) | shows its files |
| **test** | runs the tests of the functions of the projects of the application (IDE 1.8.0): each function on each dialect, **passed** or **failed** with its error ([Application](Application.md#tests)) | runs at once |
| **version** | the versions of λORM in the gateway | runs at once |

To run a command that shows first what it will do:

1. Choose the **Stage** (and the **View**, when the credential has several roles there).
2. Click the command (and, for import, introspect and incorporate, choose the file and **See what it will do**).
3. Read the preview: the sentences by source, the change of `lambdaORM.yaml` (`+3 −0 lines`) or the rows of each
   entity. Push and drop have **go on after a sentence fails (tryAllCan)**; drop asks for the name of the stage. When
   push or migrate would change something that can lose data, the preview lists it and runs only after **apply also the
   changes that can lose data** is checked.
4. **Run push** (red) runs exactly that; **Cancel** doesn't.

Each command runs as a job: its state (**running**, **done**, **failed**) and its result show under it, and **Last
commands** lists them with the stage, the credential and when (a click shows one again).

![The preview of push](images/ide-schema-push.png)

**About** has the **Name**, **Description** and **Version** of the schema (the keys at the top of its
`lambdaORM.yaml`), with **Edit** and, with `schema.admin`, **Remove** ([below](#new-schema-remove-a-schema)).

## History {#history}

The **History** of the schema tab (folded) lists its changes, the newest first: **When**, **Who** (the credential and
its client: the IDE, the CLI, the gateway) and **What** (`schema set`, `ddl push`…). A click on a change shows its
**Changes** (`+` added, `-` removed, `~` replaced), the element **Before** and **After**, and the files of DDL a push
wrote. **Older changes** reads more. Each entity has its own in its **History** tab ([Entities](Entities.md#history)).
The gateway keeps it since data-gateway 4.1.0.

![The history of a schema](images/ide-schema-history.png)

## The YAML {#the-yaml}

**infrastructure → out → config** has the `lambdaORM.yaml` of the schema and the file of each project of its
application (`projects/crm.yaml`, data-gateway 8.0). The `lambdaORM.yaml` opens in an editor that checks it while you
type (`3 errors`, `2 warnings`, `Valid`), with the suggestions of its schema and, over a name, its help
([The help of the editor](Application.md#the-help-of-the-editor)); the file of a project is edited the same way. **Edit**, then **Save** (Ctrl+S): `Saved: the gateway
reloads the schema`; **Cancel** drops the changes. A schema with errors is not saved. The secrets are never shown: the
connections are in the variables ([below](#variables)).

If someone else saved a new version while you were editing, both are shown side by side, **On the gateway** and
**Yours**, with who changed it and when: **Save mine over it**, or **Take the one on the gateway**.

![The YAML of the schema](images/ide-schema-yaml.png)

Since IDE 1.9.0 an editor of YAML fills the tab down to the bottom of the window (one scroll, the editor's), and has a
toolbar above it:

| Button | Does |
| --- | --- |
| **Expand all**, **Collapse all** | unfolds or folds every block |
| **1** to **5** | collapses to that level |
| **Undo**, **Redo** (Ctrl+Z, Ctrl+Y) | while it is edited |
| **Find / replace** (Ctrl+F) | only find, when it is read only |
| **Copy all** | copies the whole text |
| **Line numbers** | shows or hides them |
| **Overview** | the whole text in small on the right, as the outline of a diagram |
| **Wrap long lines** | wraps them, or not |
| **Format** (Shift+Alt+F) | while it is edited: writes it well, keeping its comments |

## Forms {#forms}

Each element of the schema has its own form, in its own tab: an entity, an enum, a source, a mapping, a stage, a view, a
role. It opens read only, with **Edit** → **Save** or **Cancel**; **Rename**; **Remove** (it says first what uses it:
`Customers is used by: …`); **Help**, which opens the page of this wiki about that element, in the language of the IDE.
The **+** of **Entities**, **Enums**, **Sources**, **Mappings**, **Stages**, **Views** and the **Roles** of a view in
the explorer opens a new one (`New in Entities`). Saving changes only that element, and keeps the comments of the file. If someone else changed
the element meanwhile, the form says who and shows what it has now.

| Form | Fields |
| --- | --- |
| **Entity** | extends, abstract, view, primaryKey, uniqueKey; then the tabs **Properties** (name, type, length, required, autoIncrement, default, enum, expressions), **Relations** (name, type, from, entity, to, target, weak), **Indexes** (name, fields) and **Constraints** (message, condition), each with how many it has |
| **Enum** | two tabs: **Config** (first), its YAML with its description, and **List (n)**, its description (a field as wide as the form) and then its values (name, value, description) |
| **Source** | dialect (PostgreSQL, MySQL, MariaDB, SqlServer, Oracle, MongoDB, SQLjs, Http, Grpc), mapping, connection: a form by dialect, a variable (`${NORTHWIND_DB}`) or its JSON, and **Test** ([Sources](Sources.md#the-connection)) |
| **Mapping** | extends (one mapping, or several separated by commas); the name of each entity in the database |
| **Stage** | its sources in order, each with a condition: the first whose condition is true takes the sentence; a last one without condition takes the rest |
| **View** | pii (mask, hash, exclude); its entities and properties ([below](#views-and-roles)) |
| **Role** | extends (another role of the view); what it reads and writes of each entity and property ([below](#views-and-roles)) |

![The form of an entity](images/ide-schema-entity.png)

The **expressions** of a property (`readExp`, `writeExp`, `readValue`, `writeValue`) and the **condition** of a
constraint are edited under their table, each in an editor with the properties of the entity and the functions as
suggestions ([Entities](Entities.md#properties)).

In a stage, ✎ edits the condition of a source in its own dialog: an expression (`entity.in(["Products","Orders"]) &&
read`) with suggestions (Ctrl+Space), checked by the gateway while you type, and the **Variables of the sentence** to
insert with a click; **Apply** keeps it. ↑ and ↓ change the order of the sources, × takes one out, **Add source** adds
one.

![A stage](images/ide-schema-stage.png)

**application** opens as YAML, read only until **Edit**; its projects and their elements, with a form each, are in the
tree ([Application](Application.md)).

## Mappings {#mappings}

A click on a mapping in **infrastructure → out → mappings** opens its view, in three tabs, each with its icon:

- **Config** (first, and where it opens): the mapping as the `lambdaORM.yaml` has it, in YAML. **Edit** edits it right
  there, and **Save** saves it with the version read; its name stays (it is renamed from the tree).
- **List (n)** (before IDE 1.9.0, **Entities**): its entities, each with its table and, unfolded, its properties with
  their columns and their type in the database; a filter (`Filter: entity, table, property, column`).
- **Diagram**: its tables; each box says the entity and its table, each row the property and its column.

On **List** and **Diagram**, **Edit** opens its [form](#forms).

## Views and roles {#views-and-roles}

**infrastructure → in → views** lists the [views](../schema/Views.md) of the schema, each one with its **Entities** (as the
view lists them: a name, a pattern with `*`, `+ childs`, `· filter`) and its **Roles**
([roles](../schema/Roles.md)). A click on the name of a view or of a role opens its form; its chevron unfolds it.

Since IDE 1.9.0 the form of a view and the one of a role have three tabs, each with its icon, and open on the first:
**Config**, **List (n)** (it was **Entities (n)**) and **Diagram**. **Edit** edits on the tab it is on: the YAML, the
list or the diagram.

- **Config**: the view or the role in YAML, as it is being edited; its name stays (it is renamed from the tree).
- **List (n)**: its entities: **name**, then a view **childs** and **filter**, a role **read**, **write**,
  **readExp** and **writeExp**, and **Fields** (`all its fields`, or those it has). **Add an entity** takes a name of
  the domain or a pattern (`Customer*`).
- **Diagram**: the entities of the view or the role as boxes, with a check on each property (the ones it has); the
  **+** of a box adds its related entities (in a view, its childs at once), its **×** takes it out; **Add an entity**
  adds one of the domain. It fills the tab down to its bottom. The entities that a pattern (`Case*`) or the `childs` of
  another bring are drawn too, with a dashed border and what brings them in their header; only a pattern that finds
  no entity is listed apart. The rows show no types: a property has `readExp` next to it when it has one, and the
  header of each entity says what the view or the role says of it: a role `write`, `readExp`, `writeExp`; a view
  `filter`.

A click on an entity (its header, its row) or on a property shows it on the right, in a property grid (**What is
chosen**): **»** folds it, **«** opens it again, and its left edge is dragged to resize it (or the arrows, on the edge).
What it has:

| | An entity | A property |
| --- | --- | --- |
| **View** | **childs**, **filter** (an expression on `p`); its **Fields**; **+ childs (n)**; **Take it out of the view** | **included**; when included, **readExp** (a mask); when not, **default** (what an insert writes); a property that is not of the domain is **new**: its **type**, **length**, **description** and **readExp** (computed from the others), with **Remove** |
| **Role** | **read**, **write**, **readExp**, **writeExp** (the rows it reads and writes); its **Fields**; **+ childs (n)**; **Take it out of the role** | **it sees it**, **read**, **write**, **readExp** (the mask of this role, implies read), **writeExp** (the rows in which it writes it, implies write) |

The **Fields** of an entity have a check each, and **all its fields**; a click on a field shows it. In a view, **New
property** under them adds one that is not of the domain. Everything is read only until **Edit**; **Save** changes only that view or role. The `readExp` and `writeExp` of a property of a
role need λORM 5 (data-gateway 6.0).

## The diagram of a stage

The ◇ of a stage in the explorer (**infrastructure → out → stages**) opens **Stage name**: the **Data Gateway** and, under it, each source of the stage in
its order, with its dialect, its mapping and the tables that live in it (named by its mapping), and the tables whose
reads or writes it takes while they live in another source (a replica for reading). A click on the arrow of a source
shows its condition below, in the colours of the editor; an entity that no source takes is told above the drawing.

Its bar: the **select** and **move** tools, the zoom and **fit**, the **outline**, **Find an entity** (with autocomplete;
`*` and `+` filter, as in [Diagrams](Diagrams.md#in-a-diagram)), **show** (the tables of each source, or only the name
of each source), the gateway on top or on the left, and **lay out again**. The boxes are dragged where
you want them (several selected at once). **Save** keeps it, as it was left, in the [workbench](Projects.md) (the first
time it asks for a name, a description and a folder; **Save as…** makes a copy); the ◇ of its stage then opens the one
saved. It needs data-gateway 4.1.0 or later.

![The diagram of a stage](images/ide-stage-diagram.png)

## Variables (.env) {#variables}

**infrastructure → out → variables (.env)**: the variables of the `.env` of the workspace, each one **defined** or **not in
.env**, and where it is used. Their values are never shown. With `infrastructure.write`, **New value** and **Set**, **Remove**,
and **Add** a new one; changing them reloads the schema. A variable may also come from the configuration or the
environment of the gateway.

![Variables](images/ide-schema-variables.png)

## State

**infrastructure → in → state → data** lists the files of `data/` of the workspace (the exports saved there, the data of the stages): each
one opens read only, with the colours of its type.

## Source code {#source-code}

**infrastructure → in → source code** lists the code generated from the domain, a node for each code in `src/`, named
by its language and, for a build of the gateway, its folder (`TypeScript · node`); its files open read only.
Each node has ⤓ **Download as .zip**, ↻ **Build again** and 🗑 **Delete** (asked first: its files go, the repositories
written by hand too).

**build** (the </> of **source code**, or **build…** in the schema tab; with `sourceCode.write`) asks:

- the language: `node`, the code for the [Node.js client](../clients/node/index.md) (the other languages: `dgw build
  -l`);
- **What it generates**: the **model** (`-m`, rewritten) and the **repositories** (`-r`; one already there stays), at
  least one;
- then **Download .zip**, or **Write in src/ of the workspace**, which lists the files created and updated.

## New schema, remove a schema {#new-schema-remove-a-schema}

With `schema.admin`, **New schema** (in the head of **Schemas**): its **Route** (`sales/v1`), **Name** and
**Description**, starting from **an empty schema** or **a copy of** another one: `Schema sales/v1 created: it starts in
a moment`. A gateway whose schema is at the root (`/`) serves only that one.

**Remove** in the **About** of a schema (or the 🗑 of a schema that didn't start) removes it, after typing its route:
its workspace goes to `.trash` of the volume, nothing is deleted, and its tabs close.
