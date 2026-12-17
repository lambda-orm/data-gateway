# Sources {#sources}

**Since IDE 1.8.0, with data-gateway 6.1.0.** Each source of the schema has a view, like a connection in a database
IDE: its form, the stages that send entities to it, and the diagram of its database, compared with the model, from
where its tables are created, brought into the schema or dropped. A click on a source in the
[explorer](Explorer.md) opens it in its own tab.

Its header has the name of the source and its schema, and two tabs: **Information** and **Diagram**. The tab, the stage
and **Physical**/**Logical** are kept with the tab.

## Information

Its [form](Administration.md#forms), with **Help**, **Rename**, **Remove** and **Edit** (`infrastructure.write`), and
**Where it is**: each stage that has the source, the condition of its rule there (empty: it takes the rest) and how
many entities it receives. A source in no stage says so: no rule sends it entities.

### The connection {#the-connection}

Since the IDE 1.14.0, creating or editing a source (**Edit**, or the **+** of **sources**) edits its connection as a
database IDE does, in one of three ways:

| Mode | What it has |
| --- | --- |
| **Form** | the fields of its dialect: host, port (the default of the dialect: 5432, 3306, 1433, 1521, 27017), database, user, password and its options; for MongoDB its parts make the url (also `mongodb+srv`); for SQLjs the file; for Http and Grpc the url, the proto and the service. What the form doesn't know stays in **Extra parameters (JSON)** |
| **Variable** | a variable of the `.env` of the workspace (`${ORM_TPCH_CNX}`): its name, whether it is defined, and **Set its value** with the form of the dialect (**Save in the .env**) |
| **JSON** | the connection as it is: an object, or `${VARIABLE}` |

![The connection of a source](images/ide-source-connection.png)

- **A password written in the form** is noticed: it would go to `lambdaORM.yaml` as it is. **Keep in a variable**
  writes the connection in the `.env` (a name like `ORM_MAIN_CNX` is suggested) and leaves `${NAME}` in the source.
- **Test** asks the gateway to open the connection and says in how many ms (`Connected in 12 ms`), or why not
  (`Failed after 30 ms: …`). On a source saved as the schema serves it, it opens that one; on a connection being edited,
  it opens it once without saving it. It needs data-gateway ≥ 9.7 and `infrastructure.write`; with an older gateway it
  is disabled and says so.
- **A variable that is not in the `.env`** is a warning (`not defined in the .env`), unless Test connects: then the
  gateway has it from its environment, as in a container, and the IDE says so (`ORM_TPCH_CNX not in the .env: the
  gateway has it from its environment`) (IDE 1.15.0).

## Diagram

The entities the chosen stage sends to the source (**Stage**, when it is in several), drawn as in the
[diagrams](Diagrams.md), and exported as `<source>-diagram`:

- **Physical**: each box is a table, with its columns and their native type (`varchar(80)`, `numeric(10,2)`,
  `timestamptz(3)`) when the mapping has it; the search finds a table by its name or by its entity's.
- **Logical**: the entities, with their properties and λORM's types.

A double click on a box opens its entity. A source of dialect `Http` or `Grpc` is an API, without tables: its diagram
shows its entities, and **Compare**, **push**, **pull**, **drop** and **incorporate** are not there.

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

### push {#push}

**push…** (`ddl`) creates or alters in the database of this source what the model has. Its preview has the
sentences by entity: each entity can be left out, and the preview is asked again for the ones chosen, so what runs is
what it shows. A sentence that can lose data is marked ⚠ and needs to be allowed (`destructive`). push doesn't
remove what is only in the database.

### pull {#pull}

**pull…** (`config.write`) brings the database into the schema, in three steps (it compares first, if it wasn't); since
IDE 1.9.0 it shows the schema of the database it reads (`Database schema: public`, λORM 6.1.0):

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
   by hand ([Administration](Administration.md#the-diagram-of-a-stage)).

### drop and incorporate {#drop}

**drop…** (`ddl`) drops the tables of this source, with the foreign keys the database has: its preview, and the name
of the source typed to confirm. **incorporate…** (`config.write`, `ddl`, `stage.import`) reads a JSON file of data,
its entities into the schema of this source, its tables created and its rows imported, with its preview.

Each command shows its job under the toolbar (running, done, failed) and, when it ends, compares again if there was a
comparison.
