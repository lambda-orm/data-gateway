# Transports

A transport is a way into the gateway: a protocol on a port of its own. The gateway has five, four for the data and
one for the IDE; each one listens only when its port is configured
([Configuration](Configuration.md#transports-and-ports)), and each one reaches every schema by its route. Open the ones
your clients need: `http` for applications, `mcpHttp` for AI agents, `webSocket` for a process that wants one connection
and notifications, `management` only where the [IDE](../ide/index.md) is used.

| Transport | What it is | Routes of the schema `iot/v1` | Routes of the gateway |
| --- | --- | --- | --- |
| [`http`](Rest.md) | REST API, OpenAPI 3 | `POST /iot/v1/execute`, `GET /iot/v1/entities`, … | `/ping`, `/health`, `/metrics`, `/version`, `/schemas`, `/transports`, `/openapi.json`, `/doc`, `/api-docs` |
| [`mcpHttp`](Mcp.md) | MCP for AI agents | `POST/GET/DELETE /iot/v1/mcp` (Streamable HTTP); `GET /iot/v1/sse` + `POST /iot/v1/messages?sessionId=` (HTTP+SSE) | `GET /status` |
| [`mcpWebSocket`](Mcp.md#mcpwebsocket) | MCP over WebSocket | upgrade at `/iot/v1/mcp` | `GET /status`, `/asyncapi`, `/asyncapi.json` |
| [`webSocket`](WebSocket.md) | JSON-RPC API with notifications | connection to `ws://host:port/iot/v1` | connection to the root: `general.*` and `gateway.schemas`; `/asyncapi`, `/asyncapi.json` |
| [`management`](#management) | the API of the [IDE](../ide/index.md) | the same as `http`, for every schema | those of `http` (without Swagger) and `/admin/…` |

- `{basePath}` (`transports.<t>.basePath`) goes before every route: with `basePath: /data-gateway`,
  `/data-gateway/iot/v1/execute` and `/data-gateway/schemas`.
- With a single schema at the root, its routes have no prefix (`/execute`, `/mcp`, `ws://host:port/`).
- A schema that is not exposed on a transport (`schemas[].transports`) answers `404` there. A schema that is not
  `ready` answers `503` with the reason.
- Each transport authenticates every request (or the WebSocket upgrade) with the effective authentication of the
  schema ([Security](Security.md)).
- Not available yet: `server.keepAliveTimeout`, `trustedProxies`, the rate limit (`rateLimit`) and compression.
- **No transport answers CORS**: a web application calls the gateway from its own backend, as the
  [IDE](../ide/index.md) does.

## A page to try each one {#pages}

Since 9.52.0. In a browser, the root of a transport (`{basePath}/`) is a page to try it, with the credential written in it, which stays
in its memory:

| Transport | Its page |
| --- | --- |
| `http` | Swagger UI, the Server-Sent Events too |
| `webSocket` | every method with its parameters, an example and its answer; and the notifications |
| `mcpHttp`, `mcpWebSocket` | the tools, the resources and the prompts of each schema, run as an agent does; with `?transport=sse`, by the HTTP+SSE of `mcpHttp` (`legacySse`) |

![The page of the WebSocket](images/page-websocket.png)

![The page of MCP](images/page-mcp.png)

Only for who accepts `text/html`: a client or a health check gets the same as ever. **Open in the browser** of the
[IDE](../ide/Connections.md#tools) opens it with the credential of its connection (never in the URL). Where the browser doesn't reach the gateway by the host and the port of the connection of
the IDE (Docker, Kubernetes, an ingress), say where each transport is seen:

```yaml
transports:
  mcpHttp:
    port: 8081
    publicUrl: https://mcp.example.com   # with its base path, if it has one
```

## http

The REST API: every operation of λORM on a schema (queries, scripts, the schema, stages), plus the routes of the
gateway. JSON in and out. Methods and examples in [REST API](Rest.md).

```yaml
transports:
  http:
    port: 8080
    basePath: /data-gateway   # optional
    trustedProxies: [ 10.0.0.0/8 ]   # not available yet: the balancer: its X-Forwarded-For gives the client's address
```

- `GET /doc` (and `/api-docs`, and `/` in a browser) serves Swagger UI with the OpenAPI document, whose servers are the
  routes of the schemas. Its **Authorize** button asks for the credential as the schemas are configured: an API key in
  its header, a bearer token or a user and password. `GET /openapi.json` is the document itself.
- `/ping`, `/health`, `/metrics`, `/version`, `/schemas`, `/transports` and the documentation need no credential
  (Kubernetes probes, Prometheus, a client finding its way).
- Not available yet: the rate limit (`rateLimit`, 600 requests per 30 s by default) applies to this transport and to
  `mcpHttp`, by the address of the client. Behind a balancer every client would share its address: `trustedProxies`
  lists the addresses or networks (CIDR) whose `X-Forwarded-For` is believed.
- Not available yet: an answer from `server.compression.threshold` (8 KB) goes compressed when the request sends
  `Accept-Encoding` (`br`, else `gzip`); `server.compression.enabled: false` turns it off. The same on `management`.
- `POST /execute` with `Accept: application/x-ndjson` reads [in streaming](Rest.md#streaming).
- `GET /transports` says the transports of the gateway, so that a client (or the IDE) can find them:

```json
[
  { "name": "http", "port": 8080, "basePath": "", "page": "/", "docs": "/openapi.json" },
  { "name": "webSocket", "port": 8083, "basePath": "", "page": "/", "schemaPath": "/{schema}", "docs": "/asyncapi.json" },
  { "name": "mcpHttp", "port": 8081, "basePath": "", "page": "/", "schemaPath": "/{schema}/mcp" }
]
```

## mcpHttp

[Model Context Protocol](https://modelcontextprotocol.io) for AI agents: a server per schema, with a tool per
operation. See [MCP](Mcp.md).

```yaml
transports:
  mcpHttp:
    port: 8081
    legacySse: true    # also the older HTTP+SSE transport, for older clients
    stateful: false    # stateless: any replica answers any request (stateful MCP is not available yet)
    trustedProxies: [ 10.0.0.0/8 ]   # not available yet: the balancer, for the rate limit by the client's address
```

| Route | Protocol | Clients |
| --- | --- | --- |
| `POST/GET/DELETE {basePath}/{schema}/mcp` | Streamable HTTP | Claude Code (`--transport http`), current clients |
| `GET {basePath}/{schema}/sse` + `POST {basePath}/{schema}/messages?sessionId=<id>` | HTTP+SSE (deprecated), with `legacySse: true` | older clients |
| `GET {basePath}/status` | the state, the schemas and the open SSE sessions | operations |

The credential goes in every request (Streamable HTTP) or in the `GET` and every `POST` (SSE). HTTP+SSE keeps a
session in memory: with several replicas it needs session affinity.

## mcpWebSocket

The same MCP servers over WebSocket. **It is not a standard MCP transport**: it is offered for clients and gateways
that support it on their own; most clients use `mcpHttp`.

```yaml
transports:
  mcpWebSocket:
    port: 8082
    maxConnections: 100
```

The connection is an upgrade at `{basePath}/{schema}/mcp` with the subprotocol `mcp`, authenticated in the handshake
(without a credential it answers `401` and closes). The messages are JSON-RPC 2.0 with the MCP methods (`initialize`,
`ping`, `tools/list`, `tools/call`, `resources/*`, …). `GET {basePath}/status` and `GET {basePath}/asyncapi` (the
AsyncAPI document, YAML; `/asyncapi.json`, JSON) are plain HTTP.

## webSocket

A JSON-RPC 2.0 API over one persistent connection, with the same operations as REST, plus **notifications** that REST
cannot give: the end of a queued execution and the changes of state of the schema. See [WebSocket API](WebSocket.md).

```yaml
transports:
  webSocket:
    port: 8083
    maxConnections: 100
```

- The upgrade is authenticated with the same headers as REST. **A browser** can't send headers in a WebSocket: it
  offers the subprotocols `lambdaorm` and `lambdaorm.headers.<base64url of the JSON of the headers>` (for example of
  `{"X-Api-Key":"…"}`), and the gateway authenticates with those headers. The credential travels in the request: out of
  a local machine, use `wss://`. The MCP over WebSocket takes them the same way.
- When the schema of a connection is removed (its folder goes), the connection is closed with the code `4404`.

## management

The API of the [IDE](../ide/index.md), on its own port so that a deployment can leave it out: a production gateway
whose schemas come in its volumes is deployed without it, with no administration and no IDE.

```yaml
transports:
  management:
    port: 9090
    basePath: ''          # optional
    # authentication: …   # as any transport; else the global one (what a login checks)
    trustedProxies: [ 172.30.0.0/16 ]   # not available yet: the IDE: its X-Forwarded-For says the browser's address
    sessions:
      idleTimeout: 30m    # without requests, a session ends
      maxLifetime: 12h    # after the login, it ends
      maxPerCredential: 0 # 0 = no limit; over it, a login closes the oldest of that credential
```

- **The routes of `http` for every schema**, whatever `orm.schemas[].transports` says (queries, scripts, the schema,
  stages, `/whoami`, `/typings`, `/schemas`, `/transports`), with the same bodies and permissions, and the
  [administration](Admin.md) at `/admin/…`.
- **The same credentials and permissions** as the other transports, but through a **session**: the credential goes
  only in the login, and every other request carries the token of the session ([below](#sessions)). A credential sent
  directly answers `401 SessionRequiredError`; `/health`, `/ping`, `/metrics`, `/schemas` and `/transports` need none.
  No Swagger and no rate limit.
- **Only on an internal network:** it writes the schemas and the variables of the connections and runs DDL. In a
  compose, without `ports:`; in Kubernetes, an internal `Service` without an ingress. The IDE reaches it, and the IDE
  is what is published.

### Sessions {#sessions}

`management` works with sessions, so that who uses it is known and can be cut off:

| Method | Route | Does | Permission |
| --- | --- | --- | --- |
| `POST` | `/sessions` | the **login**: the credential in its usual headers → `201 { id, token, credential, permissions, createdAt, idleTimeoutMs, expiresAt }` | any valid credential |
| `GET` / `DELETE` | `/sessions/current` | the session of the token / the **logout** | the session |
| `POST` | `/sessions/current/renew` | goes on with the session with a new credential of the same user, in its usual headers (a JWT refreshed at its provider) | the session |
| `PUT` | `/sessions/current/schemas/{schema}` | the role and the stage it works with in a schema, `{ view, stage }` (`{}` forgets them), for everything the session asks of it ([Security](Security.md#choice)) | one of its roles (another, `403`) |
| `GET` | `/sessions` | the sessions of the same user; with `?all=true`, every one | `all` needs `session.admin` |
| `DELETE` | `/sessions/{id}` | revokes a session | one's own, or `session.admin` |
| `DELETE` | `/sessions?credential={name}` | revokes every session of a user (`&except=current`: close the others) | one's own, or `session.admin` |

```sh
# the login, with the credential as any transport takes it
curl -X POST http://data-gateway:9090/sessions -H "X-Api-Key: $MODELER_KEY"
# {"id":"…","token":"…","credential":"modeler","permissions":["schema.admin",…],"createdAt":"…","idleTimeoutMs":1800000,"expiresAt":"…"}

# every other request, with the token
curl http://data-gateway:9090/admin/workspaces -H "X-Data-Gateway-Session: $TOKEN"
curl -X PUT http://data-gateway:9090/sessions/current/schemas/shop -H "X-Data-Gateway-Session: $TOKEN" \
  -H "Content-Type: application/json" -d '{"view": "shop.modeler", "stage": "default"}'
curl -X DELETE http://data-gateway:9090/sessions/current -H "X-Data-Gateway-Session: $TOKEN"   # the logout
```

- The token goes in `X-Data-Gateway-Session`. Only the hash of the token is kept, in
  `<orm.workspacePath>/.data-gateway/state.sqlite`, shared by the replicas on that volume (without a workspace path, or
  with `sessions.store: memory`, in the memory of the replica).
- The body of the login can say who the client is (`{ "client": { "app", "version", "kind" } }`), shown in the lists.
- A session ends after `idleTimeout` without requests or `maxLifetime` after the login: `401 SessionExpiredError`. A
  revoked one answers `401 SessionRevokedError`, with who revoked it and when.
- A listed session has its credential, the address and client (the IDE, its version, web or desktop), when it was
  last used and when it ends, whether it is **connected** now and what it is looking at. Never its token.
- **The WebSocket of events**, `ws://…/events`, with the session in the upgrade (`X-Data-Gateway-Session`, or the
  subprotocol `lambdaorm.session.<token>` from a browser): it pushes `session.revoked` (and closes with `4401`),
  `session.expiring` (2 minutes before the end of its lifetime), `schema.statusChanged` and `workspace.changed`. A
  session with its socket open is *connected*; revoking it, in any replica, closes its socket.
- Every login, logout, expiry and revocation leaves an [audit](Security.md#audit) line.
- The data transports don't change: they take the credential on every request.

