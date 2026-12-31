# Configuration

Everything the gateway does is decided by **one YAML file**, mounted in the container, never baked into the image:
which schemas it serves and at which routes, which transports it opens, who can use them and with which limits. This
page explains each part and ends with the [reference](#reference) of every key; the
[Getting started](GettingStarted.md) has a complete small file.

- Path: `DATA_GATEWAY_CONFIG_PATH` (default `/config/data-gateway.config.yaml`). It is **mandatory**: without it the
  gateway logs the error and exits with code 1. An invalid value (a port that is not a number, an unknown action
  or tool) also stops the start, with the list of problems; an unknown section or key is warned about and ignored.
- `$VAR` and `${VAR}` are replaced by environment variables anywhere in the file, also inside a text
  (`"${HOST}:${PORT}"`). A variable that is not defined counts as **not set**: a transport whose `port: $VAR` is not
  defined is not exposed; a key or a password of a user whose value is not defined stops the start.
- The λORM schemas (`lambdaORM.yaml`, sources, mappings, stages, queue) stay in their workspaces. The gateway's file
  says where they are, how each one is reached and how it is exposed.

## Transports and ports

A transport is exposed **only when it has a port**. There are no default ports, neither in the code nor in the image:

| `transports.<name>` | Result |
| --- | --- |
| missing | not exposed |
| present without `port`, or `port: $VAR` with the variable not defined | not exposed (logged: `mcpHttp not exposed: no port configured`) |
| `port` that is not an integer 1–65535 | configuration error: the gateway doesn't start |
| two transports on the same `host:port` | configuration error |
| no transport exposed at all | configuration error |

So the same file can expose MCP only where `DATA_GATEWAY_MCP_PORT` is defined. The transports are described in
[Transports](Transports.md).

## Schemas

A **schema** is a λORM workspace (a folder with `lambdaORM.yaml`) served at a **route** (`iot/v1`). They are declared
in two ways, which can be combined.

**Discovered (`orm.workspacePath`).** The folder is walked at start: every folder with a `lambdaORM.yaml` is a schema
and its relative path is its route. Below a schema the walk stops (a workspace has folders of its own).

```
/workspace                          (orm.workspacePath)
├── iot/
│   ├── v1/lambdaORM.yaml    →  schema "iot/v1"       →  /iot/v1/...
│   └── v2/lambdaORM.yaml    →  schema "iot/v2"       →  /iot/v2/...
└── accounts/
    └── v1/lambdaORM.yaml    →  schema "accounts/v1"  →  /accounts/v1/...
```

**Declared (`orm.schemas[]` with `workspace`).** The route doesn't depend on where the folder is: one volume per
schema, or an instance that serves only some schemas.

```yaml
orm:
  workspacePath: /workspace
  schemas:
    - path: accounts/v1
      workspace: /mnt/accounts          # a folder with lambdaORM.yaml, or the file itself
```

**Adjusted.** An entry of `orm.schemas[]` without `workspace` adjusts a discovered schema (its `path` must match one).
What a schema can adjust:

| Key of a schema | Effect | If not set |
| --- | --- | --- |
| `transports` | the transports that expose it; on the others its routes don't exist (`404`) | every exposed transport |
| `authentication` | replaces the authentication (how a user comes in) for this schema, on all its transports | the transport's, else the global one |
| `authorization` | `roles`: what the gateway adds to its [roles of λORM](Security.md#roles) (`stages`, `actions`, the limits, `approval`); `context`: the [keys of the context](Security.md#context) the client chooses | no actions, the stage of the schema; no keys |
| `env` | variables its worker receives (below) | its `.env` and the base variables |
| `scripts` | `enabled` and the limits of scripts | `scripts` |
| `mcp.maxRows`, `mcp.tools` | row limit and tools of its MCP server | `mcp` |
| `server.timeout`, `server.maxConcurrent`, `server.maxStreams`, `server.maxResponseBytes` | timeout, simultaneous operations, reads in streaming at once and response size | `server` |
| `cache`, `outbox` | the [cache](#cache) of its reads; where its [outbox](Changes.md#the-outbox) goes | `cache`, `outbox` |
| `runtime.mode`, `runtime.maxMemoryMb`, `runtime.checkConnections`, `runtime.workers` | `thread` / `process`, memory of its worker, whether its connections are checked at start, how many workers it has | **not available yet**; `runtime` |

The most specific always wins and **replaces** the others: schema → transport → global.

**Rules:**

- At least one of `orm.workspacePath` or a `orm.schemas[]` with `workspace`. With `orm.watch` (the default) an empty
  volume starts and waits for its first schema, and an adjustment of a schema that is not there yet is warned about and
  applied when it appears; without it, at least one schema must be found.
- Two schemas with the same route, or a route that is the prefix of another (`iot` and `iot/v1`), are an error.
- Each segment of a route: `[a-zA-Z0-9_.-]`, and none of the reserved names: `health`, `ping`, `metrics`, `version`,
  `schemas`, `mcp`, `sse`, `messages`, `status`, `doc`, `api-docs`, `swagger`, `asyncapi`, `ui`, `whoami`, `typings`, `admin`.
- **A schema at the root:** if `workspacePath` itself has a `lambdaORM.yaml` (or a declared schema uses `path: ""`),
  it is served at the root (`/execute`). Only when it is the only schema.
- **Hot reload** (`orm.watch`, on by default): a new folder with a `lambdaORM.yaml` is a new schema, a changed
  `lambdaORM.yaml` or `.env` reloads its schema blue-green (the last version that started keeps serving if the new one
  doesn't), a folder that goes takes its schema. See [Administration](Admin.md#workspaces-in-the-volume).
- Each schema uses the `infrastructure.queue` (Kafka) of its own `lambdaORM.yaml`, if it has one.

## Environment of each schema

λORM replaces the `$VAR` of a `lambdaORM.yaml` with the environment. So that a schema cannot read another one's
credentials nor the gateway's secrets, **each schema worker receives only its own variables**, from highest to
lowest priority:

| Source | Example |
| --- | --- |
| `schemas[].env` in the gateway's file (the values can use the gateway's variables) | `DB_CONNECTION: $IOT_V1_DB` |
| a `.env` file in the schema's workspace (optional) | `/workspace/iot/v1/.env` |
| the base variables: `PATH`, `HOME`, `TZ`, `LANG`, `NODE_*`, `LD_LIBRARY_PATH`, `ORACLE_*`, and `runtime.env.passthrough` | `TZ=UTC` |

Every `lambdaORM.yaml` can use the same names, and the gateway maps each one to its real secret:

```yaml
orm:
  workspacePath: /workspace
  schemas:
    - path: iot/v1
      env: { DB_CONNECTION: $IOT_V1_DB }
    - path: iot/v2
      env: { DB_CONNECTION: $IOT_V2_DB }      # iot/v2 can be an exact copy of iot/v1
runtime:
  env:
    isolate: true                           # false: every schema gets the whole environment (local development)
    passthrough: [ KAFKA_BROKER ]           # variables every schema receives
```

A variable used in `schemas[].env` that is not defined stays undefined: that schema fails to connect and is shown in
`error` with the reason; the others start.

## Runtime

The section `runtime` is not available yet: the gateway warns about it and ignores it. The gateway is one process,
written in Rust, that serves every schema; to keep schemas apart (different teams or customers, a critical schema),
run them in separate instances.

## Complete example

```yaml
# data-gateway.config.yaml
orm:
  workspacePath: /workspace
  schemas:
    - path: iot/v1                      # discovered: only adjustments
      transports: [ http ]              # not exposed by MCP
      env: { DB_CONNECTION: $IOT_V1_DB }
      scripts: { enabled: false }
    - path: iot/v2
      env: { DB_CONNECTION: $IOT_V2_DB }
      mcp: { maxRows: 100 }
      runtime: { maxMemoryMb: 1024, workers: 2 }   # two workers: a heavy query doesn't hold back the others
    - path: accounts/v1                 # declared: defines and adjusts
      workspace: /mnt/accounts
      env: { DB_CONNECTION: $ACCOUNTS_DB }
      runtime: { mode: process }
      authorization:                    # what the gateway adds to the roles of λORM of its lambdaORM.yaml
        roles:
          shop.backend: { stages: [ '*' ], actions: [ script, queue, stage.import ] }

runtime:
  schemas: thread
  maxMemoryMb: 512

server:
  timeout: 120000                  # ms per request, message or tool call
  maxConcurrent: 64                # not available yet: simultaneous operations per schema; above it, 429
  requestBodySize: 14MB
  maxResponseBytes: 256MB          # not available yet: 0 = no limit
  compression: { enabled: true, threshold: 8KB }   # br or gzip, as the client accepts (http, management)
  keepAliveTimeout: 65000          # ms an idle connection stays open: longer than the balancer's

logger: { level: info, format: text }   # format json: the log data model of OpenTelemetry on stdout
metrics: { enabled: true }
audit: { enabled: true, includeData: false }

authorization:                     # the users and their roles of λORM in each schema
  roles:                           # the roles of the administration
    admin: { actions: [ roles, observability, persist, schema.admin, session.admin ] }
  users:
    agent:
      roles: [ iot/v1.iot.reader, iot/v2.iot.reader ]
      keys: [ { name: agent, value: $AGENT_KEY } ]
    backend:
      roles: [ accounts/v1.shop.backend ]
      context: { username: backend }
      keys: [ { name: backend, value: $BACKEND_KEY } ]

authentication:                    # for every schema and transport that doesn't set its own
  adapter: local
  type: apikey
  header: X-Api-Key

rateLimit: { windowMs: 30000, max: 600 } # http and mcpHttp, per client address; max: 0 = no rate limit

scripts: { enabled: true, maxLength: 20000, timeoutMs: 30000, maxIterations: 100000 }

mcp:
  name: data-gateway
  tools: { include: [], exclude: [] }
  pageSize: 50                     # not available yet
  maxRows: 500

transports:
  http:
    port: $DATA_GATEWAY_HTTP_PORT
    trustedProxies: [ 10.0.0.0/8 ] # the balancer: its X-Forwarded-For gives the client's address (rate limit)
  mcpHttp:
    port: $DATA_GATEWAY_MCP_HTTP_PORT
    trustedProxies: [ 10.0.0.0/8 ]
  mcpWebSocket:
    port: $DATA_GATEWAY_MCP_WS_PORT
  webSocket:
    port: $DATA_GATEWAY_WS_PORT
  management:                      # the API of the IDE; without the variable, not exposed (production)
    port: $DATA_GATEWAY_MANAGEMENT_PORT
    trustedProxies: [ 10.0.0.0/8 ] # the network of the IDE: its X-Forwarded-For gives the browser's address
    sessions: { idleTimeout: 30m, maxLifetime: 12h }
```

## Observability (OpenTelemetry) {#observability}

The gateway exports traces, metrics and logs by OTLP as soon as there is an endpoint: the standard `OTEL_*` variables
are enough ([Operations](Operations.md#opentelemetry) has them all), and the section `observability` is optional. It
has the shape of `infrastructure.observability` of a `lambdaORM.yaml` ([Observability](../schema/Observability.md));
the variables win over it. One SDK serves the gateway and its schemas, so a request and the sentences of λORM are one
trace; a schema with its own `infrastructure.observability` keeps its rules of traces.

```yaml
observability:
  serviceName: data-gateway                              # the default; OTEL_SERVICE_NAME wins
  resource: { deployment.environment.name: production }  # OTEL_RESOURCE_ATTRIBUTES adds to it
  exporter: { type: otlp, endpoint: http://alloy:4318 }  # OTEL_EXPORTER_OTLP_ENDPOINT wins; http/protobuf (or http/json, grpc)
  traces:
    enabled: true                                        # the default
    sampler: { ratio: 1, parentBased: true }             # the default; OTEL_TRACES_SAMPLER wins
    queryText: sanitized                                 # db.query.text without values (none: without it)
  metrics: { enabled: true }                             # the default: by OTLP and at /metrics
  logs:
    adapters: [ { type: opentelemetry } ]                # the default: the log and the audit by OTLP
```

Without an endpoint nothing is exported (the metrics are still at `/metrics`); `OTEL_SDK_DISABLED=true` turns it all
off. The headers of the exporter carry tokens: they go only in `OTEL_EXPORTER_OTLP_HEADERS` (`exporter.headers` in the
file stops the start).

**Where it is seen** (`explore`): the Grafana of the installation, so the IDE opens there the traces of an
entity, its metrics and its logs. `management` tells it at `GET /observability` (no credential); it doesn't reach the
SDK of λORM.

```yaml
observability:
  explore:
    grafana: https://grafana.example.com   # the URL of Grafana
    tempo: tempo                           # the uids of its datasources (these by default)
    prometheus: prometheus
    loki: loki
    orgId: 1
```

Changing the observability from the [administration](Admin.md#observability) (`/admin/observability`) is not
available yet in this gateway: it is read from this section and the variables when it starts.

## The cache of the reads {#cache}

**Not available yet**: the gateway warns about this section and ignores it.
What follows describes how it is meant to work.

A read repeated while nothing it reads changed doesn't go back to the database. It is off
until `cache.enabled: true` (globally or per schema): a client may see a result up to `ttl` old when another
application writes in the database.

```yaml
cache:                      # also orm.schemas[].cache
  enabled: true
  ttl: 60s                  # how long a result lives
  maxEntries: 10000         # in memory; the least used go first
  maxRowBytes: 1MB          # a larger result is not kept
  entities:
    Prices: { ttl: 5s }               # another ttl for what reads it
    AuditLogs: { enabled: false }     # what reads it is never kept
```

- **What is kept:** the result of an `execute` that only reads and of a [named query](Rest.md#named-queries) that only
  reads; never a write, a script or an `execute-queued`.
- **Whose:** a result belongs to its query, its `data`, its stage, and **the role and the context of who asked**: two
  identities with another role or another tenant never share one; and `includeNull` / `includeEmpty`.
- **Until when:** a write that goes through λORM drops at once every result that reads its entity (also through an
  `include` or a relation); what another application writes is seen after `ttl`, at most.
- With several replicas each one has its own cache; with [`cluster.valkey`](#cluster) a write through
  any replica drops the results of every replica; without it, each sees its own writes: use a short `ttl` there.
- `/metrics` has `data_gateway_cache_requests{result="hit|miss"}`, `data_gateway_cache_invalidations` and
  `data_gateway_cache_entries`; REST answers [`ETag` and `304`](Rest.md#execute).

## Replicas together (Valkey) {#cluster}

**Not available yet**: the gateway warns about this section and ignores it.
What follows describes how it is meant to work.

With a Valkey (or a Redis: the same protocol) shared by the replicas, each one tells the
others of the writes made through it: the [cache](#cache) of every replica drops what they change, the
[subscriptions](Changes.md#subscriptions) of every replica hear them, and the [outbox](Changes.md#the-outbox) is
dispatched by one replica, which holds a lease (another takes it when it goes).

```yaml
cluster:
  valkey:
    url: $VALKEY_URL           # valkey://[user:password@]host:6379[/db], valkeys:// (TLS); redis:// and rediss:// too
    prefix: data-gateway       # its channels and keys start with it
```

Only the entity, the action, the keys and how many rows travel, never the data. If the Valkey falls, each replica goes
on with its own writes (said in the log and in `data_gateway_cluster_connected`) and nobody dispatches the outbox until
it is back.

## The state of the gateway {#state}

What the gateway keeps of its own (the sessions of `management`, the state of the UI of
each credential, the [writes that wait](Security.md#approvals), the [users and roles](Security.md#roles) changed from the
administration) lives in one place:

```yaml
state:
  source:
    dialect: SQLite                       # one instance: a file
    connection: /data/.data-gateway/state.sqlite
  # several replicas: a database
  # source:
  #   dialect: PostgreSQL                 # also MySQL, MariaDB, SqlServer, Oracle
  #   connection: $DATA_GATEWAY_STATE_URL # postgres://user:password@host:5432/gateway
  refresh: 30s                            # how often a replica looks whether the users and roles changed
  required: false                         # true: without its database the gateway doesn't start
```

- **Without `state`,** a SQLite of the volume (`<orm.workspacePath>/.data-gateway/state.sqlite`), as before 4.4.0;
  without `orm.workspacePath`, memory.
- **A database** is used through λORM: its tables (`dg_sessions`, `dg_approvals`, `dg_access_items`…) are created when the
  gateway starts, and a new version adds what it needs (it never removes).
- **Several replicas** (`cluster.valkey`) with the state in SQLite are an error: they would lose data.
- **Without its database when it starts,** the gateway starts with the users and roles of the configuration alone
  (never an action more) and tries again; `required: true` (it doesn't start) is not available yet.
- **`state.mapping`** (not available yet) says the tables and columns of the system schema in a database, by entity
  (`{ AccessItems: { table: gw_access, columns: { updatedBy: updated_by } } }`); without it, `dg_` and its names.
- **From the administration** (not available yet; permission `persist`): [another database or another mapping](Admin.md#persist),
  with the state copied there; kept in `.data-gateway/persist.yaml`, over `state.source` and `state.mapping`.

## The secrets of the deployment {#secrets}

Since 9.47.0. The files of the configuration keep the variables (`$NAME`); the deployment gives their values. In the environment, a new
value needs a restart. In a **folder of secrets**, it doesn't: a file for each variable, its name the one of the variable and its
content the value. It is what Docker and Kubernetes mount, and what an agent of OpenBao or Vault writes.

| | |
| --- | --- |
| `DATA_GATEWAY_SECRETS_DIR` | the folder; without it, `/run/secrets` if there is one. One that is said and can't be read stops the start |

- **A variable takes its value** from the folder, then from the environment of the gateway, then from the `.env` of the schema.
- **The folder is read every 2 seconds.** When a secret changes, the schemas that use it (in their `lambdaORM.yaml`, or in the storage of
  their backups) are loaded again, and the others aren't touched. The one there was serves until the new one is ready.
- **When a database refuses the password,** or can't be reached, the folder is read at once. A query is run again with the new password; a write
  isn't, because part of it may have been done in another source: it fails, and the next one works.
- The storages and the repository take the new value the next time they are used. What is read only when the gateway starts (the users and
  their keys, `state`, the transports) goes on with the previous one until then:
  **Security → Variables** of the IDE says which ones wait.
- A file that disappears or is empty changes nothing: the value there was goes on.
- The names of the secrets that changed are logged, never their values.

With the agent of [OpenBao](https://openbao.org), a template for each variable, in a folder that both containers mount:

```hcl
template {
  destination = "/run/secrets/SHOP_DB_PASSWORD"
  contents    = "{{ with secret \"secret/data/shop\" }}{{ .Data.data.password }}{{ end }}"
}
```

Mount the **folder**, not each file: an agent replaces the file, and a file mounted on its own stays the old one.

To rotate the password of a database without a failed request, have two users and alternate them: the new password is given to the one
that isn't in use, and the variable of the connection changes to it. With only one user, what fails is what is asked between the change in the
database and the one in the folder.

## The storages {#storages}

Since 9.47.0. Where the gateway keeps files, said once: what uses them only names a storage and one of its paths: the backups, and
the [queries that go to files](Rest.md#exports).

```yaml
storages:
  - name: archive
    type: s3                      # file | ftp | s3
    bucket: acme-backups
    region: eu-west-1
    accessKeyId: $S3_KEY
    secretAccessKey: $S3_SECRET
    paths:
      - { name: daily, path: backups/daily }
  - name: disk
    type: file                    # a folder of the gateway: in a container, a mounted volume
    path: /backups
    paths:
      - { name: daily, path: daily }
```

In the `lambdaORM.yaml`, `backup: { storage: archive, path: daily, folder: erp/night }` of a source. `path` is the name of one of
its paths (without it, the storage itself) and `folder`, optional, a folder inside. Each schema has its own folder there
(`backups/daily/erp/night/<route>`). The paths are relative to the storage and never leave it. The keys of each type
are below; its credentials, always variables.

| `type` | Needed | Optional |
| --- | --- | --- |
| `file` | `path` | |
| `ftp` | `host` | `port`, `user` (`anonymous`), `password`, `path`, `tls` (`true`: FTPS) |
| `s3` | `bucket` | `region` (`us-east-1`), `accessKeyId`, `secretAccessKey`, `path`; of another S3 (MinIO, R2…), `endpoint` and `pathStyle` (`true` with `endpoint`) |

(9.48.0) With `encryption`, what a storage keeps is encrypted and signed:

```yaml
    encryption:
      recipients: [age1pq1…, age1pq1…]     # public keys: operation and recovery
      signingKey: ${BACKUP_SIGNING_KEY}    # with which the gateway signs
      trustedKeys: [ed25519:…]             # other signatures it accepts, to restore what another one made
      required: true                       # nothing is kept without encryption
```

`lambdaorm backup-keys` makes the keys. The private ones that open the backups are not for the gateway: they are given
[when restoring](Rest.md#backup-encryption). Without any of them nobody can open the backups: keep one offline.

It is said in three places, from the general to the particular:

| Where | What it says |
| --- | --- |
| the storage | `encryption`: the keys and the rule of all that is kept in it |
| a path of it | nothing: as the storage. `encryption: { … }`: its own keys or rule, and what it doesn't say is of the storage. `encryption: false`: it doesn't encrypt, and still signs |
| `backup` of a source | `encrypt: true` or `false` for its backups; without it, as the storage and the path say. Each backup can [change it](Rest.md#backup-encryption) |

```yaml
    paths:
      - { name: daily, path: daily }
      - { name: legal, path: legal, encryption: { recipients: [age1pq1…], required: true } }
      - { name: public, path: public, encryption: false }
```

The compression is said in the same three places, with `compression`: the algorithm alone (`zstd`) or with its level
(`{ algorithm: zstd, level: 9 }`). The one of the source counts over the one of the path, and that one over the one of the storage. Each backup can
choose another one too.

| `algorithm` | `level` | |
| --- | --- | --- |
| `gzip` | 1 to 9, 1 by default | what is used when nothing says it |
| `zstd` | 1 to 19, 3 by default | it usually takes less space and less time |
| `none` | | for a storage that already compresses |

What is `required` above can't be loosened below: with `required` in the storage, a path with `encryption: false` is refused, and `encrypt: false` too.

## The repository {#repository}

Since 9.47.0. A git repository with the configuration, for `pull` and `push` ([Settings](Admin.md#settings)):

```yaml
repository:
  url: https://github.com/acme/gateways.git
  branch: main                    # by default
  folder: production              # by default, its root
  username: git                   # by default
  password: $GIT_TOKEN
```

### Other places to keep it {#repository-types}

!!! note "Not available yet"
    What follows, to the start from the repository, and the [vault](#vault) need a gateway later than 9.52.2, which isn't published yet.

`type` says where the configuration is kept; without it, `git`:

| `type` | Its fields | |
| --- | --- | --- |
| `git` | `url`, `branch`, `username`, `password` | each `push` is a commit |
| `spring-cloud-config` | `url`, `application`, `profile` (`default`), `label` (`main`), `username`, `password` | only read: the changes go to the repository that server serves |
| `s3` | `bucket`, `region`, `accessKeyId`, `secretAccessKey`, `sessionToken`, `endpoint`, `pathStyle` | S3, or what speaks its API |
| `azure-blob` | `account`, `container`, `accountKey` or `sasToken`, `endpoint` | the token (SAS) needs to read, write, delete and list |
| `google-cloud-storage` | `bucket`, `serviceAccountKey`, `endpoint` | the key is the whole JSON that Google gives |
| `ftp` | `host`, `port`, `user`, `password`, `tls` | |
| `sftp` | `host`, `port`, `user`, `password` or `privateKey` (`passphrase`), `hostKey` | without the `hostKey`, the test says which one the server has, and nothing is sent to it |
| `directory` | `path` | a folder where the gateway runs: a volume. It has to exist |

Every type also has:

- `folder`: the path of the configuration in it. There are `data-gateway.config.yaml` and `schemas/<route>/`, and everything is read from there.
- `compress: true`: each file is kept compressed (zstd).
- `encrypt: true`: each file is kept encrypted (age) with the key of `encryptionKey`, a variable. **New key**, in the IDE, makes one: keep a copy,
  since nobody opens the configuration without it. The names of the files are not encrypted.

A credential is always a variable: one written in the file stops `push`.

### Starting from the repository {#start-from-the-repository}

A gateway can bring its configuration before it reads it, in two ways:

- **`repository.loadOnStart: true`**, in the file it has. The repository has to say it too, since its file replaces this one.
- **From its deployment**, for a gateway without files: the variables `DATA_GATEWAY_REPOSITORY_*`, one for each field (`DATA_GATEWAY_REPOSITORY_SECRET_ACCESS_KEY`).
  They win over `repository` of the file, and the IDE shows them without changing them.

```sh
DATA_GATEWAY_REPOSITORY_TYPE=git
DATA_GATEWAY_REPOSITORY_URL=https://github.com/acme/gateways.git
DATA_GATEWAY_REPOSITORY_FOLDER=production
DATA_GATEWAY_REPOSITORY_PASSWORD='$GIT_TOKEN'       # its value, or the name of the variable that has it
```

The files go where they always are, so the file of the configuration and `orm.workspacePath` have to be writable. In a volume they are the
last good copy:

- If the repository doesn't answer in 30 s, or has something the gateway wouldn't start with, it starts with that copy, and the log and the IDE say
  so. Without a copy, it doesn't start.
- What was changed here and not pushed is not replaced.
- What is replaced is kept in `.data-gateway/settings`. A change in the repository is used at the next start, or with `pull`.

## The vault {#vault}

The gateway can look for the values of its variables in a vault. Its values come first; what it doesn't have is looked for in the
[folder of secrets](#secrets), in the environment and in the `.env` of the schema. They are only in memory.

```yaml
vault:
  type: hashicorp            # HashiCorp Vault or OpenBao
  url: https://vault.acme.com:8200
  path: data-gateway/production
  auth: approle              # token (by default), approle or kubernetes
  roleId: data-gateway
  secretId: $VAULT_SECRET_ID
```

| `type` | Its fields | The variables |
| --- | --- | --- |
| `hashicorp` | `url`, `path`; `mount`, `kvVersion`, `namespace` | the keys of the secret `path` |
| `aws-secrets-manager` | `region`, `path`; `endpoint` | the ones inside the secret `path` |
| `azure-key-vault` | `url`; `path` or `prefix` | the ones inside the secret `path` or, without it, a secret for each one |
| `google-secret-manager` | `project`; `path` or `prefix`, `endpoint` | the same |

- A secret with the variables inside has them in JSON, or in lines `NAME=value`. With a secret for each one, `-` is read as `_`: with `prefix: gw-`,
  `gw-LAB-GIT-TOKEN` is `LAB_GIT_TOKEN`.
- **In a cloud**, `auth` is `identity`, the one the cloud gives to the machine or the pod, which needs no credential; or `credential`, with its keys.
- **`refresh`** says how often it is read again: `30s`, or `5m` in a cloud, where each reading is paid. The schemas whose variable changed are loaded
  again, without a restart. If the vault stops answering, the values there were go on.
- **What opens the vault can't be in it:** its credential is a variable of the deployment. A gateway without files takes the whole vault from there, in `DATA_GATEWAY_VAULT_TYPE`,
  `_URL`, `_PATH`, `_AUTH`, `_TOKEN`…, and then the credential of the repository can be in the vault.
- One that doesn't answer is waited for 15 s, and then the gateway doesn't start; a credential that is refused stops it at once.

**Config repository** and **Vault**, in the [settings of the IDE](../ide/Administration.md#settings), fill in all of this and test it.

## Files of properties {#files}

A property can keep the key of a file in a storage (S3 — AWS, or another with its
`endpoint` — or Azure Blob): the gateway signs URLs of short life to upload it and to read it, and the bytes go
straight between the client and the storage, never through the gateway. Globally or per schema:

```yaml
files:
  storages:
    images:
      type: s3
      bucket: shop-images
      region: eu-west-1
      # endpoint: https://minio.example.com       # another S3: the bucket in the path
      accessKeyId: $S3_KEY
      secretAccessKey: $S3_SECRET
      prefix: products/                         # the keys it makes go under it
      maxBytes: 10MB
      types: [ image/png, image/jpeg ]
      expires: 5m                               # the life of a URL
    invoices:
      type: azureBlob
      account: shopfiles
      container: invoices
      accountKey: $AZURE_KEY
  properties:
    Products.photo: images
    Orders.invoice: invoices
```

The routes are in the [REST API](Rest.md#files). A URL to read is signed only for a key that a row of the
[role](Security.md#views) of the caller keeps. S3 signs the type and the size of an upload; Azure can't, so the gateway
checks them when it signs. The storage must allow the origin of the IDE (CORS) for the [IDE](../ide/Entities.md#data)
to upload and read.

## Reference

| Key | Default | Notes |
| --- | --- | --- |
| `orm.workspacePath` | — | the folder where schemas are discovered |
| `orm.schemas[]` | `[]` | `path` (mandatory), `workspace` (defines a schema) and adjustments |
| `orm.watch` | `true` | **not available yet**; hot reload of the workspaces; `false`, or `{ enabled, intervalMs, debounceMs }` |
| `orm.watch.intervalMs` / `debounceMs` | `5000` / `300` | **not available yet**; the scan of the workspaces; how long changes are gathered |
| `admin.enabled` | — | **removed in 4.0.0** (warned about and ignored): the [administration](Admin.md) is on when `transports.management` has a port |
| `admin.allowAnonymous` | `false` | with `authentication: none`, anyone administers (local development only) |
| `admin.maxFileBytes` | `2MB` | the largest file written |
| `admin.commandTimeoutMs` | `1800000` | **not available yet**; how long a command may take: today, always 30 minutes |
| `admin.model` | `update` | **not available yet**; 8.1.0: the `model.ts` of each workspace (`src/node/domain`, the one of `dgw build`) kept in step with its domain, written each time a version of the schema starts: `update` rewrites the one there, `create` also writes it when there is none, `off` never. The repositories are not touched |
| `runtime.transports` | `shared` | **not available yet**; every transport in one edge worker; `thread` and `process` are warned about and run as `shared` |
| `runtime.schemas` | `thread` | **not available yet**; `thread` / `process` |
| `runtime.maxMemoryMb` | `512` | **not available yet**; per worker |
| `runtime.workers` | `1` | **not available yet**; workers of each schema, 1 to 64; also `orm.schemas[].runtime.workers` — [several workers](#runtime) |
| `runtime.checkConnections` | `true` | **not available yet**; a database down leaves the schema in `error`, retried, instead of failing in the first query |
| `runtime.threadpoolSize` | `auto` | **not available yet**; `max(4, 2 × schemas in thread mode)`, at most 64 |
| `runtime.heartbeat.intervalMs` / `timeoutMs` | `5000` / `30000` | **not available yet** |
| `runtime.restart.initialDelayMs` / `maxDelayMs` | `1000` / `300000` | **not available yet**; growing wait between restarts |
| `runtime.env.isolate` / `passthrough` | `true` / `[]` | **not available yet** |
| `server.timeout` | `120000` | per HTTP request, WebSocket message and MCP tool call; above it, `504` |
| `server.maxConcurrent` | `64` | **not available yet**; simultaneous operations per schema; above it `429`; `0` = no limit |
| `server.maxStreams` | `0` | **not available yet**; reads in streaming open at once in each worker of a schema; above it `429 TooManyRequestsError` with `Retry-After` at once, counted in `data_gateway_throttled_total`; `0` = no limit. Each stream holds a connection of the pool while it lasts: set it below the `max` of the pool. Also per schema |
| `server.requestBodySize` | `14MB` | |
| `server.maxResponseBytes` | `256MB` | **not available yet**; above it, `413`; `0` = no limit. Checked while the result is serialized, row by row |
| `server.compression.enabled` / `threshold` | `true` / `8KB` | **not available yet**; the answers of `http` and `management` from that size go compressed when the client sends `Accept-Encoding`: `br`, else `gzip`, at their fastest level |
| `server.keepAliveTimeout` / `headersTimeout` | `65000` / `keepAliveTimeout + 1000` | **not available yet**; ms an idle connection stays open (longer than a balancer's); ms the headers of a request may take (more than `keepAliveTimeout`); for the servers of every transport |
| `logger.level` | `info` | `error`, `warn`, `info`, `debug` |
| `logger.format` | `text` | `text` (a line on stderr) or `json` (the log data model of OpenTelemetry on stdout): [Logs](Operations.md#logs) |
| `metrics.enabled` | `true` | **not available yet** |
| `audit.enabled` | `true` | the audit of writes ([Security](Security.md#audit)); `false` turns it off |
| `audit.includeData` | `false` | `true` adds the parameters (`data`), which can have personal data |
| `authentication` | `{ adapter: none }` | [Security](Security.md) |
| `authentication.header` | `X-Api-Key` | the header of `type: apikey` |
| `authentication.adapter: jwt` | — | the tokens of an identity provider: `issuer`, `audience`, `jwksUri`, `jwksHost` (9.44.0), `secret`, `algorithms`, `clockTolerance`, `principal.name`, `principal.roles.claim` (default `roles`), `principal.roles.map` (9.44.0), `context` ([Security](Security.md#jwt)) |
| `authentication.type` / `header` | — | `local`: `apikey`, `bearer` or `basic`; the keys and passwords are of `authorization.users` (`keys`, `tokens`, `users` in a method stop the gateway) |
| `authorization.users.<name>` | — | `roles` (`<schema>.<view>.<role>`, `<schema>.<view>.*`, `<schema>.*`, a role of the administration), `context` (variable → a text, a number or a boolean), `password`, `keys` (`{ name, value }`) — [users](Security.md#users) |
| `authentication.methods` | — | several authentications in order: `jwt` and `local` ([Security](Security.md#jwt)) |
| `orm.schemas[].view` | `default` | the role of λORM (`view.role`) of a caller without roles (`adapter: none`) |
| `orm.schemas[].queries.<name>` | — | **not available yet**; `maxRows`, `timeout` of a [named query](Rest.md#named-queries), by its name `[namespace.]name` |
| `cluster.valkey.url` / `prefix` | — / `data-gateway` | **not available yet**; the Valkey of the [replicas](#cluster) |
| `files.storages.<name>` | — | `type: s3` (`bucket`, `region`, `endpoint`, `accessKeyId`, `secretAccessKey`) or `type: azureBlob` (`account`, `container`, `accountKey`, `endpoint`); `prefix`, `maxBytes` (10MB), `types`, `expires` (5m) — [files](#files) |
| `files.properties.<Entity.property>` | — | the storage of its files; also `orm.schemas[].files` |
| `authorization.agents` | `true` | `false`: without the [users of the agents](../ai/Roles.md) nor the role `agent_admin`; `orm.schemas[].authorization.agents`, without their roles in a schema |
| `authorization.roles.<name>` | — | a role of the administration: `actions` (`roles`, `observability`, `persist`, `schema.admin`, `session.admin`, `settings`; `'*'`) — [roles](Security.md#roles) |
| `orm.schemas[].authorization.roles.<view.role>` | — | by `view.role` or by view: `stages` (`'*'` every one), `actions` (`'*'`, `<prefix>.*`), `maxRows`, `maxTotalRows`, `maxBytes`, `maxQueriesPerMinute`, `timeout`, `approval` — [roles of a schema](Security.md#roles) |
| `orm.schemas[].authorization.context.<key>` | — | `query`, `ttl` (`60`): a key of the context the client chooses, checked — [the context](Security.md#context) |
| `orm.schemas[].stage` | — | the stage of a role without `stages` |
| `state.source` | the SQLite of the volume | `dialect` (`SQLite`, `PostgreSQL`, `MySQL`, `MariaDB`, `SqlServer`, `Oracle`) and `connection` — [the state](#state) |
| `state.refresh` | `30s` | how often a replica reads the users and roles of the administration again |
| `state.required` | `false` | **not available yet**; whether the gateway starts without its database |
| `state.mapping.<Entity>` | `dg_…` | **not available yet**; `table`, `columns`: the tables of the system schema in a database |
| `observability.explore` | — | `grafana`, `tempo`, `prometheus`, `loki`, `orgId`: [where it is seen](#observability) |
| `mcp.approval` / `mcp.approvalExpires` | `none` / `1h` | **not available yet**; `writes`: every write by MCP [waits for a person](Security.md#approvals); also per schema |
| `orm.schemas[].authorization.roles.<view.role>.approval` | — | **not available yet**; `writes`: the writes of that role wait, on every transport |
| `cache.enabled` | `false` | **not available yet**; the [cache of the reads](#cache); also per schema |
| `cache.ttl` / `maxEntries` / `maxRowBytes` | `60s` / `10000` / `1MB` | **not available yet**; |
| `cache.entities.<entity>` | — | **not available yet**; `{ ttl }` or `{ enabled: false }` for what reads it |
| `outbox.destinations[]` | `[]` | **not available yet**; where the [outbox](Changes.md#the-outbox) goes: `type: webhook` (`url`, `secret`, `timeout`, `entities`) or `type: kafka` (`topic`, `entities`); also per schema |
| `outbox.interval` / `batch` | `1s` / `100` | **not available yet**; how often it looks for pending events; how many per round |
| `outbox.dispatch` | `true` | **not available yet**; this replica dispatches; `false` (or `DATA_GATEWAY_OUTBOX_DISPATCH=false`) in all replicas but one |
| `transports.<t>.authentication` | `authentication` | replaces the global one for that transport |
| `rateLimit.windowMs` / `rateLimit.max` | `30000` / `600` | **not available yet**; `http` and `mcpHttp`, per address of the client; `max: 0` turns it off. Before 8.2.0 `max` was `30` |
| `scripts.enabled` | `false` | `POST /script` and its tool and method |
| `scripts.maxLength` / `timeoutMs` / `maxIterations` | `20000` / `30000` / `100000` | a request can ask for less, never more |
| `transactions.enabled` | `false` | the [interactive transactions](../usage/Transaction.md); a role needs the action `transaction` too |
| `transactions.idleTimeout` / `maxLifetime` | `30s` / `5m` | without requests, and in all: then it is rolled back |
| `transactions.maxPerCredential` / `maxTotal` | `5` / `100` | open at once by a user, and in a schema |
| `mcp.name` | `lambdaorm-data-gateway` | the name of the MCP servers of the schemas; the one of management is always `data-gateway-management` |
| `mcp.tools.include` / `exclude` | `[]` / `[]` | names of [tools](Mcp.md#tools) |
| `mcp.pageSize` | `50` | **not available yet**; page of `tools/list` and `resources/list`: today each list comes whole |
| `mcp.maxRows` | `500` | rows of `orm_execute` / `orm_execute_script`; `0` = no limit. `orm_execute` reads at most `maxRows + 1` ([MCP](Mcp.md#results-and-errors)) |
| `mcp.freeQueries` | `true` | `false`: an agent only with the [named queries](Mcp.md#named-queries); also per schema |
| `mcp.workWrites` | `false` | `true`: the MCP of a schema also has the [tools that write](Mcp.md#tools) (model, projects, workbench, commands, backups, exports) |
| `mcp.adminWrites` | `false` | `true`: the MCP of management also has its tools that write |
| `transports.http.trustedProxies` / `transports.mcpHttp.trustedProxies` | `[]` | **not available yet**; addresses or networks (CIDR) whose `X-Forwarded-For` is believed: the balancer, so the rate limit goes by the address of each client |
| `transports.<t>.port` | **none** | without a port, the transport is not exposed |
| `transports.<t>.host` | `0.0.0.0` | |
| `transports.<t>.basePath` | `''` | a prefix before the schema's route (`/data-gateway`), behind an ingress with a path |
| `transports.<t>.publicUrl` | — | where who is outside reaches the transport, with its base path (`https://api.example.com/data`): what the IDE shows and opens (9.52.0). Without it, the host of the connection of the IDE and the port |
| `transports.<t>.maxConnections` | `1000` | the connections at once of `webSocket` and `mcpWebSocket`, and in `management` those of the WebSocket and the HTTP+SSE of its MCP; one more is `503` |
| `transports.http.swagger.enabled` | `true` | **not available yet**; `/doc` and `/api-docs`; today they are always served |
| `transports.http.ui` | — | **removed in 4.0.0** (warned about and ignored): the [UI](../ide/index.md) is the data-gateway-ide |
| `transports.management.port` | **none** | the API of the [IDE](../ide/index.md) and the [administration](Admin.md) ([Transports](Transports.md#management)) |
| `transports.management.sessions.idleTimeout` / `maxLifetime` | `30m` / `12h` | when a [session](Transports.md#sessions) ends: without requests, and after the login; `30s`, `30m`, `12h`, `7d` or milliseconds |
| `transports.management.sessions.maxPerCredential` | `0` | sessions at a time per user; `0` = no limit; over it, a login closes the oldest |
| `transports.management.sessions.store` | `auto` | `auto`: `<orm.workspacePath>/.data-gateway/state.sqlite` (shared by the replicas); `memory`: this replica only |
| `transports.management.trustedProxies` | `[]` | **not available yet**; addresses or networks (CIDR) whose `X-Forwarded-For` is believed: the IDE, so the address of the browser is seen |
| `transports.mcpHttp.legacySse` | `false` | besides Streamable HTTP, the older HTTP+SSE for older clients |
| `transports.mcpHttp.stateful` | `false` | stateless Streamable HTTP: any replica answers any request; `true` (stateful MCP) is **not available yet** |
| `transports.<ws>.asyncapi.enabled` | `true` | **not available yet**; `GET /asyncapi` and `/asyncapi.json` of `webSocket` and `mcpWebSocket`; today they are always served |
| `observability` | — | OpenTelemetry, [above](#observability); the `OTEL_*` variables win over it |
