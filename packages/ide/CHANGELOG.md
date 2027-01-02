# Changelog

### 1.52.0 (2027-01-02)

- **The IDE starts sooner**: its server sends the app compressed and doesn't send its page again while it is the same, and the
  pages of the administration, the AI, the console and the dashboards are loaded when they are opened, or while nothing is done.
  Over a network of 20 Mbit/s it downloads 1.2 MB instead of 5.8.
- **Typing in a query is lighter**: a key draws its tab, not the whole workspace.
- **A large diagram moves and zooms without stops**: of more than 30 entities only what is in sight is drawn, and from far without the
  text of the rows; an export has all of it.
- **A diagram of hundreds of entities opens legible**, on the one with most relations, and arranged as the window instead of in a very
  tall column. The button that fits it shows the whole.
- **Every page takes the whole window**: its background, down to the bottom; the result of a query, all the room of its panel; the
  tables and the forms, all the width, in as many columns as it gives. The descriptions of the tools, the resources and the prompts
  of an MCP are seen whole.
- **Fixed: a role of the administration with `*` or `<group>.*` was shown without its actions**, in its page, in the list and in
  Actions.
- **Fixed: a grid, in a diagram that is only read, had no lines.**
- **Fixed: the step Connection of a new source, or of a new schema, over a database of one's own took no clicks**: Test, Next, Back
  and Cancel did nothing, because "Choose another" covered the whole page.
- **The Help of the bar has the new pages of the wiki**: the dashboards, the performance tests, the wizards of a schema and of a
  source, the vault, the repository of the configuration and the page of each transport.

### 1.51.0 (2026-12-31)

- **The diagram of a performance test shows live what is running**: every step that runs, all of them at once, in green, with how
  many calls each one has. Run from the diagram, it stays there, with how it ended over it.
- **Dashboards**, a button of the general bar. The **Overview** draws each connection with its schemas, their stages and the sources
  of each one; **Roles**, the views and the roles of each schema: what a role reads and writes, its permissions in the gateway and
  the users that have it. What is chosen has its summary in a panel on the right.
- **A new connection step by step**, in a tab: the gateway, the access (tested), its vault, the repository of its configuration, its
  variables and a summary.
- **A new schema step by step**, in a tab: its route, what it starts from, its source (connection, entities) and a summary.
- **Config repository and vault** in the settings of a gateway: a form for each one with the fields of its type, and what to give to
  a gateway that starts for the first time. What the deployment or the vault define is only seen. They need a gateway after 9.52.2.
- View, Import and Export are with the other buttons on the left of the bar over the tabs.
- **Fixed: the tools of a schema went to the port the gateway listens on**, also in a container that publishes another: the public
  URL is used when it is on the host of the connection.
- **Fixed: the form of a listener wrote an empty expression**, which failed in every write. It shows that a listener is transactional
  unless it says no.

### 1.50.1 (2026-12-30)

- The image and the desktop app have the licenses of what they carry of others: `LICENSE.txt`, `THIRD_PARTY_NOTICES.md` and
  `THIRD_PARTY_LICENSES.txt`; on macOS, those of Electron and Chromium too.

### 1.50.0 (2026-12-30)

- **Each endpoint opens in a tab of the IDE or in one of the browser**, in Interfaces, Endpoints, with the credential of the
  connection: Swagger for HTTP and HTTP SSE, the methods of the WebSocket, and the tools, resources and prompts of MCP over each
  of its transports, as a list or as cards. In the IDE, the filter, the view, Execute and Clear are those of the bar over the
  tabs; they replace the former testers of the WebSocket and of MCP. In the browser it needs the gateway 9.52.0 and, where it
  doesn't reach the host of the connection, `transports.<t>.publicUrl`; the desktop app opens it without the credential.
- **Each MCP is in the tree**, in Interfaces, AI, MCP, instead of in a list to choose from: that of the administration and one
  for each schema the credential may use, with its Connection (its URLs and the configuration of a client), Tools, Resources
  and Prompts. That of the administration also by HTTP SSE and by WebSocket, with the gateway 9.52.0.
- **MCP HTTP SSE is an endpoint of its own**, when the gateway has `transports.mcpHttp.legacySse`.
- **Fixed: the Swagger of an endpoint called the operations of a schema without its route** (404): it has a server for each schema.
- **The definition of HTTP SSE** has only its operation, and shows the events as they come; before, executing it never ended.
- The URLs of the endpoints and their examples are the public ones, when the gateway tells them.

### 1.49.0 (2026-12-30)

- **Limits of a role**: the rows of a read with those of its includes, its largest answer, the queries per minute of each user and the most time of a query, besides its rows. They need the gateway
  9.51.0.

### 1.48.0 (2026-12-28)

- **Encrypt** in the backups of a source and of a stage: marked when their storage has keys, fixed when it requires it. A padlock marks the encrypted
  ones; restoring one asks for its private key, which isn't kept. One whose signature isn't good says so and isn't restored.
- **Encryption in a storage**: its public keys, the variable of the signing key, and whether only what is encrypted is kept. It needs the gateway 9.48.0.
- **The encryption by path and by source**: in **Paths**, as the storage, its own or none; in **Destination…**, whether the backups of that source are encrypted.
- **The compression** of a storage, a path, a source or a backup: none, gzip or zstd, with its level.
- **With what each backup was made**: who asked for it, how long it took, its compression, its encryption and the reference of the keys that open it, in the list; whole, when its private key is asked.
- **Save to file, in a storage of the gateway**: in the options of a query, besides the downloads of the browser: its storage, path and folder, its compression
  and its encryption. It has no limit, and needs the action `export`.
- **A storage in tabs**: Information (what it is and which sources use it), Connection, with its button **Test**, Paths, with where each one is, and Compression / Encryption.

### 1.47.0 (2026-12-28)

- **Settings in the Administration of a gateway**: its information, its configuration as YAML, its git repository, and the actions pull, push, download
  and upload over all its files, which show first what changes.
- **Storages in the Administration**: a folder, an FTP or an S3, with its paths and a test. The destination of the backups is one of them, with a path and a folder inside; it is no longer written in the source.
- **Variables in Security**: where each variable of the configuration and of the schemas has its value (a file of the deployment, the environment, the `.env`
  or nowhere) and when it changed. All of it needs the gateway 9.47.0.
- **The menu of the Administration in order**: Persist is a tab of Settings; Users, the roles and Sessions are in Security, without Authorization nor Activity; Endpoints and AI in Interfaces; Writes that wait on its own.
- After reloading the page, the Administration no longer shows Observability of a gateway that doesn't have it.

### 1.46.0 (2026-12-28)

- **Where the backups go is said in the tab Backups**, of a source or of a stage, with the button **Destination…**; it was in the form of the
  connection, where a connection kept in a variable hid it. It needs the gateway 9.46.0.
- **backup and restore in the tab Actions** of a source and of a stage. The restore lists the backups there are, to choose one; of a stage,
  also which of its sources.

### 1.45.0 (2026-12-28)

- **The backups of a source** in a tab of its own: started, followed, stopped, resumed, cancelled, restored (also in another source) and deleted.
  The form of its connection says where they go: a folder of the gateway, an FTP or an S3. It needs the gateway 9.45.0.
- **The backups of a stage** in its tab Backups: all its sources at once, with how each one goes.

### 1.44.0 (2026-12-27)

- **Public sources**: the known schemas mark the databases, APIs and MCP servers that anyone can use, with a filter for them, and the
  wizard proposes their connection, already filled in. It needs the gateway 9.43.0.
- The connection of a known API or MCP server can be tested in the wizard.

### 1.43.0 (2026-12-27)

- **A new source starts by its engine**, in cards with a search: the 42 tested with λORM, each with its license, what can be read of it and the
  form of its own connection. One without tables to read (Redis, Cassandra, Elasticsearch, Prometheus…) is added too; it needs the gateway 9.42.0.
- **The diagram of a view or of a role has the whole tab**, with the button to create a query in the toolbar, as the other diagrams.
- **Every diagram takes all the room there is**, down to the bottom of the window.
- A project has an icon of its own in the explorer: it had the one of a folder.

### 1.42.0 (2026-12-26)

- **The performance tests and their reports are kept in the workbench of the gateway**, with everything else, for everyone who uses the schema: they
  were only in the browser. The ones there are in it go up by themselves. It needs the gateway 9.41.0; with one before, as until now.

### 1.41.0 (2026-12-26)

- **The IDE sends its traces**: a span for each request its backend takes to a gateway, so a trace has the IDE, the gateway
  and its databases. By the standard `OTEL_*` variables, as the gateway (`OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318`);
  without them nothing is sent. It has the method, the gateway, the path and the status: never the query nor the credentials.

### 1.40.1 (2026-12-26)

- **Save to file runs without asking for a file**: the file goes to the downloads of the browser. In some Linux desktops the
  dialog of the browser gave no file back, and nothing ran. Asking each time is still there, in the tab Options.
- **Its button says what it does**: `download .jsonl`, with the gzip and the split chosen in Options, in the place of "save to file".
- **A download has no limit of rows**: they are written to the disk as they come, no longer kept in memory (100 000 at most).

### 1.40.0 (2026-12-26)

- **A source removed with what is only its own**: its Remove asks, with a check for each, whether its views and roles, its
  projects, its entities and its mapping go too, and says what each one has. What another source, view or project also uses
  stays. It needs the gateway 9.40.0; with one before, it is removed as until now.
- **The tree shows a change at once**: an element removed, renamed or created in its form is seen without a Refresh.
- **Save to file runs at once**: its button saves with what is chosen in the tab Options (gzip, one file or several, and where:
  asking each time, or straight to the downloads of the browser). It no longer opens a dialog of its own.
- **The options of a query in groups**, by what they are for: where it runs, what a read gives, writes and errors, performance and
  limits, trace and headers, save to file.

### 1.39.0 (2026-12-25)

- **Performance tests** in the workbench (the + of the bar, or a folder): steps that run the queries and scripts of the
  projects and of the workbench, one after another, at once or as a cycle, one group in another, with sleeps, ramps of
  concurrency, limits (p50, p95, p99, errors, per second), warm-up and data taken in turn. As YAML, as a tree and as a
  diagram, with the times while it runs. A report of each run, and the comparison of two.
  The backend of the IDE runs them, `DATA_GATEWAY_IDE_PERF_MAX_CONCURRENCY` (500) calls at once at most; the tests and
  their reports are kept in the browser.
- **The sample data of the known products (Mock)**: the catalogue of a new source marks the products that have it, and the
  wizard offers it in the place of their database: the source can be queried at once, without the product nor a
  connection. With the gateway 9.39.0 or later.
- **What is opened opens in the last tab chosen** (Query, Config, Diagram…), if it has it.
- **"save to file…" no longer does nothing in silence**: data or options that are not valid are said before a file is
  asked for, a dialog the browser can't open is a download, and when no file is chosen it says so, with a button to
  download it.

### 1.38.1 (2026-12-23)

- **The definition of the WebSocket** (Endpoints) shows its AsyncAPI document again: its viewer compiled code, which the
  security of the page stops.
- **Observability and Writes that wait** are in the administration only when the gateway has them; before, they opened to
  say "not implemented".
- **AI › MCP and Endpoints** are in the ten languages of the IDE; they were only in English and Spanish.

### 1.38.0 (2026-12-23)

- **The schemas have a tab of their own**, a click on Schemas in the tree: Information, the list of them with their
  descriptions, as a grid or as cards; and Actions, the import and the export of the workbench. The tree no longer has
  their buttons (a new schema is in the +).
- **View**, in the bar: how what the tab shows can be seen. A list as a grid or cards (the schemas, the tools, resources
  and prompts of MCP), the detail and the arrangement of a diagram, the form of a result.
- **Import**, next to Export: what is saved in the workbench, in the schemas; the rows, in a stage. View, Import and Export
  are before the search, and Help is the last one.
- **The administration in the bar**: edit, save, cancel, delete and go back to the configuration of the users and the
  roles, of the observability, of where the state is kept and of the connections; add, reload and execute as its icons,
  and the filters in its search box. Save all saves them too, but where the state is kept.
- **The + creates in the administration**: a user, an API key (its user is chosen there), a role of the administration and
  a role of the schema. It creates in the connection of the active tab, whatever it shows.
- **The sessions, better organized**: one's own and, by user, everyone's, in two tabs; the connected ones or all of them;
  the sessions of the IDE apart from the connections of the clients; the roles said once, and a filter. Closing the
  others asks first.
- **The diagram of an entity** has it in the centre, with every entity it is related to directly and the names of the
  relations.
- **The editors take all the height there is**, in every view that has one.
- **The name of a schema is over its tabs**, as the one of a stage, a mapping and a source.

### 1.37.0 (2026-12-23)

- **One bar over all**, the explorer and the tabs, which starts with the menu of the app; the count of the connections and
  their refresh go (each connection has its own). It is for the active tab: edit, save, save as, cancel, rename, delete, undo and redo, always in
  the same place and disabled when they don't apply; copy, format and the wizard for a query. The buttons of each view are
  there now, as the one that shows or hides the explorer and the + that creates.
- **Save all**: saves the tabs with changes, one at a time. The one that fails keeps its changes and is named; the ones
  without a name are asked for it at the end. The forms show the • of their changes too.
- **The tools of a diagram in the bar**, as icons grouped by what they do; a second line when they don't fit. How many
  entities and relations it has is shown on the diagram.
- **One search box**, which looks in what the tab shows: the entities of a diagram, the rows of a list, or the text of a
  query, a script, a function or a YAML (Enter and Shift+Enter go through the matches).
- **The + of the bar creates everything**: what goes in the application, the domain, the infrastructure and the workbench
  of the schema of the active tab, only what the credential may write; and a connection, no longer at the top of the tree.
- **Export**, on the right with the search: all that what the tab shows can be saved as (the YAML of an element, a text, a
  diagram, a result, a plan, the rows of an entity). The diagrams of a stage and of a plan can be exported too.
- **Information**, the first tab of every item: its name, its description and what is relevant of it; then the tabs it had. Of a
  schema, the view, the role of that view and the stage it works with are chosen there.
- **Help**, between the search and Export: the pages of the wiki of what the tab shows (how it is done in the IDE, what it is
  in λORM), in the language of the IDE or the nearest one the wiki has. The Help of each form is now there.
- **A query and a script are created apart** (New query, New script), each with its name, its description and its folder.
  Their tab no longer asks the schema, nor whether it is a query or a script.
- **A query of a project**: the same bar, with undo, format and the wizard, and its tab Run is now **Test**, with the data,
  the options, the plan and the history of the workbench.
- **The options of a query have the view and the role**, under the stage: only the ones the credential has.

### 1.36.1 (2026-12-23)

- **The tab Config of a stage**: its editor takes all the height of the view.

### 1.36.0 (2026-12-23)

- **The view of a stage has a tab Config**, its YAML, between Rules and Actions. Edit is now of the whole stage: what is
  changed in a tab is in the others, and one Save writes it; another name, in Information or in the YAML, renames it.

### 1.35.0 (2026-12-23)

- **A stage has three tabs**: Information (its name and its description, new), Rules (its sources in order, with their
  conditions) and Actions. Information and Rules are edited and saved each on its own; another name renames the stage.
  Its description stays after a pull with the data-gateway ≥ 9.38.1.

### 1.34.0 (2026-12-23)

- **The known products by pages** (24, 48 or 96, the choice is kept), in cards and in the list, in the line of the search,
  which is in all of them.
- **The steps of the wizard of a source** are a line with a mark for each one: the ones done have a check, and a click on
  them goes back. Cancel, Back and Next are in the same line, on the right.

### 1.33.0 (2026-12-23)

- **A view with its roles in a file of its own**: the form of a view has *File of its own* (`views/crm.yaml`): with it,
  the view moves there; empty, it goes back to the `lambdaORM.yaml`. The files of the views are with those of the
  projects in the configuration files, and are edited as text. It needs the data-gateway ≥ 9.38.0.
- **A wizard that takes entities from a database**, in the sources of a schema (needs the data-gateway ≥ 9.38.0, with
  `/admin/schema-wizard`): the source or a new connection, its tables, their columns, and what changes in the
  `lambdaORM.yaml`, step by step in a tab.
- **A new source, step by step** (the + of `sources`): of a known product (389 of them with λORM 0.1.23, in cards or in a list, with a
  search), its version and database, its entities and properties, the queries of its project that can be planned on
  them, and its connection, which may be left for later (the source is shown disconnected); or of any other database. A
  prefix for all its entities, empty by default; a known product suggests one (λORM ≥ 0.1.22).
- **A REST API in the wizard of a source** (Unknown → `Http`): it asks for its OpenAPI document (Swagger), by its URL or a
  file, and its entities and properties are chosen as those of a database.
- **An MCP server as a source** (the dialect `Mcp`, λORM ≥ 0.1.22): its form of connection, and the known products with the
  suffix `_mcp`.
- **The known products have their logo**, their site, their source code and its license (λORM ≥ 0.1.22), in cards made again and in the
  list; one without a logo has the icon of its category.
- **test checks the queries too**: besides the tests of the functions, every query of the projects is planned on the stage,
  and the ones that can't be are shown first, with why.
- **A field of a connection from a variable**: the button `${ }` of each field of the form of a source (host, port,
  user, password…) takes it from a variable, says whether the `.env` has it and keeps its value there.
- **The actions in a tab of their own**, in a schema, a stage and a source: each one its button with a short
  explanation, and what it asks or answers under it. Each at its level: a source has the wizard, Compare, push, pull, drop,
  introspect and incorporate, on its database; a stage, fetch, push, pull, drop, export, import, seed and migrations, on
  all its databases; the schema, test, build and version. introspect and incorporate were only in the schema and ran on
  the whole stage.
- **A source has Information and Connection**: its dialect, its mapping, its description (new; the
  gateway keeps it when pull, introspect or incorporate write the file) and the stages it is in; and how it connects.
  Edit edits the tab where one is; in the diagram, it takes entities and properties out of the schema and adds properties
  (from a column of the table, or by hand), with the chosen entity on the right. The diagrams of a source
  and of a mapping fill the view. Help,
  Rename, Remove and Edit are next to the tabs, in a source, a stage and a schema.
- **A mapping is read and edited in one view**: its tabs, Help, Rename, Remove and Edit in its header, and no other tab to edit
  it. Its list is a grid: the table of each entity and, unfolded, its columns, their types, sizes and read expression, edited in
  their cells, moved by ↑ ↓ or by their handle; a column used twice is marked. In the diagram, the chosen table is on its right, from top to bottom, and its width can be changed.
- **The List of a source**, before its Diagram: its entities with their tables and columns, the grid of a mapping. Edited, also
  entities and properties are taken out and properties added; List and Diagram edit the same draft, saved in one write.
- The stage of a source is asked only when it is in several.
- **The preview of push and drop** with the gateway in Rust: their SQL, by entity (it showed `[object Object]`).
- **Pull**: the columns of a new table are shown to choose (with the gateway in Rust the step had none).

### 1.32.0 (2026-12-21)

- **The form of a mapping**: Edit on a mapping opens its form on the same tab (List or Diagram); the form has Config
  (its YAML), List and Diagram (each table as `entity : table`, each row its column and its dbType). A table chosen shows
  on the right its table and its columns in the order of the columns of its table (↑ ↓ move one: some engines are
  faster with one order); a column chosen, its mapping (column, dbType, length, precision, scale, readMappingExp). A
  column mapped for the first time keeps its place.
- **The order of the properties in the lists**: the List of a mapping and the Properties of an entity, alphabetical
  (the default) or as declared, the same choice as their diagram; `#` stays the place as declared.

### 1.31.0 (2026-12-21)

- **The order of the fields**: in the Options of a diagram (of the domain, of an entity, of a mapping, of a source, a
  saved one) and of the query wizard, the fields of each entity alphabetical (the default) or as the entity, or its
  mapping, declares them (in some engines the order of the columns matters for performance); a saved diagram keeps it.

### 1.30.0 (2026-12-21)

- **Workbench: drag and drop**: queries, diagrams, panels and folders are dragged from one folder to another, in their
  project or to another one (into a project itself too); a project is not dragged, and nothing goes out of the projects.
- **Query wizard: an entity in several parts of a query**: an entity already in the query joins again by another relation
  (a self relation too) as `relation/entity` (`customer/Customers`), a box of its own with its own fields, labels, filter
  and order; the + of a box offers it. A query written by hand with an entity in several includes is read the same way.
- **The stage of a query is the schema's**: in the options of a query, an empty stage or view names the one of the schema
  (`dev (default)`), the one chosen next to its name in its tab; choosing one in a query chooses it in the schema too, so
  its tab and the tree show it.

### 1.29.0 (2026-12-17)

- **AI › MCP › Prompts** (gateway ≥ 9.25.0): the prompts of the MCP of a schema, as a grid or as cards; one opened, its
  arguments filled in, **Get** shows the messages as the agent gets them.

### 1.28.0 (2026-12-17)

- **AI › MCP › Resources**: what the MCP of a schema gives an agent to read (the domain, each entity as a template,
  the guides and the pages of the documentation), as a grid or as cards, filtered like the tools; a click opens one with
  its content (Markdown or JSON), a template asks for its parameters first.

### 1.27.0 (2026-12-17)

- **Sessions: who connects and with which roles** (gateway ≥ 9.23.0): a column with the roles of each session; the
  connections with a credential (REST, WebSocket, MCP, AI agents) with their client, transport, key and what they
  called, without a close button (cut them by disabling the key).

### 1.26.0 (2026-12-17)

- **The AI agents of the gateway** (gateway ≥ 9.22.0): their users and roles marked "Of the AI agents"; on the roles of a
  schema without the view `agents`, a card that adds it.

### 1.25.0 (2026-12-17)

- **The MCP tools on the page of permissions** (gateway ≥ 9.21.0): next to each action of the gateway and of a schema,
  the tools it shows; then a table of every tool with its server, the permissions that show it and what else the
  configuration must say. ✎ marks the ones that write.

### 1.24.0 (2026-12-17)

- **The page of a tool**: its title, name and MCP at the top with an icon of what it does (reads, changes, may
  destroy), its description and its annotations under them, then the tabs. **Definition** shows only its input and
  output schemas (Form or YAML, the switch next to the tabs); the values of an enum wrap as chips.
- **The tools as cards**: an icon and a coloured edge by what it does, its title over its name, its description (three
  lines), its parameters as chips (`*` required, the first six), its annotations and how many examples it has.

### 1.23.1 (2026-12-17)

- **Executing a tool failed with "The input schema can't be checked"**: Ajv compiles each schema into JavaScript (`new
  Function`), which the Content-Security-Policy of the IDE forbids (no `unsafe-eval`). The request is validated with
  `@cfworker/json-schema` (MIT, no dependencies), which interprets the schema instead; the CSP stays as it is.

### 1.23.0 (2026-12-17)

- **The examples of a tool in a combo** (Request): each with its name, its description under it, and its request in the
  editor (YAML or JSON) when picked. From `x-examples` of its input schema (data-gateway ≥ 9.18), else its `examples`,
  else one made from its schema.
- **Execute a tool** (AI › MCP › Tools): its page has three tabs, Definition, Request and Response, and **Execute** at
  the top right. Request: the arguments in YAML or JSON (Monaco, the request rewritten when the format changes),
  **Example** (the `examples` of its input schema, one after the other; without them, its required properties),
  **Clear** and **Execute**; the request is validated against the input schema first (Ajv, MIT) and each problem is
  shown with its path, nothing is sent while it doesn't fit. Response: what the tool answered (its `structuredContent`,
  else its text parsed when it is JSON) as YAML or JSON, with its time and whether it failed.
- The description of a tool follows the theme (every textarea of the IDE does).
- **Administration › Tools removed**: the tools are in AI › MCP. Its testers are opened from Endpoints (**Try it** in
  WebSocket and MCP HTTP); the REST API is the Definition of HTTP.

### 1.22.0 (2026-12-17)

- **AI › MCP › Tools** in the administration of a connection: the tools of its MCPs — that of the administration (the
  management port, `/admin/mcp`, always there) and that of each schema (the `mcpHttp` transport) — filtered (name,
  title, description; `+` is AND), as a grid or as cards. A tool opens in its tab with its name, description, input
  schema and output schema, as a form or as YAML.
- **Endpoints** in the administration: HTTP, HTTP SSE (`{schema}/subscribe`), WebSocket, MCP HTTP (and its HTTP+SSE
  with `legacySse`) and MCP WebSocket, only those the gateway exposes and only when the credential of the connection
  has a data permission in some schema. Each one says how to connect: its URL, the path of a schema, the protocol,
  the credential header, its document, the schemas it may use with their permissions, and an example (curl,
  JSON-RPC, the configuration of an MCP client).
- **The definition of each endpoint**, a tab next to its connection: HTTP its OpenAPI in Swagger, HTTP SSE the same
  OpenAPI with only its operation (`subscribe`), WebSocket (and MCP WebSocket, when the gateway publishes it) its
  AsyncAPI in AsyncAPI's own viewer (`@asyncapi/react-component`, Apache 2.0, its standalone bundle for the browser,
  loaded only when it shows).

### 1.21.0 (2026-12-16)

- **Every option in Options** (data-gateway in Rust ≥ 9.16): besides stage, view, chunk size, try all can, keep
  null/empty, headers, timeout and max iterations, now max rows, include cache, trace, transactional, max connections,
  max connections per source and (a script) rollback. The option trace and the check trace next to run are one
  (`@lambdaorm/ui`).

### 1.20.0 (2026-12-16)

- **The trace of a query** (docs/TRACE.md, data-gateway in Rust ≥ 9.15): a check **trace** in Execute (off by
  default), next to run, execute queued and save to file. Checked, run asks for `options.trace` and a tab **trace**
  appears between Plan and History: what λORM did for the query (its compilation, the connections, each sentence with
  its includes, the transactions) as a tree with their times as bars, live while a read in streaming runs, and the
  detail of the span chosen (its sentence, its parameters). Unchecked, nothing changes (`@lambdaorm/ui`).

### 1.19.1 (2026-12-15)

- **Plan without the button "ask again"**: the tab asks for the plan when it is opened and again when the query or its
  options change, after half a second without typing (not at every key) (`@lambdaorm/ui`).
- The owner of the lab sees the whole schema (`default.owner`).

### 1.19.0 (2026-12-15)

- **Plan is a tab of the query**, next to Data, Options, Execute and History: opened, it asks for the plan of the query
  as it is (again only when the query or its options changed; "ask again" anyway). Execute shows the result directly
  (`@lambdaorm/ui`).
- **The diagram of Plan in swimlanes domain, mapping, dialect and source**: a table by sentence (the root and each
  include) with the properties of its map and its filter, sort and page below, as the wizard draws a query; its mapping
  beside, each property joined to its column; the SQL (or the pipeline) of its dialect; its source. A table, a row or a
  section chosen shows its detail (`@lambdaorm/ui`).
- **Users and roles of the gateway in Rust** (≥ 9.14): the screens of security work on it.

### 1.18.0 (2026-12-15)

- **The diagram of Plan has swimlanes**, left to right in the order λORM goes through a query: query, domain, view,
  mapping, source and in memory. Each field goes through the lanes that do something with it (its `readExp`, the mask
  of the view, its column) into the sentence that runs; a filter is in the lane of its origin (`@lambdaorm/ui`).
- With the gateway in Rust ≥ 9.12, the queries, scripts, diagrams and panels saved in a workspace are read and saved.

### 1.17.0 (2026-12-15)

- **Plan shows everything λORM does with a query**, in two sub-tabs: **Diagram** (the query, its sentences with their
  clauses, the filters the mapping and the view add, its fields with their columns and expressions, the mappings and
  the sources, what runs in memory; a box chosen shows its detail on the right) and **YAML**. It is the only view of
  the workbench: metadata, model, parameters and constraints are in it. Without `metadata.read` (or with an older
  gateway) it shows the plan alone and says why (`@lambdaorm/ui`).
- **The parameters of a query fill its data from a button of the tab Data**; the check while typing uses
  `/parameters`, which needs only `read` (`@lambdaorm/ui`).
- **`metadata.read`** among the permissions of a role, with its description (gateway ≥ 9.11).

### 1.16.0 (2026-12-15)

- **An enum has two tabs**: Config, its YAML with its description, and List, its description and then its values with
  theirs; Help, Rename, Edit and Remove as in the other elements. Its description is written in a field as wide as the
  form, with the colors of the theme (`@lambdaorm/ui`).
- **Save, Save as, Undo and Redo**, the same in a query and in a diagram: icons with their tooltips at the start of
  their bar. A diagram undoes and redoes its changes (boxes moved, added or removed, its options) and can be saved as
  another one (`@lambdaorm/ui`).
- **The query wizard writes its query back in the tab it was opened from**, with its name, also when the query was
  written by hand or is new; it opens another tab only when that one was closed (`@lambdaorm/ui`).
- **The panel of a box of a diagram lists the relations of its entity**, checked when the entity they go to is in the
  diagram (the check adds it or takes it out); the option **show descriptions** shows the descriptions of the domain in
  that panel and on hover of the boxes, their rows and the lines (`@lambdaorm/ui`).

### 1.15.0 (2026-12-13)

- **How many rows a result shows**: a choice in its bar (20, 50, 100, 500, 1,000, 5,000, all), 20 to start (it was
  1,000); the text too large to show says its own size and offers fewer rows
- **A wizard tab of a session before opens**: a wizard tab restored from a session of IDE 1.13 failed with "Cannot read
  properties of undefined (reading '<entity>')"; it opens now as the same query (`@lambdaorm/ui`).
- **The properties of an entity, in the boxes of the diagrams and in the explorer**: PK / FK, the icon of their type, then their name
- A filter of a diagram that no entity matches says so (it was "Drawing the model…" forever)
- The columns of the query wizard have an icon of their own (they had the one of a string)
- A source whose variable is not in the .env but that Test connects (the gateway has it from its environment, as in a
  container) is not a warning

### 1.14.0 (2026-12-13)

- **The bar of the diagrams, as icons**: Save and Entities are icons with their tooltips; the filters of entities and
  of properties are in the form of a **Filter** icon, applied by its **Apply** (the icon is marked while one is
  applied); **show** and the names of the relations are in the form of an **Options** icon (`@lambdaorm/ui`).
- **The fields of each box**: a box selected in a saved diagram opens a panel on its right to choose the fields it
  shows; Save keeps that choice with the diagram, by entity (the diagrams saved before show every field).
- **The type of a field as an icon**: the boxes of the diagrams show an icon of the kind of each type (text, number,
  boolean, date, json, enum, key), the whole type (`string(80)`) as its tooltip, instead of the type with its length.
- **The query wizard, table by table**: a click on a box of its diagram opens the form of that table (the entity it
  starts from or one it includes): its fields with a check (all of them at first) and the label each one has in the
  result, columns of its own (a label and an expression), its filter and its order; the page, only of the entity it
  starts from. The boxes show only what each table reads, its filter, order and page. The button **query** of the bar
  shows the query as it is written. Wizards saved before open as the same query (`@lambdaorm/ui`).
- **Save to file in several files**: **save to file…** opens a dialog with gzip and **split into several files**, by
  rows per file or by MB per file (before gzip). The files are named after the entity the query starts from and the
  date, `Orders_20261213-093005.jsonl`, or `Orders_20261213-093005_1.jsonl`, `_2`… when split. Chrome, Edge and the
  desktop IDE ask for a folder once and write every file in it as the rows come; Firefox and Safari download each file
  when it ends, so in several files they have no total limit (`@lambdaorm/ui`).
- **The first rows of a large result**: the tree, the table, JSON and YAML (Monaco) show the first 1 000 rows of a larger
  result, with a banner above, "First 1,000 rows of 25,340", and **download all** (JSON, YAML, TXT) and **save to
  file(s)…** to have every row (`@lambdaorm/ui`).
- **The connection of a source like DBeaver's**: creating or editing a source offers a form by dialect (host, port with
  the default of the dialect, database, user, password, its options; the url of MongoDB built from its parts; the file
  of SQLite; the url, proto and service of Http and Grpc), a variable of the `.env` (`${NAME}`) or its JSON as it is.
  A password written in the form is noticed (it would go to `lambdaORM.yaml` as it is) and **Keep in a variable** writes
  the connection in the `.env` and leaves `${NAME}` in the source. **Test** asks the gateway to open it and says in how
  many ms, or why not: the source saved as the schema serves it, or the connection being edited without saving it
  (data-gateway ≥ 9.7, `infrastructure.write`) (`@lambdaorm/ui`).

### 1.13.2 (2026-12-10)

- **A reload keeps the administration**: after a reload the IDE read the permissions of the session from the whoami of a
  schema, which has only those of the schema, so Users, Security, Observability and Persist vanished until a new
  login. It reads them from `/admin/me`, as the login gives them (whoami only for a gateway without users nor roles).
- **The healthcheck of the image follows `PORT`**: it asked `127.0.0.1:8080` even when the server listened on another
  port, so a container with `PORT` set was `unhealthy` while it served (lab two-gateways, `PORT=19560`).

### 1.13.1 (2026-12-10)

- **A large result no longer weighs down the page**: the tree of a result draws the children of a node only while it
  is open, 100 at a time (a result of nested includes was hundreds of thousands of elements in the page, redrawn while
  streaming); **clear** lets go of the result, and a new run lets go of the previous one (`@lambdaorm/ui`).

### 1.13.0 (2026-12-07)

- **The file of a saved result, with its path**: the result and the **history** tab show the file a query was saved to
  and a button copies it. The desktop IDE saves with the native dialog and writes the file itself, so it keeps the whole
  path; a browser tells the page only the name of the file (not its folder), and the IDE says so (`@lambdaorm/ui`).

### 1.12.0 (2026-12-07)

- **Save to file**: next to **run**, **save to file…** runs the query in streaming into a JSON Lines file (`.jsonl`, or
  `.jsonl.gz` with gzip), a row per line, without keeping the rows in the browser. In Chrome, Edge and the desktop IDE
  the file is written to the disk as the rows come, with no limit (100 000 employees with 4 includes: 146 MB, 15 MB
  gzipped, in about 5 s); in Firefox and Safari it is downloaded at the end, at most 100 000 rows. A file that failed
  halfway keeps its rows and is shown as incomplete (`@lambdaorm/ui`).
- **History tab**: every execution of the schema (the last 100), with its status or error, rows, size, total time,
  time until the first rows and the file it was saved to; a query goes back to the editor with a click. Failed
  executions are kept too; the rows never are. The result shows the total time in ms, s or min, and the time until the
  first rows of a read in streaming (`@lambdaorm/ui`).

### 1.11.0 (2026-12-06)

- **Large results**: with a gateway ≥ 8.2, **run** reads the query in streaming (NDJSON) and shows its rows as they
  come, with **stop** (the rows read until then stay); it keeps at most 100 000 rows and says so when it stops there.
  The **table** view has all the rows and draws only those in sight; the json and yaml views are built only when chosen,
  and a result over 10 MB is exported instead of shown as text. With an older gateway, a write or a query that can't
  be streamed, it runs as before (`@lambdaorm/ui`).
- The backoffice exports **all** the rows of an entity in one read in streaming instead of page by page (`@lambdaorm/ui`).

### 1.10.0 (2026-12-04)

- **The query workbench**: its tabs are **Data**, **Options** and **Execute** (it was **Result**). Execute reads
  **run** | **result** **plan** **metadata** **model** **parameters** **constraints**: **run** (it was **execute**) executes the
  query and shows its rows in **result**; plan, metadata, model, parameters and constraints
  are views, each one asks λORM when it is chosen, and **result** shows the rows of the last run again without running
  it. **parameters** shows the parameters λORM says the query asks for (it still completes the data, without switching
  to **Data**) (`@lambdaorm/ui`).
- **A query of a project**: its body completes the model (entities, properties, relations, clauses, functions and the
  parameters of its signature) with the typings of the schema; its tab **Run** executes it by its name
  (`POST /{schema}/queries/{name}`) with its parameters and a view; its signature warns, before it is saved, of what
  λORM 7 refuses (a result type, a namespace that is an entity, an enum or `orm`, unknown types) (`@lambdaorm/ui`).

### 1.9.0 (2026-12-04)

- A **YAML** editor has a toolbar above it: expand all, collapse all, collapse to a level (1 to 5), undo / redo (when it is edited), find / replace, copy
  all, line numbers (shown or hidden), the overview on the right (the whole text in small, as the outline of a
  diagram), wrap long lines and, when it is edited, Format (`@lambdaorm/ui`).
- The tabs of a view, a role and a mapping in the order **Config**, **List**, **Diagram**, with an icon each (the
  ones of a domain and a source too); they open on the first, **Config** (`@lambdaorm/ui`).
- What fills the height (an editor, a diagram) opens at it, not growing to it, and ends at the bottom of the tab: the
  body of a function no longer shrinks to its text, the diagram of a domain is drawn on all its room and fitted to it
  (again while it is not zoomed nor moved, when its room changes) (`@lambdaorm/ui`).
- **domain** opens in two tabs: **Config** (its YAML, the editor down to the bottom of the window) and **Diagram** (all its
  entities; a double click opens one) (`@lambdaorm/ui`).
- **The help of the editors**, as VSCode gives it: over a name, a tooltip with its signature and what it does; while
  the arguments of a call are written, its parameters with the one being written marked. In the expressions, the YAML
  and the signatures (from their suggestions); the body of a function, a script, a task or a listener is 3xpr now, with
  the functions of 3xpr, the ones of the application (`geo.` suggests its functions) and the parameters of its
  signature; after a parameter that is an entity (or an abstract one), its properties and relations, through a
  relation too (`person.firstName`, `order.customer.name`) (`@lambdaorm/ui`).
- **infrastructure** in two nodes: **in** (views, source code, state) and **out** (config, mappings, sources, stages,
  variables), each with its icon (an arrow into a folder, one out of it), all in lowercase as the rest of the tree. A query, a script or a
  function shows in the tree by the name it is called, its namespace too (`geo.distance`), and a function with the icon
  of its kind (expression ƒ, dialect a database, transformation) in the tree and in the + (`@lambdaorm/ui`).
- An element of a project (a query, a script, a function, a listener, a task, a folder) is **renamed** and
  **deleted** from its form: **Rename** (its new name in a dialog; the name of its signature and the calls of its tests
  change too) and **Delete** (asked first), next to **Edit**. When the schema doesn't start with the change it stays as
  it was. The body of a query, a script or a function fills the window down to its bottom (`@lambdaorm/ui`).
- For data-gateway 8.0 (λORM 7): a **signature** says the name a query, a script or a function is called by, with a
  namespace or without one (`geo.distance(a:number, b:number):number`, or `distance(…)`: global); the tests run by that
  name, and the placeholder of a test says it. The **+** of a project adds a **script**: its form has **Definition**
  (its signature and its body, a script of 3xpr with `orm.execute`) and **Tests** (each one with its data, as JSON, and
  what it is expected to give); saved only if its tests pass (`@lambdaorm/ui`).
- **A mapping**: its tabs are **List** (its entities; it was **Entities**; it opens with it), **Config** (the mapping as
  the `lambdaORM.yaml` has it, in YAML) and **Diagram**. **Edit** on List or Diagram opens its form; on Config, edits its YAML there and
  saves it with the version read (`@lambdaorm/ui`).
- **A view and a role**: the same tabs, **List** (its entities; it was **Entities**; it opens with it), **Config** (the
  view or the role in YAML) and **Diagram**. **Edit** edits on the tab it is on: the diagram, the list or its YAML (`@lambdaorm/ui`).
- The tabs: Close, Close others and Close all with the right click of a tab; the button ⋯ of the bar is gone
  (`@lambdaorm/ui`).
- The editors of YAML and of files fill the view down to the bottom of the window: one scroll, the editor's (the page
  scrolled with it) (`@lambdaorm/ui`).
- **The projects of the application in the tree**: **application** unfolds into its projects, each one into its folders
  and elements; its **+** creates a project (in its own file), and the **+** of a project or a folder adds a folder, a
  query, a listener, a task or a function by its kind (expression, dialect, transformation): its name and description,
  then its form in a tab (its body, its signature, its tests…), created by its **Create**. An element of the tree opens
  that form, read only until **Edit**.
  Its name still opens the application as YAML, read only until **Edit** (`@lambdaorm/ui`).
- **The tests of a function**, run from its form: **Run the tests** (as saved) shows the result of each test by dialect
  under them; its signature (and the one of a query) suggests the types, the entities, the abstract entities and the
  enums of the domain (`@lambdaorm/ui`).
- **Format** in the editors of YAML: while one is edited, its button (or Shift+Alt+F) writes it well, its comments
  kept (`@lambdaorm/ui`).
- **A schema with an error opens anyway**: its tree is there as always, the element in error marked with ⚠, and so are
  the nodes above it; its form says what is wrong on the part where it is, to fix it from there (`@lambdaorm/ui`).
- **The form of a function** in two tabs. **Definition**: its **signature** with suggestions (the types of λORM, the
  entities, the abstract entities and the enums of the domain), **deterministic** on its right; of a dialect function
  its **base** (3xpr, checked, its parameters as variables) and a card for each **dialect** whose template suggests
  `{param}` and `{param.property}`, dialects added and removed. **Tests**: its tests and their run. The description in
  a larger box. A function is saved only if its tests pass: when they fail, the tab **Tests** shows what failed and
  the function stays as it was (`@lambdaorm/ui`).
- **The tree of a schema**: **application**, **domain** and **infrastructure** right under the schema (the folder
  **Metadata** is gone), then **workbench**. **infrastructure** has **config** (the `lambdaORM.yaml` and the file of each
  project of the application, both edited with the version read), its sections, **state** and **source code** (they
  were next to **Metadata**). The file of a project needs data-gateway 8.0 (`@lambdaorm/ui`).
- For data-gateway 8.0 (λORM 7): the YAML of **Application** completes the projects (`projects`, their elements by
  type) and its **Help** opens the page of the application in the wiki (`@lambdaorm/ui`).
- The pull of a source shows the schema of the database it reads (`dbSchema`, λORM 6.1.0, `@lambdaorm/ui`).

### 1.8.0 (2026-12-02)

- **The projects of the application** (Data Gateway 7, λORM 6, `@lambdaorm/ui`): under the application in the explorer,
  its projects; one in its file opens in an editor of its own (read, Edit, saved with its version, the issues of an
  invalid one), one written in the lambdaORM.yaml opens the application. The command **test** runs the tests of the
  functions of the projects and shows each function on each dialect with its error.
- A mapping extends one mapping or several (a list separated by commas), as an entity.
- The build of the code has only the language `node`: `client-node` was the code for `@lambdaorm/client`, which no
  longer exists (`@lambdaorm/ui`).
- **The view of a source** (`docs/SOURCE.md`, `@lambdaorm/ui`): a source of the explorer opens with two tabs.
  Information has its form and the stages that route entities to it (their condition, how many entities). Diagram
  draws the entities of the stage chosen with their tables, columns and native types (`varchar(80)`, `numeric(10,2)`)
  (Physical) or as entities (Logical). On that source alone, each with its preview: **Compare** (λORM's fetch: the
  boxes and the properties missing in the database or that differ, marked, with both values on hover; a summary ⊖ ⊕ △;
  the tables only in the database), **push** (its sentences by entity, any can be left out), **pull** (the entities by
  status; their columns, new, changed or gone, and the names of the new ones and a prefix of the tables; then the diff
  of the lambdaORM.yaml; the rule `entity.in([...])` of the stage can take the new entities), **drop** (typing the
  source) and **incorporate**. A source `Http` or `Grpc` is an API: its entities, without those commands. Needs
  data-gateway with the commands of one source.

### 1.7.0 (2026-12-01)

- The options of a query have keep null (`includeNull`) and keep empty (`includeEmpty`) (`@lambdaorm/ui`).
- A query colors its clauses (`.filter`, `.include`, `.map`…) apart from the properties of its entities, in the editor,
  the script and the wizard (`@lambdaorm/ui`).
- The query has the room of its tab: Data, Options and Result as tabs under it, in a panel that folds and is resized;
  its functions and its parameters in their colors (`@lambdaorm/ui`).
- What the role doesn't allow is said plainly (`@lambdaorm/ui`): a query refused, the entities of a diagram the role
  doesn't see, an entity it doesn't see, a refusal in the administration; with the role and how to choose another.

### 1.6.1 (2026-12-01)

- The node of the Administration with what the gateway adds to the roles of λORM of each schema says **Roles by
  schema**; Help of the form of a role opens the page of the roles in the wiki.

### 1.6.0 (2026-11-30)

Needs data-gateway 6.0 (users with the roles of the views of λORM, the actions of each section of the schema:
`docs/DATA_GATEWAY_AUTHORIZATION.md`) and λORM 5 (`@lambdaorm/ui`).

- **The tree of the Administration:** **Users**, **Security** (**Authentication**; **Authorization**: the **Roles** of
  the administration, the **Roles by schema** — what the gateway adds to each role of λORM: stages, actions, limits —
  and the **Permissions**), **Activity** (**Sessions**, **Writes that wait**), then Observability, Persist and Tools.
- **Users:** each with its roles in each schema (checkboxes by schema, the wildcards `*` and `<view>.*` too), its roles
  of the administration, its context, a new password and its API keys; a new key is shown once.
- **The connection** says, by schema, the role of λORM and the stage it works with; the tab of a schema chooses them
  (View, Stage) and the tree of the schema is read again.
- **Views and roles** (from `@lambdaorm/ui`): their forms with a Diagram and the list of their entities, a property
  grid that folds and is resized; childs (on a pattern too), filters, masks and new properties of a view; read, write,
  readExp and writeExp of a role, by entity and by property. Help opens the wiki.
- **Diagrams:** a search of entities with autocomplete and filters with `*` and `+`, Arrange in six ways, boxes moved
  anywhere; the query wizard in a tab of its own.
- **The inheritance** read from `/domain` (without schemaRead), `domain.abstracts` in the tree, the forms and the
  diagram, `extends` with several bases.

### 1.5.0 (2026-11-27)

Needs data-gateway 5.0 for its administration (Roles by schema, Access, Persist, Observability) and who a connection
is; with a gateway of 4.x the rest works as in 1.4.

- **Abstract entities:** the domain of the explorer lists them apart, in **Abstracts** (before Entities and Enums),
  read from the lambdaORM.yaml; each one is shown and edited as an entity, and its view has the tab **Extended by
  (n)** with every entity that extends it. An entity says what it inherits: its form shows the inherited properties
  and relations apart, by the base that declares them (read only, with a link to it), and its view says
  `extends <base>` and, by property and relation, where each one comes from. In the diagrams an abstract entity is
  drawn apart (a dashed border, its name in italics with «abstract»), and the diagram of an entity has **options**:
  the names of the relations, its related entities and the entities it extends (checked at first).
- **A key entered after opening the IDE** asks again what its credential may do: its administration appears and its
  domains are read again, without reloading the page.
- **Administration, in the explorer:** each connection has a node **Administration** above its schemas, with what its
  credential may do: **Roles** (the permissions by role, a role by row and a permission by column, with its schemas;
  Add role; and each role as a node: all it gives, its permissions and, by schema, its views and stages with the
  defaults marked, with Edit and Remove; Edit has a box per permission and, for each schema chosen, its views and
  stages to check and the default view and stage), **Access** (each key or token, where it applies, its roles and its context; never a secret),
  **Persist** (where the gateway keeps its administration; inside it **Config**, its lambdaORM.yaml in Monaco whose
  mapping can be edited, and **Connection**, its database, to move it: the state is copied and the gateway restarts),
  **Sessions**, **Writes that wait**, **Tools** (REST API, WebSocket, MCP) and **Observability** (Metrics, Logs,
  Traces: what is sent, the OTLP exporter and where it is seen in Grafana, saved and applied at once). Needs
  data-gateway 5.0.
- **The page of a connection** has only the connection: its form and who it is there, its user and its roles with
  their permissions, views, stages and schemas (`GET /admin/me`). Its tabs (Tools, Roles, Sessions, Writes that wait)
  moved to Administration.
- **The traces of an entity, from its gateway:** the link of an entity to its traces in Grafana comes from the
  configuration of the gateway (`observability.explore`, data-gateway 5.0, `GET /observability` of its management).
  The section **Observability** of a connection (Grafana URL, Tempo datasource) is gone: what was saved there is no
  longer used.
- **The explorer on the left:** the box of the connection fills the height of the side and grows with its tree; past
  the height, the side scrolls and its heading stays.

### 1.4.0 (2026-11-26)

Works with any data-gateway 4.x; the roles of the gateway and the view in the options need data-gateway 4.4.

- **Roles of the gateway:** with the permission `roles` (data-gateway 4.4), the tab **Roles** of a connection lists the
  roles of its configuration (read only) and those of its state; **Add a role**, **Extend** one of the configuration
  (more views, stages or permissions, in every schema or in one), edit or remove one of the state, with a reason; its
  changes, who and when.
- **The options of a query** offer the stages the roles of the credential allow and, when they give more than one, the
  view (data-gateway 4.4).
- The permissions `approve`, `destructive` and `roles` in the list of the permissions of a connection.

### 1.3.0 (2026-11-26)

Works with any data-gateway 4.x; the files of a property and the writes that wait need data-gateway 4.3.

- **Sign in with the identity provider:** a connection can authenticate with **OpenID Connect (sign in)**: its issuer,
  a public client with PKCE and its scopes. **Sign in** opens the login of the provider (a window of its own; in the
  desktop app, the browser of the system, back to a loopback of the app); its token stays in the tab and is renewed
  before it ends. The backend of the IDE reaches the provider: its origin goes in `DATA_GATEWAY_IDE_TARGETS`.
- `DATA_GATEWAY_IDE_CONNECT_SRC`: the storages of the files the page may reach itself (the bytes go straight to them);
  the desktop app allows `https:`.
- **Files:** in **Data**, a property that keeps files (data-gateway 4.3) opens its file, and with `write` uploads
  another (straight to the storage) or removes it.
- **Panels:** **New panel** in the workbench: cards of queries shown as a number, a table, bars, lines or a pie;
  refreshed by hand or every so often; saved in the workbench.
- **Writes that wait:** with `approve`, the page of a connection has the tab of the writes of agents that wait for a
  person (data-gateway 4.3): what each would run, its data and who asked; approve it (it runs as who asked) or reject it
  with a reason.
- **Vectors and points** (λORM 3.15): the forms of the schema offer `vector` (its dimensions) and `point`, and the
  indexes `hnsw`, `ivfflat` and `spatial`; in **Data**, a point shows as longitude, latitude with a link to a map and
  is edited in two fields; a vector shows its first numbers and how many, and is written in the form of a row.
- **Its icon:** λORM on a blue rounded square, only the λ where λORM can't be read (a tab of the browser, 16 to 48
  px); in the browser (favicon) and as the icon of the desktop app.
- **The desktop app** has no bar of a menu on Windows and Linux (the page has its own); on macOS only the menu of the
  app and Edit.
- **The tree:** each connection is a card, its explorer inside, with its heading on one line: the name, and its URL
  smaller and muted.

### 1.2.0 (2026-11-26)

Works with any data-gateway 4.x: the table uses `execute`, with the credential of the connection.

- **The data of an entity as a backoffice:** with a credential that writes, a double click changes a cell (only while
  it still has what was read: if someone changed it, the table says so), **Add a row** and **Delete the row**; any
  credential sorts by a column, filters with a condition and exports the page or everything (up to 100 000 rows, with
  progress) as CSV, JSON or Excel (.xlsx).

### 1.1.0 (2026-11-25)

For the data-gateway 4.1.0; what needs it says so (an older gateway doesn't offer it).

- **The identity:** a connection takes the token of an identity provider as its **Bearer token (JWT)**; when it
  expires the connection says so and asks for a new one. The workbench says the **view** of the credential (the gateway
  chooses it by the identity), and the options of a query no longer offer one.
- **Commands:** the preview of **push** (and of **migrate**) lists the changes that can lose data and runs them only
  once allowed; **migrations** shows the history of the stage, with **go back here** on an applied version
  (**migrate**); **seed** shows its files and inserts the rows that are not there.
- **History:** the changes of a schema (who, when, what, the diff and the element before and after) in the view of the
  schema and in the tab History of an entity.
- **A change of another session** (another IDE, the administration of another person) is announced with who changed
  what and a Refresh; a form that meets a change says who made it.
- **Traces:** every request carries a W3C `traceparent` (the requests of one action share a trace), so the gateway and
  λORM continue it; a connection can say where its Grafana is (and its Tempo datasource), and an entity links to its
  traces.
- **The diagram of a stage:** each source with the tables that live in it and those whose reads or writes it takes; and
  every diagram has an outline.
- **Entities:** their constraints in a tab of their own and under the properties they use; the `readValue` and
  `writeValue` of the properties; the keys with the indexes (**Keys and indexes**), in the view and in the form;
  **Relations (n)** counts its own relations.
- **The query wizard** reads a query it didn't write (or one edited by hand), shows a table without a map with every
  field ticked, and its help gives an example of the entity.
- **The explorer:** the state and the source code of a schema under its metadata; the actions of a connection, a schema
  and an entity in what opens when it is chosen; what is saved shows as **Workbench**, and **New project** opens a
  dialog of that name.
- **The app:** its menu named λORM Data Gateway, on top; every request with its session; a connection by its name.
- **Texts:** the names of λORM (source, stage, view, mapping, domain, plan, metadata, execute, Workbench) stay as
  written in the ten languages and the rest is translated (the tabs of a result, Metadata, About); the variables
  (.env) have the headers of their columns.

### 1.0.0 (2026-11-23)

**The desktop app** (`packages/ide-desktop`, Electron): the IDE for Linux (AppImage, deb), Windows (installer) and
macOS (dmg, zip), x64 and arm64, from the releases `ide-v<version>` of this repository. The app is served at
`app://ide` and its proxy listens on `127.0.0.1` for its page only (a token per run). Windows and the AppImage update
themselves; macOS and the deb tell that a new version is out. Not signed yet.

The UI of the data-gateway becomes the data-gateway-ide, its own image (`flaviorita/data-gateway-ide`): no home, no
login. It connects to data-gateways (4.0.0 or later), each with the URL of its `management` port and its credential
(API key, bearer, basic or none); their schemas, workspaces and projects stay in them, as a database IDE connects to
databases.

- **Its backend** (`server/server.mjs`, Node) serves the app and is its proxy: the browser talks only to it, and a
  request to a gateway carries the gateway's URL in its path (`/gw/{base64url}/…`), REST, MCP and WebSocket alike. The
  gateways answer no CORS. `DATA_GATEWAY_IDE_TARGETS` lists the origins it may reach (`*`: any).
- The connections stay in the browser (the key only when asked to be remembered); each one shows its schemas in the
  explorer, and its page who that credential is and what it may do (its roles, each with what it allows). Tabs of
  several connections side by side. In the explorer, the connections under their root: add one, edit it, remove it
  (from the IDE only).
- **Sessions of management:** a connection logs in to the management of its gateway and keeps the token in the tab;
  every request carries it, never the key. An expired session is renewed by itself when the key is at hand; a revoked
  one says who revoked it and waits. The WebSocket of events of the gateway makes it "connected" and replaces the
  polling of the schemas. The page of a connection lists its sessions (close one, close the others) and, with
  `sessionAdmin`, every session of the gateway by credential (revoke one, or all of a credential).
- The backend tells the gateway the address of the browser (`X-Forwarded-For`, believed from its
  `trustedProxies`).
- From a connection, with its credential and through the backend, in tabs: its REST API (Swagger), its WebSocket (its
  methods, a JSON-RPC console) and its MCP (its tools, called) — where they are from `GET /transports` of its
  management, or the URLs the connection fixes.
- **The query wizard:** the tables as in a diagram with a check on each field, the + of a table adding its related
  ones (each relation an include of its own), a filter on the entity it starts from with its suggestions, the order
  and the page; it writes the query in a new tab and stays with it and with the saved query, to be opened again.
- The options of a query as a form (the stages and views of its schema to choose), in one line with an edit; the data
  folds while it is empty.
- The window as a whole: the explorer and the open tab scroll each on their own, a flat tab bar, one height for the
  controls of each bar; a visual pass (one palette and scale, hover and focus states, dialogs, menus and tables).
