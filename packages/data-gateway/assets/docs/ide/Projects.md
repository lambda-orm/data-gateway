# Workbench

What you keep of a schema, under **workbench** in the [explorer](Explorer.md): projects, folders, queries and
diagrams. A project is a folder at the top; folders nest to organise what is saved. Keep there the queries you run
again, the diagrams that explain the domain and the [diagrams of the stages](Administration.md#the-diagram-of-a-stage),
each with a name and a description.

## Adding

The **+** of **workbench** or of a folder:

| Item | What it asks |
| --- | --- |
| **New project** (in **workbench**) / **New folder** (in a folder): both open the **New folder** dialog | a name, a description and the folder it goes in |
| **New query** | opens a query tab in that folder; its first **Save** asks for its name |
| **New diagram** | a name, a description, the folder and the entities ([Diagrams](Diagrams.md#a-new-diagram)) |
| **New panel** (IDE 1.3.0) | nothing: a panel named **New panel** opens at once (renamed from the explorer) |

## Panels {#panels}

Since IDE 1.3.0. A **panel** is a grid of cards, each a query and how its result is shown: a **number** (its first
value), a **table**, **bars** or **lines** (a column of labels and the columns of the values: none, every numeric one)
or a **pie**. **+ Card** adds one and opens its form (**Title**, **Query**, **Data**, **Shown as**, its columns and
**Wide**, two columns of the grid); **✎** opens it again. **Refresh** runs them all, **Auto-refresh** every 30 s to
15 min; **Save** keeps the panel in the workbench (`<name>.panel.yaml`). The cards run with the credential of the
connection: its view and its permissions.

## Saving a query

**Save** (Ctrl+S) in a query tab: the first time, it asks for a **Name**, a **Description** and a **Folder**; then it
saves in place. **Save as…** saves a copy with another name. What is saved: the mode, the query or the script, the data,
the options and, when the [wizard](QueryWizard.md) wrote it, the wizard.

![Save the query](images/ide-save-query.png)

- A **•** in the tab marks changes not saved; once saved it says **saved**.
- A saved query whose schema is changed in its tab is saved as a new one.
- Opening a saved query that is already open goes to its tab.

A diagram saves with **Save** in its bar, and **Save as…** keeps a copy as another diagram
([Diagrams](Diagrams.md#in-a-diagram)); a diagram of a stage asks the first time for its name, description and folder,
and has **Save as…** too.

## Editing, moving, deleting

Each row has ✎ **Edit** (its name, description and folder) and 🗑 **Delete** (asked first; a folder takes what it
holds). Items are **moved by dragging** them onto a folder, or onto **workbench** to take them to the top, within the
same schema. Two items of the same kind can't have the same name in a folder (`There is already one with that name
here.`). The description shows when the pointer is over the item.

## Where it is saved {#where-it-is-saved}

| The credential has | What is saved goes to | Seen by |
| --- | --- | --- |
| `workbench.write` | the `workbench/` folder of the workspace of the schema, in the gateway: one file per item (`sales/German orders.query.yaml`, `model.diagram.yaml`) | everyone who uses that schema, from any browser or the desktop app |
| no `workbench.write` | **this browser**, in its storage, apart for each gateway and credential | only this browser on this device, with that credential |

Saving in the workspace needs data-gateway ≥ 9.12: the queries, scripts, diagrams and panels of `workbench/` are
read and saved there.

In the workspace, two people saving the same item at once is detected: the second is told that someone else changed it
meanwhile, and the item is read again. What someone else saves shows at once. Files of `workbench/` that can't be read
are listed under the connection, to fix them by hand.

In the browser:

- what one credential saves is not seen with another (only the name of the credential is used for this, never its
  secret);
- it goes if the data of the site is cleared; in a browser that doesn't allow storing (some private windows), the
  explorer says so, and it lasts until the page is closed;
- with `workbench.write` given later, the explorer offers once to **Copy them to the workspace**.

## Export and import

**Export** (in the head of **Schemas**) downloads everything saved with that connection to a JSON file
(`lambdaorm-workspace-2026-11-23.json`): a backup, or a way to take it to another browser or to someone else.
**Import** reads such a file: **Add to what there is** (an item with the same id is replaced) or **Replace everything**
(only in the browser: in the workspace an import always adds, since it is shared).
