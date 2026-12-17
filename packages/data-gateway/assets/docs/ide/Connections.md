# Connections

A connection is a gateway the IDE works with: the address of its `management` port and a credential. The IDE has no
login and no home page: it keeps its connections, and the first time it opens on a **New connection**. Several
connections can be open at once, each one a tree of the [explorer](Explorer.md): its **Administration** (what its
credential may administer of the gateway) and its **Schemas**, with their tabs side by side.

Add one connection per gateway and credential you use: a local one, the one of a test environment, the same gateway
with a credential that only reads and another one that administers.

## A new connection

The **+** next to **Connections**, at the top of the explorer:

| Field | What it is |
| --- | --- |
| **Name** | how the connection is shown (`local`, `production`…) |
| **Protocol** | `REST · http` or `REST · https` |
| **Management address** | `host:port/base path` of the `management` of the gateway, **as the server of the IDE reaches it**: `data-gateway:9090` for a web IDE in the same compose, `localhost:9090` for the desktop app on the machine of the gateway |
| **Authentication** | **API key** (its **Header**, default `X-Api-Key`, and its **Key**), **Bearer token (JWT)** (its **Token**: a key of the gateway or the [token of an identity provider](../data-gateway/Security.md#jwt); when it expires the connection says so and asks for a new one), **Basic (user and password)**, **OpenID Connect (sign in)** (IDE 1.3.0: its **Issuer**, **Client ID** and **Scopes**; see below) or **None** |
| **Remember the key in this browser** | kept with the connection; otherwise only in that tab of the browser, and asked again after closing it |
| **Other URLs of its transports** (folded) | the **REST URL**, **WebSocket URL** and **MCP URL**, only when the IDE doesn't reach them at the ports the gateway tells (a proxy in front, another network) |

**OpenID Connect (sign in)**: the page of the connection has **Sign in**, which opens the login of the identity
provider (in the browser, a window of its own; in the desktop app, the browser of the system, back to the app); the
token stays in that tab and is renewed before it ends; **Sign out** ends the session of the provider too. The provider
needs a public client with PKCE whose redirect URIs take the IDE (`…/oidc-callback.html` of the IDE, and
`http://127.0.0.1:*` for the desktop app); the server of the IDE reaches it, so its origin goes in
`DATA_GATEWAY_IDE_TARGETS` ([Deploying](Deploying.md)).

**Show** shows the key that was typed. **Test** opens a session and closes it at once: `Connected as admin ·
data-gateway 4.0.0`, or why it couldn't. **Connect** adds the connection and opens its page.

![New connection](images/ide-new-connection.png)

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

A click on its name opens **Connection: name** (since IDE 1.5.0, only the connection; its tools, roles, sessions and
writes that wait are in its [Administration](#administration)):

- **The form** above, with **Save** (saving it unchanged connects it again, after a revocation) and **Remove**, which
  asks first and removes it from the IDE only: nothing is removed from the gateway, and its tabs close.
- **Who I am here** (data-gateway 5.0, `GET /admin/me`): the user of the credential (and how it came in), its context
  and its **Roles of the administration**; then, by schema, the **View.role** it works with (`crm.company`, *view
  crm, role company*, and its other roles there), the **Stage in use**, its **Stages** and its **Actions**. With
  data-gateway 6.0 the view.role and the stage are those chosen in the [tab of the schema](Administration.md#the-schema-tab)
  (else its first role, by name, and the first stage of that role). A role the gateway doesn't have says *unknown: it
  gives nothing*. With a gateway before 5.0, its name and permissions.

## Its administration {#administration}

**Since IDE 1.5.0, with data-gateway 5.0** (the tree as below since IDE 1.6.0, with data-gateway 6.0). In the
explorer, each connection has the node **Administration** above its **Schemas**, with what its credential may
administer; what needs a permission it doesn't have doesn't show:

```text
northwind  http://data-gateway:9090
├─ Administration
│  ├─ Users  +                 (roles)        each user a node
│  ├─ Security                 (roles)
│  │  ├─ Authentication        how one comes in
│  │  └─ Authorization
│  │     ├─ Roles  +           the roles of the administration, each one a node
│  │     ├─ Roles by schema    each schema: its roles of λORM, with what the gateway adds to them  +
│  │     └─ Permissions        the actions there are and who has them
│  ├─ Activity
│  │  ├─ Sessions
│  │  └─ Writes that wait
│  ├─ Observability            (observability)   Metrics · Logs · Traces
│  ├─ Persist                  (roles or persist)
│  │  ├─ Config                its lambdaORM.yaml, in Monaco
│  │  └─ Connection            (persist)
│  ├─ AI
│  │  └─ MCP
│  │     ├─ Tools             the tools of the MCP of the administration or of a schema; each one opened, to execute it
│  │     ├─ Resources         what an MCP gives to read (the domain, an entity, the documentation); each one opened, with its content
│  │     └─ Prompts           the prompts of the MCP of a schema (start); each one opened, with its messages
│  ├─ Endpoints                where clients reach it: REST, SSE, WebSocket, MCP
│  └─ Tools                    REST API · WebSocket · MCP
└─ Schemas
   └─ /
```

A click on the name of a node with a page opens it; its chevron unfolds it. A schema has no **Security** node of its
own any more: its roles are in **Roles by schema**, and its roles of λORM in its views ([Administration](Administration.md#views-and-roles)).
Everything under **Users** and **Security** needs `roles` (and data-gateway ≥ 9.14); a change applies at once, and nobody gives a role or an
action it doesn't have. What comes from the configuration of the gateway and is changed here is kept in its state and
wins over the configuration; **Back to the configuration** undoes it. Each page has **Its changes**: who changed what
and when. See [Security](../data-gateway/Security.md).

### Users {#users}

**Users** lists the users of the gateway: **User**, **Roles**, **Password** and how many **API keys**, and whether
each one is *of the configuration* or *of the administration*. **+ Add a user** opens a new one; each user is a node
of its own, with **Edit**, **Remove** and **Back to the configuration**:

- **Its roles in each schema**: by schema, its roles of λORM (`view.role`), or *no role: nothing in this schema*.
  Editing, each schema has a check for each of its roles of λORM, and for the wildcards: `*` (every view and every role
  of the schema, `default.owner` too) and `<view>.*` (every role of that view). With several, it works with the first
  by name unless it chooses another in the tab of the schema.
- **Roles of the administration**: a check for each one.
- **Context**: one by line, `variable: value` (what the `readExp` and `writeExp` of its roles read).
- **New password** (or **Without a password**), the **API keys** it keeps, and **Why (optional)**.
- **Create a key**: a name, and its value, shown only once: copy it.

A token of an identity provider brings its user and its roles in its claims: its user need not be here. See
[users](../data-gateway/Security.md#users).

### Roles {#roles}

**Security › Authorization** has three nodes:

- **Roles**: the **Roles of the administration**, a role by row and an action of the gateway by column (`roles`,
  `observability`, `persist`, `schema.admin`, `session.admin`). **+ Add a role** opens a new one; each role is a node,
  with a box per action, **Edit**, **Remove** and **Back to the configuration**. They give nothing in the data of a
  schema.
- **Roles by schema**: a node per schema, with **+ Add a role** and its roles. Its page lists, by role of λORM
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
  the **Roles that have it**, and **Of a schema (roles of a schema)**.

### Authentication {#access}

**Security › Authentication**: how one comes in, as the configuration says it (`GET /admin/access`): by **Where**
(*everywhere*, a transport, a schema) each **Method** and its **Credential** (the users, or for `jwt` its issuer and
the claims of its user and its roles) with its **Context**. Never a secret: the keys and the passwords are of the
users.

### Persist {#persist}

Where the gateway keeps its administration (the sessions, the roles, its observability, the writes that wait and the
changes of each): its database or file, who reads and writes it, who says it (*state.source of the configuration*,
*by default: the SQLite of the volume*, *the administration*), how often the replicas read it again, whether it is
required and whether it can be read now.

- **Config:** the `lambdaORM.yaml` of the administration, in Monaco: the entities, the mapping and the source of the
  state as λORM uses them. With `persist` its mapping can be edited (the table of each entity and its columns):
  **Save the mapping** copies the state to the new tables and the gateway restarts.
- **Connection** (with `persist`): **Now**, the database of the moment, and **Another database**: **Copy the state and
  move** copies it there with λORM and the gateway restarts with it (open connections reconnect); **Back to the
  configuration** undoes it. See [where the state is kept](../data-gateway/Admin.md#persist).

### Tools {#tools}

**REST API (Swagger)**, **WebSocket** and **MCP**: the transports of the gateway, each one opened in a tab of its own
(`REST API · northwind`…), with the credential of the connection. A transport the gateway doesn't expose is disabled
(`not exposed by this data-gateway`). The IDE learns where they are from the gateway (`GET /transports` of its
`management`), or from **Other URLs of its transports**.

| Tool | What it has |
| --- | --- |
| **REST API (Swagger)** | the OpenAPI of the gateway, every method with **Try it out**; the credential goes with each request |
| **WebSocket** | a **Schema**, **Connect** / **Disconnect**, its **Methods** (from its AsyncAPI: a click fills the request), the **Request** (JSON-RPC) with **Send** (Ctrl+Enter) and the **Messages** sent and received (the last 200) |
| **MCP** | a **Schema** and **Connect**, then the **Tools of the schema**: one chosen, its **Arguments** (filled with the required ones), **Call** (Ctrl+Enter) and its **Result** |

![Tools](images/ide-connection-tools.png)

### Observability {#observability}

With `observability`: what the gateway sends and where, in three nodes, **Metrics** (*Send by OTLP*, *Every (ms)*,
*lambdaorm.entity in the metrics*; `/metrics` for Prometheus is served always), **Logs** (*To the console*, its
**Level**, by OTLP) and **Traces** (*Sampled (0–1)*, *Follow the decision of the caller*, *Text of the queries in the
spans*); **Where it goes: the OTLP exporter** (its **Endpoint**; its headers only in `OTEL_EXPORTER_OTLP_HEADERS`) and
**Where it is seen** (**Grafana URL**, the datasources of **Tempo**, **Prometheus** and **Loki**, the **Organization of
Grafana**), with **Open in Grafana**. **Save and apply** keeps it over the configuration and applies it at once (the
edge restarts and the schemas whose telemetry changes reload); **Back to the configuration** undoes it. The link of an
entity to its traces ([Entities](Entities.md)) comes from here, not from each IDE.

### Writes that wait {#approvals}

Since IDE 1.3.0, with a credential that has `approve`: the
[writes of agents that wait for a person](../data-gateway/Security.md#approvals) in every schema of the gateway, each
with who asked and when, its query (or script), **What it would run** (its sentences) and **Its data**. **Approve** runs
it as who asked; **Reject** asks for a reason (optional). A write can't be approved by who asked for it. The list is
read again every 15 seconds.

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

**My sessions** lists the sessions of the same credential: this one (**this one**) and the others (another tab,
browser or computer), each with its client, its address, what it is looking at (its schema and its active tab), its
last activity and when it ends. **Close** closes one; **Close the others**, all but this one.

With `session.admin`, **Active sessions** lists every session of the gateway by credential: **Revoke** one, or **Revoke
all** of a credential (asked first; on yours, this session stays).

Since IDE 1.27.0, with data-gateway 9.23.0, both lists also have **every client that connects with its credential**
(REST, WebSocket, MCP: the [AI agents](../ai/Sessions.md) too), with its user, its **roles**, its client and its key
(`claude-code 2.1.0 · MCP (HTTP) · key agent-analyst`) and what it called last. They have no **Close**: they bring
their key in every request; disable the key to cut one.

![Sessions](images/ide-connection-sessions.png)
