# Data Gateway IDE

The IDE of the Data Gateway: connect to your gateways, browse their schemas, read each entity as a form, write queries
with autocompletion or with the [query wizard](QueryWizard.md), draw diagrams and administer the schemas. Like a
database IDE, it connects to gateways, one or several, each with its credential; their schemas, workspaces and what is
saved in them stay in the gateways.

Use it to explore a schema you don't know, to try a query before it goes into your code, to show the domain as a
diagram and, with a credential of administration, to change the schema and apply it to the databases.

It comes in two ways, the same app and the same version:

- **The desktop app**, for Linux, Windows and macOS, [downloaded](Download.md) and run on your machine: it connects
  from it.
- **The web IDE**, the image [`flaviorita/data-gateway-ide`](https://hub.docker.com/r/flaviorita/data-gateway-ide),
  deployed next to the gateways and used from the browser ([In a container](#in-a-container)).

The current version is **1.52.0** ([Download](Download.md), [what is new](https://github.com/lambda-orm/data-gateway/blob/main/packages/ide/CHANGELOG.md)). It works with the Data Gateway
(image `flaviorita/data-gateway`); the [wizard of a new source](SourceWizard.md) and the diagram of a stage need
data-gateway ≥ 9.38.0.

![The query wizard](images/ide-wizard.png)

## The pages of this section

| Page | What it explains |
| --- | --- |
| [Download](Download.md) | the desktop app for each system, and how to install it |
| [Getting started](GettingStarted.md) | from the first connection to a query, a query of the wizard and a diagram, on Northwind |
| [Connections](Connections.md) | a connection to a gateway, its credential, and its administration: users, roles, sessions, where the state is kept, the tools of its MCP and its endpoints |
| [Explorer](Explorer.md) | the tree of the connections and their schemas, its filter, the tabs |
| [Dashboards](Dashboards.md) | the connections in a diagram: their schemas, stages and sources, and who may do what: their views, roles and users |
| [Entities](Entities.md) | the view of an entity: properties, relations, keys, constraints, its rows, its diagram and its history |
| [Sources](Sources.md) | the view of a source: its connection (a form by dialect, a variable or JSON) and **Test**, its tables, the diagram of its database compared with the model, push, pull and drop on it alone |
| [New source](SourceWizard.md) | the wizard that adds a source: from a known product, any other database or a REST API, choosing its entities and properties |
| [Queries](Queries.md) | the query editor, its suggestions, data and options, its actions, the result and how many rows it shows, its plan, its trace, large results, save to file(s), the history |
| [Query wizard](QueryWizard.md) | a query written from a diagram, table by table: fields and labels, columns, filter and order of each table, the page |
| [Diagrams](Diagrams.md) | the diagrams of the domain: saved, edited, undone, filtered, the fields and relations of each box, the descriptions, exported |
| [Application](Application.md) | the projects of the application: their queries, scripts, listeners, tasks and functions, their forms, tests and names, the help of the editors |
| [Workbench](Projects.md) | projects, folders, saved queries, scripts, diagrams and dashboards; where they are kept, export and import |
| [Performance tests](PerformanceTests.md) | tests that run saved queries and scripts, many at once, with their limits, live and with their reports |
| [Administration](Administration.md) | the schemas edited from the IDE: their tabs, YAML and forms, stages and their commands, mappings, views and roles, variables, code, history, new schemas |
| [Deploying](Deploying.md) | the web IDE in a container, its targets, where it runs and how it reaches a gateway |
| [In your own application](Embedding.md) | the components of `@lambdaorm/ui` in a React application |

## The window {#the-window}

| Part | Where | What it has |
| --- | --- | --- |
| [**The bar**](#the-bar) | on top, over everything | the menu of the app, what creates, what is done with the active tab, the search and the help |
| **The explorer** | left | the connections and, for each one, its administration and its schemas: application, domain, infrastructure and workbench ([Explorer](Explorer.md)) |
| **The tabs** | right | queries, entities, diagrams, schemas, connections and preferences, side by side; several connections at once |

**Information is the first tab of everything** that opens: the name, the description and what is worth knowing of a
schema, an entity, a source, a query, a diagram… The tabs after it are what it is (its **Query**, its **Diagram**, its
**Properties**), and **Actions**, where there are some, is what can be run on it.

### The bar {#the-bar}

One bar for the whole window. Its buttons are always in the same place, and act on the **active tab**; the ones that
don't apply to it are disabled. When they don't fit, it takes a second line.

![The + of the bar](images/ide-create-menu.png)

| From left to right | What it does |
| --- | --- |
| **λORM Data Gateway ▾** | the menu of the app: **Preferences**, **Wiki** (this documentation, in the language of the IDE), **Update** and **About** |
| ◫ | shows or hides the explorer |
| **+** | creates: a connection, a schema and, in the schema of the active tab, anything of its administration, application, domain, infrastructure and workbench. Only what the credential may write is there |
| **Dashboards** | the [dashboards](Dashboards.md) of the connections: **Overview** and **Roles** |
| edit, save (Ctrl+S), save as…, save all, cancel, rename, delete | of what the tab shows: a query, a diagram, an element of the schema, a user… |
| undo, redo | of what is being edited |
| copy, format, wizard | with a query |
| **View** (the eye) | how what the tab shows is seen: a list as a grid or as cards, the detail and the arrangement of a diagram, the form of a result |
| **Import**, **Export** | what the tab can take in or be saved as: the YAML of an element, a text, a diagram as an image, a result, the rows of an entity, the workbench of the schemas |
| the tools of a diagram | select, move, zoom, filter… ([Diagrams](Diagrams.md#in-a-diagram)) |
| **the search box** | looks in what the tab shows: the entities of a diagram, the rows of a list, or the text of a query, a script or a YAML (Enter and Shift+Enter go through the matches) |
| **Help** (?) | the pages of this wiki about what the tab shows: how it is done in the IDE, and what it is in λORM |

**Save all** saves the tabs with changes, one at a time. One that fails keeps its changes and is named; one that has no
name yet is asked for it at the end.

![The menu of the app](images/ide-app-menu.png)

**Preferences** opens in a tab:

- **Language:** English, Español, Português, Français, Italiano, Deutsch, Nederlands, Català, Galego, Euskara. The
  first time, the language of the browser.
- **Regional format:** the culture of the numbers and dates of the results (en-US, es-AR, pt-BR, de-DE…), with a sample.
- **Theme:** System (light or dark as the system), Light, Dark, Dracula, Night, Nord, Solarized Light, Solarized Dark,
  Monokai, High Contrast, each one previewed with its colours.

They are remembered by the browser (or by the desktop app).

![Preferences](images/ide-preferences.png)

![Dark, in Spanish](images/ide-dark-es.png)

**Update** says whether a newer version is out. The desktop app looks for it as **Help → Check for updates** does
([Download](Download.md#installing-it)); the web IDE can't update itself, so it shows the new version and the command
that takes its image (`docker pull flaviorita/data-gateway-ide:<version>`), with what is new. **About** shows the
version, how it runs (web, or desktop and its system), the version of `@lambdaorm/ui`, the license and the links to its
source code and to this wiki.

When the web IDE is updated while a page is open, the page says that a new version is there, with **Reload**: what is
saved stays.

## Where it connects {#where-it-connects}

The IDE connects to the `management` port of each gateway ([Transports](../data-gateway/Transports.md#management)),
with a [session](Connections.md#sessions) opened with your credential. The desktop app connects from your machine: for
a gateway that is not on it, a VPN, an SSH tunnel or a `kubectl port-forward` reaches its `management` without
publishing it ([Where the IDE runs](Deploying.md#where-the-ide-runs)).

What it can do depends on the permissions of the credential: reading needs `read`; saving in the workspace,
`workbench.write`; administering, the permissions of each section of the schema (`config.read`, `domain.write`…) and
the others ([Administration](Administration.md), [Connections → Roles](Connections.md#roles)). What the credential can't do is not shown, or shows disabled with the
reason.

## In a container {#in-a-container}

For a web IDE shared by a team, next to the gateways, with `management` only on their internal network:

```sh
docker run -p 127.0.0.1:8090:8080 -e DATA_GATEWAY_IDE_TARGETS='http://data-gateway:9090' flaviorita/data-gateway-ide
```

See [Deploying](Deploying.md).
