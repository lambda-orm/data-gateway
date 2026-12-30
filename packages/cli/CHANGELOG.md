# Changelog

## 0.8.0 (2026-12-30)

- **License:** from this version, the Elastic License 2.0, as the gateway, instead of the MIT License: free also in commercial products and
  in production, but not to provide it to third parties as a hosted or managed service. The versions before keep the MIT License.
- The files to download have the licenses of the modules `dgw` has inside (`THIRD_PARTY_LICENSES.txt`).

## 0.7.0 (2026-12-21)

- `TRACEPARENT`: the context of the trace of who runs `dgw` (a pipeline, a script, the carrier of OpenTelemetry
  in the environment), sent with each request so that the gateway continues it.

## 0.6.0 (2026-12-13)

- `build -l python` (gateway ≥ 9.6): the code of the Python client.
- `build -l rust` (gateway ≥ 9.6): the code of the Rust client, `model.rs` (the types and the metamodels of the typed
  queries), a repository per entity and `mod.rs`.
- `DATA_GATEWAY_USER` (or the `user` of the profile) and `DATA_GATEWAY_PASSWORD`: a user of the gateway and its
  password, sent as `Authorization: Basic` (the Go client's `WithBasic`); the password is read only from the
  environment, never from a profile.

## 0.5.0 (2026-12-11)

On the Go client 0.9.0 and data-gateway 9.4.0.

- `dgw build -l go|csharp|java|kotlin`: the model of the domain and a repository per entity for the clients of Go,
  C#, Java and Kotlin (data-gateway 9.3.0). `--namespace`: their package or namespace.
- `dgw build -l java --jpa` (and `-l kotlin`): the classes with the annotations of JPA, for the providers
  `data-gateway-jpa-3.1` and `data-gateway-jpa-3.2`.

## 0.4.1 (2026-12-10)

- The commands of a stage say what they did in words when no output is asked for (`-o`, the profile, `DGW_OUTPUT`):
  `✓ pushed on the stage default of lab: 5 sentences run in 112 ms` and a line for each sentence (`✗` and its error
  when one failed); the rows `import` and `seed` wrote, the lines `pull`, `introspect` and `incorporate` changed in the
  `lambdaORM.yaml`, the differences `fetch` found, the migrations, the tests. With `-o json` (yaml, table…) the result
  of the gateway, as before. `export` still writes its data. A job that failed says which, where and why.
- `dgw version` installed by `go install` says the version of dgw (it said `"dgw": ""`; `dgw --version` was right):
  without the version of the build, it is the one of the module, from its tag.

## 0.4.0 (2026-12-10)

On the Go client 0.7.0 and the management transport of data-gateway 9.1.0 (the Rust gateway).

- **Sessions of management** (docs/CLI.md §2.1), on the package `admin` of the Go client: `dgw login` (`--user`, its
  password asked without echo or `--password-stdin`; `--api-key-env`, `--token-env`; or the credential or the user of
  the profile) keeps only the token, in `sessions.yaml` next to the profiles (`0600`, `$DGW_SESSIONS`), by the URL of
  management; `dgw logout [--all]`; `dgw session current|list [--all]|revoke <id>…`. A session the gateway says ended
  is forgotten.
- The URL of management: `--admin-url`, `DATA_GATEWAY_ADMIN_URL`, or `adminUrl` of the profile (`dgw profile set …
  --admin-url … --user …`). `--session` / `DATA_GATEWAY_SESSION` use a session already open; without one, in a
  pipeline, the API key or the token opens a session for the command and closes it at its end.
- `dgw whoami` asks management (`/admin/me`: its roles of the administration and, by schema, its roles, stages and
  actions) when there is a URL of management; else REST, as before.
- **The workspaces in management** (docs/CLI.md §3.1): `dgw schema list`, `create <route>` (`--copy-of`, `--name`,
  `--description`; with `--dialect --connection-var` a source in the stage default, what `lambdaorm init` did),
  `delete <route> --confirm <route>`; `dgw schema file get|put|validate` (`put` with the version of the last `get`,
  `--if-version`, `--force`; a 412 shows the diff and exits 1); `dgw schema set|add|remove|rename <at>` (`at` with dots,
  the value JSON or YAML, `@file` or `-`, `--expected`) and `references`; `dgw schema variables [set NAME[=value]…]
  [remove NAME…]` (a name alone takes its value from the environment of dgw). The schema: `--schema`,
  `DATA_GATEWAY_SCHEMA`, or the path of the URL of the data.
- **The commands of λORM on a stage** (docs/CLI.md §3.2), run by the gateway as jobs: `dgw push [--allow-destructive]`,
  `pull [--keep]`, `fetch` (exit 1 if the databases and the schema differ), `drop` (`--confirm <stage>` or the stage
  written), `import -d`, `export [--save]`, `introspect` and `incorporate` (`-d`, `-n`), `migrate --list|--to`,
  `seed`, `test [-f]`, `jobs [id]`; `--source`, `--entities` where they apply. The preview goes to stderr and dgw
  asks; `--yes` runs it without asking, `--dry-run` prints it and runs nothing; without a terminal nor `--yes`, exit
  2; nothing to do, nothing run. `--wait` waits for the command the schema is running.
- `dgw build --out <folder>` (`-m`, `-r`, `--view`, `--all-roles`; `--write` in the workspace too): the code of the
  domain the gateway generates, as `lambdaorm build -l node`, written only inside `--out`. `dgw read [--source]`: what
  λORM reads of the databases of the stage.

## 0.3.1 (2026-12-10)

- `dgw --version` installed by `go install` says its version (0.3.0 said 0.2.0): without the version of the build
  (`-ldflags`, the binaries of a release), it is the one of the module, from its tag.

## 0.3.0 (2026-12-10)

- The module is `github.com/lambda-orm/data-gateway/packages/cli`, in the monorepo, without a mirror: `go install github.com/lambda-orm/data-gateway/packages/cli/cmd/dgw@latest`, and the
  binaries in the release of its tag `packages/cli/v<version>` of `lambda-orm/data-gateway`. On the Go client 0.6.0
  (its module in the monorepo too). The mirror `github.com/lambda-orm/data-gateway-cli` has no new versions.

## 0.2.0 (2026-12-08)

- `dgw stream <query>` (`st`): a read in streaming (Data Gateway ≥ 8.2, the Go client's `Stream`), its rows written
  as the gateway reads them, one per line with `-o ndjson` (its default) or `raw`; `json`, `yaml` and `table` wait for
  all of them. `--batch-size`, `--max-rows`, and `--limit`, which stops the read in the gateway. An error after the
  first rows comes after them, with its exit code.

## 0.1.1 (2026-12-04)

- `go install github.com/lambda-orm/data-gateway-cli/cmd/dgw@v0.1.1` works: the `go.sum` has the Go client 0.4.0
  (0.1.0 was built only in the workspace of the monorepo, and its `go install` fails for the missing entry).

## 0.1.0 (2026-12-04)

- `dgw`, the command line of the Data Gateway on its Go client (`github.com/lambda-orm/data-gateway-client-go` 0.4.0):
  the queries and the operations of a gateway from a terminal, a script or a pipeline, on the five transports chosen by
  the URL (REST, JSON-RPC over WebSocket, MCP Streamable HTTP, MCP HTTP+SSE, MCP over WebSocket).
- `execute`, `query`, `queries`, `script`, `queued`, `plan`, `metadata`, `model`, `parameters`, `constraints`,
  `approval` (`--wait`), `subscribe` and `listen` (NDJSON, ws), `schema …`, `stage exists|export|import`,
  `files list|upload|url` (the upload sends the bytes to the storage), `version`, `health`, `ping`, `schemas`,
  `whoami`, `profile …`, `completion`.
- The data of a query from `--data` (JSON, `@file` or `-`) and `--var name=value`; the query or the script from its
  text, `@file` or `-`. The results as `json`, `yaml`, `table`, `ndjson` or `raw` (for `while read`).
- Profiles (`~/.config/dgw/config.yaml`): a URL and the names of the variables that have its credentials, never the
  credentials. The flags over the profile chosen over the environment (`DATA_GATEWAY_URL`, `DATA_GATEWAY_API_KEY`,
  `DATA_GATEWAY_TOKEN`) over the current profile.
- Exit codes: 0 done, 1 the gateway answered an error (or a check is false), 2 usage, 3 no connection.
- The conformance suite in green on the five transports (`go run ./conformance`), each operation as its command.
