---
"@lambdaorm/ui": minor
---

A wizard in the sources of a schema takes entities from a database, step by step in a tab (the source or a new connection, its tables, their columns, the changes of the `lambdaORM.yaml`). `AdminApiPort` has `wizardStructure` and `wizardPreview`. The structure of a source is read as the gateway in Rust answers it.

In the form of a connection each field can come from a variable of its own (`${ }`), its value kept in the `.env`.

A new source is made step by step: of a known product (its version, entities and properties, the queries of its project that can be planned, its connection now or later) or of any other database, with an optional prefix for its entities. `AdminApiPort` has `knownSchemas`, `knownSchema` and `knownProject`, all optional. A source without a connection is shown disconnected.

The action test of a schema also shows whether each query of its projects can be planned.

The catalog of the known products shows the logo, the site, the source code and the license of each one (from λORM 0.1.22), in new cards and in the list.

The wizard of a new source takes a REST API: its entities come from its OpenAPI document (Swagger), by its URL or a file. `WizardTarget` has `openapi`.

The dialect `Mcp` (an MCP server as a source, from λORM 0.1.22): its form of connection, and a source without tables to read.

A view with its roles can be in a file of its own (`infrastructure.views[].file`, from λORM 0.1.23): its form says and changes where it is written, and the file is edited as text. `AdminApiPort` has `viewFile` and `writeViewFile`, optional, and `readSchema` takes `complete`.
