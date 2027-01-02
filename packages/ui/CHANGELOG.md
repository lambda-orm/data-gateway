# @lambdaorm/ui

## 0.24.0

### Minor Changes

- 3d1e73e: A card of a dashboard tells the values that are codes by their names (`names: { status: { 0: open, 1: closed } }`): in its
  labels, its series and its tables. The long labels of horizontal bars aren't cut any more.
- 50af44e: The dashboards (the panels of before): a page of 12 columns where each card is placed and sized, fifteen ways to show a
  query, with ECharts; its query with the suggestions of the model and the wizard, a refresh of its own, filters, and cards
  chained by what is clicked. They can be in a project of the application too, with a gateway that has the element
  `dashboard`.

## 0.23.0

### Minor Changes

- 7d1f587: The workspace answers sooner and uses all the room it has.

  - **Typing**: a key in the editor of a query draws its tab, not the whole workspace.
  - **Large diagrams**: of more than 30 entities, only what is in sight is drawn, and from far without the text of the rows; an export has all of it.
  - **All the room**: what a tab shows takes all its height; the result of a query, all the room of its panel; the tables, all the width.

### Patch Changes

- 8f2c052: The Help of the bar has the new pages of the wiki: the dashboards, the performance tests, the wizards of a schema and of a source, the vault, the repository of the configuration and the page of each transport.
- a766905: A diagram of hundreds of entities opens legible, on the one with most relations, and arranged as the window instead of in a very tall column; the button that fits it shows the whole. A grid has its lines again.
- dd3786b: The step Connection of a new source of a database takes the clicks of its buttons again: "Choose another" covered the whole step.

## 0.22.0

### Minor Changes

- c13287a: View, Import and Export are with the other buttons on the left of the bar over the tabs, not next to the search.
- 41c4fc9: `MapDiagram`: a map of a system by levels, with a panel on the right for what is chosen in it.
  `BarMenu` is exported, and `connectionsHeading.actions` go with the buttons of the bar when it has `lead`.
- 0068ba3: The diagram of a performance test shows live what is running: its steps in another colour, with how many calls at once
  (`PerfProgress.running`). Run from the diagram, it stays there, with how it ended over it.
- d69c826: A new schema is created step by step in a tab: its route, what it starts from, its source (connection, entities) and a summary.
  `Steps` is exported.

### Patch Changes

- c946df8: The form of a listener doesn't write an empty expression, which failed in every write, and shows that it is transactional unless it says no.

## 0.21.1

### Patch Changes

- 645f33c: The package has the licenses of what it carries of others: `THIRD_PARTY_NOTICES.md` and a `THIRD_PARTY_LICENSES.txt` in each build.

## 0.21.0

### Minor Changes

- 4936014: A source has a tab **Backups**: it starts, follows, stops, resumes, cancels, restores and deletes its backups, to a folder of the gateway, an FTP or an S3. A stage has one too, for all its sources at once. It needs the gateway 9.45.0.
- affdc89: Where the backups of a source go is said in its tab Backups, or in the one of a stage, with the button Destination. It is written in the source, beside its connection. It needs the gateway 9.46.0. The tab Actions of a source and of a stage has backup and restore; the restore lists the backups there are, to choose one.
- 0b5ac8c: Encrypted and signed backups: the check **Encrypt** when starting one, a padlock in the encrypted ones, their private key when restoring or resuming them, and what their signature says. **Destination…** chooses whether the backups of a source are encrypted. The compression can be chosen (none, gzip, zstd), and each backup says its compression, its encryption and the reference of the keys that open it. **Save to file** can leave the files of a query in a storage of the gateway. It needs the gateway 9.48.0.
- de924db: The destination of the backups of a source is one of the storages of the gateway, with one of its paths and a folder inside: it is no longer written in the source. `StorageFields` is the form of a storage. A variable whose value is given by a file of the deployment says so, and isn't changed in the form. It needs the gateway 9.47.0.

### Patch Changes

- 4f1ef59: The declarations of `@lambdaorm/ui/elements` no longer bring those of the React components: a TypeScript portal without `skipLibCheck` needs no `@types/react`.

## 0.20.0

### Minor Changes

- 689e7a0: A new source of an unknown origin starts by its engine: the 42 tested with λORM, in cards by pages of 20, with a search, the license of each one and what can be read of it. Each has the form of its own connection, also in the tab of a source. Of one without tables to read, only its source is added.
- 8114494: The diagram of a view or of a role has the whole tab: the properties of what is chosen go over it, as in the one of a source, and are closed. Its tools have the query of what it shows, as the other diagrams.
- 8114494: Every diagram takes all the room there is down to the bottom of the window: the one of the domain, a saved one, the model of a portal, a stage and a performance test had a height of their own; the query wizard, the whole window. `height` of `DomainDiagram` is `fill` by default (it was `70vh`).
- fd601ab: The known schemas mark the public sources (databases, APIs and MCP servers that anyone can use), with a filter for them; the wizard proposes their connection, already filled in. The connection of a known API or MCP server can be tested.
- 16cd35e: A source is removed with what is only its own (views and roles, projects, entities, mapping), each with its check; the tree shows a change of an element at once; "save to file" runs at once, with what is chosen in the tab Options, whose options are now in groups.
- 8f5421d: `@lambdaorm/ui/elements`: the UI as standard elements (`<dg-workspace>`, `<dg-query>`, `<dg-query-tabs>`, `<dg-diagram>`) for a portal of any framework or of none. React, Monaco with its workers and the styles are inside; the portal gives the API, the credential, the language and its colors (`--dg-*`). React is an optional peer dependency: only the components need it.
- 0d135e2: The performance tests and their reports are kept in the workbench of the gateway (9.41.0) with the rest, and the ones this browser had go to it. With a gateway before, they stay in the browser.

### Patch Changes

- 8114494: In the explorer, a project (of the application or of the workbench) has an icon of its own: it had the one of a folder.
- 55e2da4: "Save to file" goes straight to the downloads of the browser by default, without a dialog, and a download no longer has a limit of rows (they are written to the private disk of the page as they come).

## 0.19.0

### Minor Changes

- 41586db: The sample data of the known products (Mock): marked in the catalogue of the wizard of a new source, and offered in the place of their database. Offered when the connection has `createMock` (data-gateway ≥ 9.39).
- 427ed84: Performance tests in the workbench: steps that run the queries and scripts of the projects and of the workbench, one after another, at once or as a cycle, one group in another, with sleeps, ramps of concurrency, limits and warm-up; as YAML, as a tree and as a diagram, with a report of each run and the comparison of two. Offered when the connection has `performance` (`performanceRunner`, a backend that runs them).
- 31c402d: What is opened opens in the last tab chosen among those it has (Query, Config, List, Diagram, Properties…), in whatever view it was chosen; it is remembered in the browser. `useRecentTab` does it for the views of the application.

### Patch Changes

- 68068a7: "save to file…" no longer does nothing in silence: data or options that are not valid are said before a file is asked for; a dialog the browser can't open is a download; and when no file is chosen it says so, with a button to download it.

## 0.18.0

### Minor Changes

- a58e15c: The actions in a tab of their own, each with a short explanation and its button, at their level: `SourceView` has a tab Actions (Compare, push, pull, drop, introspect, incorporate and the wizard); `CommandsPanel` with `stageName` is the panel of a stage (fetch, push, pull, drop, export, import, seed, migrations), and without it, that of the schema (test, build, version), with its `children` as the tab Information.

  `SourceView` has the tabs Information (dialect, mapping, description and stages) and Connection, and the buttons of a form (`SchemaForms`) inside `SourceView` or `CommandsPanel` go in the header, next to the tabs.

  Edit in the diagram of a `SourceView` (`canEditModel`) edits its model: entities and properties out, properties added, saved in one write (`patchSchemaAll`). `DomainDiagram` has `steady` (the boxes stay when one goes) and `removeLabel`.

  `MappingView` takes `form` (the `SchemaForms` of the mapping), read and edited in place, in the place of `admin`, `writable` and `onEdit`; `MappingEditor` edits the tables and columns in a grid.

  The view of a source has a tab List, before Diagram: the grid of its mapping, where entities and properties are also taken out and added.

- 6d5bbe2: Workspace: the tools of a diagram are in the bar over the tabs, as icons grouped by what they do (a second line when they don't fit), and one search box looks in what the tab shows: the entities of a diagram, the rows of a list, the text of a query, a script or a YAML. How many entities and relations a diagram has is shown on it. The button of the explorer and the one that creates a query or a script are there too. The search box and Export are on its right: Export has all that what the tab shows can be saved as (the definition of an element, a text, a diagram, a result, a plan, the rows of an entity).
- edcfbde: Workspace: a bar over the tabs with what can be done with the active one (edit, save, save as, cancel, undo, redo, rename, delete; copy, format and the wizard of a query), in the place of the buttons of each view, and Save all, which saves the tabs with changes one at a time. A form with changes shows its • too. The bar is over the explorer and the tabs; `connectionsHeading.lead` (the menu of the application) starts it, and the connections then have no title, count nor refresh of all. Help, the last one, after the search, has what the wiki explains of what the tab shows; a page of the application gives its own (`help`). Every item opens in a tab Information, the first one: its name, its description and what is relevant of it; then the tabs it had. The view, the role (of that view) and the stage a schema works with are chosen in its Information. The name of a schema, a stage, a mapping and a source is over its tabs. The diagram of an entity: it in the centre, with every entity it is related to directly and the names of the relations. The editors take all the height there is, wherever what holds them is only as high as its content. The bar is for the pages of the application too (`useTabActions`, `InBar`). The + creates in the administration of the connection too, what its host gives (`administration.create`), and in the connection a page is of (`pages[…].of`). View has how what the tab shows can be seen (`useBarViews`: the detail and the arrangement of a diagram, a grid or cards, the forms of a result), and Import what can be imported in it: View, Import and Export are before the search. The node of the schemas opens their list, with their descriptions, and its Actions: the import and the export of the workbench, no longer in the tree.
- 8dfd5c0: Workspace: a query and a script are created apart (New query, New script), each asking its name first (and its description and folder), as the other items; its tab no longer has the selector of the schema nor the choice of query or script. `Explorer` takes `onNewScript`, `QueryWorkbench` takes `decided`. The + of the bar lists everything that can be created in the schema of the active tab, by where it goes (application, domain, infrastructure, workbench); an element of a project asks which one, a role its view. `Workspace` takes `newItems`: what the application creates too (a connection).
- e4658a2: A query of a project has the bar of a query of the workbench: edit, rename, save, cancel and delete (each one when it can be done), undo and redo, copy, format and the wizard. Its tab Run is now Test, with the data, the options, run, the plan and the history of the workbench: the saved query runs by its name, one with changes runs its text. `AppElementView` takes `api` instead of `runQuery` and `views`.

  The options of a query have the view and the role in it under the stage, each in its own list, always (before, only the view, with more than one).

- 7437001: A wizard in the sources of a schema takes entities from a database, step by step in a tab (the source or a new connection, its tables, their columns, the changes of the `lambdaORM.yaml`). `AdminApiPort` has `wizardStructure` and `wizardPreview`. The structure of a source is read as the gateway in Rust answers it.

  In the form of a connection each field can come from a variable of its own (`${ }`), its value kept in the `.env`.

  A new source is made step by step: of a known product (its version, entities and properties, the queries of its project that can be planned, its connection now or later) or of any other database, with an optional prefix for its entities. `AdminApiPort` has `knownSchemas`, `knownSchema` and `knownProject`, all optional. A source without a connection is shown disconnected.

  The action test of a schema also shows whether each query of its projects can be planned.

  The catalog of the known products shows the logo, the site, the source code and the license of each one (from λORM 0.1.22), in new cards and in the list.

  The wizard of a new source takes a REST API: its entities come from its OpenAPI document (Swagger), by its URL or a file. `WizardTarget` has `openapi`.

  The dialect `Mcp` (an MCP server as a source, from λORM 0.1.22): its form of connection, and a source without tables to read.

  A view with its roles can be in a file of its own (`infrastructure.views[].file`, from λORM 0.1.23): its form says and changes where it is written, and the file is edited as text. `AdminApiPort` has `viewFile` and `writeViewFile`, optional, and `readSchema` takes `complete`.

- 259e80a: The view of a stage has four tabs: Information (its name and its description), Rules (its sources with their conditions), Config (its YAML) and Actions. It is edited as a whole, with one Save; another name renames it.
- fd88d18: The known products of the wizard of a source are listed by pages (24, 48 or 96, the choice is kept), in the line of the search. The steps of the wizard are a line with a mark for each one: the ones done with a check, and a click on them goes back; its buttons are in the same line, on the right.

### Patch Changes

- cf180b4: The editor of the tab Config of a stage takes all the height of the view.

## 0.17.0

### Minor Changes

- 48e6a8f: The form of a mapping: Config, List and Diagram of its tables; a table chosen shows on the right its table and its columns in their order (↑ ↓ move one, the order of the columns of its table), and a column chosen its mapping (column, dbType, length, precision, scale, readMappingExp). Edit on the diagram of a mapping opens its form on the diagram.
- ae9282b: The order of the properties also in the List of a mapping and in the Properties of an entity: alphabetical by default or as declared, the same choice as their diagram (# stays the place as declared).

## 0.16.0

### Minor Changes

- c14eb80: Diagrams and the query wizard: the order of the fields of an entity is an option (Options of the diagram), alphabetical by default or as the entity (its mapping) declares them; a saved diagram keeps it.
- 5ab3eef: CodeEditor shows Markdown (`language: 'markdown'`), wrapping its lines.
- 1b1eca1: Query options: an empty stage or view says the one of the schema (`reporting (default)`), the one chosen in its tab; choosing one in a query chooses it in the schema too (its session), so its tab and the tree follow. The tab of a schema reads its role and stage again when they are chosen elsewhere.
- 127a48a: Query wizard: an entity already in the query joins again by another relation (a self relation too), as `relation/entity` (`customer/Customers`): a box of its own in the diagram, with its own fields, labels, filter and order; the + of a box offers it. A query written by hand with an entity in several includes is read back the same way. `DomainDiagram` takes a `domain` to draw instead of reading it.
- 531f4c5: Workbench: items and folders are dragged from one folder to another, of their project or of another one (into a project itself too); a project is not dragged, and nothing goes out of the projects. `canDropIn` exported.

## 0.15.0

### Minor Changes

- eb32b80: Every option of λORM in the options of the workbench: besides stage, view, chunk size, try all can, keep null/empty, headers, timeout and max iterations, now max rows, include cache, trace, transactional, max connections, max connections per source and (a script) rollback. The option trace and the check trace next to run are one: checking it writes `"trace": true` in the options, and options with it check it.

## 0.14.0

### Minor Changes

- c225849: Plan is a tab of the query, next to Data, Options, Execute and History: opened, it asks for the plan of the query as it is (again only when the query or its options changed; "ask again" asks anyway). Execute shows the result of the run directly, without the buttons result and plan.
- 9b23a71: The diagram of the view Plan has swimlanes, left to right in the order λORM goes through a query: **query** (the query, its sentences and their clauses as written), **domain** (each field with its property and its `readExp`, `writeExp`, `default`), **view** (the filters and the masks of the view), **mapping** (the table, the filters of the mapping, the column and `readMappingExp` of each field), **source** (the sentence that runs and its source) and **in memory**. A field goes through the lanes that do something with it. `LayoutInput.nodes[].partition` puts a box in a column of the layered layout.
- c5757f0: The diagram of the view Plan has the swimlanes domain, mapping, dialect and source, and draws a query as the wizard does: a table by sentence (the root and each include, joined to its parent by its relation) with the properties of its map as rows and its filter (and those the view adds), sort and page below; beside it the table of its mapping, each property joined by a line to its column; the sentence of its dialect (SQL broken at its clauses, a pipeline as JSON); its source; what runs in memory. A table, a row or a section chosen shows its detail on the right; a property and its column are lit together. `planTables` and `planLayout` replace `planDiagram`.
- 9f9562b: Trace of a query: a check "trace" (off by default) in Execute, next to run, execute queued and save to file. Checked, run asks the gateway for `options.trace` and a tab Trace appears between Plan and History with what λORM did for the query (its compilation, connections, sentences, includes, transactions) as a tree with their times, live while a read in streaming runs, and the detail of a span (its sentence, its parameters). `TraceView`, `RestQueryApi.stream(…, onTrace)` and the domain of the trace are exported. Unchecked, nothing changes.

### Patch Changes

- de95758: The tab Plan has no button "ask again": opened, it asks for the plan of the query, and again when the query or its options change, after a pause in the typing.

## 0.13.0

### Minor Changes

- 54a1360: DomainDiagram: the panel of a box lists the relations of its entity, checked when the entity they go to is in the
  diagram (the check adds it or takes it out). The option "show descriptions" (unchecked by default, saved with the
  diagram) shows the descriptions of the entities, properties and relations in that panel and on hover of the boxes,
  their rows and the lines.
- 01d14f0: An enum in the schema forms has two tabs: Config (its YAML, with its description) and List (its description, then its values with theirs).
- 3047716: The view Plan of the query workbench shows everything λORM does with a query (docs/pending/METADATA.md): `QueryPlanView`, with a sub-tab Diagram (the query, its sentences with their clauses, the filters of the mapping and the view, the fields with their `readExp`/`writeExp`/masks, the mappings and the sources, what runs in memory; a box chosen shows its detail on the right) and a sub-tab YAML. Plan is the only view of the workbench: `metadata`, `model`, `parameters` and `constraints` leave `Operation` (breaking for apps that passed them in `operations`); the parameters fill the data from a button of the tab Data, and the validation while typing uses `/parameters`. `QueryApiPort.metadata` takes the options of the query. Without `metadata.read` (or with an older gateway) Plan shows the plan alone and says why.
- 0653b14: A query and a diagram have the same Save, Save as, Undo and Redo: icons with their tooltips, at the start of their bar. A diagram undoes and redoes its changes (boxes moved, added or removed, its options) and can be saved as another one.

### Patch Changes

- c87cfde: The description of an enum is written in a field as wide as the form, with the colors of the theme.
- c38bb00: The query wizard writes its query back in the tab it was opened from, with its name, also when that query was written by hand or is new; another tab only when that one was closed.

## 0.12.0

### Minor Changes

- 8494087: ResultViewer: a choice of how many rows the views show (20, 50, 100, 500, 1,000, 5,000, all); FIRST_ROWS is 20 now, and ROWS_TO_SHOW is exported.

### Patch Changes

- 4e4c73d: The properties of an entity (the boxes of the diagrams, the explorer): PK / FK, the icon of their type, their name. A filter of a diagram that no entity matches says so; the columns of the query wizard have their own icon.
  A source whose variable is not in the .env but whose Test connects is not a warning.
- 402109e: A wizard tab restored from a session of the IDE before (one filter and one order, of the root) failed with "Cannot
  read properties of undefined": the wizard reads its state through `wizardOf` now, as the queries do.

## 0.11.0

### Minor Changes

- ebfd968: The bar of a diagram of entities: its filters (entities and properties) in the form of a **Filter** icon, applied by
  its **Apply** (a dot on the icon while one is applied); **show** and the names of the relations in the form of an
  **Options** icon. A box selected in a saved diagram opens a panel on its right to choose the fields it shows, kept with
  the diagram by entity (`SavedDiagram.hiddenFields`, `DomainDiagram` `hiddenFields`/`onHiddenFieldsChange`). Each row
  of a box shows the icon of the kind of its type (`TypeIcon`, `typeKind`: string, number, boolean, date, json, enum,
  key) with the whole type as its tooltip, instead of `string(80)`; the diagram of a mapping says the column as text.
- f4640e7: **Save to file** opens a dialog: JSON Lines, gzip, and **split into several files** by rows per file or by MB per file
  (before gzip). The files are named after the entity the query starts from and the date (`Orders_20261213-093005.jsonl`,
  `Orders_20261213-093005_1.jsonl`, `_2`…: `rootEntityOf`, `saveBaseName`, `partFileName`, `splitLines`). Several files
  go to a folder chosen once (`FileSinkPort.openFolder`, `FileFolder`; `BrowserFileSinks` with `showDirectoryPicker`, or
  one download each without the File System Access API, so a browser that keeps each file in memory has no total limit);
  `saveToFile(files, { gzip, split })`, a boolean is still gzip. **A large result shows its first rows**: the tree, the
  table, JSON and YAML show the first `FIRST_ROWS` (1 000, `maxRows` of `ResultViewer`, `maxViewRows` of
  `QueryWorkbench`) under a banner "First 1,000 rows of 25,340" with **download all** and **save to file(s)…**
  (`onSaveAll`).
- 4402ffc: The query wizard, table by table: a click on a box of its diagram opens the form of that table (the root or an include)
  with its fields (all of them read at first, each one with a check and the label it has in the result), columns of its
  own (a label and an expression), its filter and its order; the page only of the root. The boxes show only the fields
  read (with their labels), the columns (the kind `expression` of `typeKind` and `TypeIcon`), and the filter, order and
  page when they are set. The button **query** of the bar shows the query as it is written. A wizard kept before (one
  filter and one order, of the root) opens as the same query.
- 8ec5517: The connection of a source like DBeaver's (`ConnectionEditor`, in the form of a source of `SchemaForms`): a form by
  dialect (host, port with the default of the dialect, database, user, password and the options each adapter of λORM
  reads; the url of MongoDB built; the file of SQLite; the url, proto and service of Http and Grpc), a variable of the
  `.env` (`${NAME}`, its value set from a form of its own) or its JSON as it is, with what the form doesn't know kept in
  extra. A password written in the form is noticed, and the connection kept in a variable of the `.env` with one click.
  **Test** asks the gateway to open it: the source as the schema serves it (`checkSources`) or the connection being
  edited (`testConnection`, data-gateway ≥ 9.7), with its time or why it failed.

## 0.10.1

### Patch Changes

- 903b984: ResultViewer: the tree draws the children of a node only while it is open, 100 at a time (a result of nested includes
  was hundreds of thousands of elements in the page, redrawn while streaming), and a "clear" button lets go of the
  result. The workbench lets go of the previous result when a run starts and has clearResults().

## 0.10.0

### Minor Changes

- 57ad9d3: The file a result was saved to, with a button that copies it, in the result and in the history tab (`FilePath`). A
  `FileSink` may give its whole `path` (the desktop IDE does; a browser gives only the name, and the workbench says so);
  the history keeps it in `ExecutionOutcome.file.path`.
- 9f90311: Large results: the workbench reads `execute` of a query in streaming (gateway ≥ 8.2, NDJSON) and shows its rows as they
  come, with a button to stop it, up to 100 000 rows (`maxStreamRows`); an older gateway, a write or a query that can't be
  streamed run as before. The table view draws only the rows in sight (all of them can be scrolled); the json and yaml
  views are built only when chosen and not past `maxTextBytes` (10 MB). `QueryApiPort.stream` and `RestQueryApi.stream`.
  The backoffice exports all rows in one read in streaming.
- d65dd69: Save to file and the history of executions. **save to file…** in the `QueryWorkbench` (and
  `WorkbenchController.saveToFile(files, gzip)`) runs a query in streaming into a JSON Lines file (`.jsonl` or
  `.jsonl.gz`), a row per line as the gateway sends them, never kept: written as the rows come with the File System
  Access API (`BrowserFileSinks`; Chrome, Edge, Electron), else downloaded at the end up to `maxStreamRows`; `files` (a
  `FileSinkPort`) writes elsewhere, `files={false}` hides it. The history keeps every execution (the last 100, failures
  too) with its outcome (`ExecutionOutcome`: status or error, rows, bytes, total time, time to the first rows, the file),
  never its rows, and the new **history** tab (`ExecutionHistory`) shows it. `QueryApiPort.stream` takes `lines` (the
  rows as their text) and waits for an `onRows` that gives a promise before it reads on. `formatDuration`.

## 0.9.1

### Patch Changes

- ffcda8f: The query of a project: its body completes the model (entities, properties, relations, clauses, functions, the parameters of its signature) and loads the schema's typings; its tab Run executes it by its name (POST /{schema}/queries/{name}) with its parameters and a view; its signature warns, before saving, of what λORM 7 refuses (a result type, a namespace that is an entity, an enum or orm, unknown types).
- ffcda8f: The query workbench: its tabs are Data, Options and Execute (it was Result). Execute reads run | result plan metadata model parameters constraints: run (execute is now run, and execute queued) executes and shows its rows in result; plan, metadata, model, parameters and constraints are views, each asks λORM when chosen, and result shows the rows of the last run again without running it. Parameters shows the parameters λORM says the query asks for (it still completes the data, but no longer switches to the tab Data).

## 0.9.0

### Minor Changes

- 245dfb5: The tests of the functions of the projects (λORM ≥ 6), run from the administration: `AdminApiPort.functionTests`
  (`POST /admin/workspaces/:schema/function-tests` of data-gateway ≥ 8.0) answers their results by dialect. The form of a function has a "Run the tests" button (as saved: not while it has changes) with the results of each
  dialect under its tests, which take the whole width.

  The signature of a function and of a query are a Monaco editor that suggests λORM's types, the entities, the abstract
  entities and the enums of the domain (`fullName(person:PersonName):string`). A parameter of an abstract entity is as
  one of an entity: its properties are what the base and the templates use, and the base, checked with the signature,
  says of a property that isn't one of its type (`nick: not a property of PersonName (title, firstname, lastname)`).

- a987c1d: The structure of a source (`SourceStructure`) has `dbSchema`, the schema of the database that was read (λORM 6.1.0); the
  pull stepper of `SourceView` shows it, in the 10 languages.
- 245dfb5: The projects of the application in the tree (λORM ≥ 6): application unfolds into its projects (in their file or in the
  lambdaORM.yaml), each one into its folders and elements. The + of the application creates a project
  (`NewProjectDialog`); the + of a project or a folder adds a folder, a query, a listener, a task or a function by its kind
  (`NewAppElementDialog`: its name and description), whose form opens in a tab (`AppElementView`, also for an element of
  the tree), created by its Create and changed by Edit and Save. `AdminApiPort` has `createProject`, `addProjectElement` and `updateProjectElement` (data-gateway ≥ 8.0).

  The form of a function in two tabs. Definition: its signature with suggestions (λORM's types, the entities, the abstract
  entities and the enums of the domain) and deterministic on its right; a dialect function's base as a 3xpr checked by the
  gateway with its parameters as variables, a card for each dialect whose template suggests `{param}` and
  `{param.property}`, dialects added and removed. Tests: its tests and their run (`functionSignature.ts`: `parseSignature`,
  `signatureCompletions`, `templateCompletions`). The description of an element in a textarea. `AppElementView` takes
  `domain`; the domain the workspace gives it keeps the abstract entities. Its Save shows the results of the tests the gateway runs when
  it saves a function (`ProjectElementSaved.tests`), and on a `422` what failed, in the tab Tests.

  A session restored with the application or one of its projects unfolded reads them again (the lambdaORM.yaml, the file
  of each project): they showed Loading… until folded and unfolded.

- 245dfb5: `MappingView`: its tabs are List (its entities; first, it opens with it), Config, the mapping as the lambdaORM.yaml has it, in YAML, and Diagram
  (props `admin` and `writable`). Edit on List or Diagram calls `onEdit` (its form); on Config it edits the YAML in place
  and saves it with `patchSchema` (the element read as `expected`); its name can't change there.
- 61e36ed: λORM 6: the YAML of the application completes its projects (`application.projects`, the elements of a project by
  type) instead of `start` and `listeners`, and its Help opens `schema/SchemaDefinition-Application/` of the wiki.
  `SourceStructure` has `dbSchema`, the schema of the database the gateway read.
- 0002af9: λORM 7 (`@lambdaorm/base` 6): `parseSignature` reads `[namespace.]name(param:type, …):type` (`Signature.namespace`) and
  `callNameOf(signature, name)` gives the name a query, a script or a function is called by. The tests of a function run
  by that name (`functionTests`). A new kind of element, `script` (`AppElementKind`, `isTestedKind`): its form has its
  signature and its body, and its tests with their `data`.

  `AdminApiPort` has `renameProjectElement` and `removeProjectElement` (data-gateway ≥ 8.0): **Rename** and **Delete** in
  the form of an element (`AppElementView`'s `onRenamed`, `onRemoved`). The body of a query, a script or a function fills
  the height left in the window.

- 8c938f2: The tree of a schema: application, domain and infrastructure right under the schema (no Metadata folder); infrastructure holds config (the lambdaORM.yaml, and the file of each project of the application,
  `application.projects[].file`), its sections, state and source code (before, they were in Metadata and state and source code
  next to it). `ProjectFileView` edits the file of a project with the version read (a conflict shows both), and
  `AdminApiPort` has `projectFile` and `writeProjectFile` (data-gateway ≥ 8.0).
- 245dfb5: `ViewEditor` (a view and a role): its tabs are List (its entities, it was Entities; it opens with it), Config (the view or
  the role in YAML) and Diagram. With Edit, Config changes it as it is typed (a text that isn't an object of the same name changes nothing
  and says why).
- 245dfb5: Format in the editors of YAML: while a YAML is edited (the lambdaORM.yaml, the file of a project, the application, the
  Config of a mapping, a view or a role), its button **Format** (and Shift+Alt+F) writes it well: indented by two, each key
  and item on its own line, a short list of scalars or a short object of scalars that is an item of a list kept in one
  line; its comments, its order and its values kept (`formatYaml`, with `yaml`, a new dependency). `CodeEditor` takes
  `formattable` and `locale`.

  A schema that didn't start because of an error opens in the explorer as the others (from its files, its domain the one
  its lambdaORM.yaml writes); what λORM found wrong is marked with ⚠ on the element and on the nodes above it, and its
  form says it on the part where it is (`schemaProblemsOf`; `AppElementView` takes `problems`).

### Patch Changes

- 245dfb5: `CodeEditor` takes `height="fill"`: down to the bottom of the window, as it changes. The editors that fill a view (the
  lambdaORM.yaml, the file of a project, a file of data/ or src/, the domain, the application, the Config of a mapping, a
  view or a role) use it, so that only the editor scrolls and not the page with it.
- 245dfb5: The tabs of the Workspace: Close, Close others and Close all with the right click of a tab; the button ⋯ of the bar is
  gone.

## 0.8.0

### Minor Changes

- 0909ac1: The application made of projects (λORM 6, `@lambdaorm/base` 5): under the application in the tree, its projects; one in
  its file opens in an editor of its own (read, Edit, saved with its version, the issues of an invalid one), one written in
  the lambdaORM.yaml opens the application. The command `test` runs the tests of the functions of the projects and shows
  each function on each dialect with its error. A mapping extends one mapping or several, as an entity (a list separated by
  commas). The completion of the lambdaORM.yaml knows `application.projects`.
- b765173: The build of the code has only the language `node` (`CodeLanguage`, `AdminApiPort.build` and `buildZip`): `client-node`
  was the code for `@lambdaorm/client`, which no longer exists.
- 31c6643: `SourceView`: the view of a source (docs/SOURCE.md). Its tab Information is its form with the stages that route to it (their condition, how many entities each one takes); its tab Diagram draws the entities the stage takes to it with their tables and columns and the native type (Physical) or as entities (Logical), and runs on that source alone (a source `Http` or `Grpc`, an API, only draws its entities), each with its preview: Compare (λORM's fetch: the boxes and the properties missing in the database or that differ marked, with both values on hover, a summary ⊖ ⊕ △, the tables only in the database), push (its sentences by entity, each one can be left out), pull (three steps: the entities by status; their columns, new, changed or gone, the names of new entities and properties and a prefix of the tables; then the diff of the lambdaORM.yaml; the rule `entity.in([...])` of the stage can take the new entities), drop (typing the source) and incorporate. `DomainDiagram` takes `labels` (other names shown for entities and properties; the search finds both) and `marks` (by entity and by property); `CommandPreviewBox` is the preview of a command of `CommandsPanel`, on its own; `AdminApiPort` has `sourceStructure` and `source`/`entities` in `previewCommand` and `runCommand` (and `columns`, `names`, `tablePrefix` in the preview of pull). The dialects `Http` and `Grpc` in the form of a source.

## 0.7.0

### Minor Changes

- 38356a0: The query takes the room of its tab: under it, Data, Options and Result as tabs (the data and the options whole, the actions — plan, metadata, model, parameters, constraints, execute, execute queued — and the result in Result), in a panel that folds to its tabs and whose height is dragged (or set with the arrows), kept in the browser; an action unfolds it on Result, parameters on Data. The query shows its functions and its parameters (the variables of its data) in their colors.
- 95f1e03: What the role of who calls doesn't allow is said plainly: a query refused (403) says "Not allowed for your role", with its role and what it couldn't (the details of λORM's AuthorizationError) and how to go on; a saved diagram, or the one of a view or a role, says which of its entities the role doesn't see; an entity the role doesn't see says so instead of "Name?"; a refusal in the explorer or the forms of the schema starts with "Your role doesn't allow it".

### Patch Changes

- ab7ddd2: Help of the form of a role opens its page of the wiki, `schema/Roles/` (the roles of the views of λORM), instead of the one of the views.
- 40c5a0d: The options of a query have "keep null" (`includeNull`) and "keep empty" (`includeEmpty`): λORM ≥ 5 leaves out of a read the properties null, "" or [], these keep them; also in the summary of the options.
- 4af8e65: Every query of λORM shown (the editor of a query, its script, the query of the wizard, its filter) colors its clauses (`.filter`, `.include`, `.map`, `.sort`…) apart from the properties of its entities, besides its functions and its parameters.

## 0.6.0

### Minor Changes

- c5595b9: The view of an abstract entity has a tab **Extended by (n)**: every entity that extends it, also through another abstract
  one (Areas → LocatedCatalog → Located), by name, with the base each one extends; each one opens its view.
- 18aec15: The domain of the explorer lists its abstract entities apart, by name, in **Abstracts** (first, before Entities and Enums): read from
  the lambdaORM.yaml (with schemaRead), since the completed domain has none — `abstract: true` among the entities, and
  `domain.abstracts` once λORM has it. Each one is shown as an entity — in the tree with its properties and relations,
  and its view the same as an entity's (with what it inherits) without Data, Diagram nor Query; Edit and Remove as an
  entity's (`abstractEntityOf`). The `extends <base>` of a view opens the base's view. Its `+` opens a new entity that starts abstract
  (`FormFocus.abstract`). The YAML the explorer read is read again when the schema changes, so a new abstract (or
  mapping, source, stage) appears.

  A connection whose key is entered after the IDE opened asks again what its credential may do: its administration
  (config, application, infrastructure, State, Source code) appears and its domains are read again, without reloading
  the page.

- e057710: The actions of a connection, a schema and an entity are in what opens when it is chosen, not in its row of the tree:
  the name of a connection opens its page (`onOpen` of a connection); the view of a schema has Remove next to Edit
  (`SchemaForms` takes `onRemoveSchema`); the view of an entity has Remove next to Edit (`EntityView` takes `onRemove`):
  its form says what uses it and asks to confirm (`removeRequest`), and once removed its tabs close. A schema that
  failed to load keeps its Remove in the tree (it has no view).
- 0c11bd4: The administration of a connection in the explorer: `WorkspaceConnection.administration` (`{ title, nodes }`) shows, above its schemas, a tree its host gives (`AdministrationNode`: a label, an icon, what it opens, the buttons of its row, its children). `AdministrationTree` is exported. Inside a connection the explorer is one tree: its nodes Administration (folded at first) and Schemas (with its new schema, export and import), each schema one level in.
- bbe4f3f: The root of the connections takes what goes before its title (`connectionsHeading.lead`: the menu of an app), without its icon then, its title shortened before the row overflows. What is saved of a schema shows as Workbench (it was projects).
- eb41fad: `@lambdaorm/base` ^4.0.0 (the views with roles of λORM): the declarations of `queryable` of the editor generated from it.
- ea5064a: A connection of the `Workspace` can bring its own `fetch` (the data-gateway-ide puts its session of `management` in
  every request and logs in again when it ends), a `changes` subscription (the gateway's WebSocket of events: the schemas
  and what is saved are read again at once) and its own `refreshMs` (the polling, slower while the events work).
- 594725e: `DataTable`: the data of an entity as a backoffice (`docs/BACKOFFICE.md`), the tab Data of `EntityView`. Sorted by a
  column and filtered by a condition; with `canWrite`, a cell changed by a double click (an update that also filters by
  the value read: 0 rows is "someone changed it meanwhile"), rows added and deleted; the page or everything (by pages, up
  to `exportLimit`) exported as CSV (with a BOM), JSON or a real .xlsx written without dependencies (`toXlsx`, `toCsv`
  in `domain/exporters`; the queries in `domain/dataEditing`).
- f9213a9: Every diagram of the domain has Arrange: its boxes laid out in layers (left to right, or top to bottom), by forces, spread out, as a tree or in a grid (`LayoutInput.arrange`, ELK); the same one again lays them out anew. In a saved diagram the places are kept. It replaces "lay out again".
- 7f26956: The diagram of a view or of a role takes all the space it has: as wide as its form and down to the bottom of the window, following it (`DomainDiagram`'s `height="fill"`).
- 045f71e: The search of entities of a diagram takes `*`: `case*` lists and draws only the entities that start with case, `*case*` those that contain it (Enter keeps it as the filter, Esc clears it); a filter of properties (also with `*`) leaves in each box only the properties whose name it finds.
- ea086f4: Every diagram (of the domain, of an entity, saved, of the query wizard, of a stage) has an outline: a button of its toolbar shows it (hidden at first), the whole drawing small on the right of the view, as high as it, with a thin frame on what the view shows; a click or a drag on it moves the view there.
- 96355e4: Every diagram has a search of entities with autocomplete (`EntitySearch`): typing lists the names that start with it, then those that contain it; ↑ ↓ and Enter, or a click, choose. In the diagram of the model it centers on the entity, as before; in one of fixed entities (a view, a role, a saved diagram) the view goes to that box, its zoom kept, and a form shows it.
- e84b962: The diagram of a view or of a role shows no types in its rows: only `readExp` on a property that has one (`DomainDiagram`'s `fieldNotes`); and in the header of each entity what it says of it: a role `write`, `readExp`, `writeExp`, a view `filter` (`entityTags`).
- ac6e6a7: The diagram of a view or of a role draws the entities a pattern (`Case*`) or `childs` bring, each one with what brings it in its header (`DomainDiagram`'s `via`) and a dashed border; only a pattern that finds nothing is listed apart. The form of a view no longer shows its long note.
- e057710: The validations of an entity are its Constraints, as λORM names them: its tab `Constraints (n)` and, under a property,
  the constraints that use it. The form of an entity has tabs (Properties, Relations, Indexes, Constraints, each with how
  many it has) under its general fields. Its Edit (in the entity or the explorer) opens the form already in edit, with
  Cancel and Save; an open form of it goes to edit (`SchemaForms` takes `editRequest`, `onOpenElement` an `edit`).

  Opened by Edit, its Cancel or its Save closes the form and goes back to the view of the entity (`SchemaForms` takes
  `onDone`). Each expression of a property says what it is (`readExp: replaces the column when reading…`) and, under
  it, its editor (Monaco, with the properties and the functions suggested) or the expression in colors; the constraints
  that use the property, the same way. `abstract` and `view` share a line.

- e6f3a05: The diagram of an entity (its view) has **options**, a list of several choices at once in place of the check of the
  names: the names of the relations, its related entities (without them, only the entity) and the entities it extends
  (read from the lambdaORM.yaml with schemaRead: the abstract bases up its chain, with the dashed line of an inheritance;
  not the other entities of the same base). At first only the entities it extends are checked: the entity and its
  chain of bases. `DomainDiagram` takes them with `options` and `source` (the entities as the
  lambdaORM.yaml says them).
- cc52a55: The validations (constraints) of an entity: a tab of their own (`Validations (n)`, out of Keys and indexes) with each
  message, its condition in the colors of 3xpr and the properties it uses; and, under a property, after its expressions,
  the validations whose condition uses it (a property with validations has its `ƒ Expression` too). Its form edits them:
  the section `constraints`, the message in its row and the condition in an editor under the table, with the properties
  as its variables (`propertiesIn`, `constraintsOf`).
- 15ce19e: The explorer shows, by the metadata of a schema, its state (its data, the files of data/) and its source code: a node for each code, named by its language (TypeScript, Kotlin…) and, for a build of the gateway, its folder (TypeScript · node), with its files and an action that downloads its folder as a .zip; the source code has the build too (also in the commands of the schema, now `BuildDialog`). The code of each language is written in its own folder of src/ (data-gateway 4.1.0).

  Each node of code is built again (its dialog on its language) or deleted (asked first); the build generates the model, the repositories or both (as -m and -r of the CLI).

- 33b5463: Files and panels (`docs/FILES_AND_PANELS.md`): the data table opens the file a property keeps and, with write, uploads
  another to the storage (a URL signed by the gateway) or removes it (`QueryApiPort.files`, `fileUpload`, `fileUrl`); a
  new kind of saved item, the panel (`PanelView`): cards of queries shown as a number, a table, bars, lines or a pie (SVG
  charts of its own), refreshed by hand or every so often.
- 6e68ab8: The filters of entities reach every diagram: the diagram of a stage finds its entities with autocomplete, `*` and `+` (its sources without any of them out); in the diagram of the model a pattern finds in the whole domain, not only around the entity.
- 231061d: The forms of the schema have no explanatory notes (of a role, of the sources of a stage, of the variables, of the fields in the property grid): a Help button by Rename, Remove and Edit opens their page of the wiki, in the language of the UI.
- 903e67f: What an entity inherits from the entities it extends (`extends`, a chain): its form shows the inherited properties and
  relations apart, by the base that declares them, read only (they are changed in that base, with a link to it), and an
  own one that redefines an inherited one says so; its view says `extends <base>` (the chain in its title) and, in its
  properties and relations, a column Inherited with where each one comes from. Read from the lambdaORM.yaml (with
  schemaRead): the completed domain no longer says `extends`. `inheritanceOf(entities, name)` resolves it as λORM does.

  The link of the inherited ones in the form of one element opens the base's form in a tab of its own
  (`onOpenElement` of `SchemaForms`), keeping what is being edited.

- 14c62df: With λORM 5: the inheritance of an entity read from `/domain` (`extends`, one or several, `inheritedFrom`; without schemaRead), `domain.abstracts` in the forms, the tree, the completion and the diagram; a property of a role with `readExp` and `writeExp` (the role form, the completion); `childs` on a pattern in the form of a view; the columns of a chart from every row (a read leaves out the null values).
- e0252fe: The commands of a workspace (`CommandsPanel`) for the gateway 4.1.0: the preview of `push` (and of `migrate`) lists
  the changes that can lose data, and runs them only once they are allowed (`allowDestructive`); `migrations` shows the
  history of the stage, with a button to go back to an applied version (`migrate`, after its preview with the undo of
  each later migration); `seed` shows its files and inserts the rows that are not there. `CommandName` takes
  `migrations`, `migrate` and `seed`; `CommandPreview` takes `destructive`, `version` and `files`. A gateway without
  them (4.0.0) doesn't offer them.
- 5285aa3: The options of a query are a form (`OptionsForm`): each field may stay empty and says what is valid; `stage` and `view`
  offer those of the schema (the new optional `stages` and `views` of `QueryApiPort`, from `GET /{schema}/stages` and
  `/views` in `RestQueryApi`), `chunkSize` takes a whole number, `tryAllCan` default / yes / no, `headers` pairs of name and
  value, and a script adds `timeout` and `maxIterations`. The JSON is still what a query keeps (saved, in its history): the
  form can switch to it, keeps the options it doesn't know, and an invalid JSON is fixed as JSON.

  Under the query, the options are one line (what is set, or that none is) with an Edit button that opens them in a
  dialog, as a form or JSON; the data folds while it is empty and opens when something fills it; the editor of the query
  is taller.

- f233117: The options of a query (`OptionsForm`, `optionsFieldsOf`, `optionsTextOf`) no longer have a view: the gateway decides
  it by the identity and drops the one of a client. `OptionsFields` loses `view` and `OptionsMessages` loses `view` and
  `viewHint`; a view in the options of a query saved before is kept as an option the form doesn't know.
- cc52a55: The properties of an entity show their `readValue` and `writeValue` too (`PropertyInfo`, `PROPERTY_EXPRESSIONS`,
  `expressionsOf`): a property with expressions has `ƒ Expression` in its row, and selecting it shows them under the table
  in the colors of 3xpr. Its form edits them: the column `expressions` of the properties opens, under the table, an editor
  for each one (`readExp`, `writeExp`, `readValue`, `writeValue`) whose variables are the properties of the entity
  (`ExpressionInput` takes `variables` and `height`). The tables of a form line up: each cell its field without
  overflowing, the checks centered, the widths by kind of column, and an empty select says what it means (`string`,
  `oneToMany`).
- 4d53d7a: The query wizard: the tables as in a diagram, each field with a check, the + of a table adding its related ones (a
  relation, to one or to many, as an include of its own with its fields); a filter on the entity it starts
  from with its suggestions, the order and the page, not applied when empty. It writes the query in a new tab, and stays
  with it (and with the saved query) to be opened again. The icon of formatting a query is an indent.
- 0ad8cba: The form of a role of a view: its entities as a list (Entities) or as a diagram (Diagram) with a check on each field, a +
  that adds the related entities and an × that takes one out; an entity (its header, its row) or a field chosen is shown
  on the right with its read, write, readExp and writeExp. DomainDiagram: onSelectEntity, onSelectField and selection.
- e30849c: Roles with their views and stages (data-gateway 4.4, `docs/ROLE_SCOPES.md`): `WhoAmI` has `stage`, `views`, `stages`,
  `roles` and `maxRows`; the options of a query (`OptionsForm`) offer the stages the roles of the credential allow and,
  when there is more than one, the view (`OptionsFields.view`).
- d2659ec: The history of a schema (`HistoryView`): who changed what and when, the newest first, with the JSON Patch of a change
  and the element before and after; a tab History in an entity (its changes) and in the view of the schema. A form or the
  YAML that meets a 412 says who changed it (`details.changedBy`). A change of another session (`workspace.changed` with
  who) is announced with a Refresh (`WorkspaceConnection.session`, `changes` with the event). An entity links to its
  traces when the connection says where (`tracesUrl`). `AdminApiPort.history`, and the types `SchemaChange`,
  `ChangeActor`, `JsonPatchOperation`, `WorkspaceChangeEvent`.
- c0b138c: What its host adds inside each schema of a connection: `schemaAdministration` of a connection of the `Workspace` (and
  `schemaNodes` of the `Explorer`), nodes after its projects, as those of `administration` (one with children unfolds, one
  without opens). The IDE puts there the Security of each schema: its roles and its permissions
  (`docs/DATA_GATEWAY_AUTHORIZATION.md`).

  The domain of a schema in the explorer says the view of λORM of the credential there when it is not `default`:
  **domain (sales)** (its whoami, read when the schema unfolds and again on Refresh).

  A mapping of the explorer opens its view (`MappingView`): a tab with its entities, each with its table and, unfolded,
  its properties with their columns and types (a filter by entity, table, property or column); another with the diagram
  of its tables, a column by property that says the property it maps. **Edit** opens its form. `QueryApiPort.mapping`
  reads it as λORM completes it (`GET /{schema}/mappings/{name}`).

- 4087ec4: Permissions by section of the schema: `AdminCapabilities` has `configRead`/`configWrite`, `domainRead`/`domainWrite`, `infrastructureRead`/`infrastructureWrite`, `applicationRead`/`applicationWrite`, `stateRead`, `sourceCodeRead`/`sourceCodeWrite`; the explorer and the forms show and edit each section by them.
- a512079: The diagram of a stage (`StageDiagram`, and a button on each stage of the explorer): the Data Gateway and, under it, each source of the stage in its order with the tables that live in it (their name by its mapping) and those whose reads or writes it takes; an arrow from each source to the gateway shows its condition below, in the colours of the editor. The routing comes from the gateway (`GET /admin/workspaces/{schema}/stages/{stage}/routing`, data-gateway 4.1.0).

  Its toolbar: select or move the view, zoom (also with the wheel) and fit, the tables of each source or only their names, the gateway on top or on the left; the boxes are dragged where one wants (several selected at once), lay out again puts them back, and how it was left is kept with its tab.

  Save keeps it in a project like any diagram (a name, a description, a folder; Save as… a copy): with workbenchWrite in the workspace of the schema, shared, otherwise in the browser. The button of its stage opens the one saved, as it was left.

- 44cf89b: In the explorer and the administration tree, a node that has a form and unfolds (a schema, its domain, an entity, a view, a node of the host with children and a page): a click on its name opens its form, and only its chevron unfolds or folds it. A double click opens it too. `AdministrationTree` takes `locale` for the labels of its chevrons.
- 72a2b26: `vector` and `point` (λORM 3.15): the forms of the schema offer them (a vector's dimensions in `length`) and the
  indexes of the engine (`hnsw`, `ivfflat`, `spatial`, with their distance); the data table shows a point as "longitude,
  latitude" with a link to a map and edits it in two fields (sent as GeoJSON), and a vector by its first numbers and how
  many, edited only in the form of a row as JSON checked against its dimensions.
- 537edc1: The form of a view (`ViewEditor`): its entities as a list or as a diagram, with what λORM lets a view say of each one (childs, filter) and of its properties (included, excluded with a default, masked by readExp, or new), Edit and Remove; the + of a box adds its childs at once (`DomainDiagram`'s `childsOf`). The form of a role uses it too. What is chosen shows in a property grid on the right that folds and is resized.
- fe1d6d7: The role of λORM (view.role) and the stage a schema works with: chosen in the tab of the schema (View and Stage, the
  roles by name) and shown next to the schema in the explorer (`crm.company · default`).
- 295f6cb: The views of the schema in the explorer (infrastructure → Views): each view with its entities and its roles; a role
  opens its form (view.role), read first, with Edit, Remove and Rename.
- 5ce25f5: The workbench says the view of λORM of the credential next to its name and permissions (`WhoAmI.view`, the gateway
  4.1.0 chooses it by the identity: `docs/VIEWS_BY_IDENTITY.md`).
- ce94eb0: The query wizard shows a table without a map with every field ticked, and its title has a check for all of them: off, only its primary key; a field unticked leaves the others, and all of them ticked again is no map. A map with every field of its table is read as no map. Its buttons are at the bottom right.
- a7bfb0c: The query wizard opened on a query it didn't write, or on one it wrote and that was edited by hand since, reads it: the entity it starts from, its includes (each with the fields of its map and its own includes), the fields of its map, the filter, the order and the page. What it can't show (a computed or renamed field, the filter of an include, a groupBy…) is listed in the wizard, which leaves it out of the query it writes; a query it wrote is updated in its tab, its boxes where they were. Several boxes selected in the diagram of the wizard are taken out at once.
- d976305: The query wizard opens in a tab of its own, next to its query (one by query), instead of over the page; creating opens its query in a tab (or rewrites the one it wrote), cancelling shows the query again. `QueryWizard` takes `inline`.
- 83ddcfb: The explorer as the workspace is: each schema with Metadata (config (the lambdaORM.yaml read first, Edit / Save / Cancel), domain
  (entities, enums), application, infrastructure (mappings, sources, stages, the variables of the .env), data and src →
  model, their files read only) and Projects (the folders at the top of what is saved). Each element opens in its own
  tab, read first with Edit. Selecting the schema opens its tab: the commands as a toolbar of icons (the description on
  hover; import, introspect, incorporate and build open a form), and what the schema is (its name, description and
  version) with Edit; a new schema can start with its name and description. In a stage, each source is chosen with its
  condition, an expression of 3xpr with suggestions (`ExpressionInput`) checked while it is written, in order. The tabs
  close one by one, all but one or all (right click on a tab, or ⋯). The icons are Lucide's (`lucide-react`), in the
  color of the theme. `FileView`. Where the workspace was (its tabs and their drafts, what is unfolded) is restored after a reload: kept by the
  gateway for the credential (`/admin/session`) or in the browser (`session` prop, `GatewaySessionStore`,
  `BrowserSessionStore`, `FallbackSessionStore`). A condition of a stage shows in the colors of 3xpr (`ExpressionView`) and is written in its own form
  (`ExpressionDialog`: the editor with the colors, the suggestions and the check of 3xpr, and the variables of a sentence
  with their values). A diagram shows all the properties, the keys (PK and FK), the primary key or the names (`detail`,
  saved with it), lists the related tables of a box out of the diagram with its + to check which to add, exports as PDF, PNG or SVG, and selects several boxes (Shift/Ctrl+click, a rectangle with the select tool or
  Shift+drag, Ctrl+A) to move them together or remove them; its bar has the select and move tools and the zoom. The suggestions of a query or a script are λORM's (`lambdaCompletions`): the clauses, the properties of an entity
  with the icon of their type (text, number, boolean, date, JSON, uuid, enum), its relations (one or a list), the
  parameters of the lambdas resolved through relations, and the functions of the type of a property (`p.createdAt.` → the
  date functions), each with its signature. The json and yaml views of a result are Monaco editors, read only. The
  Workspace shows pages of the application as tabs (`pages`, `openPage`). A diagram gives the query of its data (its root with the others included through their relations: `diagramQuery`)
  in a new tab; a query is copied and formatted (`formatQuery`: a clause per line, long lists an item per line). The
  result flows with the page (one scroll; at their ends the editors give the wheel to the page). The numbers and dates of
  the tree and the table show in the format of a culture (`culture`, `formatValue`). The form of a condition is wide and
  resizable; the expressions listed (conditions, readExp, writeExp, constraints) show in the colors of 3xpr in every theme. The Workspace connects to several data-gateways (`connections`: `WorkspaceConnection`, each with its heading, its
  explorer, what its credential may do and its saved items; a tab belongs to one); without them, one, as before.

### Patch Changes

- b7a5325: An abstract entity is drawn apart in the diagrams: a dashed border and a header of its own colour (in the light and the
  dark theme, and in what is exported), its name in italics with «abstract» after it, the class `lw-abstract`.
- cb2db54: A connection in the tree is a card (a soft border, rounded, its explorer inside) with its heading on one line: the
  name, and its URL smaller and muted.
- d2397de: A box of a diagram can be dragged left of the drawing (or above it): it stopped at its edge. When it is dropped there, every box moves by the same and the view the other way, so nothing jumps.
- 8ee3a08: The filters of entities and of properties of a diagram take `+` to add cases, as an OR: `case*+order*` finds those that start with case or with order.
- d1346c8: The form of a view and of a role opens on its Diagram, its first tab; Entities, the list, second.
- b5dfada: The diagram keeps its zoom and its view when a box or a field is chosen, a field is left out or a note changes: it is laid out and fitted again only when the boxes drawn change. A box chosen to be shown elsewhere (`onSelectEntity`) is neither centered nor refocused.
- 2749b83: The domain of a schema in the explorer no longer shows the view.role of the credential in parentheses (the connection says it).
- b242b65: The layout of the `Workspace`: the explorer paints its background along its whole height (not only as far as its
  tree), and the tab bar is flat and in one row (scrolled sideways when the tabs don't fit), the active tab joined to its
  content with a line of the accent on top, its × inside it (shown on the active one and on hover), and `+` and `…` as icon
  buttons. No change of behavior.

  The toolbars: every control of a bar has one height, its groups are apart, query / script is a segmented control, the
  sections of an entity and the views of a result are tabs with a line under the chosen one, and the bar of a diagram is a
  strip over its canvas. Tabs opened in the same tick (before a render) no longer share an id.

- daaacf8: The side of `Workspace`: the box of the last connection fills its height and grows with its tree; past the height the
  side scrolls, its heading stays.
- f7fb5a7: A role of λORM (or a stage) chosen in the tab of a schema reads its tree again: its domain, its sections and its files, as the role sees them.
- 64a3844: The explorer shows again the role of λORM and the stage next to each schema (`view.role · stage`), read again when one is chosen in its tab.
- 6fae87d: A visual pass: one palette and design tokens (spaces, text sizes, radii, heights, shadows) for every view; a hover, a
  pressed state and a focus ring on the controls; dialogs, menus and tables on those tokens (the rows of a table
  alternate); the labels in one style; dark text on the accent of the dark theme. The summary of a diagram reads
  "entities: 3 · relations: 2" (no plural to get wrong).
- 6416442: Seen reviewing the wiki: Workbench → New project opens a dialog titled New project (it said New folder); the tab
  Relations (n) of an entity counts its own relations, as the explorer (not those of Referenced by); the keys of an
  entity are edited in the tab Keys and indexes of its form, named as in its view; the help of the filter of the query
  wizard shows an example with the fields of its entity; the variables (.env) have the headers of their columns.

  The texts follow one rule in the ten languages: the names of the lambdaORM.yaml and of the API stay as written (Sources,
  Mappings, Stages, domain, plan, metadata, execute, Workbench: no Quellen or Sorgenti) and the rest is translated: the
  tabs of a result (árbol, tabla; json and yaml are names), Metadata (Metadatos), and About with the word the IDE uses
  (Acerca de, Über…). `Messages` takes `viewTree` and `viewTable`.

## 0.5.0

### Minor Changes

- dc07e86: The administration of the workspaces of a gateway with admin.enabled: the lambdaORM.yaml of a schema editable in Monaco
  (validated while typed, with the line of each issue; saved with Ctrl+S with the version it read; when someone else saved
  another version, both side by side to choose), new schemas (empty or a copy of another one) and removed ones (their
  route typed again). `SchemaEditor`, `RestAdminApi` and `AdminApiPort`; the Workspace takes `admin` (by default the
  gateway's own).
- 3a0fafa: The panel of commands of a workspace (`CommandsPanel`, a **Commands** row of each ready schema): fetch and export as
  jobs (an export downloaded or saved in data/), push, drop and import after their preview (the sentences by source, the
  rows of each entity; drop asks for its stage again), and the last jobs with their result.
- 37a1e21: The variables of the connections (.env) in the schema's forms, set without ever being shown; the code of the domain
  (build) written in src/ or downloaded as a zip from the panel of commands; and the completion of the keys and known
  values of the lambdaORM.yaml in its editor.
- af7cced: pull, introspect and incorporate in the panel of commands: their preview is the diff of the lambdaORM.yaml (added and
  removed lines in color); introspect and incorporate take a data file and the entity of its rows.
- c61218c: The schema as forms (`SchemaForms`, **Schema (forms)** of each schema): entities (with their properties, relations and
  indexes in tables), enums, sources, mappings and stages, created, changed, renamed and removed one element at a time;
  a remove first shows who uses the element, and a change of someone else to the same element is shown to choose.
- 36ac834: The Workspace reads the schemas again (`refreshMs`, default 5000): a schema added, removed or reloaded on the gateway
  shows without reloading the page, its domain and typings are read again, and a new version that didn't start is marked
  with its reason (`SchemaInfo.since`, `SchemaInfo.pending`).
- 3cfd879: With `workbenchWrite` on a gateway with the administration, what is saved (folders, queries, scripts, diagrams) goes to
  the workspaces of the gateway (`GatewayWorkspaceStore`), shared and read again when it changes; what the browser kept is
  offered to copy there. A file of workbench/ that can't be read is shown, never replaced.

## 0.4.0

### Minor Changes

- 0d15eab: The explorer filters the entities of a schema by part of a name: an entity whose name contains it, or the properties
  and relations that do, shown under their entity without opening it (`Areas.type` looks only in Areas). With a large
  domain (192 entities) the list was flat and had to be scrolled. Escape clears it; the count says how many match.
- 2923a57: - An error of the query with a suggestion of the gateway offers it ("use name"): a click replaces the name in the query
  (every whole word, not quoted text) and checks it again.
  - The width of the explorer is kept in the browser, changes with the keyboard (arrows on its border) and, with a double
    click or Enter on the border, fits the longest name.
  - A schema that didn't start shows in the explorer with its status and, opened, its reason (a database down, a
    connection variable not set); nothing can be created in it.

## 0.3.4

### Patch Changes

- 9b81b4f: The entities of the diagram dialog: each checkbox next to its name (they were above it).
- 48e8712: `QueryWorkbench` (and the tabs of `QueryTabs` and `Workspace`): when there is a single ready schema it is chosen by itself, instead of asking to choose it.

## 0.3.3

### Patch Changes

- 67cd58c: READMEs: the one of `@lambdaorm/lib` is about the library (installation, getting started, queries across databases,
  dialects, stages), with the CLI, the Data Gateway, the client and the UI as related projects at the end; no emojis,
  and only the npm and license badges.

## 0.3.2

### Patch Changes

- 8be132e: The declarations of the query functions (the types of typed queries and the autocompletion of the UI's editor) match
  the language: `hour`, `minute`, `second`, `addHour`, `addMinute`, `addSecond` instead of `hours`, `minutes`, `seconds`,
  `addHours`, `addMinutes`, `addSeconds`, which don't exist; the differences (`dayDiff`, …) return a number;
  `millisecond`, `addMillisecond`, `subtractTime`, `dayDiff`, `hourDiff`, `secondDiff`, `millisecondDiff`, the
  `…ToDate` functions, `dateToString`, `log10`, `length`, `strCount` and `mask` are declared (`length` not in the lib's global `syntax.d.ts`, where it would clash with the DOM's `length`); `toDateTime`, `toTime`, `toJson`,
  `user`, `source`, `dateDiff` and `timeDiff`, which the language doesn't have (or no SQL engine translates), are not.

## 0.3.1

### Patch Changes

- cd0044e: `includes` has two meanings, as in JavaScript: a list includes a value (`["USA", "Mexico"].includes(p.country)`, an
  `IN`) and a text includes a text (`p.name.includes("fre")`, contains). Which one applied depended on the order of the
  functions in the configuration of each dialect: on SQL Server a list became a `LIKE`, and on MongoDB the pipeline was
  invalid. Now the type of the first operand decides, on every engine: a list, or a variable, is an `IN`; a text (a
  column or any expression of text, such as `upper(p.name)`) is a contains. On MongoDB the text is searched literally
  (`$indexOfCP`), not as a regular expression. The declaration of `includes` for lists is `includes(list, value)`, as it
  works and as the wiki documents.

## 0.3.0

### Minor Changes

- 3477dc3: `Workspace`: an explorer of the schemas on the left and tabs on the right. Each schema shows its domain as YAML (read only), its entities with their properties and relations, and what is saved in it: folders, queries and diagrams with a name and a description, moved by dragging. `EntityView`: the form of an entity (properties, relations and references, keys, indexes and constraints, rows read only by pages, diagram). Saved diagrams: the entities are chosen (or their neighbours added), the boxes are laid out and can be dragged, the boxes are taken out with their × or the Delete key, the lines can be moved sideways (a double click puts one back), the names of the relations can be shown, and all of it is saved. What is saved stays in the browser (`IndexedDbWorkspaceStore`, per `workspaceKey`) or in another `WorkspaceStore`; the workspace is exported to and imported from a JSON file. `DomainDiagram`: `entities`, `focus`, `positions` / `onPositionsChange`, `bends` / `onBendsChange`, `relationNames`, `onRemoveEntity`, `compact`, `toolbar`, `onOpenEntity`. `CodeEditor` `yaml` and `readOnly`; `QueryWorkbench` `initial`, `onContentChange`, `toolbar`, `showWho`; `ResultViewer` `initialView`.

## 0.2.0

### Minor Changes

- 8887612: `QueryTabs`: several `QueryWorkbench` in tabs (add, close, rename by double click). `locale` on `QueryWorkbench`, `QueryTabs` and `ResultViewer`: their labels and messages in English, Spanish, Portuguese, French, Italian, German, Dutch, Catalan, Galician or Basque (`LOCALES`, `messagesOf`); the action names stay the API's.

  `DomainDiagram`: the domain of a schema as a class / entity-relationship diagram (properties, types, PK / FK, relations with their cardinality, inheritance), laid out with ELK (`elkjs`, loaded on first use); the neighbours of an entity or the whole model, zoom and pan, SVG / PNG export. `QueryTabs` `diagram` shows it in a first fixed tab, where a double click on an entity opens a tab that queries it. `QueryApiPort.domain` (optional), `QueryWorkbench` `initialSchema`. `ResultViewer`: a copy icon and an export menu (JSON, YAML, tab-separated text).

## 0.1.0

### Minor Changes

- 8a0a0e0: First release of `@lambdaorm/ui`: `QueryWorkbench` (Monaco editor with the autocompletion of the schema, data and options, plan / metadata / model / parameters / constraints / execute / executeQueued / executeScript enabled by the credential's permissions, result as tree, table, JSON or YAML with downloads, history per schema) and its parts, over a `QueryApiPort` with a REST adapter for the λORM data-gateway.
