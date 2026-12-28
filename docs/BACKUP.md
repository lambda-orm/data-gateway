# The backups of a source

A source is copied whole (its structure and its data) to a folder, an FTP or an S3, and restored in itself or in another
source of its dialect. λORM does it through the connection of the source: nothing is installed. It is asked for by REST,
WebSocket, MCP and in the IDE. What each engine copies, and how, is in the `docs/BACKUP.md` of λORM.

## Where they go

In the connection of the source, in `backup`:

```yaml
connection:
  host: db
  database: shop
  backup: { type: s3, bucket: backups, region: eu-west-1, accessKeyId: ${S3_KEY}, secretAccessKey: ${S3_SECRET}, path: shop }
```

| `type` | Data |
| --- | --- |
| `file` | `path`: a folder **of the gateway**. In a container, a mounted volume: without one the backups go with it |
| `ftp` | `host`, `port`, `user`, `password`, `tls`, `path` |
| `s3` | `bucket`, `region`, `accessKeyId`, `secretAccessKey`, `sessionToken`, `path`; `endpoint` and `pathStyle` for a compatible one |

What is kept is **not encrypted**: protect the destination as the database.

## The endpoints

In `transports.http` and `transports.management`, under the schema; they are in the Swagger, tag `backup`.

| Method | Path | Does | Actions |
| --- | --- | --- | --- |
| `GET` | `/sources/{source}/backups` | the backups, the last one first, where they go and the restores of this gateway | `backup` |
| `POST` | `/sources/{source}/backups` | starts one (`{ objects? }`) | `backup` |
| `GET` | `/sources/{source}/backups/{id}` | how it goes | `backup` |
| `POST` | `/sources/{source}/backups/{id}/stop` | stops it; what it finished is kept | `backup` |
| `POST` | `/sources/{source}/backups/{id}/resume` | goes on from the last whole object | `backup` |
| `POST` | `/sources/{source}/backups/{id}/cancel` | stops it and deletes what it wrote | `backup` |
| `DELETE` | `/sources/{source}/backups/{id}` | deletes one | `backup`, `destructive` |
| `POST` | `/sources/{source}/backups/{id}/restore` | restores it (`{ target?, replace?, objects? }`) | `restore`; with `replace`, `destructive` |
| `GET` | `/sources/{source}/restores/{id}` | how a restore goes (`source`: the target) | `backup` |
| `POST` | `/sources/{source}/restores/{id}/cancel` | cancels a restore | `restore` |

- Starting, resuming and restoring answer **202** at once, with the state: `running`, `stopping`, `stopped`,
  `cancelling`, `cancelled`, `completed`, `failed`.
- **409**: the source already has a backup or a restore running, the backup isn't in a state for that, or the database
  already has objects of the backup and `replace` wasn't asked. **400**: the source has no backup (its dialect), or its
  connection doesn't say where they go.
- A resumed backup is no longer of one instant: `consistent` is `false`.
- A role with `stages` reaches only the sources of those stages, also as `target`.

In the WebSocket, `backups.list`, `.get`, `.start`, `.stop`, `.resume`, `.cancel`, `.delete` and `.restore`; in MCP, the
tools `backup_*` (the ones that change something need `mcp.workWrites`).

## Listeners

The WebSocket of management tells `backup.started` and `backup.finished` (completed, stopped, cancelled or failed) to who
has the action `backup`. A project of the schema can also react, with a listener `on: [backup]`, `on: [restore]` or both:

```yaml
- name: log
  type: listener
  on: [backup, restore]
  start: "Logs.insert({ source: source, id: id, text: \"started\" })"
  end: "Logs.insert({ source: source, id: id, rows: rows })"
  error: "Logs.insert({ source: source, id: id, error: error })"
```

`stop` and `cancel` are the other two moments. A `start` that fails keeps the backup from starting.

## When the gateway ends

Its backups stop (as `stop`) and its restores are cancelled; it waits up to 10 s for them. The backups can be resumed
later. A reload of the schema waits for them with the connections it had.
