# AI

Ask your data in your own words, and let an AI agent find the answer **without giving it the database**. The agent
connects to the Data Gateway with a key, and the gateway decides which data it reaches.

> **You:** Which disabled users still have the role billing-admin?
>
> **The agent:** One: `bruno` (`b****@example.com`).

![The way of a question: a person asks, the agent writes a query, the gateway checks the view and the role and masks, the database answers, and only the allowed rows come back](images/ai-journey.svg)

It is a real case, with its files to try it: [an agent on Keycloak](Keycloak.md).

## Why not connect the agent to the database {#why}

| | The agent with SQL on the database | The agent with the Data Gateway |
| --- | --- | --- |
| **What it has** | a user and password of the database | a key of the gateway, which you can turn off |
| **What it knows** | tables and columns, with their technical names | your domain: customers, orders, their relations and descriptions |
| **Who sets the limits** | the permissions of each database, one by one | a view and a role, the same for every database |
| **Personal data** | as it is, unless each database masks it | masked in the answer, by the view or the role |
| **Several databases** | one connection for each | one query, across databases of several engines |

The limits are the ones your applications already have: the same roles, by MCP and by REST.

## What you can limit {#limits}

**Both the view and the role** can take away entities, take away properties, filter rows and mask values:

| | The view: what exists | The role: what it can do with it |
| --- | --- | --- |
| **Entities** | the ones it lists | which ones it reads and which ones it writes |
| **Properties** | the ones it lists, or all except some (`exclude`) | the ones it lists, each to read, to write or both |
| **Rows** | a filter for all its roles | a filter to read and another to write |
| **Masks** | by property, or all the personal data at once | by property, only for that role |

How each one is written, with an example: [Roles and users](Roles.md#view-or-role).

## Two ways to use it {#two-ways}

| | Query the data | Work on the model |
| --- | --- | --- |
| **For** | whoever needs answers: support, operations, management | whoever develops |
| **What it does** | reads, aggregates, explains | reviews the model, saves queries and diagrams, prepares changes in the databases |
| **Role** | `agent-analyst`, or one of your own | `agent-developer`, `agent-modeler`, … |
| **Writes** | nothing | with `mcp.workWrites: true`, and a preview before touching a database |
| **Start with** | [Example: Keycloak](Keycloak.md) | [Working with an agent](Workflows.md) |

If you only want to query, you don't need the rest: a role that reads is enough.

And if you program: [your own agent](OwnAgent.md) in Python or Node.js, and
[search in documents](Rag.md) (RAG) with permissions by row.

## In five steps {#in-five-steps}

1. **Pick a role** for the agent, by what it has to do ([Roles and users](Roles.md#which-role)): `agent-analyst` to
   query, `agent-developer` to write queries and scripts, `agent-modeler` to change the model, …
2. **Give its user a key**: the variable `DATA_GATEWAY_AGENT_<ROLE>_KEY` of the gateway, or *Administration › Security › Users*
   in the IDE ([Keys](Roles.md#keys)).
3. **Check the view `agents`** of the schema: a new workspace has it; an older one gets it with one button or one tool
   ([The view agents](Roles.md#the-view-agents)). **Mark the personal data with `pii`**: what isn't marked isn't masked.
4. **Connect the agent** to the MCP of the schema with that key ([Connect an agent](Connect.md)) and ask it
   `gateway_whoami`: it answers its user, its roles and its permissions.
5. **Watch it** in *Administration › Security › Sessions* ([Sessions](Sessions.md)).

```sh
claude mcp add --transport http northwind http://localhost:8081/northwind/mcp --header "X-Api-Key: $AGENT_KEY"
```

## What keeps it safe {#what-keeps-it-safe}

- **The roles decide, not the client nor the model.** A query on an entity its view or its role doesn't give fails, by
  MCP as by REST.
- **What writes in the model and the workbench is off by default** (`mcp.workWrites`), and nothing runs on the databases
  without a preview. What loses data needs the action `destructive`, which no agent role has except `agent-admin`.
- **Personal data is masked** in the view `agents`, if the domain marks it with `pii`.
- **What it writes in the data is audited**, and its connection is in *Sessions*.

What goes to the model provider, the instructions hidden in the data and a recommended configuration:
[Security with AI](Security.md).

## How the pieces fit {#how-the-pieces-fit}

The gateway is a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server: any MCP client works (Claude
Code, Claude Desktop, Cursor or one of your own).

| Piece | What it is | Page |
| --- | --- | --- |
| **The MCP of a schema** | one MCP server per schema, `{basePath}/{schema}/mcp`, over Streamable HTTP (`mcpHttp`) or WebSocket (`mcpWebSocket`); the key goes in a header | [Connect an agent](Connect.md) |
| **The roles of the agents** | every gateway comes with six users for agents (analyst, developer, modeler, performance, security, admin) and their roles; a new workspace has the view `agents` | [Roles and users](Roles.md) |
| **Sessions** | every agent connected, with its user, its roles, its client and what it called last | [Sessions](Sessions.md) |
| **The documentation** | the guides and the pages of this wiki, served by the gateway itself, with `docs_search` | [Documentation for the agent](Documentation.md) |
| **The tools** | 73: query, read the model, the workbench, projects, commands; each one shows only to a credential that may use it | [Tools](Tools.md) |

!!! tip "One server per schema"
    Each schema (and each version of it) is a separate MCP server in the client: `northwind`, `iot-v1`, `iot-v2`. The
    tools describe only that schema's domain.
