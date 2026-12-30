# Security

Who can use the gateway and what each one can do is decided in its configuration, once, for every transport. A
**user** comes in with a key, a password or the token of an identity provider, and has **roles**: in each schema a
**role of a view of λORM** (`crm.company`), which decides what it reads and writes, and in the gateway the roles of the
administration. The gateway adds to each role of λORM what λORM doesn't know (its stages, its actions, its limits),
checks them before anything reaches a database, **audits** every write with the name of the user, and puts
**limits** on what a request can take. This page explains each part.

!!! warning "data-gateway 6.0.0: users and the roles of the views of λORM"
    Since 6.0.0 what a user reads and writes is said by **its role of λORM** in each schema
    (`<schema>.<view>.<role>`, a [role of a view](../schema/Roles.md) of its `lambdaORM.yaml`); the gateway adds only
    `stages`, `actions`, `maxRows` and `approval` (`orm.schemas[].authorization.roles`). The keys and the passwords are
    of the **users** (`authorization.users`). A configuration of 5.0 (roles with `permissions`, `views` or `schemas`,
    keys in the methods, the old names of the actions) stops the gateway, and the error says where each thing goes. To
    move it: [below](#from-5-0).

## Authentication {#authentication}

The `authentication` block has three levels: global, per transport (`transports.<t>.authentication`) and per schema
(`orm.schemas[].authentication`). The most specific replaces the others (schema → transport → global). It is applied
by the edge worker before anything reaches the schema. It says **how** a user comes in; **who** may come in are the
[users](#users) and the tokens of an [identity provider](#jwt).

| `adapter` | Takes | The client sends |
| --- | --- | --- |
| `none` (default) | nothing: an anonymous caller with every permission of the data, in the role `orm.schemas[].view` (by default `default`, everything) | nothing |
| `local`, `type: apikey` | a key of a user (`header`, default `X-Api-Key`) | `<header>: <key>` |
| `local`, `type: bearer` | a key of a user | `Authorization: Bearer <key>` (and in the subprotocol of the WebSocket) |
| `local`, `type: basic` | the name and the `password` of a user | `Authorization: Basic <base64(user:password)>` |
| `jwt` (4.1.0) | the token of an identity provider: the user and its roles come in its claims ([below](#jwt)) | `Authorization: Bearer <JWT>` |
| `methods` (4.1.0) | several of the above, in order: tokens for the people, keys for the services ([below](#jwt)) | what each one takes |

```yaml
authorization:
  users:
    reports: { roles: [ northwind.shop.reader ], keys: [ { name: reports, value: $REPORTS_KEY } ] }
    backend: { roles: [ northwind.shop.backend ], keys: [ { name: backend, value: $BACKEND_KEY } ] }
authentication:
  adapter: local
  type: apikey
  header: X-Api-Key
```

- A key or a password of a user without its value (or whose `$VAR` is not defined) stops the start, and so does a key
  of two users. Open access is only `adapter: none`, written on purpose.
- A key or a password that is not of a user is `401`. A user that is removed takes its keys and its sessions with it.
- Secrets are compared in constant time. The secret never travels to the schema workers: only the user and its roles.
- A method `local` has only `adapter`, `type` and `header`: with `keys`, `tokens`, `users`, `value`, `password`,
  `roles` or `context` (as in 5.0) the gateway doesn't start; they are of the [users](#users).
- Without a credential (or with a wrong one) the answer is `401` (`{ "error": "Unauthorized", "message": … }`); the
  WebSocket upgrades are refused.
- `/ping`, `/health`, `/metrics`, `/version` (also under each schema), `/schemas`, `/transports` and the
  documentation (`/openapi.json`, `/doc`, `/api-docs`) need no credential.
- On `management` (the IDE) the credential goes only in the login, and every request carries the token of a
  [session](Transports.md#sessions): sessions are listed, end on inactivity and can be revoked at once.
- No transport answers CORS: a browser of another origin can't call the gateway, a backend of its own does.

## Users {#users}

**Since data-gateway 6.0.0.** The users of the gateway are in `authorization.users`, by name:

```yaml
authorization:
  roles:                                   # the roles of the administration: what is not of a schema
    admin: { actions: [ roles, observability, persist, schema.admin, session.admin, settings ] }
  users:
    ana:
      roles: [ ilusor.crm.company, northwind.default, admin ]
      context: { companyId: 12 }           # the context of λORM of its requests (optional)
      password: ${ANA_PASSWORD_HASH}       # to come in with its name and password (optional)
      keys:                                # its API keys (optional, one or several)
        - { name: ana-ci, value: ${ANA_KEY} }
    flavio:
      roles: [ admin, ilusor.* ]           # every view and role of ilusor
      password: ${FLAVIO_PASSWORD}
```

| Key | What |
| --- | --- |
| `roles` | its roles: of each schema, one or several, as `<schema>.<view>.<role>`; and of the administration (no dot) |
| `context` | the [context](#context) of λORM of its requests; each variable a text, a number or a boolean |
| `password` | to come in with its name and password (`basic`, and the login of `management`) |
| `keys` | its API keys, `{ name, value }`: the name is what the lists show, never the value |

The names of its roles:

| What | How | Examples |
| --- | --- | --- |
| A role of a schema | `<schema>.<view>.<role>`, or `<schema>.<view>` for a view without roles | `ilusor.crm.company`, `iot/v1.iot.customer`, `northwind.shop` |
| Everything in a schema | `<schema>.default`: `default.owner` of λORM, the whole domain, every stage and action | `northwind.default` |
| Every role of a view | `<schema>.<view>.*` | `ilusor.catalog.*` |
| Every view and role of a schema | `<schema>.*` (`default.owner` too) | `ilusor.*` |
| A role of the schema at the root | `/.<view>.<role>` | `/.crm.company` |
| A role of the administration | no dot | `admin` |

- **The schema is the longest known prefix:** with the schemas `v1` and `v1.2`, `v1.2.default` is of `v1.2`. The rest
  is the `view.role` of λORM, which allows no dots in the name of a view or a role.
- **Without a role in a schema, the user doesn't enter it** (`403`). A role that λORM doesn't have in that schema is
  `403` there, never the whole domain. A role of a schema the gateway doesn't have gives nothing (warned about when the
  configuration is read).
- **A wildcard** is turned by the schema into its roles of λORM (those of its `lambdaORM.yaml`), each one with what the
  gateway [adds to it](#roles); a role named apart keeps its own.
- **With several roles in a schema** the user works with one at a time ([below](#choice)).
- The users are also created, changed and removed from the [administration](Admin.md#roles) (the action `roles`); the
  passwords and the keys are kept as hashes, and a new key is shown once.
- `views` in a user stops the gateway: the view is part of the role (`roles: [<schema>.<view>.<role>]`).

## Tokens of an identity provider (JWT / OIDC) {#jwt}

Since data-gateway 4.1.0 (tested against Keycloak since 4.3.0: its roles, the context by a claim and the rotation of
its key, on the five transports). The users bring the token their identity provider gives them (Keycloak, Auth0, Entra
ID, Cognito, Google…) and the gateway checks it without calling the provider on every request:

```yaml
authentication:
  methods:
    - adapter: jwt
      issuer: https://auth.example.com/realms/shop          # iss; its keys are discovered from it (OIDC)
      audience: data-gateway                                # aud
      # jwksUri: https://…/certs                            # if the discovery is not there
      # jwksHost: issuer                                    # jwksUri is an internal address: asked as the issuer (9.44.0)
      # algorithms: [ RS256, ES256 ]                        # default RS256, ES256, PS256
      # clockTolerance: 30s
      principal:
        name: preferred_username                            # the claim of the name (default sub)
        roles:
          claim: realm_access.roles                         # a list, or a text separated by spaces (as scope)
          # map: { shop_admin: [shop.shop.support, admin] } # the roles of the provider, by their own names (9.44.0)
      context:                                              # claim → variable of the context of λORM
        tenant: tenant_id
        region: address.region
    - adapter: local                                        # the services keep their keys (those of authorization.users)
      type: apikey
```

- **The signature** is checked with the public keys of the issuer (its JWKS, cached; a token signed with a new key reads
  them again), then the issuer, the audience and the times. `secret: $JWT_SECRET` (HS256) instead of the keys is for
  development and tests.
- **Who it is:** its name (`principal.name`), its roles (`principal.roles.claim`, by default `roles`: the same names as
  a user's, `[shop.shop.support, admin]`; one the gateway doesn't have is ignored) and its **context**: what the
  [row filters of the roles](#views), the defaults and the conditions of the schema read (`context.tenant`). A claim can
  be a path (`address.region`) or a name with dots or a URL, as Auth0 names them (`https://example.com/roles`).
- **The roles of the provider with names of its own** (9.44.0): some don't allow a name with dots, or have their roles already.
  `principal.roles.map` says what each one is here, a role or a list: `map: { shop_admin: [shop.shop.support, admin] }`. One that isn't in
  the map is taken with its own name, as without it. A role of the map the gateway doesn't have is ignored: check the names.
- **A provider reached at an internal address** (9.44.0): `jwksUri: http://authgear:3000/oauth2/jwks` with `jwksHost: issuer`, for one that
  only answers as its public address: the keys are asked with the `Host` and the `X-Forwarded-Proto` of the issuer. `jwksHost` can also be a host.
- **The token is the only source:** the users of `authorization.users` are not looked at, even one with the same name.
  A token without a role for the schema of the request is `403` there.
- `principal.permissions` and `principal.views` (5.0) stop the gateway: the claim of the roles is
  `principal.roles.claim`, and the view is part of each role.
- **`methods`:** the first that recognizes the credential decides. A JWT that fails is refused as a token, a wrong key
  as a key; neither is tried by the other.
- **A refused token says why:** `401` with `the token is not valid: expired` (or `issuer`, `audience`, `signature`,
  `algorithm`, `unknown key`, `not yet valid`) and `WWW-Authenticate: Bearer error="invalid_token"`. An issuer that
  can't be reached is `503`, not `401`. The token is never written in the logs, the audit or the traces.
- **Nothing outlives the token:** a session of `management` ends at its `exp`; a WebSocket or MCP WebSocket connection
  is closed with the code `4401`.
- The [Node client](../clients/index.md) takes the token as a function, to refresh it; the [IDE](../ide/Connections.md) takes it
  as a Bearer token.

## The roles of a schema {#roles}

**Since data-gateway 6.0.0.** A role of a schema is a role of a [view](../schema/Views.md) of λORM, defined in its
`lambdaORM.yaml` (`infrastructure.views[].roles`, [Roles](../schema/Roles.md)): **λORM decides** which entities,
properties and rows it reads and writes ([below](#views)). What λORM doesn't know, the gateway adds to it in
`orm.schemas[].authorization.roles`, by its name in λORM:

```yaml
orm:
  schemas:
    - path: ilusor
      authorization:
        roles:
          crm.company:                     # a role of λORM: view.role
            stages: [ default ]            # the first, the one of who doesn't choose; '*' every one of the schema
            actions: [ approve ]
            maxRows: 5000
          crm:                             # a view: each of its roles without an entry of its own
            stages: [ default, reporting ]
          iot.customer:
            stages: [ default ]
            approval: writes
```

| Key | What | Without it |
| --- | --- | --- |
| `stages` | the stages it may use; the first, the one of who doesn't choose; `'*'` every one of the schema | the stage of the schema (`orm.schemas[].stage`, or its first) |
| `actions` | the [actions](#permissions) of the schema it may do (`script`, `stage.import`, `domain.write`…) | none |
| `maxRows` | the most rows a read may bring (`options.maxRows`: fewer, never more); since 8.2.0 on every read, one more is `422 TooManyRowsError` | no limit |
| `maxTotalRows` | the most rows a read may bring from the databases, with those of all its includes (`options.maxTotalRows`: fewer, never more); one more is `422 TooManyRowsError`, and the rest is not read | no limit |
| `maxBytes` | the largest answer, measured as JSON whatever its format: bytes, or `512KB`, `1MB`; more is `413 ResponseTooLargeError` | no limit |
| `maxQueriesPerMinute` | the queries each user may run in a minute (1 to 100 000), by every transport together; one more is `429 TooManyQueriesError`, with `Retry-After` | no limit |
| `timeout` | the most time of a query: ms, or `500ms`, `10s`, `1m`; more is `504 TimeoutError`. Never more than `server.timeout` | `server.timeout` |
| `approval: writes` | its writes [wait for a person](#approvals) | they don't wait |

- **The limits are of the user.** With several roles in the schema, each limit is the least restrictive of them, whichever role it works
  with; if one of its roles doesn't have it, there is no limit. `default.owner` has none. `whoami` tells them.
- **What counts as a query:** `execute` (also in streaming and in a transaction), a named query, a procedure, a script (one, whatever it runs
  inside) and an export, whose rows have the other limits too. Not a plan, the schema, nor the notices of changes. The count is in the memory of each gateway: with several
  instances, each one has its own.
- **`maxRows` or `maxTotalRows`:** 1000 customers with their orders and the lines of each are 1000 rows for the first and
  tens of thousands for the second. A row that many share (the supplier of many products) counts each time it is read, not
  each time it is shown.
- **`maxBytes`** doesn't apply to writes. In streaming, and in the binary format of a large read, the error comes after some rows. A script or a
  procedure over it has run: what it wrote is written.
- **`timeout`** also counts in streaming, from its start to its last row. When it passes, PostgreSQL, MySQL, MariaDB,
  SQL Server and Oracle also end it in the database (Oracle, one that waits for a lock only when the lock is released, and
  it writes nothing); in others it may go on for a while.
- **`maxRows` holds for every read** (8.2.0; before, only across sources): the database brings at most `maxRows + 1`
  rows and one more is `422 TooManyRowsError` (`details: { entity, maxRows }`), never a cut in silence. A read of such a
  role that answered every row before 8.2.0 now answers `422`: ask for a page (`.page(1, n)`).
- **By `view.role` or by view:** the entry of a view is for each of its roles without one of its own. They don't mix:
  the most specific replaces the other.
- **`default` (`default.owner`) has everything:** every stage, every action of the schema, no limits. It is not
  configured (`authorization.roles.default` is an error), so a schema discovered in the workspace already has who may
  do everything. Who creates a schema from the administration (`schema.admin`) gets `<schema>.default`.
- An entry that is not a role of λORM of the schema is warned about when it loads (the `lambdaORM.yaml` may change
  later); it gives nothing.
- `read` and `write` are not actions: they come from the role of λORM. A role of a schema gives nothing in another
  schema; a role of the administration gives no data of any schema.
- `orm.schemas[].authorization.permissions`, and `permissions`, `views`, `schemas`, `scope` or `locked` in a role (5.0),
  stop the gateway, saying where each thing goes.

| | Role of a schema | Role of the administration (`authorization.roles`) |
| --- | --- | --- |
| Given as | `ilusor.crm.company` | `admin` |
| What it does with the data | the role of λORM (`lambdaORM.yaml`) | nothing |
| `stages`, `maxRows`, `maxTotalRows`, `maxBytes`, `maxQueriesPerMinute`, `timeout`, `approval` | `orm.schemas[].authorization.roles` | — |
| `actions` | those of the schema | those of the gateway: `roles`, `observability`, `persist`, `schema.admin`, `session.admin`, `settings` |

## What λORM decides {#views}

In each request the gateway gives λORM the role it works with (`options.view`: `crm.company`), and λORM checks it when
it builds each sentence: what exists for the role (its domain), the action on each entity (the joined ones too), each
property, the row filters (`readExp`, `writeExp`, which `plan` shows in the sentence) and the writes out of the
`writeExp`. Before running a query the gateway checks, with what the role reads and writes by entity, the action of
each sentence and `include`: so a `403` comes before queueing, asking for an approval or opening a transaction, with
everything that is missing (`"ana" may not write Customers (crm.company, stage default)`).

| Error of λORM | Status | What the client sees |
| --- | --- | --- |
| `AuthorizationError` | `403` | `details`: `view`, `role`, `entity`, `action`, `property`, and the message (`the role company of the view crm can't write Customers`); never the filter |
| `ViewError` | `403` | the entity that doesn't exist for the role |
| `ContextError` | `400` | the variable of the context that is missing |

- **Everything that describes the schema shows the domain of the role:** `/schema`, `/domain`, `/entities`, `/typings`,
  the search, what MCP tells an agent, the IDE. What the role doesn't have is not there.
- An update by key with a literal (`.filter(p => p.id == 2)`) of a row out of the `writeExp` is a `403`, as with a
  parameter (λORM 5).
- A script is not classified: it needs the action `script`, and each query it runs goes in the role of the request.
- The commands of a stage (`push`, `drop`, `export`, `import`, `migrate`, `seed`) are not of a role of λORM: they work
  with the whole schema and need their action (`ddl`, `destructive`, `stage.export`, `stage.import`) in that stage.
  `export` is not a read: it would copy the rows the role doesn't see.

## The role and the stage of a request {#choice}

In each schema a user works with **one** of its roles of λORM and a stage of that role:

1. **The role:** the one the request asks for (`options.view`, one of its own); else the one its session of
   `management` chose; else the first of its roles **by name** (`crm.auditor` before `crm.company`; `default.owner` as
   `default`). An `options.view` that is not one of its roles changes nothing.
2. **The stage:** the one the request asks for (`options.stage`) if its role has it, else `403`
   (`"ana" may not use the stage "staging" (default)`); without asking, the one its session chose if its role has it,
   else the first of its role.
3. **The context:** the one of its identity, and the keys the client chose, checked ([below](#context)).
4. **The actions:** those of its role in that stage, and those of its roles of the administration.

- **A session of `management`** (the IDE) chooses by schema: `PUT /sessions/current/schemas/{schema}` with
  `{ view, stage }` (the route in one segment: `iot%2Fv1`, `~` the root). A role that is not its own is `403`; `{}`
  forgets the choice. It holds for everything the session asks of that schema (queries, domain, typings, commands) until
  it changes it or ends ([Sessions](Transports.md#sessions)).
- **`GET /whoami`** says the role and the stage it works with (`view`, `stage`), those it may choose (`views`,
  `stages`), what its role reads and writes by entity (`access`) and its `maxRows` ([REST](Rest.md#state-of-a-schema));
  **`GET /admin/me`** (of `management`, any credential about itself) the same for every schema
  ([Administration](Admin.md#access)).

| ana (`ilusor.crm.company`, `northwind.default`) | Asks | Role | What |
| --- | --- | --- | --- |
| in `ilusor` | no stage | `crm.company` | the stage `default`; the entities of `crm.company` with its `readExp` (`companyId == 12`); the action `approve` |
| in `northwind` | no stage | `default` | everything |
| in `iot` | anything | — | `403`: no role in `iot` |
| in `ilusor` | the stage `staging` | `crm.company` | `403`: its role doesn't have it |

## The context {#context}

The context of λORM of a request (what the `readExp` and `writeExp` of the roles, the filters of the views, the
defaults and `writeValue` read) is the one of **who calls**: the `context` of its [user](#users), or the claims of its
[token](#jwt). A `default: context.username` of the schema (an abstract `Audited` with `createdBy`, say) is filled with
it, and a client can't replace it: its `options.context` is dropped, but for the keys the schema lets it choose.

**The keys the client chooses** (since 9.8.0): some keys are of each request, not of the identity. In `iot` of Ilusor
a user works on **one** location at a time, which it chooses. The gateway takes it from `options.context` **only if the
schema declares it** and **only if it checks**:

```yaml
orm:
  schemas:
    - path: ilusor
      authorization:
        context:
          locationId:
            query: >-
              Locations.filter(p => p.id == value
                && (p.customerId == context.customerId || p.installatorId == context.installatorId)).map(p => p.id)
            ttl: 60          # seconds its answer is kept (by default 60; 0, not kept)
```

- The client sends it in `options.context.locationId`, the same on every transport and in the [clients](../clients/index.md).
- Everything else of `options.context` is dropped, and a declared key the identity already brings keeps the identity's.
- `query` is a λORM expression with `value` (what the client sent) and `context` (the identity's), run as
  `default.owner` in the stage of the request: with some row the value is the user's; without rows, `403`
  (`"ana" may not use the context locationId = 7`). A value that is not a text or a number is `400`.
- Its answer is kept `ttl` seconds, by schema, stage, user, key, value and context of the identity.
- Without the value the key is missing in the context: if the role reads it, λORM answers `ContextError` (`400`).

## From 5.0 {#from-5-0}

| 5.0 | 6.0.0 |
| --- | --- |
| `keys`, `tokens` or `users` in a method `local`, each with its `roles` and `context` | a user of `authorization.users` with its `roles`, `context`, `password` and `keys`; the method keeps `adapter`, `type` and `header` |
| a role of `authorization.roles` with `permissions` and `views` | a role of a view in the `lambdaORM.yaml` (`infrastructure.views[].roles`), and the user with `roles: [<schema>.<view>.<role>]` |
| `schemas`, `stages`, `maxRows`, `approval` of a role | `orm.schemas[].authorization.roles.<view.role>` (or `.<view>`): `stages`, `actions`, `maxRows`, `approval` |
| the permissions of the administration in a role | the actions of a role of `authorization.roles` (`roles`, `observability`, `persist`, `schema.admin`, `session.admin`, `settings`), or of a role of a schema |
| `principal.permissions.claim` of a method `jwt` | `principal.roles.claim`: the claim names `<schema>.<view>.<role>` and the roles of the administration |
| `schemaRead` | `config.read`, `domain.read`, `infrastructure.read`, `application.read`, `state.read` or `sourceCode.read` |
| `schemaWrite` | `config.write`, `domain.write`, `infrastructure.write` or `application.write` |
| `build` | `sourceCode.write` |
| `stageImport`, `stageExport`, `schemaAdmin`, `workbenchWrite`, `sessionAdmin` | `stage.import`, `stage.export`, `schema.admin`, `workbench.write`, `session.admin` |
| `locked`, `scope: any` in a role; `authorization.stages: open` | gone: everything can be changed from the administration (`roles`); the stages are those of each role |
| views with `exclude: true` on an entity | views that list what they include ([Views](../schema/Views.md)); their roles say what each one reads and writes |
| a client that reads a property expecting `null`, `""` or `[]` | it asks for them with `includeNull` / `includeEmpty` ([REST](Rest.md#execute)) |

The gateway stops on an old key or name, saying the new one.

### From 4.x {#from-4x}

A configuration of 4.x goes first to the model of 5.0.0 (its [change log](CHANGELOG.md#500): each set of permissions
of a key became a role, and the key named it), and then as above.

## Actions {#permissions}

`read` and `write` come from the role of λORM: a request has `read` (or `write`) when its role reads (or writes) some
entity, and each query is checked entity by entity ([above](#views)). The rest are **actions**, named as
`resource.action`: of a role of a schema (its `actions`) or of a role of the administration.

| Action | Of a role of | Allows |
| --- | --- | --- |
| `script` | a schema | scripts (`POST /script`, `orm_execute_script`, `query.script`): a script can do anything inside, so it is an action of its own |
| `queue` | a schema | `execute-queued` (and `write` on what the query writes) |
| `transaction` | a schema | the [interactive transactions](../usage/Transaction.md) (`POST /transactions`, `transaction.begin`, `transaction_begin`) |
| `call` | a schema | the procedures and functions of the databases the schema declares (`POST /call/{name}`, `procedure.call`, `orm_call`) |
| `metadata.read` | a schema | (9.11.0) the whole [metadata](Rest.md#metadata) of a query: its sources, mapping, the expressions that read and write each field and the filters of its view (`POST /metadata`, `query.metadata`, `orm_metadata`) |
| `stage.export` | a schema | exporting a stage (every row, not those of a role of λORM) |
| `stage.import` | a schema | importing a stage; the commands `import` and `seed` |
| `ddl` | a schema | changing the structure of the databases of a stage (`push`, `drop`, `migrate`) |
| `destructive` | a schema | (4.4.0) with `ddl`, a push or a migration that loses data (`allowDestructive`) |
| `backup` | a schema | (9.45.0) seeing, starting, stopping, resuming and cancelling the [backups](Rest.md#backups) of the sources and of the [stages](Rest.md#stage-backups) of its roles; deleting one needs `destructive` too |
| `restore` | a schema | (9.45.0) restoring a backup in a source; replacing the tables it has, or accepting one that isn't signed, needs `destructive` too |
| `approve` | a schema | (4.3.0) approving or rejecting the [writes that wait](#approvals), never its own |
| `workbench.write` | a schema | saving queries, scripts and diagrams in the workspaces, without touching the schema |
| `config.read` / `config.write` | a schema | the whole `lambdaORM.yaml`, its validation, its history and the `admin_*` tools of MCP / replacing it, `pull`, `introspect`, `incorporate`, and the name and description of the schema |
| `domain.read` / `domain.write` | a schema | its section `domain` (entities, abstracts, enums) / changing it |
| `infrastructure.read` / `infrastructure.write` | a schema | its section `infrastructure` (mappings, sources, stages, views and their roles, the variables of its connections, the outbox) / changing it |
| `application.read` / `application.write` | a schema | its section `application` / changing it |
| `state.read` | a schema | the files of `data/` |
| `sourceCode.read` / `sourceCode.write` | a schema | the files of `src/` / generating the code of the domain there (`build`) and removing it |
| `roles` | the administration | the [users and the roles](Admin.md#roles), and who may come in (`/admin/access`, `/admin/scopes`) |
| `observability` | the administration | (5.0.0) the [observability](Admin.md#observability) |
| `persist` | the administration | (5.0.0) [where the state is kept](Admin.md#persist) |
| `schema.admin` | the administration | creating and removing workspaces |
| `settings` | the administration | (9.47.0) the [settings](Admin.md#settings), the storages and where the variables have their value; with `roles`, the whole configuration |
| `session.admin` | the administration | listing every [session](Transports.md#sessions) of `management` and revoking those of other users (without it, a user sees and closes only its own) |

- A `.write` gives its `.read`. With some `.read` the schema is seen in the explorer of the IDE; the whole
  `lambdaORM.yaml` only with `config.read` (without it, the sections it may read).
- `'*'` (quoted in the YAML: `*` alone is an alias) is every action of its kind of role, and `<prefix>.*` those that
  start so (`config.*`, `stage.*`). One that names none is an error.
- The names of before 6.0.0 (`schemaRead`, `schemaWrite`, `build`, `stageImport`, `stageExport`, `schemaAdmin`,
  `workbenchWrite`, `sessionAdmin`) stop the gateway, saying the new one; an action of the other kind of role too,
  saying where it goes.
- Authorization happens in the schema's worker, before running anything, the same for REST, MCP and WebSocket.
- Without the action: `403` in REST, `status: 403` in WebSocket, `isError: true` in MCP, with the message
  `the credential "reader" does not have the "script" permission`; without the access to an entity,
  `"reader" may not write Products (shop.reader, stage default)`.
- `GET /whoami` answers the name of the user, its role here, its actions (`permissions`) and what it may choose, never
  its secret.
- No user gets an action by itself: they are those of its roles (`default`, every one of the schema; the anonymous of
  `adapter: none`, those of the data: `read`, `write`, `script`, `queue`, `stage.export`, `stage.import`, `transaction`,
  `call`, `metadata.read`).

## Writes that wait for a person {#approvals}

!!! warning "Not available yet"
    The gateway doesn't have approvals yet: `approvals` answers `501`. What follows describes how they are meant to
    work.

An agent can propose changes without making them alone: its write waits until a person
approves it.

```yaml
mcp:
  approval: writes           # every write by MCP waits (also per schema)
  approvalExpires: 1h        # one nobody decides expires
orm:
  schemas:
    - path: shop
      authorization:
        roles:
          shop.agent: { approval: writes }        # its writes wait, on every transport
          shop.ops:   { actions: [ approve ] }
authorization:
  users:
    agent: { roles: [ shop.shop.agent ], keys: [ { name: agent, value: $AGENT_KEY } ] }
    ops:   { roles: [ shop.shop.ops ],   keys: [ { name: ops,   value: $OPS_KEY } ] }
authentication:
  adapter: local
  type: apikey
```

- The write answers at once `{ "approval": "…", "status": "pending", "expiresAt" }` (REST: `202`); nothing changed yet.
  A script always waits (it may write); a queued write can't wait (`403`).
- Who asked sees its state with the MCP tool `approval_status`, `GET /{schema}/approvals/{id}` or `approvals.status`:
  `pending`, `done` (with its result), `failed`, `rejected` (with the reason) or `expired`.
- Who has `approve` lists them with the sentences each would run and approves or rejects them, in the
  [administration](Admin.md#since-4-3-0) or the [IDE](../ide/Connections.md#approvals); **never its own**. Approved,
  it runs once as who asked (its role, its context) and is audited with `approvedBy`.
- They live in the [state of the gateway](Admin.md#persist) (the SQLite of the volume, or a database), shared by its
  replicas.

## Audit

Every operation that changes data, or may, leaves an audit entry: a JSON line with `"type": "audit"` on the standard
output, so the log collector (Loki, ELK, CloudWatch, …) can keep it apart, and, with an
[OTLP endpoint](Operations.md#opentelemetry), a log record `audit` linked to the trace of its request.

| Operation | Audited |
| --- | --- |
| `execute` | when some sentence is not a `select`: on every transport, a [named query](Rest.md#named-queries) (with its `name`) and in an interactive transaction (with its `transaction`) |
| `executeScript` | always (in a transaction too) |
| `stageImport` | always (`POST /{schema}/stages/{stage}/import`, `stage_import`), with its `stage` and its `entities` |

The `push`, `drop` and `import` commands of the [administration](Admin.md#the-commands) are kept in its jobs; the
sessions of `management` (login, logout) and the queue (`executeQueued`) are not audited yet.

```json
{ "type": "audit", "time": "2026-11-17T14:03:22.114Z", "schema": "iot/v1", "transport": "mcpHttp",
  "credential": "agent", "operation": "execute", "actions": ["insert"], "entities": ["Devices"],
  "query": "Devices.insert()", "rows": 1, "durationMs": 42, "result": "ok",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736", "spanId": "53995c3f42cd8ad8" }
```

- It is written after running, also when it fails (`"result": "error"` with the message).
- `traceId` and `spanId` are those of its request: the audit, the log and the trace of a write are found together.
- A [named query](Rest.md#named-queries) is audited with its `name` (4.1.0): since 8.0.0, the one its signature says, `[namespace.]name`.
- It has the name of the user (`credential`), never its secret. The parameters (`data`) are added only with
  `audit.includeData: true`, because they can have personal data. `audit.enabled: false` turns it off.

## Limits

| Limit | Key | When it is reached |
| --- | --- | --- |
| Requests per window and address of the client (`http`, `mcpHttp`) | `rateLimit.windowMs`, `rateLimit.max` (not available yet; 600 per 30 s; `0` = off); behind a balancer, `transports.<t>.trustedProxies` | `429` |
| Simultaneous operations per schema | `server.maxConcurrent` (not available yet) | `429` with `Retry-After` (MCP: `isError`; WebSocket: `status: 429`) |
| Time of an operation | `server.timeout` | `504 TimeoutError`, the operation is abandoned |
| Size of a body | `server.requestBodySize` | `413` |
| Size of an answer | `server.maxResponseBytes` | `413`: use `.page(1, n)` or aggregate in the query (since 8.2.0 checked while it is serialized) |
| Rows of a read (8.2.0) | the `maxRows` of the [role](#roles), `options.maxRows` | `422 TooManyRowsError` (`details: { entity, maxRows }`) |
| Rows of a read with its includes | the `maxTotalRows` of the [role](#roles), `options.maxTotalRows` | `422 TooManyRowsError` (`details: { entity, maxTotalRows }`) |
| Size of an answer, by role | the `maxBytes` of the [role](#roles) | `413 ResponseTooLargeError` (`details: { maxBytes }`) |
| Queries of a user in a minute | the `maxQueriesPerMinute` of the [role](#roles) | `429 TooManyQueriesError` with `Retry-After` (`details: { maxQueriesPerMinute, retryAfter }`) |
| Time of a query, by role | the `timeout` of the [role](#roles) | `504 TimeoutError` (`details: { timeout }`) |
| Scripts | `scripts.maxLength`, `timeoutMs`, `maxIterations` | `413 ScriptTooLongError` (length) or an error of the script |
| Rows of a result for MCP | `mcp.maxRows` | cut, with a hint ([MCP](Mcp.md#results-and-errors)); since 8.2.0 `orm_execute` doesn't read the rest |
| Rows and time of a [named query](Rest.md#named-queries) (4.1.0) | `orm.schemas[].queries.<name>.maxRows` / `timeout` | `422 TooManyRowsError` (`details: { query, maxRows }`) / `504` |

## Errors

A failed request answers a status a client can map and a JSON body:

```json
{
  "error": "ExecutionError",
  "code": "23505",
  "message": "ERROR: duplicate key value violates unique constraint \"device_types_pkey\" …"
}
```

| Field | Meaning |
| --- | --- |
| `error` | the name of the error: `ExecutionError`, `ValidationError`, `ForbiddenError`, `AuthorizationError`, `ScriptDisabledError`, … |
| `code` | the database's error code when there is one (Postgres SQLSTATE such as `23505`, MySQL `ER_DUP_ENTRY`) |
| `message` | the message |
| `suggestions` | for a name of the query that doesn't exist, the closest ones: `[{ "name": "nme", "didYouMean": ["name"] }]` |
| `details` | what is needed to go on: what the role of λORM can't do (`AuthorizationError`); the limit of rows that was passed (`TooManyRowsError`: `entity` or `query`, `maxRows`); in the administration, the issues of an invalid schema, what there is now after a conflict. Since 8.2.0 also when the request ran in a worker of the schema |

| Status | Cause |
| --- | --- |
| `400` | an invalid query or model (`ValidationError`, `SchemaError`, `SintaxisError`, `LanguageError`), a not null or check violation, invalid data (Postgres `22xxx`); a value of the context a filter needs and the identity doesn't bring (`ContextError`, `details.variable`) |
| `401` | no credential, or a wrong one (a token says why: `expired`, `audience`…); on `management`, no session or an expired or revoked one |
| `403` | the user has no role in the schema, or its role lacks the action or the stage; scripts disabled; what its role of λORM can't do (`AuthorizationError`, `details.view`, `role`, `entity`, `action`, `property`) or doesn't have (`ViewError`, `details.view`, `details.entity`); a key of the context the client chose that is not its own |
| `404` | a name the schema doesn't have (an entity, enum, source, mapping, stage), a schema not exposed on that transport, an unknown route |
| `409` | a unique or foreign key violation (Postgres `23505`, `23503`; MySQL `ER_DUP_ENTRY`, `ER_NO_REFERENCED_ROW_2`, `ER_ROW_IS_REFERENCED_2`); in the administration, a workspace busy, a command running or without its preview, a `push` that can lose data without `allowDestructive` (`DestructiveChangeError`, `details.changes`) |
| `412`, `428` | administration: someone changed it since it was read; a write without the version it changes |
| `413` | a body, an answer or a script too large |
| `422` | administration: the schema would not be valid (`details.issues`, each at its line), a function or a script of a [project](Admin.md#projects) failed its tests (`FunctionTestsError`, `details.tests`) or the schema doesn't start with a change (`SchemaStartError`); a query across sources with more rows than it can bring to memory (`CrossSourceError`); a read over the `maxRows` of its role or of a named query (`TooManyRowsError`); a [read in streaming](Rest.md#streaming) of a write or of a query λORM solves in memory (`StreamNotSupportedError`) |
| `429` | rate limit, or too many simultaneous operations on the schema |
| `503` | the schema is not `ready` (`SchemaUnavailableError`: starting, in error, restarting); a source the gateway can't reach, or whose connection variable is not set (`ConnectionError`); the issuer of the tokens can't be reached |
| `504` | the operation took longer than `server.timeout` (`TimeoutError`) |
| *n* | a script ran `throw { status: n, message }` (400–599) |
| `500` | anything else |
