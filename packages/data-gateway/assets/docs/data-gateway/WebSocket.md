# WebSocket API

The `webSocket` transport offers the operations of the REST API over **one persistent JSON-RPC 2.0 connection**, plus
**notifications** that REST cannot give: the end of a queued execution, the changes of state of the schema and of its
workspace, and the [changes of the data](Changes.md#subscriptions) it subscribed to. Use it for a process that sends many queries, or that wants to know when something changes.

```yaml
transports:
  webSocket:
    port: 8083
```

The connection is opened against the schema's route, `ws://localhost:8083/iot/v1` (`ws://localhost:8083/` for a single
schema at the root), and is authenticated in the upgrade with the same headers as REST (a browser, which can't send
headers, sends them in the subprotocols: [Transports](Transports.md#websocket)). A connection to the root of a gateway
with several schemas has only `general.*` and `gateway.schemas`. When its schema is removed, a connection is closed with
the code `4404`.

```ts
import WebSocket from 'ws'

const ws = new WebSocket('ws://localhost:8083/', { headers: { 'X-Api-Key': process.env.KEY } })
ws.on('open', () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'query.execute', params: { query: 'Categories.map(p => p.name)' } })))
ws.on('message', message => console.log(JSON.parse(message.toString())))
```

```json
→ { "jsonrpc": "2.0", "id": 1, "method": "query.execute", "params": { "query": "Products.filter(p => p.price > minPrice)", "data": { "minPrice": 50 } } }
← { "jsonrpc": "2.0", "id": 1, "result": [ { "id": 29, "name": "Thüringer Rostbratwurst", "price": 123.79 } ] }

→ { "jsonrpc": "2.0", "id": 2, "method": "query.script", "params": { "script": "1 + 1" } }
← { "jsonrpc": "2.0", "id": 2, "error": { "code": -32000, "message": "the credential \"reader\" does not have the \"script\" permission", "data": { "name": "ForbiddenError", "status": 403 } } }
```

The `params` are the body (or the route parameters) of the equivalent REST method. An error carries in `data` the
`name` and the HTTP `status` that REST would have answered. For a name of the query that doesn't exist, `data.suggestions` has the closest ones.

## Methods

| Method | Params | REST equivalent |
| --- | --- | --- |
| `general.version` | — | `GET /version` |
| `general.health` | — | `GET /health` |
| `general.ping` | — | `GET /ping` |
| `general.whoami` | — | `GET /whoami` |
| `gateway.schemas` | — (only at the root) | `GET /schemas` |
| `query.execute` | `query`, `data?`, `options?` | `POST /execute` |
| `query.stream` | `query`, `data?`, `options?` (`batchSize`) | `POST /execute` with `Accept: application/x-ndjson` ([streaming](#streaming)) |
| `query.cancel` | `id` (of the `query.stream`) | — |
| `query.script` | `script`, `data?`, `options?` | `POST /script` |
| `procedure.call` | `name`, `parameters?`, `options?` | `POST /call/{name}` |
| `transaction.begin` | `stage?`, `view?` | `POST /transactions` |
| `transaction.commit` / `transaction.rollback` | `id` | `POST /transactions/{id}/commit`, `…/rollback` |
| `queries.list` | — | `GET /queries` |
| `queries.execute` | `name` (`[namespace.]name`), `data?`, `options?` | `POST /queries/{name}` |
| `approvals.status` (not available yet) | `id` | `GET /approvals/{id}` ([writes that wait](Security.md#approvals)) |
| `files.list` / `files.upload` / `files.url` | — / `entity`, `property`, `name`, `type`, `size` / `entity`, `property`, `key` | `GET /files…` ([files](Rest.md#files)) |
| `query.executeQueued` (not available yet) | `topic`, `query`, `data?`, `chunk?`, `options?`, `notify?` | `POST /execute-queued` |
| `query.plan` | `query`, `options?` | `POST /plan` |
| `query.metadata` | `query`, `options?` | `POST /metadata` (the action `metadata.read`) |
| `query.model` | `query`, `options?` | `POST /model` |
| `query.parameters` | `query`, `options?` | `POST /parameters` |
| `query.constraints` | `query`, `options?` | `POST /constraints` |
| `schema.schema` | — | `GET /schema` |
| `schema.version` | — | `GET /schema/version` |
| `schema.domain` | — | `GET /domain` |
| `schema.entities` / `schema.entity` | — / `entity` | `GET /entities[/{entity}]` |
| `schema.enums` / `schema.enum` | — / `enum` | `GET /enums[/{enum}]` |
| `schema.sources` / `schema.source` | — / `source` | `GET /sources[/{source}]` |
| `schema.mappings` / `schema.mapping` / `schema.entityMapping` | — / `mapping` / `mapping`, `entity` | `GET /mappings…` |
| `schema.views` | — | `GET /views` |
| `schema.stages` / `schema.stage` | — / `stage` | `GET /stages[/{stage}]` |
| `schema.typings` | — | `GET /typings` |
| `schema.search` / `schema.describe` | `text` / `entities` | `GET /search`, `GET /describe` |
| `stage.exists` | `stage` | `GET /stages/{stage}/exists` |
| `stage.export` | `stage` | `GET /stages/{stage}/export` |
| `stage.import` | `stage`, `data` | `POST /stages/{stage}/import` |
| `backups.list` / `backups.get` | `source` / `source`, `id`, `kind?` | `GET /sources/{source}/backups[/{id}]` (the action `backup`) |
| `backups.start` | `source`, `objects?`, `encrypt?`, `compression?` | `POST /sources/{source}/backups` |
| `backups.stop` / `backups.resume` / `backups.cancel` | `source`, `id` | `POST /sources/{source}/backups/{id}/stop`, `…/resume`, `…/cancel` |
| `backups.restore` | `source`, `id`, `target?`, `replace?`, `objects?`, `identity?`, `unsigned?` | `POST /sources/{source}/backups/{id}/restore` |
| `backups.delete` | `source`, `id` | `DELETE /sources/{source}/backups/{id}` |
| `stageBackups.list` / `stageBackups.get` | `stage` / `stage`, `id` | `GET /stages/{stage}/backups[/{id}]` |
| `stageBackups.start` | `stage`, `encrypt?`, `compression?` | `POST /stages/{stage}/backups` |
| `stageBackups.stop` / `stageBackups.resume` / `stageBackups.cancel` | `stage`, `id` | `POST /stages/{stage}/backups/{id}/stop`, `…/resume`, `…/cancel` |
| `stageBackups.delete` | `stage`, `id` | `DELETE /stages/{stage}/backups/{id}` |
| `subscribe.entity` | `entity` | `GET /subscribe?entity=` ([Data changes](Changes.md#subscriptions)) |
| `subscribe.query` | `query` or `name`, `data?` | `GET /subscribe?query=` / `?name=` |
| `unsubscribe` | `subscription` | — |

The [permissions](Security.md#permissions) and the `options` are the same as in REST: `includeNull` and
`includeEmpty` keep the properties that are `null`, `""` or `[]` ([REST](Rest.md#execute)), and `trace`
 gives the [trace of the execution](Rest.md#trace): `query.execute` answers `{ result, trace }`.

## Notifications

Messages from the server without an `id`:

| Notification | When | Params |
| --- | --- | --- |
| `queue.completed` | (not available yet) an execution queued with `query.executeQueued` and `notify: true` on this connection ended | `queueId`, `ok: true`, `rows` (sent to the topic) |
| `queue.failed` | (not available yet) that execution failed | `queueId`, `ok: false`, `error` |
| `schema.statusChanged` | the schema of the connection went to `error` / `restarting`, or back to `ready` | `path`, `status`, `reason`, `pending` |
| `data.changed` | a write of an entity of a `subscribe.entity` | `subscription`, `entity`, `action`, `keys?`, `count?` |
| `query.changed` | the result of a `subscribe.query` changed | `subscription`, `result` |
| `subscription.failed` | the query of a subscription can't run any more | `subscription`, `error`, `message` |
| `query.rows` | a batch of a `query.stream` of this connection | `id` (of its request), `rows` |
| `query.trace` | an event of the [trace](Rest.md#trace) of a `query.stream` with `options.trace`, as it happens | `id` (of its request), `event` (`start` with the span, or `end` with its `id`, `durationMs` and `attributes`) |
| `backup.started`, `backup.finished` | (9.45.0) a backup or a restore of a source started, or ended (completed, stopped, cancelled, failed); to who has the action `backup` | `schema`, `kind`, `moment`, `source`, `id`, `rows`, `error` |
| `stageBackup.started`, `stageBackup.finished` | (9.45.0) the backup of a stage started, or all its sources ended | `schema`, `moment`, `stage`, `id`, `state`, `rows`, `sources`, `error` |
| `workspace.changed` | something changed in the workspace of the schema (a connection to the root: in any): `added`, `removed`, `schema`, `env` or `files` | `path`, `kind`, `files`, `at` |

```json
→ { "jsonrpc": "2.0", "id": 7, "method": "query.executeQueued", "params": { "topic": "countries", "query": "Countries.map(p => [p.iso3, p.name])", "chunk": 1000, "notify": true } }
← { "jsonrpc": "2.0", "id": 7, "result": { "queueId": "q-123" } }
← { "jsonrpc": "2.0", "method": "queue.completed", "params": { "queueId": "q-123", "ok": true, "rows": 250 } }
```

If the schema stops being `ready`, the requests answer an error with `status: 503`; the connection stays open and works
again when the schema recovers.

The AsyncAPI document of the transport is at `GET /asyncapi` (and `/asyncapi.json`). From Node, the
[client](../clients/index.md) uses this transport with a `ws://` URL.

## Streaming {#streaming}

`query.stream` reads in streaming, as [REST](Rest.md#streaming) does with NDJSON: the rows come in
`query.rows` notifications with the `id` of the request, a batch each, and the answer of the request says how many
there were.

```json
→ { "jsonrpc": "2.0", "id": 9, "method": "query.stream", "params": { "query": "Products.map(p => p.id)", "options": { "batchSize": 50 } } }
← { "jsonrpc": "2.0", "method": "query.rows", "params": { "id": 9, "rows": [ { "id": 1 }, { "id": 2 }, "…" ] } }
← { "jsonrpc": "2.0", "method": "query.rows", "params": { "id": 9, "rows": [ "…" ] } }
← { "jsonrpc": "2.0", "id": 9, "result": { "rows": 77 } }
```

- It needs an `id`, and one stream at a time per `id`; a connection to the root has none. The next batch is read when
  the one before left.
- An error, before or after the first batch, is the error answer of the request, as `query.execute` would answer it
  (`TooManyRowsError`, `StreamNotSupportedError` for a write or a query λORM solves in memory).
- With `options.trace: true`, the events of its [trace](Rest.md#trace) come as `query.trace` notifications among the
  `query.rows`.
- `query.cancel { id }` stops it: it answers `{ "cancelled": true }` (`false` when no stream has that `id`), and the
  stream answers `{ "rows": n, "cancelled": true }`. Closing the connection stops its streams.

```json
→ { "jsonrpc": "2.0", "id": 10, "method": "query.cancel", "params": { "id": 9 } }
← { "jsonrpc": "2.0", "id": 10, "result": { "cancelled": true } }
← { "jsonrpc": "2.0", "id": 9, "result": { "rows": 150, "cancelled": true } }
```
