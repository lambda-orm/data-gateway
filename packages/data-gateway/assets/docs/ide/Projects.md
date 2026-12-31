# Workbench

What you keep of a schema, under **workbench** in the [explorer](Explorer.md): projects, folders, queries,
scripts, diagrams, panels and [performance tests](PerformanceTests.md). A project is a folder at the top, kept in a file of its own; folders nest to organise what is saved. Keep there the queries you run
again, the diagrams that explain the domain and the [diagrams of the stages](Administration.md#the-diagram-of-a-stage),
each with a name and a description.

## Adding

The **+** of the [bar](index.md#the-bar), under **workbench**, or the **+** of **workbench** or of a folder in the explorer:

| Item | What it asks |
| --- | --- |
| **New project** (in **workbench**) / **New folder** (in a folder): both open the **New folder** dialog | a name, a description and the folder it goes in |
| **New query**, **New script** | a name, a description and the folder; **Create** opens it ([Queries](Queries.md#new)) |
| **New diagram** | a name, a description, the folder and the entities ([Diagrams](Diagrams.md#a-new-diagram)) |
| **New panel** | nothing: a panel named **New panel** opens at once, to rename it |

Everything saved has **Information** as its first tab: its name, its description, its schema and its dates.

## Panels {#panels}

A **panel** is a grid of cards, each a query and how its result is shown: a **number** (its first
value), a **table**, **bars** or **lines** (a column of labels and the columns of the values: none, every numeric one)
or a **pie**. **+ Card** adds one and opens its form (**Title**, **Query**, **Data**, **Shown as**, its columns and
**Wide**, two columns of the grid); **✎** opens it again. **Refresh** runs them all, **Auto-refresh** every 30 s to
15 min; **Save** keeps the panel in the workbench. The cards run with the credential of the
connection: its view and its permissions.

![A panel](images/ide-panel.png)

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
holds). Items are **moved by dragging** them onto a folder or a project of the same schema: queries, diagrams, panels and folders. A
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
