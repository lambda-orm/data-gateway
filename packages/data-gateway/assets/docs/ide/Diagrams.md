# Diagrams

A diagram of the domain draws the chosen entities as boxes, with their properties (the required ones in bold, an
abstract entity in italics), and their relations as lines with their cardinality
(**1 — N**, **1 — 1**); an inheritance is a dashed line with a hollow triangle. Use one to explain a part of the
domain, to see what an entity reaches before writing a query, or to export it for a document. Diagrams are saved in
the [workbench](Projects.md), like the queries.

![A diagram](images/ide-diagram.png)

Each property of a box shows, in this order, **PK** or **FK** when it is a key, the icon of its
type and its name. The icon says the kind of the type (text, number, boolean, date, json, enum, key); the whole type
(`string(80)`, `decimal`) is its tooltip. The [explorer](Explorer.md) shows the properties of an entity the same way.

## A new diagram {#a-new-diagram}

1. The **+** of the [bar](index.md#the-bar) → **New diagram**, or the **+** of a folder of **workbench**.
2. A **Name**, a **Description** and its **Folder**.
3. **The entities**: searched, ticked one by one, or completed with **Add their neighbours** (the entities related to
   the ones ticked); **Clear** unticks them all.
4. **Create** saves it and opens it.

![New diagram](images/ide-new-diagram.png)

## In a diagram

A saved diagram has two tabs: **Information** (its name, description, kind, schema, entities and dates) and **Diagram**. Its
tools are icons in the [bar](index.md#the-bar) of the window, each one with its tooltip:

| Icon | What it does |
| --- | --- |
| **save** (Ctrl+S), **save as…**, **undo** (Ctrl+Z), **redo** (Ctrl+Y) | keep the diagram, or a copy as another diagram (its name and folder); undo and redo its changes: boxes moved, added or removed, its options |
| **select** / **move** | what dragging the background does |
| **zoom out** / **zoom in** | the zoom, with the zoom between them (5 % to 300 %); **fit** shows it all |
| **outline** | the whole drawing small on the right |
| **Filter** | a form with **Filter entities** and **Filter properties**, applied by its **Apply**; the icon is marked while a filter is applied |
| **Entities…** | the entities of the diagram, to tick or untick, as when it was created |
| **remove selected** | takes out the boxes selected |
| **query of the diagram** | a query tab that reads what it shows |
| **View** | **show** (all properties, keys, primary key, or the table name only), the **Order of the fields** (alphabetical, or as in the entity), the options **relation names** and **show descriptions**, and **Arrange** |
| **Export** | save it as PDF, PNG or SVG |
| **Find an entity** | the search box: goes to an entity |

![The filter of a diagram](images/ide-diagram-filter.png)

![The options of a diagram](images/ide-diagram-options.png)

| To | Do |
| --- | --- |
| lay it out | it is laid out when it opens ([ELK](https://eclipse.dev/elk/)); **View** → **Arrange** lays it out again in one of six ways: **Layers, left to right**, **Layers, top to bottom**, **Forces**, **Spread out**, **Tree** or **Grid** (the same one again lays it out anew; the one in use is ticked). A model of hundreds of entities that in layers would be a very tall column opens as a **Grid**, legible, on the entity with most relations; the button that fits it to the window shows the whole |
| move a box or a line | drag it, anywhere (also left of the drawing or above it); a line keeps its ends on the rows of the fields it joins; a double click on a line puts it back |
| select several | Shift or Ctrl and click, or Shift and drag the background (with the **select** tool, dragging the background selects); Ctrl+A all, Esc none; dragging one moves them all |
| add entities | the **+** of a box: its related tables not in the diagram, to tick, then **add**; or **Entities…** |
| remove an entity | its **×**, or select it and Delete (or **remove selected** in the bar) |
| zoom and move | the wheel; drag the background (the **move** tool); **zoom out** and **zoom in**; **fit** shows it all. Choosing a box or a field keeps the zoom: the diagram is fitted again only when the boxes drawn change |
| find an entity | **Find an entity**: typing lists the names that start with it, then those that contain it; ↑ ↓ and Enter, or a click, choose one, and the view goes to its box |
| filter the entities | **Filter** → **Filter entities**, with `*`: `case*` draws only the entities that start with case, `*case*` those that contain it; `+` adds cases (`case*+order*`); **Apply** applies it, empty clears it |
| filter the properties | **Filter** → **Filter properties** (also with `*` and `+`, `*key+name`) leaves in each box only the properties whose name it finds |
| choose the fields of a box | select the box (one): a panel on its right, **Fields of Orders**, ticks the fields the box shows ([below](#the-fields-of-a-box)) |
| see where you are | **outline**: the whole drawing small on the right, with a frame on what the view shows; a click or a drag on it moves the view there |
| open an entity | double click its box: its [view](Entities.md) |
| query its data | **query of the diagram**: a query tab that reads what it shows, from the box selected or the most related one |
| see less | **View** → **show**: all properties, keys (PK and FK), primary key, or the table name only; **relation names** on the lines |
| export it | **Export**: **PDF**, **PNG** or **SVG**, the whole diagram, with the colours of the theme |

How many entities and relations it shows is said at the bottom of the drawing (`entities: 6 · relations: 5`).

A filter that no entity matches says so (`no entity with that name`), with `entities: 0`: change the filter
or empty it.

**save** (Ctrl+S) keeps the entities, the place of every box and line, what it shows, the order of the fields, the names
of the relations, the fields chosen of each box and **show descriptions** (after **Arrange**, the places it left); a **•** in
its tab says it has changes. **Save as…** keeps it as another diagram, with its name and folder. A diagram not
saved yet stays in its tab after a reload.

### The fields of a box {#the-fields-of-a-box}

A box selected (one) in a saved diagram opens a panel on its right, **Fields of Orders** (the ones
its box shows): a check for each field, with the icon of its type, and **all / none**. A field unticked leaves the box;
**Save** keeps that choice with the diagram, by entity. A diagram saved before shows every field. × closes the panel
(as does selecting nothing).

Under its fields, **Relations** lists the relations of the entity (`customer → Customers`, `details → OrderDetails[]`),
each checked when the entity it goes to is in the diagram: checking it adds that entity, unchecking it takes it out.

**Show descriptions** (in **View**, off at first, saved with the diagram) shows the descriptions of the domain: of
the entity, its properties and its relations in that panel, and on hover of the boxes, their rows and the lines.

![The fields of a box](images/ide-diagram-fields.png)

## The diagram of an entity

The **Diagram** tab of an [entity](Entities.md#diagram) draws it in the centre, with every entity it is related to and the
names of the relations, read only. **View** goes to **2 levels** or the **whole model**, and chooses what is drawn: the names
of the relations, its related entities and the entities it extends.

**An abstract entity** is drawn apart in every diagram: a dashed border, a header of its own colour, its
name in italics with «abstract»; the entities that extend it reach it with a dashed line. So it is in the SVG and PNG
exported, in the light and the dark theme.

## The diagram of the domain {#the-diagram-of-the-domain}

**domain** opens in three tabs: **Information**, **Config** (its YAML, read only) and **Diagram**, all the entities of the
domain, drawn on all the room of the tab and fitted to it (again when the room changes, while it is not zoomed nor
moved). Its boxes can be moved, but not saved: a [saved diagram](#a-new-diagram) keeps them. A double click on a box
opens its entity. The rest (search, zoom, show, outline, export) is as in [a diagram](#in-a-diagram).

## The diagram of a view or of a role {#the-diagram-of-a-view-or-of-a-role}

**Diagram** is a tab of the form of a [view or of a role](Administration.md#views-and-roles) (the last one,
after **Information**, **Config** and **List**), as wide as its form and down to the bottom of the
window. It draws the entities of the view or the role, with a check on each
property, and also those that a pattern (`Case*`) or the `childs` of another entity bring: a dashed border and, in
their header, what brings them. Its rows show no types: only `readExp` on a property that has one; the header of each
entity says what the view or the role says of it (a role: `write`, `readExp`, `writeExp`; a view: `filter`).
**Find an entity** goes to its box, keeping the zoom, and shows what the view or the role has of it.

The diagram has the whole tab. A click on an entity or on a property opens, over its right side, the property grid of
what is chosen; its × closes it, and its edge is dragged to resize it. **query of the diagram**, in the bar over the
tabs, opens a new query with the entities it shows.

## The diagram of a stage

Each stage of a schema has a diagram of where its sources take each entity: the gateway, its sources in order and the
tables of each one ([Administration](Administration.md#the-diagram-of-a-stage)). Its entities are found with
**Find an entity**, also with `*` and `+`. It is saved in the workbench like the others, and exported as an image.

## The diagram of the wizard

The [query wizard](QueryWizard.md) uses the same diagram: each box shows what its table reads, its filter and its
order; a click on a box opens the form of that table.
