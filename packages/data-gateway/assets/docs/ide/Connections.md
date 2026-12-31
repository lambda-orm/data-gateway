# Connections

A connection is a gateway the IDE works with: the address of its `management` port and a credential. The IDE has no
login and no home page: it keeps its connections, and the first time it opens on a **New connection**. Several
connections can be open at once, each one a tree of the [explorer](Explorer.md): its **Administration** (what its
credential may administer of the gateway) and its **Schemas**, with their tabs side by side.

Add one connection per gateway and credential you use: a local one, the one of a test environment, the same gateway
with a credential that only reads and another one that administers.

## A new connection {#a-new-connection}

The **+** of the [bar](index.md#the-bar) → **New connection** opens a tab with its steps. Each one can be come back to, and the connection is kept in the last one:

| Step | What it asks |
| --- | --- |
| **Gateway** | its name and the address of its `management` |
| **Access** | the credential. **Test** says who it is: `Connected as admin · data-gateway 9.52.2`, or why it couldn't enter |
| **Vault** | where the gateway [looks for the values of its variables](../data-gateway/Configuration.md#vault) |
| **Config repository** | where its [configuration is kept](../data-gateway/Configuration.md#repository) |
| **Variables** | the ones the configuration and the schemas use, where each one has its value, and the ones that have none |
| **Summary** | all of it, with the state of its schemas. **Add the connection** keeps it and opens its page |

**Vault**, **Config repository** and **Variables** are the settings of the gateway, not of the connection: what is saved in them stays in it. They are for a
credential with the action [`settings`](Administration.md#settings); without it, the wizard goes from the access to the summary and says so.

!!! note "Not available yet"
    The vault and the types of repository other than git need a gateway later than 9.52.2, which isn't published yet.

The first two steps ask:

| Field | What it is |
| --- | --- |
| **Name** | how the connection is shown (`local`, `production`…) |
| **Protocol** | `REST · http` or `REST · https` |
| **Management address** | `host:port/base path` of the `management` of the gateway, **as the server of the IDE reaches it**: `data-gateway:9090` for a web IDE in the same compose, `localhost:9090` for the desktop app on the machine of the gateway |
| **Authentication** | **API key** (its **Header**, default `X-Api-Key`, and its **Key**), **Bearer token (JWT)** (its **Token**: a key of the gateway or the [token of an identity provider](../data-gateway/Security.md#jwt); when it expires the connection says so and asks for a new one), **Basic (user and password)**, **OpenID Connect (sign in)** (its **Issuer**, **Client ID** and **Scopes**; see below) or **None** |
| **Remember the key in this browser** | kept with the connection; otherwise only in that tab of the browser, and asked again after closing it |
| **Other URLs of its transports** (folded) | the **REST URL**, **WebSocket URL** and **MCP URL**, only when the IDE doesn't reach them at the ports the gateway tells (a proxy in front, another network) |

**OpenID Connect (sign in)**: the page of the connection has **Sign in**, which opens the login of the identity
provider (in the browser, a window of its own; in the desktop app, the browser of the system, back to the app); the
token stays in that tab and is renewed before it ends; **Sign out** ends the session of the provider too. The provider
needs a public client with PKCE whose redirect URIs take the IDE (`…/oidc-callback.html` of the IDE, and
`http://127.0.0.1:*` for the desktop app); the server of the IDE reaches it, so its origin goes in
`DATA_GATEWAY_IDE_TARGETS` ([Deploying](Deploying.md)).

**Show** shows the key that was typed. A credential that can't enter can be added anyway (**Add it without testing it**), for a gateway that isn't up yet.

![New connection](images/ide-new-connection.png)

![The access of a new connection](images/ide-connection-access.png)

![The vault of a gateway](images/ide-connection-vault.png)

![The variables](images/ide-connection-variables.png)

![The summary](images/ide-connection-summary.png)

The connection stays in the browser (in the desktop app, in its data); its schemas, workspaces and what is saved in
them are in the gateway.

## Its row in the explorer

| Element | What it does |
| --- | --- |
| ▸ | folds and unfolds its schemas |
| its name and address | open its page |
| ⟳ **Refresh** | reads again what changed elsewhere: its schemas, their domains and what is saved |
| ⚠ in place of its icon | something to see: the pointer over it says what |

The problems it tells, in red under its name:

- **Its key: open the connection to enter it** — the key was not remembered and the tab of the browser was closed.
- **The credential is not valid.**
- **The IDE server can't reach the data-gateway** — its address, or its `management` is not exposed; the reason
  follows (a target not allowed: [Deploying](Deploying.md#its-targets)).
- **The session ended: …** — revoked ([below](#sessions)).
- **The session ends in 2 minutes: save what you are editing.**

## Its page

A click on its name opens **Connection: name**:

- **The form** above, with **Save** (saving it unchanged connects it again, after a revocation) and **Remove**, which
  asks first and removes it from the IDE only: nothing is removed from the gateway, and its tabs close.
- **Who I am here** (`GET /admin/me`): the user of the credential (and how it came in), its context
  and its **Roles of the administration**; then, by schema, the **View.role** it works with (`crm.company`, *view
  crm, role company*, and its other roles there), the **Stage in use**, its **Stages** and its **Actions**. The view.role and the stage are those chosen in the
  [tab of the schema](Administration.md#the-schema-tab) (else its first role, by name, and the first stage of that
  role). A role the gateway doesn't have says *unknown: it gives nothing*.

## Its administration {#administration}

In the explorer, each connection has the node **Administration** above its **Schemas**, with what its credential may
administer; what needs a permission it doesn't have doesn't show:

```text
northwind  http://data-gateway:9090
├─ Administration
│  ├─ Settings                 its tabs, by its permissions: Information · Config · Repository · Persist · Actions
│  ├─ Security                 who comes in and what they may do
│  │  ├─ Users                 (roles)        each user a node
│  │  ├─ Roles                 (roles)        the roles of the administration, each one a node
│  │  ├─ Roles by schema       (roles)        each schema: its roles of λORM, with what the gateway adds to them
│  │  ├─ Permissions           (roles)        the actions there are, who has them and the tools they show
│  │  ├─ Authentication        (roles)        how one comes in
│  │  ├─ Sessions              who is connected
│  │  └─ Variables             (settings)     where each one has its value
│  ├─ Storages                 (settings)     where it keeps files, each storage a node
│  ├─ Interfaces               how it is used from outside
│  │  ├─ Endpoints             HTTP · HTTP SSE · WebSocket · MCP HTTP
│  │  └─ AI
│  │     └─ MCP                Tools · Resources · Prompts
│  ├─ Observability            (observability)   Metrics · Logs · Traces (when the gateway has it)
│  └─ Writes that wait         (when the gateway has it)
└─ Schemas
   └─ northwind
```

A click on the name of a node with a page opens it; its chevron unfolds it. Its pages work with the
[bar](index.md#the-bar) as everything else: **Edit**, **Save**, **Cancel**, **Delete**, **Back to the configuration**,
reload, and the search box to filter a list. **New user**, **New API key**, **New role of the administration** and **New
role in** a schema are in the **+**.

The users, the authentication and the authorization need `roles` (and data-gateway ≥ 9.14); a change applies at once, and nobody gives a role or an
action it doesn't have. What comes from the configuration of the gateway and is changed here is kept in its state and
wins over the configuration; **Back to the configuration** undoes it. Each page has **Its changes**: who changed what
and when. See [Security](../data-gateway/Security.md).

### Users {#users}

**Security › Users** lists the users of the gateway: **User**, **Roles**, **Password** and how many **API keys**, and whether
each one is *of the configuration* or *of the administration*. Those marked **Of the AI agents (the gateway)**
(`agent-analyst`, `agent-developer`…) come with the gateway for the [AI agents](../ai/Roles.md), without a key until one
is created. Each user is a node of its own:

![The users](images/ide-users.png)

- **Its roles in each schema**: by schema, its roles of λORM (`view.role`), or *no role: nothing in this schema*.
  Editing, each schema has a check for each of its roles of λORM, and for the wildcards: `*` (every view and every role
  of the schema, `default.owner` too) and `<view>.*` (every role of that view). With several, it works with the first
  by name unless it chooses another in the tab of the schema.
- **Roles of the administration**: a check for each one.
- **Context**: one by line, `variable: value` (what the `readExp` and `writeExp` of its roles read).
- **New password** (or **Without a password**), the **API keys** it keeps, and **Why (optional)**.
- **Create a key** (or **+** → **New API key**, which asks for the user): a name, and its value, shown only once: copy it.

A token of an identity provider brings its user and its roles in its claims: its user need not be here. See
[users](../data-gateway/Security.md#users).

### Roles {#roles}

What each one may do is in three nodes of **Security**:

- **Roles**: the **Roles of the administration**, a role by row and an action of the gateway by column (`roles`,
  `observability`, `persist`, `schema.admin`, `session.admin`, `settings`). Each role is a node, with a box per action. They give nothing in the data of a
  schema.
- **Roles by schema**: a node per schema, with its roles. Its page lists, by role of λORM
  (`view.role`, or a view for each of its roles without an entry), what the gateway adds to it: its **Stages**, its
  **Actions** and its **Most rows**; `default` (`default.owner`) has everything and can't be changed. **Roles of λORM
  without an entry** work in the stage of the schema, without actions; a click on one opens it, and its **Edit** gives
  it an entry. The page of a role:
  its **Stages** (checks; `every stage (*)`; none: the stage of the schema), its **Actions** (a check each, the
  pointer over one says what it allows: [the permissions of the administration](Administration.md)), **Most rows**,
  *Its writes wait for a person to approve them* and **Why (optional)**. What the role reads and writes is in the
  `lambdaORM.yaml` of the schema ([Roles](../schema/Roles.md)), edited in its view. Among the actions,
  `metadata.read` (data-gateway ≥ 9.11) lets the role see the whole metadata of a query in its
  [plan](Plan.md): the sources and mappings it touches, the expressions that read and write each field and
  the filters and masks of its view.
- **Permissions**: the actions there are, **Of the gateway (roles of the administration)**, each with what it does and
  the **Roles that have it**, and **Of a schema (roles of a schema)**; next to each one, the tools of the MCP it shows.
  Then a table with every tool: its server, the permissions that show it, and what else the configuration must say
  (✎ marks the ones that write).

### Authentication {#access}

**Security › Authentication**: how one comes in, as the configuration says it (`GET /admin/access`): by **Where**
(*everywhere*, a transport, a schema) each **Method** and its **Credential** (the users, or for `jwt` its issuer and
the claims of its user and its roles) with its **Context**. Never a secret: the keys and the passwords are of the
users.

### Persist {#persist}

The tab **Persist** of **Settings** (with `roles` or `persist`): where the gateway keeps its administration (the sessions, the roles, its observability, the writes that wait and the
changes of each): its database or file, who reads and writes it, who says it (*state.source of the configuration*,
*by default: the SQLite of the volume*, *the administration*), how often the replicas read it again, whether it is
required and whether it can be read now.

- **Mapping:** the `lambdaORM.yaml` of the administration, in Monaco: the entities, the mapping and the source of the
  state as λORM uses them. With `persist` its mapping can be edited (the table of each entity and its columns):
  **Save the mapping** copies the state to the new tables and the gateway restarts.
- **Connection** (with `persist`): **Now**, the database of the moment, and **Another database**: **Copy the state and
  move** copies it there with λORM and the gateway restarts with it (open connections reconnect); **Back to the
  configuration** undoes it. See [where the state is kept](../data-gateway/Admin.md#persist).

### The tools of its MCP {#mcp}

**Interfaces › AI › MCP** shows what an [AI agent](../ai/index.md) gets from the gateway. It has a node for each MCP: **Administration**, the one of the
`management`, and one for each schema. Each one unfolds into its **Connection** (its URLs and the configuration of a client), **Tools**, **Resources** and **Prompts**. These are lists, as a
grid or as cards (**View**), that the search box filters.

![The tools of an MCP](images/ide-mcp-tools.png)

- **Tools:** each one says whether it reads, changes or may destroy. Opened, it has its **Definition** (its input and
  output schemas), its **Request** (the arguments, in YAML or JSON, with its **Examples** to start from) and its
  **Response**. **Execute** runs it, with your credential, once the request is what the tool expects.
- **Resources:** what an agent can read: the domain, each entity, the guides and the pages of the documentation. Opened,
  its content; one with parameters asks for them first.
- **Prompts:** the ones of the MCP of a schema (`start`, `ask`, `from-sql`…). With its arguments filled in, **Get** shows the
  messages as the agent gets them.

![A tool, executed](images/ide-mcp-tool.png)

### The endpoints {#tools}

**Interfaces › Endpoints**: where a client reaches the gateway, a page for each transport (**HTTP**, **HTTP SSE**, **WebSocket**, **MCP HTTP**, **MCP HTTP SSE**). The IDE learns them from the gateway (`GET /transports` of its `management`), or from **Other URLs of its
transports**; one that isn't exposed says so.

![The endpoint of HTTP](images/ide-endpoint-http.png)

![The WebSocket, open in a tab](images/ide-endpoint-websocket.png)

![The MCP of a schema, open in a tab](images/ide-endpoint-mcp.png)

- **Connection:** its URL, how one authenticates, the schemas this credential may use, and an example to copy. For MCP,
  the configuration of a client.
- **Definition:** the OpenAPI document of **HTTP** and **HTTP SSE**, every method with **Try it out**; the AsyncAPI document of
  **WebSocket**: its servers, its operations and their messages.
- **Open in the IDE** opens it in a tab to try it, with the credential of the connection: Swagger of **HTTP** and **HTTP SSE**, the methods of the
  **WebSocket**, and the tools, resources and prompts of **MCP HTTP** and **MCP HTTP SSE**, each one over its own transport. The filter, **View**, **Execute** and
  **Clear** are those of the bar.
- **Open in the browser** opens the same page [that the gateway serves](../data-gateway/Transports.md#pages) in a tab of the browser. It needs a gateway ≥ 9.52.0, and
  its [`publicUrl`](../data-gateway/Transports.md#pages) when the browser doesn't reach it at the host of the connection.

### Observability {#observability}

!!! note "Not available yet"
    The gateway doesn't let the observability be read or changed from the administration yet, so its pages are not in
    the tree (IDE ≥ 1.38.1; an earlier one shows them and they say `not implemented`). The metrics, the logs and the
    traces themselves work: they are configured in the gateway, with the `OTEL_*` variables or its section
    `observability` ([Operations](../data-gateway/Operations.md#opentelemetry)).

With `observability`, three pages are meant to show and change what the gateway sends and where: **Metrics**, **Logs** and
**Traces**.

### Writes that wait {#approvals}

!!! note "Not available yet"
    The gateway doesn't have approvals yet, so this page is not in the tree (IDE ≥ 1.38.1).

With `approve`, this page is meant to list the [writes of agents that wait for a
person](../data-gateway/Security.md#approvals), to **Approve** or **Reject** each one.

### Sessions {#sessions}

Connecting logs in to the `management` of the gateway ([sessions](../data-gateway/Transports.md#sessions)): the IDE
keeps the token in that tab of the browser, and every request carries it, never the key.

- When the session **expires** (30 minutes without activity, or 12 hours) and the key is at hand, the IDE opens another
  one by itself; without it, it asks for the key.
- When it is **revoked**, the IDE says who revoked it and doesn't come back by itself, even with the key remembered:
  saving the connection again connects it.
- The IDE keeps the WebSocket of events of the gateway open: the session shows as *connected* (a green ●), and a schema
  that changes, or something saved by someone else, shows at once. A change made by another session (another person,
  another IDE, the CLI through the gateway) is announced under the connection, `modeler changed Orders in /`, with
  **Refresh**.

**Security › Sessions** shows who is connected, in two tabs. A switch keeps only the ones **Connected** or **All** of them,
and the search box filters by user, client, address or activity.

- **My sessions (n):** those of your credential, this one marked (**this one**).
- **By user (n)** (`session.admin`): everyone's, each user with its roles.

For each user, two lists:

- **Sessions:** the ones of the IDE, each with its client, what it is looking at (its schema and its active tab), its
  address, its last activity and when it ends. **×** closes one; the icon of the bar closes all the others, and asks
  first. Closing one of another user revokes it.
- **Client connections:** every client that connects with its credential (REST, WebSocket, MCP: the
  [AI agents](../ai/Sessions.md) too), with its transport, its key and what it called last. They can't be closed: they
  bring their key in every request; remove the key to cut one.

![Sessions](images/ide-connection-sessions.png)
