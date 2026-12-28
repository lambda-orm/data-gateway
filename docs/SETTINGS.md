# The settings of the gateway: secrets, storages, repository

The administration of a connection has **Settings** (Information, Config, Repository, Persist, Actions), **Storages** and, in **Security**,
**Variables**. All of it is in `data-gateway.config.yaml`; no credential is.

## Secrets: a folder the deployment writes

The files keep their variables (`$NAME`, `${NAME}`). The deployment gives the values, in the environment or in a folder
(`DATA_GATEWAY_SECRETS_DIR`, `/run/secrets` by default) with a file for each variable. The gateway doesn't know who writes them: a
script, Docker, Kubernetes or the agent of OpenBao. So it has no credential of a secrets manager, nor depends on it to start.

- Precedence: the folder, the environment of the process, the `.env` of the schema. The folder is first because it is the only one that can
  change while the gateway runs.
- `application::settings::Secrets` is the port; `infrastructure::secret_files` reads the folder, each time it is asked.
- `Directory::spawn_follow_secrets` looks every 2 seconds. Each schema remembers the names it depends on and the values it was loaded with
  (`ServedSchema::follow_secrets`), and is loaded again only when one of them changes. One that is missing or empty is not a change.
- A database that refuses the credential makes the schema look at once. A read is run again; a write isn't, as it may have been
  done in part.
- What is read only at the start keeps its value until the next one; `GET /admin/settings/variables` says it (`restart`).

## Storages

```yaml
storages:
  - name: backups
    type: file               # file (a folder of the gateway, a volume), ftp or s3
    path: /backups
    paths:
      - { name: daily, path: daily }
  - name: archive
    type: s3
    bucket: acme
    region: eu-west-1
    accessKeyId: $S3_KEY
    secretAccessKey: $S3_SECRET
    paths:
      - { name: shop, path: shop/backups }
```

A source says `backup: { storage: backups, path: daily }`: the gateway solves it when it loads the schema, in
`<path of the storage>/<path>/<folder>/<route of the schema>` (`path` and `folder` are optional), so two schemas with a source of the same name don't mix. A destination written
whole (`backup: { type: … }`) still works in the file, but the IDE only offers the storages. A path is relative and can't leave its storage.

A storage can have `encryption`: what is kept in it is encrypted and signed ([Backups](BACKUP.md#encryption-and-signature)). Its `signingKey` is a credential: a variable.
Each path can have its own `encryption`, or `false`, and a source says `encrypt` in its `backup`. `compression` goes in the same places.

## Repository, and the four actions

```yaml
repository:
  url: https://github.com/acme/gateway-config.git
  branch: main
  folder: production         # optional
  username: x-access-token   # optional
  password: $GIT_TOKEN
```

| Action | What it does |
| --- | --- |
| `pull` | brings the files of the repository |
| `push` | a commit with the files of the gateway |
| `download` | the files, in a `.zip` |
| `upload` | replaces them with those of a `.zip` |

They work on every configuration file: `data-gateway.config.yaml` and, in `schemas/<route>/`, the `lambdaORM.yaml` of each schema with what it
references (`src/`, `data/` but the databases, `workbench/` but its reports, its projects and views).

- **Never**: the `.env`, the state (`.data-gateway`), `orm_state`, logs, backups, databases. The users and roles changed in the IDE are in the
  state: they don't travel either.
- `pull` and `upload` show first what they change, then write what was shown. Every file is checked before the first is written; if one
  can't be, what was written is put back. What they replace is kept in `.data-gateway/settings`.
- `push` refuses when the repository has changes this gateway doesn't have: `pull` first.
- A credential written in `data-gateway.config.yaml` stops `push`: it says where it is, never its value.

The storages, the repository and the variables need the action `settings` of a role of the administration. The configuration as text and the four
actions need `roles` too: the file says who the users are. The transports, the authentication and the rest that is read
when the gateway starts are used at its next start; the storages, the repository and the schemas, at once.
