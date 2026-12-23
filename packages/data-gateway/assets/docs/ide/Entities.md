# Entities

Each entity of the domain has a view, like a table in a database IDE: its properties, its relations, its keys, its
constraints, its rows, its diagram and the history of its changes. A click on its row in the [explorer](Explorer.md)
opens it in its own tab; a link to another entity (a relation, a reference) opens that one.

Its header has the name of the entity, its schema and **Query**, which opens a query tab with `Entity.page(1, 10)` (not on
an abstract entity). The rest is in the [bar](index.md#the-bar), with `domain.write`: **Edit** opens its
[form](Administration.md#forms), already in edit (**Cancel** or **Save** come back to this view); **Rename**; **Delete** says
what uses the entity and, confirmed, removes it from the schema. **Export** saves its definition (YAML) or its rows.

Its tabs: **Information**, **Properties (n)**, **Relations (n)**, **Keys and indexes**, **Constraints (n)**, **Data**,
**Diagram** and **History** (an abstract entity: **Extended by (n)** in place of **Data**).

## Information {#information}

Its description, its **Kind** (an entity, abstract, a view, the ones it extends), its schema, its primary and unique keys,
how many properties, relations, indexes and constraints it has, and **Referenced by**: the entities with a relation to
this one, each a link.

## Abstract entities and what an entity inherits {#abstract}

An abstract entity is the base other entities extend (`extends: Audited`, or several bases: `extends: [Audited,
Located]`): its properties and relations reach them. It is seen with only `read`.

- **In the explorer** it is in **Abstracts**, and its view is the one of an entity, with
  the tab **Extended by (n)**: every entity that extends it, also through another abstract one (`Areas → LocatedCatalog
  → Located`), with the base each one extends; a click opens its view.
- **An entity that extends** says the base in its **Information** (a click opens it), and its **Properties** and **Relations** have the column **Inherited** with where each one comes from.
- **In its form**, the inherited properties and relations are apart, by the base that declares them, read only, with a
  link to that base (opened in a tab of its own, keeping what is being edited); an own one that redefines an inherited
  one says so.
- **In the diagrams** an abstract entity is drawn apart: a dashed border, a header of its own colour and its name in
  italics with «abstract»; an inheritance is a dashed line ([Diagrams](Diagrams.md)).

## Properties

**Order of the fields** shows them alphabetically (at first) or **as in the entity**, the order in which it declares them (in
some engines the order of the columns matters for performance); **#** is always the declared one.

| Column | What it is |
| --- | --- |
| **#** | its position, as declared |
| **Name** | in bold, the primary key |
| **Type** | `string`, `integer`, `decimal`, `dateTime`…, or the enum it takes its values from (`Status (enum)`) |
| **Length** | of a string |
| **Required** | ✓ when it can't be null |
| **PK** | ✓ in the primary key (`U` when it is also in the unique key) |
| **Auto** | ✓ when the database gives its value |
| **Default** | its default value |
| **References** | for a foreign key, the entity and the property it references: a link to that entity |
| **Expressions** | **ƒ Expression** when it has expressions or constraints use it |

![Properties](images/ide-entity-properties.png)

A click on **ƒ Expression** shows, under the table, the expressions of that property in the colours of the editor,
each with what it does, and the constraints whose condition uses it:

| Expression | What it does |
| --- | --- |
| `readExp` | replaces the column when reading: λORM translates it into the query (`mask(email)`) |
| `writeExp` | meant for what is written in the column (λORM doesn't apply it yet: use `writeValue`) |
| `readValue` | transforms each value after reading it, in the gateway (`decrypt(email, $DATA_SECRET_KEY)`) |
| `writeValue` | transforms each value before writing it, in the gateway (`encrypt(email, $DATA_SECRET_KEY)`) |

## Relations

**Relations** lists its relations: name, type (`oneToMany`: to one, as an order to its customer; `manyToOne`: to many,
as an order to its lines; `oneToOne`; λORM names them from the side of the other entity), the entity they reach, the
fields they join (**From**, **To**), the cardinality (`N — 1`, `1 — N`) and whether it is weak. **Referenced by** lists
the relations of other entities that reach this one. Each entity is a link to its view. The count of the tab adds
both.

![Relations](images/ide-entity-relations.png)

## Keys and indexes

The primary key, the unique key, and the indexes with their fields.

## Constraints

The conditions λORM checks before each insert and update (after `writeValue`): a condition that is false rejects the
sentence with its message. Each one with its **Message**, its **Condition** in the colours of the editor and the
**Properties it uses**.

## Data

Its rows, 50 per page, **◀ Previous** and **Next ▶**. An abstract entity has no data.

- **Sort** by a column: a click on its header (ascending ▲, descending ▼, none). **Filter** with a condition on `p`
  (`p.price > 18`) and **Apply** (or Enter).
- **Export**, in the bar, saves **the page** or **all the rows** as **CSV**, **JSON** or **XLSX** (`Orders.xlsx`,
  `Orders-page-1.csv`). All of them: every page, with its sort and its filter, up to 100 000 rows, in one read in
  streaming, with the rows read so far and **Cancel**.

With a credential that has `write` and an entity with a primary key, the table is also a **backoffice**:

- **Change a cell:** a double click, the new value, Enter (Escape leaves it). It changes only while the cell still has
  what was read: if someone changed it meanwhile, nothing is changed and the table says so and shows it now. The key,
  what is calculated (`view`, `readExp`) and what is `autoIncrement` are not edited; a value that is not of its type
  (`x` in a number) is not sent.
- **+ Add a row:** a form with the properties of the entity (the required ones marked `*`).
- **✕** at the end of a row deletes it, after showing its key and asking.

Everything goes through the gateway with the credential of the connection: its permissions, its
[view](../data-gateway/Security.md#views) and the audit. Without `write`, the table is read only.

- **Points** (`point`) show as longitude, latitude with **↗** to a map, and are edited in two fields; **vectors**
  (`vector`) show their first numbers and how many (`[0.12, -0.03, 0.5, …] (1536)`), and are written as JSON in the form
  of a row, checked against their dimensions.
- A property that keeps [files](../data-gateway/Configuration.md#files) shows its file: a click
  opens it (a URL of short life); with `write`, **⤒** uploads another, straight to the storage, and **✕** removes it
  from the row.

![Data](images/ide-entity-data.png)

## Diagram {#diagram}

The entity in the centre, with every entity it is related to directly and the names of the relations, read only. A
click on a box centres it; a double click opens a query on it. **View**, in the bar, has:

- **around:** the **neighbours** (at first), **2 levels** or the **whole model**;
- **show** and the **order of the fields**;
- **options**, several at once: the **relation names**, the descriptions, the **related entities** and the **entities it
  extends** (the abstract bases up its chain, never the other entities of the same base);
- **Arrange:** the entity in the centre, or one of the layouts of a [diagram](Diagrams.md#in-a-diagram).

The rest (zoom, outline, filter, export) is as in [Diagrams](Diagrams.md).

![Diagram](images/ide-entity-diagram.png)

## History

With `config.read`: the changes of this entity, the newest first, with **When**, **Who** (the credential and its client: the IDE, the CLI) and **What**.
A click on a change shows its **Changes** (`+` added, `-` removed, `~` replaced) and the entity **Before** and
**After**; **Older changes** reads more. The whole schema has its history too
([Administration](Administration.md#history)).
