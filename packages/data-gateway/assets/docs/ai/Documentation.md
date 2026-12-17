# Documentation for the agent

An agent needs more than the tools: how a `lambdaORM.yaml` is written, the query language, the scripts, how to work
with the gateway. **The gateway serves that itself**, to every credential, as MCP resources and two tools: the guides
written for an agent and the English pages of this wiki, copied into the gateway when it is released.

- It works **without internet**, and the agent reads the documentation **of the version that answers it**, never of
  another one.
- There is no second documentation for agents that could fall behind: the pages are those of this wiki.

## The guides

Short pages written for an agent, the door to the rest; each one links the pages that go further.

| Resource | What it says |
| --- | --- |
| `lambdaorm://guide/expressions` | the query language: lambda expressions, not SQL; select, filter, include, group, insert, update, delete |
| `lambdaorm://guide/work` | how to work as the IDE does: read and evaluate the model, save in the workbench, change the model, run commands with a preview, projects |
| `lambdaorm://guide/schema` | the sections of the `lambdaORM.yaml` and which `model_patch` changes each |
| `lambdaorm://guide/scripts` | the 3xpr scripts: several queries and logic in one call |

The instructions the agent gets when it connects send it to `guide/expressions` and `guide/work`.

## The pages of the wiki

Every page of the sections *Data Gateway*, *Data Gateway IDE*, *Queries*, *Schema*, *Usage* and *AI agents* (this one since data-gateway 9.24.0), in English,
as `lambdaorm://docs/<section>/<page>`:

```text
lambdaorm://docs/queries/Select
lambdaorm://docs/schema/SchemaDefinition
lambdaorm://docs/schema/Views
lambdaorm://docs/data-gateway/Security
lambdaorm://docs/ai/Roles
```

`resources/list` gives each one with its title and a line of what it says.

## Finding and reading

| Tool | What it does |
| --- | --- |
| `docs_search` `{ text }` | searches the guides and the pages (titles, headings, text) and gives the best ones, each with its URI, its title and the fragments that match |
| `docs_read` `{ uri }` | reads a guide or a page whole, by its URI (`lambdaorm://docs/queries/Include`) or its name (`queries/Include`, `guide/schema`) |

Both are for every credential. Many clients don't show resources to the model; a tool always reaches it, so an agent
can rely on `docs_search` + `docs_read`.

```json
→ docs_search { "text": "include a relation with a filter" }
← { "results": [ { "uri": "lambdaorm://docs/queries/Include", "title": "Include", "description": "…", "score": 12.5,
                   "snippets": [ "…" ] }, … ], "total": 7 }
```

## The schema as a resource

| Resource | Content |
| --- | --- |
| `lambdaorm://schema/domain` | the whole domain of the schema, as its view sees it (JSON) |
| `lambdaorm://entities/{entity}` | one entity |

For a large schema, `schema_search` and `schema_describe` read only what is needed ([Tools](Tools.md#schema)).

In the IDE (1.28.0), *Administration › AI › MCP › Resources* lists every resource of the MCP of a schema, as a grid or as
cards, filtered by its words: its URI, title, description, group and type. A click opens one with its content
(Markdown or JSON); a template (`lambdaorm://entities/{entity}`) asks for its parameters first. It is what the agent
reads, as the agent reads it.

## Telling the agent where to start

A line in the prompt, or in the `CLAUDE.md` of the project, saves it guesses:

```markdown
Work on the schema `northwind` only through its MCP. Start with gateway_whoami and read lambdaorm://guide/work.
Queries are λORM lambda expressions, not SQL (lambdaorm://guide/expressions). Before changing the model, run
model_review and tell me the findings.
```
