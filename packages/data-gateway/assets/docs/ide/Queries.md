# Queries

A query tab is where a query of λORM's [language](../queries/Query-Language.md) is written, checked and run against a
schema of the gateway, with its data and options, and its result seen as a tree, a table, JSON or YAML. Each tab has its
own text, data, options and result; switching tabs loses nothing. A tab is opened with the **+** of the
[bar](index.md#the-bar), with **Query** of an [entity](Entities.md), from a saved query, from **query of the diagram** of a
[diagram](Diagrams.md), or by the [query wizard](QueryWizard.md), which writes one from a diagram.

![A query and its result](images/ide-query.png)

## A new query, a new script {#new}

The **+** of the bar has **New query** and **New script**, for the schema of the active tab. Each asks for its **Name**, its
**Description** and its **Folder** of the [workbench](Projects.md), and **Create** opens it. A
[script](../data-gateway/Rest.md#script) is several queries in one transaction; it runs where the schema has scripts
enabled.

Its tab has two tabs: **Information** (its name, its description, its schema, when it was made and changed) and **Query** (or
**Script**). A saved one opens on Information; a query opened from an entity has only its text until it is saved.

## The toolbar

What is done with the query is in the [bar](index.md#the-bar) of the window:

| Control | What it does |
| --- | --- |
| **save** (Ctrl+S), **save as…**, **undo** (Ctrl+Z), **redo** (Ctrl+Y) | keep the query in the [workbench](Projects.md) (a **•** in its tab says it has changes), or a copy with another name; undo and redo the changes of the editor |
| copy | copies the query (or the script) |
| format | puts each clause of the query on its own line ([below](#format)) |
| **wizard** | opens the [query wizard](QueryWizard.md) on this query |
| **View** | the form of the result: tree, table, JSON or YAML |
| **Export** | the text of the query, or its result |
| **Search in the text** | finds in the query; Enter and Shift+Enter go through the matches |

## The editor

The editor knows the domain of the schema and λORM's language:

- **Suggestions** while typing, or with Ctrl+Space:

    | After | It suggests |
    | --- | --- |
    | an entity, `Products.`, or a clause, `….` | the clauses: `filter`, `include`, `map`, `sort`, `page`, `first`, `distinct`, `having`, `insert`, `update`, `delete`…, each with what it does |
    | a variable, `p.` | the properties (with their type, PK, required) and the relations (`→ Categories`) of its entity |
    | a relation to many, `p.details.` | the clauses of a relation (`map`, `filter`, `include`, `first`…) and the members of its entity |
    | a property, `p.name.` | the functions that fit its type (`upper()`, `year()`…), with their documentation |
    | nothing | the variables in scope, the entities and the functions |

- **Errors** marked in the text while typing: half a second after you stop, λORM reads the query in the gateway and
  marks where it fails (`entity Area not found`). It needs `read`.
- **Ctrl+Enter** runs the main action: **run** (or **execute script**).

![Suggestions](images/ide-autocomplete.png)

### Format {#format}

The format button writes each clause on its own line, indented, and splits an include or a map that doesn't fit in 80
columns, one item per line. Formatting twice gives the same text; the strings are kept as they are.

```ts
Orders.filter(p => p.customer.country == 'Germany').include(p => p.customer).page(1, 10)
```

```ts
Orders
	.filter(p => p.customer.country == 'Germany')
	.include(p => p.customer)
	.page(1, 10)
```

## The tabs of the query {#the-tabs}

Under the query, the tabs of a panel: **data**, **options**, **execute** (the one it opens on), **plan**
([Plan](Plan.md)), **trace** when the check **trace** of execute is on ([Trace](Trace.md)), and **history**
([below](#history)). **plan** and **trace** are only of a query, not of a script. The panel folds to its tabs (▾) and its height is
dragged (or set with the arrow keys); the browser remembers both. A • on data or options says it has something.

## Data

The values of the parameters of the query, as a JSON object: in `Orders.filter(p => p.customerId == customer)`,
`customer` is a parameter, and **data** gives it, `{ "customer": "ALFKI" }`. It is folded while it is empty, with its
text on one line; it opens when something fills it. The **parameters** action fills it with the parameters of the
query, each with a value of its type (`0`, `""`, today…), keeping those already there. It is a button of the tab
(not in a script) and needs only `read`.

## Options

The options the query runs with, in groups by what they are for, as a **form** or as **JSON**:

| Option | What it is |
| --- | --- |
| **stage** | where it runs: a stage of the schema. At first, the one of the schema (`default (default)`); choosing another chooses it in the [schema](Administration.md#the-schema-tab) too |
| **view** | what of the domain it sees: one of the views of your roles |
| **role** | what it can read and write in that view: one of your roles in it |
| **max rows** | a read gives at most these rows, and one more is an error; empty, the limit of your role |
| **keep null** / **keep empty** | a read keeps the properties whose value is null / is `""` or `[]` (an include without rows); empty, they are left out |
| **include cache** | how many children of includes of one a read keeps, so as not to read them again (0, none); empty, 200 000 |
| **trace** | **run** gives its trace too: the same as the check next to it |
| **chunk size** | rows per batch of a bulk operation; empty, all at once |
| **try all it can** | go on when a sentence fails; empty, it stops |
| **transactional** | in a transaction, or without one (each sentence commits on its own); empty, λORM decides: a write of an aggregate and a script, yes; a read, no |
| **max connections** | how many connections it takes at once, of all its sources (more read the includes in parallel); empty, those the pools have free |
| **max connections per source** | the same, of each source (1: its includes one after the other) |
| **timeout (ms)** | of a script: it stops after this time |
| **max iterations** | of a script: its loops, all together |
| **rollback** | of a script: what it did is undone when it gives its value, to test it |
| **headers** | pairs of name and value that go with the query (**add a header**) |

An empty field is not sent. Options the form doesn't know are kept as they are in the JSON.

![Options](images/ide-options.png)

**topic** and **chunk**, next to the options, are those of **execute queued**: the topic of the queue, and the rows
per message.

## Execute {#execute}

The tab **execute** has what executes the query in one bar, and under it the [result](#the-result) of the last run:

![The tab Execute](images/ide-query-execute.png)

| Control | What it does | Needs |
| --- | --- | --- |
| **run** (Ctrl+Enter) | runs the query and shows its rows under the bar | `read`, or `write` for a query that writes |
| **execute queued** | sends it to the queue of **topic**, to run later (not available yet: the gateway answers 501) | `queue` |
| **download .jsonl** | [saves to file](#save-to-file): runs the query into one or several JSON Lines files; a query, not a script | as **run** |
| **trace** | a check, off by default: **run** asks for the trace of the query too, and the tab **trace** appears ([Trace](Trace.md)) | as **run** |
| **execute script** | runs the script (the only one there) | `script`, and scripts enabled in the schema |

A button the credential can't use is disabled, and its tooltip says why (`"reader" has no queue permission`). What
λORM does with the query without running it is in the tab [plan](Plan.md).

## Plan {#plan}

**plan** is a tab of the query, between **execute** and **history** (not of a script): what λORM does with the query,
without running it. It has its own page: [Plan](Plan.md).

## Trace {#trace}

**trace** is a tab of the query that appears when the check **trace** of **execute** is on: what λORM did for the
query, as spans with their times. It has its own page: [Trace](Trace.md).

## The result {#the-result}

What **execute** shows under its bar: the status, the operation, its time (in ms, s or min; with a read in streaming, also
the time until the first rows, `first rows 120 ms`), the rows and the size; then four views:

| View | Shows |
| --- | --- |
| **tree** | the result unfolded two levels, each list and object with its size |
| **table** | the rows as a table, when the result is a list of rows; an object in a cell, as JSON |
| **json** / **yaml** | the text, read only, with colours, folding and search |

### How many rows it shows {#rows-to-show}

The views show **the first 20 rows** of a list longer than that. The choice over the
result, next to copy, shows more: **20**, **50**, **100**, **500**, **1,000**, **5,000** or **all**. The
result keeps every row it read: the choice changes only what the views draw.

When the views show fewer rows than the result has, a banner above them says so, with what gives you all of them:

| In the banner | What it does |
| --- | --- |
| `First 20 rows of 5,000` | how many rows the views show, of how many the result has |
| **download all** | downloads every row of the result as **JSON**, **YAML** or **TXT (tab-separated)** |
| **save to file(s)** | runs the query again into one or several JSON Lines files ([below](#save-to-file)), not while it reads |

- The table draws only the rows in sight, so it scrolls through 100 000 rows as through 50. Numbers and dates follow
  the regional format of the [preferences](index.md#the-window) (the value as it came, in its tooltip).
- The tree draws the children of a node only while it is open, 100 at a time (**show N more**).
- **json** and **yaml** are built only when they are chosen. A text too large to show says its size and asks for fewer
  rows (`The text is 24.3 MB: too large to show here. Show fewer rows, use the tree or the table, or export it.`).
- **clear**, next to the size (not while it reads), lets go of the results of the tab kept in the browser: a large read
  takes hundreds of MB until another replaces it. A new run lets go of the previous result when it starts.
- **copy** copies what is shown; the table, as tab-separated text, ready to paste in a spreadsheet.
- **Export**, in the bar, downloads the whole result as **JSON**, **YAML** or **TXT (tab-separated)**.
- **An error** shows its name, code and message. When the gateway suggests a name (`entity Area not found; did you
  mean Areas?`), **use Areas** replaces it in the query.

## Large results {#large-results}

**run** reads a query in streaming ([NDJSON](../data-gateway/Rest.md#streaming)): the rows show as they come
(`reading… 35000 rows`), and the result needn't wait for the last one.

- **stop**, next to the count, ends the read: the rows read until then stay (`Stopped: the 35000 rows read until
  then.`).
- The workbench keeps at most **100 000 rows**. It stops there and says so (`Stopped at 100000 rows, the most the
  workbench keeps: page the query (.page(1, n)) or filter it more.`). For more rows, [save them to a
  file](#save-to-file).
- A query that writes, or one that can't be read in streaming, comes whole, at the end.

## Save to file {#save-to-file}

**download .jsonl**, next to **run** (**save .jsonl** when it asks for the file; or **save to file(s)** in the banner of a result), runs the query
in streaming into [JSON Lines](https://jsonlines.org/) files: a row per line, as the gateway sends them, never kept in the IDE.
It runs at once, with what is chosen in **options**, in its group **Save to file** (the browser remembers it;
the button says it in short: `download .jsonl.gz · rows per file: 100000`):

| Option | What it does |
| --- | --- |
| **compress (gzip)** | compresses each file as it is written (`.jsonl.gz`) |
| **split into several files** | a new file every **rows per file** (100 000 to start) or every **MB per file** (100 to start; the size before gzip) |
| **straight to the downloads of the browser** | the one by default: it doesn't ask |
| **ask for the file (or the folder) each time** | a dialog of the browser, where it has one (Chrome, Edge) |
| **in a storage of the gateway** | the gateway writes the files in one of its [storages](../data-gateway/Configuration.md#storages): [below](#save-to-storage) |
| **file names** | the names the files will have |

The files are named after the entity the query starts from and the time: `Orders_20261213-093005.jsonl`, or
`Orders_20261213-093005_1.jsonl`, `_2`… when it is split (a query that doesn't start from an entity: the name of the
schema).

| Where | How the files are written | Limit |
| --- | --- | --- |
| to the downloads | the rows go to the private disk of the page as they come, and each file to the downloads when it ends | none |
| in a storage of the gateway | the gateway writes them, and nothing comes to the browser | none; a file larger than 128 MB before it is compressed goes on in another |
| asking for the file; the desktop IDE | the rows go to the file as they come | none |
| to the downloads, in a browser that lends no disk (some private windows) | each file is kept in memory until it ends | one file: 100 000 rows, it stops there and says so; several files: no total limit, 100 000 rows each at most |

100 000 employees with 4 includes make a file of 146 MB (15 MB with gzip), in about 5 s.

- While it saves, the result counts the rows (`saving… 35000 rows`) and **stop** ends it: the files keep the rows
  written.
- At the end: `Saved 100000 rows to` the file, or `Saved 100000 rows in 4 files to` the folder.
- A query that fails halfway leaves its file with the rows written until then, and the result says it is incomplete
  (`Incomplete: 35000 rows saved before the error to` the file). One that fails before its first row leaves no file.

### In a storage of the gateway {#save-to-storage}

It is offered when the gateway has a storage and your role has the action `export` (gateway 9.48.0). You choose the **storage**, one of its **paths**
and a folder inside, and, if it isn't to be as the storage says, the **compression** and whether they are **encrypted**. One that requires encryption doesn't let it be taken out.

The files go to the folder `exports` of the schema in that place, and the result says it whole, with its copy button
(`archive/daily/northwind/v1/exports/Orders_20261213-093005-1a2b3c4d_[1-3].jsonl.zst`). **stop** keeps the rows written. The page has to stay open until it ends.

### The path of the file {#the-path-of-the-file}

The result and the [history](#history) show the file with a button that copies it:

- **The desktop IDE** saves with the native dialog and writes the file itself: it shows the whole path
  (`/data/exports/Orders_20261213-093005.jsonl`), and **copy the path**.
- **A browser** tells the page only the name of the file, not its folder: the IDE shows the name, **copy the name**,
  and its tooltip says the file is where you chose to save it.

## History {#history}

**history (N)** is the last tab of the panel. It has every
execution of the schema, the last 100, newest first, failed ones too:

| Column | What it has |
| --- | --- |
| **when** | the date and time it ran |
| **query** | its text (`script:` before a script); a click loads it in the editor, with its data and options |
| **result** | the status, or the error; `(stopped)` when it was stopped, `(cut)` when it reached the limit |
| **rows** / **size** | what it read |
| **total** | the time of the whole execution |
| **first rows** | the time until the first rows of a read in streaming |
| **file** | the file it was [saved to](#the-path-of-the-file), with its copy button; ⚠ when it is incomplete |

It never keeps the rows nor a credential. **clear history** empties it. It is kept in the browser.
