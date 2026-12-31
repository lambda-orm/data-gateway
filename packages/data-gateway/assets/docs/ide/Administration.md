# Administration

Through the `management` port, a credential with the permissions of administration edits the schemas from the IDE:
their `lambdaORM.yaml` as YAML or as forms, the sources, the variables of their connections, the commands on their
stages (push, pull, import…), the code of their domain, and new schemas. It is the way to model a schema and apply it
to the databases without a terminal or a deploy. What the gateway does with each change is explained in
[Administration](../data-gateway/Admin.md).

The permissions of the administration go by section of the schema, each to read and to write; a `.write` gives its
`.read` too. A credential with some `.read` sees the schema in the administration. They are actions of the roles of a
schema; `schema.admin` is of the roles of the administration ([Connections](Connections.md#roles),
[Security](../data-gateway/Security.md#roles)):

| Permission | Allows, in the IDE |
| --- | --- |
| `config.read` | the row **config** of **infrastructure → out** (the whole `lambdaORM.yaml`, without secrets, and the file of each project and view); the **Information** and the **History** of a schema |
| `config.write` | editing the YAML (the `lambdaORM.yaml`, the file of a project) and the **Information** of a schema; **pull**, **introspect**, **incorporate** and the command **test**; with `infrastructure.write`, the [wizard of a new source](SourceWizard.md) |
| `domain.read` / `domain.write` | the forms of the entities, abstracts and enums; with write, creating, editing, renaming and deleting them |
| `infrastructure.read` / `infrastructure.write` | in **infrastructure**, the **views** and their roles (in **in**), the **mappings**, **sources**, **stages** and **variables (.env)** (in **out**); with write, creating, editing, renaming and deleting them, **Test** of a connection, and the values of the variables |
| `application.read` / `application.write` | the row **application**, its projects and their elements ([Application](Application.md)); with write, creating, editing, renaming and deleting them |
| `state.read` | the row **state** of **infrastructure → in** (the files of `data/`) |
| `sourceCode.read` / `sourceCode.write` | the row **source code** of **infrastructure → in**; with write, **build**, and building again or deleting a code |
| `ddl` | **push**, **drop**, **migrate** (and **incorporate**, with `config.write` and `stage.import`) |
| `stage.import` | **import**, **seed**, **incorporate** |
| `workbench.write` | **export → data/**; saving in the [workbench](Projects.md) of the gateway |
| `schema.admin` | **New schema**, **Remove** a schema |
| `settings` | the [Settings](#settings) of the gateway, its [Storages](#storages) and its [Variables](#gateway-variables); with `roles`, also its configuration |

The schemas are read again every 5 seconds (every 60 while the events of the gateway arrive): one added, removed or
reloaded shows without reloading the page, and a new version that didn't start shows ⚠ with its reason while the
previous one serves. A change made by someone else is announced with who made it and **Refresh**
([Sessions](Connections.md#sessions)).

## The schemas {#the-schemas}

A click on **Schemas** in the explorer opens the list of the schemas of the connection, in two tabs:

- **Information:** each one with its name, its description, its version, how many entities and sources it has and its
  state, as a grid or as cards (**View** of the bar). A click opens the schema.
- **Actions:** **Import** and **Export** of what is saved in the [workbench](Projects.md) of all of them, as a JSON. It has
  neither the definition of the schemas nor their data. Importing asks whether to add to what there is or to replace it.

![The schemas](images/ide-schemas.png)

## The schema tab {#the-schema-tab}

A click on a schema opens **Schema name**, in two tabs: **Information** and **Actions**.

![The information of a schema](images/ide-schema-information.png)

**Information** has:

- its **Name**, **Description** and **Version** (the keys at the top of its `lambdaORM.yaml`), changed with **Edit** in the
  bar; **Delete**, with `schema.admin`, removes the schema ([below](#new-schema-remove-a-schema));
- the **View**, the **Role** of that view and the **Stage** this session works with, among those the credential has (the first
  role by name, and its first stage, when none is chosen). The choice is kept in the session of the IDE and applies to
  everything it asks of the schema: the queries, the domain, the commands. Choosing one reads the tree of the schema
  again, as that role sees it, and the explorer shows it next to the schema (`crm.company · default`). See
  [choosing the view and the role](../schema/Roles.md) and [roles](../data-gateway/Security.md#roles);
- what it has: its entities, enums, mappings, sources, stages, views and projects;
- its [**History**](#history), folded.

**Actions** has what is run on the schema as a whole. Each action is a button with what it does; its answer shows under it,
and **Last commands**, at the end, lists what was run, with the stage, the credential and when (a click shows one again).

![The actions of a schema](images/ide-schema-actions.png)

| Action | What it does |
| --- | --- |
| **test** | runs the tests of the functions and scripts of the projects, each function on each dialect, and checks that every query of the projects can be planned on the stage, without running it. What fails is shown first, with why ([Application](Application.md#tests)) |
| **build…** | generates the code of the domain ([below](#source-code)): asks the language and what it generates |
| **version** | the versions of λORM in the gateway |

The actions on the databases are in the [stage](#stages), for all its sources, and in the [source](Sources.md#actions),
for its database alone. An action the credential can't run is disabled.

## History {#history}

The **History** in the **Information** of the schema (folded) lists its changes, the newest first: **When**, **Who** (the credential and
its client: the IDE, the CLI, the gateway) and **What** (`schema set`, `ddl push`…). A click on a change shows its
**Changes** (`+` added, `-` removed, `~` replaced), the element **Before** and **After**, and the files of DDL a push
wrote. **Older changes** reads more. Each entity has its own in its **History** tab ([Entities](Entities.md#history)).

![The history of a schema](images/ide-schema-history.png)

## The YAML {#the-yaml}

**infrastructure → out → config** has the `lambdaORM.yaml` of the schema, the file of each project of its application
(`projects/crm.yaml`) and the one of each view that has its own (`views/crm.yaml`). Each opens on its **Information**; its
text is in **Config**. The `lambdaORM.yaml` opens in an editor that checks it while you
type (`3 errors`, `2 warnings`, `Valid`), with the suggestions of its schema and, over a name, its help
([The help of the editor](Application.md#the-help-of-the-editor)); the other files are edited the same way. **Edit**, then **Save** (Ctrl+S): `Saved: the gateway
reloads the schema`; **Cancel** drops the changes. A schema with errors is not saved. The secrets are never shown: the
connections are in the variables ([below](#variables)).

If someone else saved a new version while you were editing, both are shown side by side, **On the gateway** and
**Yours**, with who changed it and when: **Save mine over it**, or **Take the one on the gateway**.

![The YAML of the schema](images/ide-schema-yaml.png)

An editor of YAML fills the tab down to the bottom of the window (one scroll, the editor's), and has a toolbar above
it (undo, redo and the search are in the [bar](index.md#the-bar)):

| Button | Does |
| --- | --- |
| **Expand all**, **Collapse all** | unfolds or folds every block |
| **1** to **5** | collapses to that level |
| **Find / replace** (Ctrl+F) | only find, when it is read only |
| **Copy all** | copies the whole text |
| **Line numbers** | shows or hides them |
| **Overview** | the whole text in small on the right, as the outline of a diagram |
| **Wrap long lines** | wraps them, or not |
| **Format** (Shift+Alt+F) | while it is edited: writes it well, keeping its comments |

## Forms {#forms}

Each element of the schema has its own form, in its own tab: an entity, an enum, a source, a mapping, a stage, a view, a
role. **Information** is its first tab: its name, its description and what is worth knowing of it. It opens read only;
the [bar](index.md#the-bar) has what is done with it: **Edit** → **Save** or **Cancel**, **Rename**, **Delete** (it says first
what uses it: `Customers is used by: …`), undo and redo, **Export** (its YAML) and **Help**, which opens the pages of this
wiki about that element, in the language of the IDE.

A new one is created with the **+** of the bar, or the **+** of its node in the explorer. Saving changes only that element,
and keeps the comments of the file. If someone else changed the element meanwhile, the form says who and shows what it
has now.

| Form | Its tabs |
| --- | --- |
| **Entity** | **Information** (description, extends, abstract, view, primaryKey, uniqueKey), **Properties** (name, type, length, required, autoIncrement, default, enum, expressions), **Relations** (name, type, from, entity, to, target, weak), **Keys and indexes** and **Constraints** (message, condition), each with how many it has |
| **Enum** | **Information**, **Config** (its YAML) and **List (n)**, its values (name, value, description) |
| **Source** | **Information**, **Connection**, **List (n)**, **Diagram** and **Actions** ([Sources](Sources.md)) |
| **Mapping** | **Information**, **Config**, **List (n)** and **Diagram** ([below](#mappings)) |
| **Stage** | **Information**, **Rules**, **Config** and **Actions** ([below](#stages)) |
| **View**, **Role** | **Information**, **Config**, **List (n)** and **Diagram** ([below](#views-and-roles)) |

![The form of an entity](images/ide-schema-entity.png)

The **expressions** of a property (`readExp`, `writeExp`, `readValue`, `writeValue`) and the **condition** of a
constraint are edited under their table, each in an editor with the properties of the entity and the functions as
suggestions ([Entities](Entities.md#properties)).

An entity renamed is renamed in everything that names it: the relations, the mappings, the stages, the views and their
roles.

**application** opens with its **Information** and its **Config**, the YAML; its projects and their elements, with a form
each, are in the tree ([Application](Application.md)).

## Stages {#stages}

A click on a stage opens **Stage name**. It is edited as a whole: what is changed in a tab is in the others, and one
**Save** writes it; another name renames it.

- **Information:** its name, its description and its sources.
- **Rules:** its sources in order, each with a condition: the first whose condition is true takes the sentence; a last one
  without condition takes the rest. ✎ edits the condition in its own dialog: an expression
  (`entity.in(["Products","Orders"]) && read`) with suggestions (Ctrl+Space), checked by the gateway while you type, and
  the **Variables of the sentence** to insert with a click; **Apply** keeps it. ↑ and ↓ change the order of the sources, ×
  takes one out, **Add source** adds one.
- **Config:** the stage as the `lambdaORM.yaml` has it, in YAML.
- **Actions:** the commands on all the databases of the stage.
- **Backups:** (gateway 9.45.0) the backups of all its sources at once, with how each one goes: **Destination…** (where the ones of each source go), **Back up now**, **Stop**,
  **Resume**, **Cancel…** and **Delete…**. Each source is restored from [its own tab](Sources.md). It needs the action
  `backup`; deleting one, `destructive` too.

![The rules of a stage](images/ide-schema-stage.png)

| Action | What it does | Before running |
| --- | --- | --- |
| **fetch** | compares the model with the databases of the stage | runs at once: `No differences: the databases are in step with the model` |
| **push…** | applies the model to the databases (creates and alters tables) | shows the sentences, by source, and those that can lose data |
| **pull…** | brings the databases into the model | shows how `lambdaORM.yaml` will change |
| **drop…** | removes the tables of the stage | shows the sentences; you type the name of the stage to confirm |
| **export** | the data of the stage, to download (`northwind-default.json`) | runs at once |
| **export → data/** | the data of the stage, to `data/` of the workspace | runs at once |
| **import…** | an export file into the stage | asks for the file, then shows the rows it will write |
| **seed…** | inserts the rows of the seed files of the stage that are not there yet | shows its files |
| **backup** | a [backup](Sources.md) of all its sources | shows how each one goes |
| **restore…** | restores one of its backups | lists them; then, which of its sources |
| **migrations** | the history of the migrations of the stage: version, source, applied or undone, when and who; **go back here** on an applied version runs **migrate**, which undoes the later ones | runs at once; **migrate** shows the sentences of the undo |

To run one that shows first what it will do:

1. Click it (and, for import, choose the file and **See what it will do**).
2. Read the preview, under it: the sentences by source, the change of `lambdaORM.yaml` (`+3 −0 lines`) or the rows of
   each entity. Push and drop have **go on after a sentence fails (tryAllCan)**; drop asks for the name of the stage.
   When push or migrate would change something that can lose data, the preview lists it and runs only after **apply also
   the changes that can lose data** is checked.
3. **Run push** (red) runs exactly that; **Cancel** doesn't.

![The preview of push](images/ide-schema-push.png)

Each command runs as a job: its state (**running**, **done**, **failed**) and its result show under it, and in **Last
commands**. **introspect** and **incorporate**, which make an entity from a data file, are in the
[source](Sources.md#drop) it goes to.

## Mappings {#mappings}

A click on a mapping in **infrastructure → out → mappings** opens its view, where it is read and edited:

- **Information:** its name, its description, the mappings it extends and how many tables and columns it has.
- **Config:** the mapping as the `lambdaORM.yaml` has it, in YAML.
- **List (n):** its entities, each with its table and, unfolded, the grid of its columns: **Property**, **Type**, **Column**,
  **Type in the database**, **Length**, **Precision**, **Scale** and **Read expression**, edited in their cells. ↑ ↓, or the
  handle on the left, move a column (in some engines their order matters for performance); a column used twice is marked.
  The search box filters by entity, table, property or column.
- **Diagram:** its tables; each box says the entity and its table, each row the property and its column. The table
  chosen is edited on its right.

![The list of a mapping](images/ide-mapping-list.png)

## Views and roles {#views-and-roles}

**infrastructure → in → views** lists the [views](../schema/Views.md) of the schema, each one with its **Entities** (as the
view lists them: a name, a pattern with `*`, `+ childs`, `· filter`) and its **Roles**
([roles](../schema/Roles.md)). A click on the name of a view or of a role opens its form; its chevron unfolds it.

The form of a view and the one of a role have four tabs: **Information**, **Config**, **List (n)** and **Diagram**. **Edit**
edits on the tab it is on: the form, the YAML, the list or the diagram.

- **Information**: its name, its description and, of a view, what it does with the personal data (**pii**: mask, hash,
  exclude) and its **File of its own** (`views/crm.yaml`): with it, the view and its roles are kept in that file; empty,
  they go back to the `lambdaORM.yaml` ([Views](../schema/Views.md#file)). Of a role, the ones it **extends**.
- **Config**: the view or the role in YAML, as it is being edited; its name stays (it is renamed from the tree).
- **List (n)**: its entities: **name**, then a view **childs** and **filter**, a role **read**, **write**,
  **readExp** and **writeExp**, and **Fields** (`all its fields`, or those it has). **Add an entity** takes a name of
  the domain or a pattern (`Customer*`).
- **Diagram**: the entities of the view or the role as boxes, with a check on each property (the ones it has); the
  **+** of a box adds its related entities (in a view, its childs at once), its **×** takes it out; **Add an entity**
  adds one of the domain. It fills the tab down to its bottom. The entities that a pattern (`Case*`) or the `childs` of
  another bring are drawn too, with a dashed border and what brings them in their header; only a pattern that finds
  no entity is listed apart. The rows show no types: a property has `readExp` next to it when it has one, and the
  header of each entity says what the view or the role says of it: a role `write`, `readExp`, `writeExp`; a view
  `filter`.

A click on an entity (its header, its row) or on a property shows it on the right, in a property grid (**What is
chosen**): **»** folds it, **«** opens it again, and its left edge is dragged to resize it (or the arrows, on the edge).
What it has:

| | An entity | A property |
| --- | --- | --- |
| **View** | **childs**, **filter** (an expression on `p`); its **Fields**; **+ childs (n)**; **Take it out of the view** | **included**; when included, **readExp** (a mask); when not, **default** (what an insert writes); a property that is not of the domain is **new**: its **type**, **length**, **description** and **readExp** (computed from the others), with **Remove** |
| **Role** | **read**, **write**, **readExp**, **writeExp** (the rows it reads and writes); its **Fields**; **+ childs (n)**; **Take it out of the role** | **it sees it**, **read**, **write**, **readExp** (the mask of this role, implies read), **writeExp** (the rows in which it writes it, implies write) |

The **Fields** of an entity have a check each, and **all its fields**; a click on a field shows it. In a view, **New
property** under them adds one that is not of the domain. Everything is read only until **Edit**; **Save** changes only
that view or role.

![The diagram of a role](images/ide-role-diagram.png)

## The diagram of a stage

The ◇ of a stage in the explorer (**infrastructure → out → stages**) opens **Stage name**: the **Data Gateway** and, under it, each source of the stage in
its order, with its dialect, its mapping and the tables that live in it (named by its mapping), and the tables whose
reads or writes it takes while they live in another source (a replica for reading). A click on the arrow of a source
shows its condition below, in the colours of the editor; an entity that no source takes is told above the drawing.

Its tools are in the [bar](index.md#the-bar): **select** and **move**, the zoom and **fit**, the **outline**, **Find an entity**
(`*` and `+` filter, as in [Diagrams](Diagrams.md#in-a-diagram)), and in **View**, the tables of each source or only its
name, and the gateway on top or on the left; and **lay out again**. The boxes are dragged where you want them (several
selected at once). **Save** keeps it, as it was left, in the [workbench](Projects.md) (the first time it asks for a name, a
description and a folder; **Save as…** makes a copy); the ◇ of its stage then opens the one saved. **Export** saves it as
an image.

![The diagram of a stage](images/ide-stage-diagram.png)

## Variables (.env) {#variables}

**infrastructure → out → variables (.env)**: its **Information** and its **List (n)**, the variables of the `.env` of the
workspace, each one **defined** or **not in .env**, and where it is used. Their values are never shown. With
`infrastructure.write`, **New value** and **Set**, **Remove**, and **Add** a new one; changing them reloads the schema, without
restarting the gateway. A variable may also come from the configuration or the environment of the gateway, which wins
over the `.env`, or from [a file of the deployment](../data-gateway/Configuration.md#secrets), which wins over all and isn't changed here.

![Variables](images/ide-schema-variables.png)

## State

**infrastructure → in → state → data** lists the files of `data/` of the workspace (the exports saved there, the data of the stages): each
one opens read only, with the colours of its type.

## Settings of the gateway {#settings}

**Administration → Settings**, with the action `settings` (the gateway 9.47.0), in six tabs:

- **Information:** its version, where its configuration is, its schemas, and what waits for the next start.
- **Config:** the `data-gateway.config.yaml`, with the folder of each schema. It is checked before it is written. It needs `roles` too.
- **Config repository:** where the [configuration is kept](../data-gateway/Configuration.md#repository): its type, how it is reached, and whether each file is kept compressed
  and encrypted. **Test** says whether it answers, and whether the configuration is there.
- **Vault:** where the [values of the variables](../data-gateway/Configuration.md#vault) are looked for first: its type, its address and how the gateway enters. **Test** says the names of its
  variables, never their values.
- **Persist:** [where the administration is kept](Connections.md#persist); it needs `roles` or `persist`, not `settings`.
- **Actions**, over all the files, those of the administration and those of each schema. They need `roles` too:

| Action | What it does |
| --- | --- |
| **Pull** | brings the configuration from the repository |
| **Push** | uploads it to the repository, in a commit |
| **Download** | a `.zip` with all the files |
| **Upload** | replaces the configuration with a `.zip` like that one, or with a `data-gateway.config.yaml` |

Pull, push and upload show first which files change; nothing is written until it is confirmed. What is and isn't in these files, in
[the settings of the gateway](../data-gateway/Admin.md#settings).

The credentials of the repository and of the vault are written as a variable (`$GIT_TOKEN`), never their value. What the deployment gives (`DATA_GATEWAY_REPOSITORY_*`,
`DATA_GATEWAY_VAULT_*`) is only seen here: each tab says which of the two is the case. **First start of a gateway**, at the end of both, has those variables written
from what is filled in, to copy them to the deployment of a [gateway without files](../data-gateway/Configuration.md#start-from-the-repository).

!!! note "Not available yet"
    The tab **Vault**, the types of repository other than git, their compression and encryption, and the start from the repository need a gateway later than
    9.52.2, which isn't published yet.

![The repository of the configuration](images/ide-settings-repository.png)

![The vault](images/ide-settings-vault.png)

## Storages {#storages}

**Administration → Storages** has where the gateway keeps files: a folder of its host, an FTP or an S3. Each one has its tabs:

| Tab | What it has |
| --- | --- |
| **Information** | its name, where it is, whether it encrypts, and the sources that use it |
| **Connection** | how it is reached. **Test** writes a small file, reads it and deletes it, with what is on the screen: also before it is saved |
| **Paths** | its paths, each with where it is, its compression and its encryption: as the storage, its own or none |
| **Compression / Encryption** | (gateway 9.48.0) the algorithm that compresses, with its level; the public keys, the variable of the signing key and whether only what is encrypted is kept; `lambdaorm backup-keys` makes the keys |

In **Backups** of a source, **Destination…** only offers these storages, with their paths and a folder inside,
without asking how they are reached, and whether the backups of that source are encrypted and how they are compressed.

## Variables of the gateway {#gateway-variables}

**Administration → Security → Variables**, with the action `settings`, lists the variables of the configuration and those of each schema: where each
one has its value (a file of the deployment, the environment, the `.env` of the schema, or nowhere) and when it last changed. The value is
never shown.

One given by a file of the deployment is changed there: the schemas that use it are loaded again on their own. When what uses it is only read
when the gateway starts, the page says that it waits. See [the secrets of the deployment](../data-gateway/Configuration.md#secrets).

## Source code {#source-code}

**infrastructure → in → source code** lists the code generated from the domain, a node for each code in `src/`, named
by its language and, for a build of the gateway, its folder (`TypeScript · node`); its files open read only.
Each node has ⤓ **Download as .zip**, ↻ **Build again** and 🗑 **Delete** (asked first: its files go, the repositories
written by hand too).

**build** (the </> of **source code**, or **build…** in the **Actions** of the schema; with `sourceCode.write`) asks:

- the language: `node`, the code for the [Node.js client](../clients/node/index.md) (the other languages: `dgw build
  -l`);
- **What it generates**: the **model** (`-m`, rewritten) and the **repositories** (`-r`; one already there stays), at
  least one;
- then **Download .zip**, or **Write in src/ of the workspace**, which lists the files created and updated.

## New schema, remove a schema {#new-schema-remove-a-schema}

With `schema.admin`, the **+** of the bar → **New schema** opens a tab with its steps:

| Step | What it asks |
| --- | --- |
| **Schema** | its **Route** (`sales/v1`), its **Name** and its **Description** |
| **Start from** | **A database or a known product**, **A copy of another schema** or **Empty** |
| **Source** | only for the first one: the steps of the [wizard of a new source](SourceWizard.md), to its review |
| **Summary** | what was created: its state, entities, sources, stages, views and variables. **Open the schema** opens its tab |

The schema is created with **Create and continue**, before its source: **Later** leaves the source for another time, and the summary offers to add it.
A gateway whose schema is at the root (`/`) serves only that one.

![A new schema: what it starts from](images/ide-schema-wizard.png)

![The summary of the new schema](images/ide-schema-wizard-summary.png)

**Delete**, in the bar, of a schema (or the 🗑 of a schema that didn't start) removes it, after typing its route:
its workspace goes to `.trash` of the volume, nothing is deleted, and its tabs close.
