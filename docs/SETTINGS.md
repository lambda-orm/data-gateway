# The settings of the gateway: secrets, storages, repository

The administration of a connection has **Settings** (Information, Config, Config repository, Vault, Persist, Actions), **Storages** and, in **Security**,
**Variables**. All of it is in `data-gateway.config.yaml`; no credential is.

## Secrets: a folder the deployment writes

The files keep their variables (`$NAME`, `${NAME}`). The deployment gives the values, in the environment or in a folder
(`DATA_GATEWAY_SECRETS_DIR`, `/run/secrets` by default) with a file for each variable. The gateway doesn't know who writes them: a
script, Docker, Kubernetes or the agent of OpenBao. Without a [vault](#vault) it has no credential of a secrets manager, nor depends on it to start.

- Precedence: the vault, the folder, the environment of the process, the `.env` of the schema. The folder is first because it is the only one that can
  change while the gateway runs.
- `application::settings::Secrets` is the port; `infrastructure::secret_files` reads the folder, each time it is asked.
- `Directory::spawn_follow_secrets` looks every 2 seconds. Each schema remembers the names it depends on and the values it was loaded with
  (`ServedSchema::follow_secrets`), and is loaded again only when one of them changes. One that is missing or empty is not a change.
- A database that refuses the credential makes the schema look at once. A read is run again; a write isn't, as it may have been
  done in part.
- What is read only at the start keeps its value until the next one; `GET /admin/settings/variables` says it (`restart`).

## Vault

The gateway can also take the values of the variables from a vault itself. `type` is one of:

| `type` | Its fields | The variables |
| --- | --- | --- |
| `hashicorp` (HashiCorp Vault, OpenBao) | `url`, `path`; `mount`, `kvVersion`, `namespace` | the keys of the secret `path` |
| `aws-secrets-manager` | `region`, `path`; `endpoint` | the ones inside the secret `path` |
| `azure-key-vault` | `url`; `path` or `prefix` | the ones inside the secret `path` or, without it, a secret for each one |
| `google-secret-manager` | `project`; `path` or `prefix`, `endpoint` | the same |

- A secret with the variables inside has a map in JSON, or lines `NAME=value`.
- With a secret for each one, `prefix` says which ones are of the gateway, and it isn't part of the name; `-` is `_`, that Azure doesn't admit: with
  `prefix: gw-`, `gw-LAB-GIT-TOKEN` is `LAB_GIT_TOKEN`.
- `auth`, in HashiCorp: `token`, `approle` or `kubernetes`. In a cloud: `credential` (AWS: `accessKeyId`, `secretAccessKey`, `sessionToken`; Azure:
  `tenantId`, `clientId`, `clientSecret`; Google: `serviceAccountKey`) or `identity`, the one the cloud gives to the machine, the pod or the service, that
  needs no credential at all: IRSA, Pod Identity, ECS and EC2; workload identity, App Service and managed identity (`clientId`, if there are several); the
  service account of Google. That identity is only sent to the addresses of its cloud.
- A cloud is read every `5m` when `refresh` isn't said, since each reading is paid.

```yaml
vault:
  type: hashicorp
  url: https://vault.acme.com:8200
  mount: secret              # optional: the KV engine
  path: data-gateway/production
  kvVersion: 2               # optional: 1 or 2
  namespace: admin           # optional
  refresh: 30s               # optional: how often it is read again, 5s at least
  auth: approle              # token (default), approle or kubernetes
  roleId: data-gateway
  secretId: $VAULT_SECRET_ID # token: token: $VAULT_TOKEN; kubernetes: role, with the token of the pod
  authMount: approle         # optional: where that method is
```

What opens the vault can't be in the vault, nor in a configuration that is still to be brought. So the gateway starts in this order:

1. The environment and the folder of the secrets: from them come the credential of the vault and, in a gateway without files, the whole vault, in
   `DATA_GATEWAY_VAULT_URL`, `_PATH`, `_AUTH`, `_TOKEN`, `_ROLE_ID`, `_SECRET_ID`, `_ROLE`… It wins over the one of the configuration.
2. The vault: the one of the environment or, without it, the one of the configuration there is.
3. The repository of the configuration, whose credential may be in the vault. If the configuration it brings says another vault, that one is opened.
4. The rest: the configuration and the schemas, with the variables of the vault first.

The first time, in a gateway without files, there are no users to enter with, so its deployment says where the vault and the repository are. The tabs
Config repository and Vault of the IDE write these variables from what is filled in (**First start of a gateway**):

```sh
# who opens the vault: the only credential of the deployment. With auth identity or kubernetes, none
DATA_GATEWAY_VAULT_TYPE=hashicorp
DATA_GATEWAY_VAULT_URL=https://vault.acme.com:8200
DATA_GATEWAY_VAULT_PATH=data-gateway/production
DATA_GATEWAY_VAULT_TOKEN=…
# the repository. The value of $GIT_TOKEN is in the vault
DATA_GATEWAY_REPOSITORY_TYPE=git
DATA_GATEWAY_REPOSITORY_URL=https://github.com/acme/config.git
DATA_GATEWAY_REPOSITORY_FOLDER=gateways/production
DATA_GATEWAY_REPOSITORY_PASSWORD='$GIT_TOKEN'
```

A credential may be its value or the name of another variable (`$GIT_TOKEN`). A name in capitals is always
of a variable; a password that looks like one is given in another variable, and its name here.

- One that doesn't answer is asked for 15 seconds; then the gateway doesn't start. A credential that is refused stops it at once.
- Its values are only in memory. It is read again every `refresh`, and a schema whose variable changed is loaded again. If it stops answering, the values it
  had go on, and Information says why.
- What it doesn't have is looked for in the folder and in the environment.
- It is used as soon as it is saved, so one that doesn't open isn't saved, and one isn't left while a variable in use has its value only there.
- `GET|PUT|DELETE /admin/settings/vault`; `POST …/vault/test` says the names of its variables, never their values.
- `application::vault::Vault` is the port, and `infrastructure::vaults` has an adapter for each type.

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
  folder: production         # optional: the path of the configuration, production/data-gateway.config.yaml
  username: x-access-token   # optional
  password: $GIT_TOKEN
  loadOnStart: true          # optional: see below
```

`type` says where the configuration is kept; each one is an adapter of `infrastructure::repositories`:

| `type` | Its fields | |
| --- | --- | --- |
| `git` (default) | `url`, `branch`, `username`, `password` | each `push` is a commit |
| `spring-cloud-config` | `url`, `application`, `profile` (`default`), `label` (`main`), `username`, `password` | only read: `push` goes to the repository the server serves |
| `s3` | `bucket`, `region`, `accessKeyId`, `secretAccessKey`, `sessionToken`, `endpoint`, `pathStyle` | S3 or what speaks its API |
| `azure-blob` | `account`, `container`, `accountKey` or `sasToken`, `endpoint` | the token (SAS) needs to read, write, delete and list |
| `google-cloud-storage` | `bucket`, `serviceAccountKey`, `endpoint` | the key is the whole JSON Google gives; an emulator (`endpoint`) goes without it |
| `ftp` | `host`, `port`, `user`, `password`, `tls` | |
| `sftp` | `host`, `port`, `user`, `password` or `privateKey` (`passphrase`), `hostKey` | see below |
| `directory` | `path` | a folder where the gateway runs: a volume. It has to exist |

And all of them:

- `folder`: the path of the configuration in it (in `directory`, it is `path`). There are `data-gateway.config.yaml` and `schemas/<route>/`, and everything is read from there.
- `compress: true`: each file is kept compressed with zstd (`lambdaORM.yaml.zst`).
- `encrypt: true`: each file is kept encrypted with age (`.age`, or `.zst.age`), with the key of `encryptionKey`, always a variable: the same one
  encrypts and opens. `POST /admin/settings/repository/key` (New key, in the IDE) gives a new one. Without it nobody opens the configuration: keep a
  copy. The names of the files are not encrypted.

In `sftp`, `folder` is from the folder where the user enters, and `hostKey` is the key of the server: its fingerprint (`SHA256:…`) or its line of
`known_hosts`. Without it, or with another, the gateway doesn't send its credential: the error (also the one of `test`) says the key the server has, to
write it if it is the right one.

What is read says by its name how it is kept, so turning either on or off is a `push`. A plain file is also read with `encrypt: true`.

`push` leaves `data-gateway.files.json` with the names of the files, where there is no way to walk the folders: `s3`, `ftp` and, to be served by Spring Cloud
Config, `directory`. In `git` it is only kept up to date if it is already there; `download` has it, to add it the first time. Without it, only the
configuration and the `lambdaORM.yaml` of each schema are read, and the log says so. Spring Cloud Config is asked for the files as binaries: as text it
would put its own values in their `${NAME}`.

The test of the repository says whether `data-gateway.config.yaml` is in its path, and the schemas there are.

| Action | What it does |
| --- | --- |
| `pull` | brings the files of the repository |
| `push` | leaves there the files of the gateway; in git, a commit |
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

### Starting from the repository

The gateway can bring its configuration when it starts, before it reads it:

- **Given by the deployment**, for a gateway without files: `DATA_GATEWAY_REPOSITORY_TYPE` (`git` without it) and the fields of its type,
  `DATA_GATEWAY_REPOSITORY_URL`, `_BRANCH`, `_FOLDER`, `_SECRET_ACCESS_KEY`, `_COMPRESS`, `_ENCRYPTION_KEY`…, in the environment or in the folder of the secrets. They win over `repository` of the file, also for
  `pull` and `push`, and the IDE shows them without changing them.
- **In the file there is**, with `repository.loadOnStart: true`. The repository has to say it too: its file replaces this one.

The files go where they always are, `DATA_GATEWAY_CONFIG_PATH` and `orm.workspacePath`: both have to be writable. In a volume they are the last
good copy:

- If the repository doesn't answer (it waits 30 s), or has something the gateway wouldn't start with, it starts with that copy. Without a
  copy, it ends and says why.
- What was changed here and not pushed is not replaced: it starts with it, and says it. With `loadOnStart` in the file, neither is what there was before the first
  `pull` or `push`.
- What is replaced is kept in `.data-gateway/settings`. A schema that is no longer in the repository stays, as with `pull`.

The log, and Settings in the IDE, say which of the two it started with. A change in the repository is used at the next start, or with `pull`.

The storages, the repository and the variables need the action `settings` of a role of the administration. The configuration as text and the four
actions need `roles` too: the file says who the users are. The transports, the authentication and the rest that is read
when the gateway starts are used at its next start; the storages, the repository and the schemas, at once.
