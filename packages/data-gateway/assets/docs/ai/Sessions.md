# Sessions

Everything that connects to the gateway with its credential is listed in the IDE, in
**Administration › Security › Sessions** (data-gateway ≥ 9.23.0, IDE ≥ 1.27.0): the people in the IDE and every agent,
with its user and its roles.

## What a session of an agent shows

| Column | Example |
| --- | --- |
| **Client connections** (its client) | `claude-code 2.1.0 · MCP (HTTP) · key agent-analyst`, a green ● while a WebSocket is open |
| **Roles** (once, over its connections) | `northwind.agents.analyst` |
| **IP** | where it comes from |
| *called* | its schema and the last thing it called: `northwind · tools/call model_review`, `GET /whoami`, `mcp socket` |
| **Last activity** / **Ends** | when it was last seen, and when it ends if it says nothing more |

- **My sessions** has those of the same credential; **By user** (with `session.admin`), every session of the gateway. In
  both, the sessions of the IDE are apart from the **Client connections**, where the agents are.
- The client is the `clientInfo` the agent sends when it connects (`initialize`); a REST client is known by its
  `User-Agent`. The transport: `REST`, `WebSocket`, `MCP (HTTP)`, `MCP (WebSocket)`.

## How a connection becomes a session

An agent doesn't log in: it brings its key in every request. The gateway groups its requests in one session:

- **One session** = the same user, key, transport, client and address. Two agents with the same key on two machines
  are two sessions; the same agent calling many tools is one.
- It is written at most once a minute (or when what it calls changes), so it doesn't load the state of the gateway.
- After the inactivity of `transports.management.sessions.idleTimeout` (30 minutes by default) it ends; its next
  request opens another one. A WebSocket stays *connected* while it is open, even if it says nothing.
- It counts for nothing else: it isn't one of the `maxPerCredential` sessions of a user, and its token (random, never
  given) doesn't open the IDE.
- The older HTTP+SSE of MCP (`legacySse`) isn't listed.

## Cutting an agent

A session of an agent has no **Close**: closing it would not stop the next request, which brings its key again. To cut
an agent:

- **disable its key** (*Administration › Security › Users*, the user, its API keys) or **its user**: the next request answers
  `401`;
- **take a permission from its role**: the next `tools/list` doesn't show the tool, and a call answers `403`.

## What stays of what an agent did

- **The changes of the model** (`model_patch`, `model_agents_view`) are in the history of the schema: [History](../ide/Administration.md#history) in
  the IDE, or `model_history`: who, when and the diff.
- **The workbench**: what an agent saves shows at once in the IDE of everyone with that schema open, as when another
  person saves.
- **Traces**: its requests are traced as any other ([Observability](../data-gateway/Admin.md#observability)).
- **The commands** it ran on the databases are jobs: `job_list`, `job_get`, with their result.
- **The audit:** every write of an agent leaves a line with its user and `"transport": "mcpHttp"`
  ([the audit](../data-gateway/Security.md#audit)).

## Writes that wait for a person

!!! warning "Not available yet"
    `mcp.approval: writes` is meant to make every write of an agent wait until a person with `approve` accepts it
    ([Security](../data-gateway/Security.md#approvals)); the gateway doesn't have approvals yet. Today the safeguards
    are the roles, `mcp.workWrites` and the preview of the commands.
