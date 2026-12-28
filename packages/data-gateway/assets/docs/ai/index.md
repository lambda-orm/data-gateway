# AI agents

The Data Gateway is a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server: an AI agent (Claude Code,
Claude Desktop, Cursor or any MCP client) connects to a schema with a key and works on it as a person does in the
[IDE](../ide/index.md): it reads the domain, queries the data with λORM's language, saves queries, scripts and
diagrams in the workbench, changes the model and prepares the commands on the databases. What it may do is decided by
**the roles of its user**, the same as for a person, and everything it does is seen.

```sh
claude mcp add --transport http northwind http://localhost:8081/northwind/mcp --header "X-Api-Key: $AGENT_KEY"
```

## How the pieces fit

| Piece | What it is | Page |
| --- | --- | --- |
| **The MCP of a schema** | one MCP server per schema, `{basePath}/{schema}/mcp`, over Streamable HTTP (`mcpHttp`) or WebSocket (`mcpWebSocket`); the key goes in a header | [Connect an agent](Connect.md) |
| **The tools** | about 60: query, read the model, the workbench, the model, projects, commands, the documentation; each one shows only to a credential that may use it | [Tools](Tools.md) |
| **The roles of the agents** | every gateway comes with five roles and six users for agents (security, modeler, developer, performance, analyst, admin), and a view `agents` that masks personal data | [Roles and users](Roles.md) |
| **Sessions** | every agent connected is listed in the IDE, *Administration › Security › Sessions*, with its user, its roles, its client and what it called last | [Sessions](Sessions.md) |
| **The documentation** | the guides and the pages of this wiki, served by the gateway itself as MCP resources, with `docs_search` | [Documentation for the agent](Documentation.md) |
| **How to work** | evaluate a model, draw a diagram, save a script, add a named query, change the databases with a preview | [Working with an agent](Workflows.md) |

## In five steps

1. **Pick a role** for the agent, by what it has to do ([Roles and users](Roles.md#which-role)): `agent-analyst` to
   query, `agent-developer` to write queries and scripts, `agent-modeler` to change the model, …
2. **Give its user a key**: the variable `DATA_GATEWAY_AGENT_<ROLE>_KEY` of the gateway, or *Administration › Security › Users*
   in the IDE ([Keys](Roles.md#keys)).
3. **Check the view `agents`** of the schema: a new workspace has it; an older one gets it with one button or one tool
   ([The view agents](Roles.md#the-view-agents)), and its personal data marked with `pii`.
4. **Connect the agent** to the MCP of the schema with that key ([Connect an agent](Connect.md)) and ask it
   `gateway_whoami`: it answers its user, its roles and its permissions.
5. **Watch it** in *Administration › Security › Sessions* ([Sessions](Sessions.md)).

## What keeps it safe

- **The roles decide, not the client.** A tool a role can't use isn't listed to it; a query on an entity its view
  doesn't give fails, by MCP as by REST ([Security](../data-gateway/Security.md)).
- **What writes is off by default**: the tools that change the workbench, the model and the databases exist only with
  `mcp.workWrites: true` ([Tools](Tools.md#configuration)).
- **Nothing runs on the databases without a preview**: `command_preview` shows the sentences, `command_run` runs
  exactly that preview, and what loses data needs the action `destructive`, which no agent role has.
- **Personal data is masked** for the agents by their view (`pii: mask`), unless the agent is `agent-admin`.
- **Everything is seen**: its connection in *Sessions*, with its user and its roles; its changes to the model in the
  history of the schema; what it saves in the workbench, at once in the IDE.

!!! tip "One server per schema"
    Each schema (and each version of it) is a separate MCP server in the client: `northwind`, `iot-v1`, `iot-v2`. The
    tools describe only that schema's domain.
