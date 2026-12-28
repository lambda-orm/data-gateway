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
| `lambdaorm://guide/start` | **the way in** (data-gateway 9.25.0): what λORM and the gateway are, the first five calls, the query language in one box with SQL → λORM, where everything else is, the rules |
| `lambdaorm://guide/expressions` | the query language: lambda expressions, not SQL; select, filter, include, group, insert, update, delete |
| `lambdaorm://guide/work` | how to work as the IDE does: read and evaluate the model, save in the workbench, change the model, run commands with a preview, projects |
| `lambdaorm://guide/schema` | the sections of the `lambdaORM.yaml` and which `model_patch` changes each |
| `lambdaorm://guide/scripts` | the 3xpr scripts: several queries and logic in one call |

The instructions the agent gets when it connects send it to `guide/start` first (before 9.25.0, to `guide/expressions`
and `guide/work`). An agent that knows nothing of λORM or the gateway reads it and knows where to go.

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

In the IDE (1.28.0), *Administration › Interfaces › AI › MCP › Resources* lists every resource of the MCP of a schema, as a grid or as
cards, filtered by its words: its URI, title, description, group and type. A click opens one with its content
(Markdown or JSON); a template (`lambdaorm://entities/{entity}`) asks for its parameters first. It is what the agent
reads, as the agent reads it.

## The prompt `start` {#the-prompt-start}

Since data-gateway 9.25.0 the MCP of each schema also has a **prompt**, `start`: the third kind of thing MCP offers,
besides tools and resources. It is a message ready for the agent: the guide `start`, the names of the entities of the
schema (so it doesn't guess them) and, if given, the task (argument `task`). The agent doesn't have to decide to read
anything: it begins with what it needs.

In Claude Code a prompt is a slash command: `/mcp__<server>__start`, with the task after it:

```text
/mcp__northwind__start how many customers per country, the top ten
```

In the IDE, *Administration › Interfaces › AI › MCP › Prompts* lists them; open one, fill in its arguments and **Get** shows the
messages as the agent gets them.

## Prompts for a task {#prompts-for-a-task}

Since data-gateway 9.32.0 there is also a prompt for each job that repeats. They work on any schema: they say how to do
the job with the tools, and the agent finds the names.

| Prompt | Arguments | What it asks for | Changes |
| --- | --- | --- | --- |
| `ask` | `question` | the answer to a question in plain words, with the query that gives it | nothing |
| `explore-entity` | `entity` | an entity explained: its fields, relations, rules and data | nothing |
| `from-sql` | `sql` | the λORM query of a SQL statement, compared with the SQL λORM would run | nothing |
| `model-change` | `change` | the design of a change of the model: what it touches, the databases and the data | nothing without your OK |
| `case-queries` | `folder` (optional) | a query for each folder of the workbench that has a diagram and no query | the workbench |
| `mock-stage` | `name`, `dialect` and `rows` (optional) | a stage with a single database and sample rows in every entity | the model and the new database, with your OK |

An agent only sees the prompts whose tools it has: one that doesn't write in the workbench has no `case-queries`.

```text
/mcp__northwind__explore-entity Orders
```

## Telling the agent where to start

A line in the prompt, or in the `CLAUDE.md` of the project, saves it guesses:

```markdown
Work on the schema `northwind` only through its MCP. Start with lambdaorm://guide/start and gateway_whoami.
Queries are λORM lambda expressions, not SQL (lambdaorm://guide/expressions). Before changing the model, run
model_review and tell me the findings.
```
