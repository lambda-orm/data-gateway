# The backups of a source

A source is copied whole (its structure and its data) to a folder, an FTP or an S3, and restored in itself or in another
source of its dialect. λORM does it through the connection of the source: nothing is installed. It is asked for by REST,
WebSocket, MCP and in the IDE. What each engine copies, and how, is in the `docs/BACKUP.md` of λORM.

## Where they go

In the source, in `backup`; the IDE writes it from the tab Backups of the source or of the stage (**Destination…**):

```yaml
- name: shop
  dialect: PostgreSQL
  mapping: shop
  connection: ${SHOP_CNX}
  backup: { type: s3, bucket: backups, region: eu-west-1, accessKeyId: ${S3_KEY}, secretAccessKey: ${S3_SECRET}, path: shop }
```

Its variables are the ones of the connections: of the environment of the gateway or of the `.env` of the schema. In 9.45.0
it was part of the connection (`connection.backup`): it still works, and the one of the source wins.

| `type` | Data |
| --- | --- |
| `file` | `path`: a folder **of the gateway**. In a container, a mounted volume: without one the backups go with it |
| `ftp` | `host`, `port`, `user`, `password`, `tls`, `path` |
| `s3` | `bucket`, `region`, `accessKeyId`, `secretAccessKey`, `sessionToken`, `path`; `endpoint` and `pathStyle` for a compatible one |

Without `encryption`, what is kept is **neither encrypted nor signed**: protect the destination as the database.

## Compression

`compression` of a storage, of one of its paths or of the `backup` of a source, from the general to the particular, and of each backup when it starts:
`none`, `gzip` (1 to 9) or `zstd` (1 to 19); alone, or `{ algorithm, level }`. Without any, `gzip` with the level 1. It is done before encrypting, and
each backup says the one it has.

## Encryption and signature

They are of λORM, the same for every engine: what leaves the gateway is already encrypted. The keys are said once, in the storage:

```yaml
storages:
  - name: archive
    type: s3
    bucket: acme-backups
    encryption:
      recipients: [age1pq1…, age1pq1…]     # public keys: operation and recovery
      signingKey: ${BACKUP_SIGNING_KEY}    # with which the gateway signs
      trustedKeys: [ed25519:…]             # other signatures it accepts
      required: true                       # nothing is kept without encryption
```

`lambdaorm backup-keys` makes them. Run it outside of the gateway: the private keys never have to be in it.

- **The gateway can't read what it keeps**: it only has the public keys. The private one is given to restore (`identity`), is used in memory
  and isn't kept nor written in the log. Use HTTPS: it travels in the request.
- **Who writes in the storage can't forge a backup**: a restore runs the sentences it brings, so its signature is checked before the database is
  touched. In a storage with `encryption`, one without signature only comes back with `unsigned: true`, which needs `destructive`.
- **It is said in three places**, from the general to the particular: the storage (`encryption`), one of its paths (`encryption: { … }` over the
  storage's, or `false`: it only signs) and the `backup` of a source (`encrypt: true | false`). Each backup can change it with `encrypt`. Without
  any, it is encrypted when there are `recipients`. What is `required` can't be loosened below: `false` is refused (409).
- **Each backup is marked**: `encryption` has the algorithm and the reference (SHA256) of each public key that opens it, never the key. With the
  signature, nobody can change the mark unseen.
- The gateway that started a backup resumes it without a key. After a restart it needs `identity`.
- **MCP takes neither `identity` nor `unsigned`**: a private key would stay in the conversation of the agent. A person restores it, in the IDE or by REST.
- Without any of the private keys, the backups can't be opened by anybody. Keep the recovery one offline.
- It doesn't protect from who controls the gateway, which reaches the databases, nor from who can delete in the storage: for that, a user that can't
  delete, or the object lock of S3.

## The endpoints

In `transports.http` and `transports.management`, under the schema; they are in the Swagger, tag `backup`.

| Method | Path | Does | Actions |
| --- | --- | --- | --- |
| `GET` | `/sources/{source}/backups` | the backups, the last one first, where they go and the restores of this gateway | `backup` |
| `POST` | `/sources/{source}/backups` | starts one (`{ objects?, encrypt? }`) | `backup` |
| `GET` | `/sources/{source}/backups/{id}` | how it goes | `backup` |
| `POST` | `/sources/{source}/backups/{id}/stop` | stops it; what it finished is kept | `backup` |
| `POST` | `/sources/{source}/backups/{id}/resume` | goes on from the last whole object (`{ identity? }`) | `backup` |
| `POST` | `/sources/{source}/backups/{id}/cancel` | stops it and deletes what it wrote | `backup` |
| `DELETE` | `/sources/{source}/backups/{id}` | deletes one | `backup`, `destructive` |
| `POST` | `/sources/{source}/backups/{id}/restore` | restores it (`{ target?, replace?, objects?, identity?, unsigned? }`) | `restore`; with `replace` or `unsigned`, `destructive` |
| `GET` | `/sources/{source}/restores/{id}` | how a restore goes (`source`: the target) | `backup` |
| `POST` | `/sources/{source}/restores/{id}/cancel` | cancels a restore | `restore` |

- Starting, resuming and restoring answer **202** at once, with the state: `running`, `stopping`, `stopped`,
  `cancelling`, `cancelled`, `completed`, `failed`.
- **409**: the source already has a backup or a restore running, the backup isn't in a state for that, or the database
  already has objects of the backup and `replace` wasn't asked. **400**: the source has no backup (its dialect), or its
  connection doesn't say where they go.
- A resumed backup is no longer of one instant: `consistent` is `false`.
- A role with `stages` reaches only the sources of those stages, also as `target`.

## Of a stage

All the sources of a stage at once, each to its destination and with the same id.

| Method | Path | Does | Actions |
| --- | --- | --- | --- |
| `GET` | `/stages/{stage}/backups` | the backups of the stage, the last one first | `backup` |
| `POST` | `/stages/{stage}/backups` | starts all its sources in parallel (`{ encrypt? }`, 202) | `backup` |
| `GET` | `/stages/{stage}/backups/{id}` | how it goes: the totals, and each source in `sources` | `backup` |
| `POST` | `/stages/{stage}/backups/{id}/stop` | stops all of them; what each one finished is kept | `backup` |
| `POST` | `/stages/{stage}/backups/{id}/resume` | goes on with those that aren't completed (`{ identity? }`, 202) | `backup` |
| `POST` | `/stages/{stage}/backups/{id}/cancel` | cancels all of them: nothing is kept, neither of the ones that had finished | `backup` |
| `DELETE` | `/stages/{stage}/backups/{id}` | deletes it, of all its sources | `backup`, `destructive` |

- **They all start or none does**: 400 if one doesn't say where it goes, 409 if one is busy. The
  sources without backup (an API) are in `skipped`.
- It is `completed` when every source is. If one fails, the others go on, and the stage can be resumed.
- Each source is of its own instant: there is no common one to several databases.
- A source is restored on its own, with the same id: `POST /sources/{source}/backups/{id}/restore`.

## WebSocket and MCP

In the WebSocket, `backups.list`, `.get`, `.start`, `.stop`, `.resume`, `.cancel`, `.delete` and `.restore`; in MCP, the
tools `backup_*`. Of a stage, `stageBackups.*` (no `restore`) and `stage_backup_*`. (The ones that change something need `mcp.workWrites`).

## Listeners

The WebSocket of management tells `backup.started` and `backup.finished` (completed, stopped, cancelled or failed) to who
has the action `backup`; of a stage, `stageBackup.started` and `stageBackup.finished`. A project of the schema can also
react, with a listener `on: [backup]`, `on: [restore]`, `on: [stageBackup]` or several:

```yaml
- name: log
  type: listener
  on: [backup, restore]
  start: "Logs.insert({ source: source, id: id, text: \"started\" })"
  end: "Logs.insert({ source: source, id: id, rows: rows })"
  error: "Logs.insert({ source: source, id: id, error: error })"
```

A listener of `stageBackup` gets `stage`, `id`, `state`, the totals and `sources`; its `start` comes before those of the
sources, and its end after the last one. `stop` and `cancel` are the other two moments. A `start` that fails keeps the backup from starting.

## When the gateway ends

Its backups stop (as `stop`) and its restores are cancelled; it waits up to 10 s for them. The backups can be resumed
later. A reload of the schema waits for them with the connections it had.
