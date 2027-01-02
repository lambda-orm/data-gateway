# Workbench

What you keep of a schema, under **workbench** in the [explorer](Explorer.md): projects, folders, queries,
scripts, diagrams, dashboards and [performance tests](PerformanceTests.md). A project is a folder at the top, kept in a file of its own; folders nest to organise what is saved. Keep there the queries you run
again, the diagrams that explain the domain and the [diagrams of the stages](Administration.md#the-diagram-of-a-stage),
each with a name and a description.

## Adding

The **+** of the [bar](index.md#the-bar), under **workbench**, or the **+** of **workbench** or of a folder in the explorer:

| Item | What it asks |
| --- | --- |
| **New project** (in **workbench**) / **New folder** (in a folder): both open the **New folder** dialog | a name, a description and the folder it goes in |
| **New query**, **New script** | a name, a description and the folder; **Create** opens it ([Queries](Queries.md#new)) |
| **New diagram** | a name, a description, the folder and the entities ([Diagrams](Diagrams.md#a-new-diagram)) |
| **New dashboard** | nothing: one named **New dashboard** opens at once, to rename it ([below](#dashboards)) |

Everything saved has **Information** as its first tab: its name, its description, its schema and its dates.

## Dashboards {#dashboards}

A **dashboard** is a page of cards, each one a query and how its result is shown. It runs with the credential of the
connection: its view and its permissions. There are two places for it, with the same editor:

- the **workbench** (**New dashboard**), for who uses the schema;
- a **project of the application** (**+** of the project › **dashboard**), part of the schema with its queries and its
  functions, in its YAML and in its history ([Application](Application.md)). It needs `application.write`.

**Edit** opens it to be changed, and **Save** keeps it as a whole. Without editing it, a card can be run again, seen as
a **table** or **maximized**.

### The page

The page has **12 columns** and as many rows as the cards need. While it is edited, a card is moved by the handle of its
header and sized by its corner, with the mouse or with the arrows of the keyboard; the cards in its way go down, and the
empty room is kept. Its column, row, width and height can also be written in its form. In a narrow window the cards go
one under the other.

### A card

**+ Card** adds one, and ✎ opens its form:

- **Its query**, in the editor of the [queries](Queries.md), with the suggestions of the model, or by the
  [wizard](QueryWizard.md). **Run** (Ctrl+Enter) shows it in the preview.
- **Data (JSON)**: the value of each variable of the query while nothing chooses another.
- **Chart**: how it is shown, the columns of its labels and of its values, and its options.
- **Interaction**: what a click on it chooses ([below](#chained-cards)).
- **Refresh and place**: every how many seconds it runs again, as the dashboard or a time of its own (**by hand**: never
  alone), and where it is. Nothing runs again while its tab isn't seen.

| Shown as | What it takes |
| --- | --- |
| number, gauge | the first value, or the chosen column; with a target and, the gauge, its minimum and maximum |
| table | the rows, all the columns or the chosen ones |
| bars, horizontal bars, lines, areas | a column of labels and one or more of values, or **a series for each** value of a column; stacked, with a target line |
| pie, donut, funnel | a column of labels and one of values; with more than eight parts, the smallest ones go together |
| points | two columns of numbers, a third one for the size and another for the color |
| heatmap | a column of labels, **a series for each** value of another one, and the value |
| treemap | labels and values, grouped by the column of the series |
| radar | an axis for each label, a shape for each series |
| text | what you write, without a query |

A value that is a code is told by its name with **Names of the values**, a line for each column
(`status: 0=open, 1=closed`): in the labels, the series and the tables. What a click chooses is still the code.

### Chained cards {#chained-cards}

A click on a row, a bar, a point or a slice can give a value to the other cards. In **Interaction** of the card that is
clicked, choose the **variable** and the **column** its value comes from. Every card whose query uses that variable runs
again, and only those:

```ts
// the card Countries: a click gives country
Customers.map(p => ({ country: p.country, total: count(1) }))
// the card Customers: it waits for a country
Customers.filter(p => p.country == country).map(p => ({ id: p.id, name: p.name }))
```

A chain can go on: Customers can choose the `customerId` of a third card. What is chosen shows over the page; a click on
the same mark, or its ×, takes it out, with what was chosen after it. A card that needs a value nobody has chosen says
so; with a value in its **Data**, it starts with that one.

### Filters

**Filters** adds variables that are chosen over the page: a text, a number, a date, yes / no, or a list, whose options are
written or read by a query. Each one runs again the cards that use it.

### In YAML

```yaml
- name: sales
  type: dashboard
  refresh: 60
  variables:
    - { name: year, label: Year, type: number, value: 2026 }
  cards:
    - id: countries
      title: Countries
      form: bar
      query: "Customers.map(p => ({ country: p.country, total: count(1) }))"
      at: { x: 0, y: 0, w: 6, h: 7 }
      emits: [{ variable: country, column: country }]
    - id: customers
      title: Customers
      form: table
      refresh: 10
      query: "Customers.filter(p => p.country == country).map(p => ({ id: p.id, name: p.name }))"
      at: { x: 6, y: 0, w: 6, h: 7 }
```

## Saving a query

**save** (Ctrl+S) saves it in place; one that has no name yet (opened from an entity, or by the wizard) is asked for a
**Name**, a **Description** and a **Folder**. **save as…** saves a copy with another name, and **save all** every tab with
changes. What is saved: the query or the script, the data,
the options and, when the [wizard](QueryWizard.md) wrote it, the wizard.

![Save the query](images/ide-save-query.png)

- A **•** in the tab marks changes not saved.
- Opening a saved query that is already open goes to its tab.

A diagram saves the same way, and **save as…** keeps a copy as another diagram
([Diagrams](Diagrams.md#in-a-diagram)); a diagram of a stage asks the first time for its name, description and folder,
and has **Save as…** too.

## Editing, moving, deleting

Each row has ✎ **Edit** (its name, description and folder) and 🗑 **Delete** (asked first; a folder takes what it
holds). Items are **moved by dragging** them onto a folder or a project of the same schema: queries, diagrams, dashboards and folders. A
project is not dragged, and nothing goes out of the projects. Two items of the same kind can't have the same name in a folder (`There is already one with that name
here.`). The description shows when the pointer is over the item.

## Where it is saved {#where-it-is-saved}

| The credential has | What is saved goes to | Seen by |
| --- | --- | --- |
| `workbench.write` | the `workbench/` folder of the workspace of the schema, in the gateway: `workbench.yaml`, with what is outside of any project and the names of the projects, and a file for each one (`projects/Sales.yaml`) | everyone who uses that schema, from any browser or the desktop app |
| no `workbench.write` | **this browser**, in its storage, apart for each gateway and credential | only this browser on this device, with that credential |

**The performance tests and their reports** (the last 50 of each) go there too, with the gateway 9.41.0 or later; the ones you had in this
browser go up by themselves the first time. With one before, they stay in the browser.

Two people may work in the same project at once. If both save the same item, the second is told that someone else changed it
meanwhile, and the item is read again. What someone else saves shows at once. Files of `workbench/` that can't be read
are listed under the connection, to fix them by hand.

In the browser:

- what one credential saves is not seen with another (only the name of the credential is used for this, never its
  secret);
- it goes if the data of the site is cleared; in a browser that doesn't allow storing (some private windows), the
  explorer says so, and it lasts until the page is closed;
- with `workbench.write` given later, the explorer offers once to **Copy them to the workspace**.

## Export and import

**Export**, in the tab **Actions** of [**Schemas**](Administration.md#the-schemas) or in its bar, downloads everything saved in the schemas of that
connection to a JSON file
(`lambdaorm-workspace-2026-11-23.json`): a backup, or a way to take it to another browser or to someone else. It has neither the definition
of the schemas nor their data.
**Import** reads such a file: **Add to what there is** (an item with the same id is replaced) or **Replace everything**
(only in the browser: in the workspace an import always adds, since it is shared).
