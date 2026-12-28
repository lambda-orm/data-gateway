# Sources {#sources}

Each source of the schema has a view, like a connection in a database IDE: its connection, its tables, the diagram of
its database compared with the model, and the actions that create its tables, bring them into the schema or drop them. A
click on a source in the [explorer](Explorer.md) opens it in its own tab.

A new one is added with a [wizard](SourceWizard.md): from a product λORM knows, any other database or a REST API.

| Tab | What it has |
| --- | --- |
| [**Information**](#information) | what it is, and where it is |
| [**Connection**](#the-connection) | how it connects, and **Test** |
| [**List (n)**](#list) | its entities, with their tables and columns |
| [**Diagram**](#diagram) | the same, drawn, and compared with the database |
| [**Actions**](#actions) | what is run on its database |

**Edit** of the bar edits the tab it is on. The tab, the stage and **Physical**/**Logical** are kept.

## Information

Its **Name**, its dialect, its **mapping** and its **Description**, and **Where it is**: each stage that has the source, the
condition of its rule there (empty: it takes the rest) and how many entities it receives. A source in no stage says so:
no rule sends it entities.

![A source](images/ide-source-information.png)

## Connection {#the-connection}

It is edited as in a database IDE, in one of three ways:

| Mode | What it has |
| --- | --- |
| **Form** | the fields of its dialect: host, port (the default of the dialect: 5432, 3306, 1433, 1521, 27017), database, user, password and its options; for MongoDB its parts make the url (also `mongodb+srv`); for SQLjs the file; for Http, Grpc and Mcp the url, and what each one needs. The button **${ }** of a field takes it from a variable. What the form doesn't know stays in **Extra parameters (JSON)** |
| **Variable** | a variable of the `.env` of the workspace (`${ORM_TPCH_CNX}`): its name, whether it is defined, and **Set its value** with the form of the dialect (**Save in the .env**) |
| **JSON** | the connection as it is: an object, or `${VARIABLE}` |

![The connection of a source](images/ide-source-connection.png)

- **A password written in the form** is noticed: it would go to `lambdaORM.yaml` as it is. **Keep in a variable**
  writes the connection in the `.env` (a name like `ORM_MAIN_CNX` is suggested) and leaves `${NAME}` in the source.
- **Test** asks the gateway to open the connection and says in how many ms (`Connected in 12 ms`), or why not
  (`Failed after 30 ms: …`). On a source saved as the schema serves it, it opens that one; on a connection being edited,
  it opens it once without saving it. It needs `infrastructure.write`.
- **A variable that is not in the `.env`** is a warning (`not defined in the .env`), unless Test connects: then the
  gateway has it from its environment, as in a container, and the IDE says so (`ORM_TPCH_CNX not in the .env: the
  gateway has it from its environment`).

**A source without a connection** <span id="disconnected"></span>is *disconnected*: the wizard can leave it so, to
complete it later. Its entities can be modelled, planned and drawn; no command runs on its database, nor any query on
its entities. The explorer marks it, and its view says so until its connection is completed here.

![A disconnected source](images/ide-source-disconnected.png)

## List {#list}

The entities the chosen stage sends to the source (**Stage** is asked when it is in several), each with its table and,
unfolded, its columns: the same grid as a [mapping](Administration.md#mappings). Edited, entities and properties are
also taken out of the schema, and properties added. **List** and **Diagram** edit the same draft, and one **Save** writes
it.

## Diagram

The same entities, drawn as in the [diagrams](Diagrams.md), with its tools in the [bar](index.md#the-bar):

- **Physical**: each box is a table, with its columns and their native type (`varchar(80)`, `numeric(10,2)`,
  `timestamptz(3)`) when the mapping has it; the search finds a table by its name or by its entity's.
- **Logical**: the entities, with their properties and λORM's types.

Edited, its model is changed on the drawing: entities and properties are taken out, and a property is added from a column
the table has, or by hand; what is chosen is on the right.

![The diagram of a source](images/ide-source-diagram.png)

A double click on a box opens its entity. A source of dialect `Http`, `Grpc` or `Mcp` is an API, without tables: its diagram
shows its entities, and **Compare**, **push**, **pull**, **drop** and **incorporate** (its tab **Actions**) are not there.

### Compare {#compare}

**Compare** (`read`) asks the gateway for λORM's `fetch` on this source alone (the other sources of the stage are not
read) and marks what differs from the model:

| Mark | Where | Means |
| --- | --- | --- |
| **⊖** (dashed box) | an entity | its table is not in the database |
| **△** | an entity | its table differs: columns, keys, foreign keys or indexes; what differs on hover |
| **⊖** | a property | its column is not in the database |
| **△** | a property | its column differs; on hover, both values (`string(80) in the database, string(60) in the model`) |

The summary next to the button counts them, **⊖ missing · ⊕ only in the database · △ differ**, with the time of the
comparison (**✓ in step** when nothing differs). The tables of the database the model doesn't have are listed under
the diagram (**Only in the database**); the columns a table has and the model doesn't, on hover of its box. When the
schema changes, the comparison says it is stale: **Compare again**.

## Actions {#actions}

What is run on the database of this source alone (on all those of a stage, they are in the
[stage](Administration.md#stages)). Each action is a button with what it does; what it asks and what it answers show
under it.

| Action | What it does |
| --- | --- |
| **Entities from a database** | the [wizard](SourceWizard.md) on this source: chooses tables of its database and adds their entities to the schema |
| [**Compare**](#compare) | what differs between the model and the database |
| [**push…**](#push) | creates and alters its tables |
| [**pull…**](#pull) | brings its tables into the schema, and takes out what is gone |
| [**drop…**](#drop) | drops its tables |
| [**introspect…**, **incorporate…**](#drop) | an entity from a data file |
| **backup** | starts a backup and shows how it goes; where they go is said in the tab Backups |
| **restore…** | lists its whole backups: one is chosen, and the source it is restored in |

### push {#push}

**push…** (`ddl`) creates or alters in the database of this source what the model has. Its preview has the
sentences by entity: each entity can be left out, and the preview is asked again for the ones chosen, so what runs is
what it shows. A sentence that can lose data is marked ⚠ and needs to be allowed (`destructive`). push doesn't
remove what is only in the database.

### pull {#pull}

**pull…** (`config.write`) brings the database into the schema, in three steps (it compares first, if it wasn't), and says
the schema of the database it reads (`Database schema: public`):

1. **Entities**: the tables of the database and the entities of the source, by their state: **new** (only in the
   database), **differs**, **only in the schema** and, with **Show also what matches**, **equal**; a filter by name.
   The new ones and the ones that differ are chosen; one only in the schema, chosen, is taken out of the model.
2. **Properties**: of each entity chosen, its columns: **new**, **differs**, or **gone from the database** (its
   property). Each one can be left out; a new entity and a new column can be given another name than λORM's
   (`legacy_notes` → `Notes`, `tax_id` → `vat`), and **Prefix of the tables** is left out of the name of a new entity
   (`cmn_regions` → `Regions`). A column gone from the database, chosen, takes its property out of the model; left out,
   the property stays. Without columns to choose, this step is skipped.
3. **Review**: the diff of the `lambdaORM.yaml` it will write (keeping its comments). When the rule of the source in
   the stage is `entity.in([...])`, **Add the new entities to the rule** puts them in it; another condition is changed
   by hand ([Administration](Administration.md#stages)).

### drop, introspect and incorporate {#drop}

**drop…** (`ddl`) drops the tables of this source, with the foreign keys the database has: its preview, and the name
of the source typed to confirm.

**introspect…** (`config.write`) creates an entity from a data file (JSON): asks for the file and the entity, then shows how
`lambdaORM.yaml` will change. **incorporate…** (`config.write`, `ddl`, `stage.import`) reads a JSON file of data,
its entities into the schema of this source, its tables created and its rows imported, with its preview.

Each command shows its job under its button (running, done, failed) and, when it ends, compares again if there was a
comparison.

## Backups {#backups}

The copies of this source, of the engines λORM can copy, where the source says. **Destination…** says it
(gateway and IDE 9.47.0 and 1.47.0): one of the [storages of the gateway](Administration.md#storages), one of its paths (or the storage itself) and,
optionally, a folder inside. How the storage is reached is only said in the administration. It is written in the source, beside
its connection, and needs `infrastructure.write`. A source that already had a destination of its own keeps it until a storage is
chosen. **Back up now** starts a backup, and its row says how it goes: its tables, rows and size.

(gateway 9.48.0) **Destination…** also says whether the backups of this source are encrypted: as the storage and its path do, or always or never for
this source. **Encrypt** starts as said there and can be changed in each backup, unless the storage only keeps encrypted ones. **Compression** works the
same way. The list says of each backup who asked for it, how long it took without its pauses, its compression, its encryption and the reference of the keys that open it. Restoring an encrypted one asks for its private key, which is used only for that. One that somebody changed says so and isn't restored.

| Button | What it does |
| --- | --- |
| **Stop** | stops it and keeps the tables it finished; **Resume** goes on. What it copies then is no longer of the same instant, and it says so |
| **Cancel** | stops it and deletes what it wrote |
| **Restore…** | in this source, or in another one of the same dialect. If it already has any of the tables it doesn't start, unless **Replace the tables it already has** (`destructive`) |
| **Delete…** | deletes it from where it is kept (`destructive`) |

The tab **Backups** of a [stage](Administration.md#stages) does it for all its sources at once: they start together with the
same id, and are stopped, resumed, cancelled and deleted together. Each source is restored from its own tab.

It needs the action `backup`, and `restore` to restore. They run in the gateway: the page can be closed.

## Remove a source {#remove-a-source}

**Remove** asks what goes with it, with a check for each part and what it has: its **views and roles**, its **projects**
(their files too), its **entities** and its **mapping**. Only what nothing else uses is offered: a mapping of two
sources, or a project that also works with other entities, stays, and it is said. The entities take their views with
them: a view can't name an entity that is not there. The rules of the source in the stages always go; the database is
not touched. It is from the gateway 9.40.0 and the IDE 1.40.0.
