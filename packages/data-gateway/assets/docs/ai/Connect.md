# Connect an agent

An agent connects to **the MCP of a schema** with the key of its user. There is one MCP server per schema exposed on the
transport, at `{basePath}/{schema}/mcp`; with a single schema at the root, at `{basePath}/mcp`.

## What you need

| | Where it comes from |
| --- | --- |
| **The URL** | the port of `transports.mcpHttp` (or `mcpWebSocket`) of the gateway, its `basePath` and the route of the schema: `http://localhost:8081/northwind/mcp`. The IDE shows it in *Administration › Interfaces › Endpoints › MCP HTTP* |
| **A key** | the key of a user, ideally one of the [agents](Roles.md) (`agent-analyst`, `agent-developer`, …): from a variable of the gateway or created in the IDE ([Keys](Roles.md#keys)) |
| **The header** | `X-Api-Key: <key>`. With a gateway that takes tokens of an identity provider: `Authorization: Bearer <JWT>` ([Security](../data-gateway/Security.md#authentication)) |

The key goes **in every request**: Streamable HTTP is stateless, so any replica of the gateway answers any request and
there is nothing to log in to.

## Claude Code

```sh
claude mcp add --transport http northwind http://localhost:8081/northwind/mcp \
  --header "X-Api-Key: $NORTHWIND_AGENT_KEY"
```

Or in the `.mcp.json` of a project (Claude Code expands the variables, so the key stays out of the file):

```json
{
  "mcpServers": {
    "northwind": {
      "type": "http",
      "url": "http://localhost:8081/northwind/mcp",
      "headers": { "X-Api-Key": "${NORTHWIND_AGENT_KEY}" }
    }
  }
}
```

- `/mcp` shows the server, its state and its tools; **Reconnect** after the key, the role or the gateway changed: the
  list of tools is read when the client connects.
- The tools appear as `mcp__northwind__orm_execute`, `mcp__northwind__schema_describe`, …

## Other clients

- **Any client with Streamable HTTP** (Claude Desktop, Cursor, VS Code, your own with an MCP SDK): the same URL and the
  same header.
- **A client that only runs local servers (stdio)**: a bridge that speaks Streamable HTTP for it, such as
  `npx mcp-remote http://localhost:8081/northwind/mcp --header "X-Api-Key: ${KEY}"`.
- **WebSocket** (`mcpWebSocket`, an upgrade at the same `/{schema}/mcp` with the subprotocol `mcp`): JSON-RPC 2.0 with
  the MCP methods, for clients and gateways that support it; it isn't a standard MCP transport and most clients
  (Claude Code included) don't offer it. Its AsyncAPI is at `GET {basePath}/asyncapi` ([MCP](../data-gateway/Mcp.md#mcpwebsocket)).
- **The older HTTP+SSE**, for clients that still need it: `transports.mcpHttp.legacySse: true`,
  `GET {basePath}/{schema}/sse`.

## Check the connection

Ask the agent to call **`gateway_whoami`**: it answers its user, its roles, its permissions, its view and its stage.

```json
{ "name": "agent-analyst", "roles": ["northwind.agents.analyst"], "view": "agents.analyst", "stage": "default",
  "permissions": ["read", "script"] }
```

From then on the connection is listed in the IDE, *Administration › Security › Sessions* ([Sessions](Sessions.md)).
To try the tools without an agent: *Administration › Interfaces › AI › MCP › Tools* in the IDE: a schema, a tool, its **Request** and
**Execute** ([IDE](../ide/Connections.md#mcp)).

## What the agent receives when it connects

- **Instructions** (`initialize`): read `lambdaorm://guide/start` before anything else, query with λORM's lambda expressions
  and not with SQL, and look the names up with `schema_search` and `schema_describe` instead of guessing them.
- **The tools its credential may use** ([Tools](Tools.md)), each with its input and output schemas and examples.
  The description of `orm_execute` carries the domain of its view (entities, properties, relations, enums); in a large
  schema only the names, with `schema_search` and `schema_describe` to read the rest.
- **The resources**: the guides and the documentation ([Documentation](Documentation.md)), the domain
  (`lambdaorm://schema/domain`) and each entity (`lambdaorm://entities/{entity}`).

## When it doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| `401` / the client can't connect | no key, a wrong one, or a key that was disabled | check the header; in the IDE, *Administration › Security › Users*, the user and its keys |
| It connects but a tool is missing | its role doesn't have the permission, the configuration hides it (`mcp.workWrites`, `freeQueries`, `tools.exclude`) or the client kept an old list | [Tools](Tools.md#who-sees-a-tool); reconnect the client |
| `the credential "…" does not have the "…" permission` | the tool is listed but the action is missing for that stage or entity | give the role the action, or use another role |
| `"…" may not read Customers` | its view doesn't give that entity (an agent's view: `agents`) | [The view agents](Roles.md#the-view-agents) |
| Every query refused (`may not read`), with the agent roles | the schema has no view `agents`: its roles give no access | add it ([The view agents](Roles.md#the-view-agents)) |
| Personal data comes as `null` | a `pii` property read through `readValue` (encrypted): the mask is applied to the column | known limit; the agent sees there is a value only with `agent-admin` |
