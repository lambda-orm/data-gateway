# In your own application

The IDE is built with [`@lambdaorm/ui`](https://www.npmjs.com/package/@lambdaorm/ui), a library of React components
that any web application can use against a Data Gateway: the whole workspace, or one query editor, a diagram, the form
of an entity. The gateway answers no CORS: the application calls it through its own backend, as the IDE does.

```sh
npm install @lambdaorm/ui react react-dom
```

```tsx
import { Workspace } from '@lambdaorm/ui'
import '@lambdaorm/ui/styles.css'

<Workspace
  baseUrl="/api/gateway"                         // your backend, which forwards to the gateway (it answers no CORS)
  headers={() => ({ 'X-Api-Key': key })}         // how to authenticate; the library keeps no credential
  locale="es"
  theme="dark"
  workspaceKey={`gateway.example.com|${user}`}   // separates what is saved
/>
```

| Component | What it is |
| --- | --- |
| `Workspace` | the whole workspace: explorer, entity forms, queries and their [wizard](QueryWizard.md), saved items and diagrams |
| `QueryWorkbench` | one query editor with its actions and result |
| `QueryTabs` | several workbenches in tabs |
| `DomainDiagram` | a diagram of the domain (an entity and its neighbours, the whole model, or chosen entities) |
| `EntityView` | the form of an entity |
| `ResultViewer` | a result as tree, table, JSON or YAML, with copy and export |
| `QueryPlanView` | the plan of a query, as a diagram in swimlanes and as YAML ([Queries](Plan.md)) |
| `TraceView` | the trace of an execution: its spans as a tree with their times, live ([Queries](Trace.md)) |
| `ExecutionHistory` | the executions of a schema, as the tab **history** shows them ([Queries](Queries.md#history)) |
| `FilePath` | the file a result was saved to: its path (or its name), with a button that copies it |
| `ExpressionInput` | an editor of one expression of 3xpr, checked by the gateway |
| `SchemaEditor` | the `lambdaORM.yaml` of a schema, checked while it is written ([Administration](Administration.md#the-yaml)) |
| `SchemaForms` | the forms of the elements of a schema ([Administration](Administration.md#forms)) |
| `CommandsPanel` | the actions of a schema, a stage or a source, with their previews and jobs |
| `SourceView` | the view of a source: its connection, its tables, its diagram and its actions ([Sources](Sources.md)) |
| `StageDiagram` | the diagram of a stage ([Administration](Administration.md#the-diagram-of-a-stage)) |
| `HistoryView` | the history of a schema, or of one of its elements |

What is saved can go to another place than the browser by giving `store` (a `WorkspaceStore`, for example a backend of
your own). Several gateways go in one `Workspace` with `connections` (each one with its name, its `baseUrl`, its
`headers` or its own `fetch`), as the IDE does; `pages` and `openPage` show pages of your application (an account, the
preferences) as tabs.

## Large results and files {#large-results-and-files}

The workbench reads a query in streaming and saves it to a
file ([Queries](Queries.md#large-results)):

| Name | What it is |
| --- | --- |
| `QueryApiPort.stream` | a read in streaming: the rows to `onRows` as they come (`RestQueryApi.stream`: `POST /execute` as NDJSON, a gateway ≥ 8.2). An `api` without it runs every query as before |
| `WorkbenchController.maxStreamRows` | the rows a read in streaming keeps, and those a file written at the end takes (100 000) |
| `maxTextBytes` | of `ResultViewer`: past it (10 MB) the json and yaml views are not built |
| `files` | of `QueryWorkbench` and `Workspace`: a `FileSinkPort`, where **save to file…** writes; `files={false}` hides the action |
| `FileSinkPort` | `direct` (true: written as the rows come, with no limit; false: kept until the end, up to `maxStreamRows`) and `open(suggestedName, gzip)`, which asks where and gives a `FileSink` (`name`, `path` when the platform tells it, `write`, `close`, `abort`), or `undefined` when the user cancels |
| `BrowserFileSinks` | the default `FileSinkPort`: the File System Access API in Chrome and Edge (direct), else a download at the end. A browser gives only the name of the file |
| `ExecutionOutcome` | what the history keeps of an execution: status or error, rows, bytes, total time, time to the first rows, the file (`file.path` when there is one). Never its rows |

The desktop IDE gives `files` its own `FileSinkPort`: the native dialog, the file written by the app (gzipped when
asked), and its whole path.
