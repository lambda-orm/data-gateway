# Changelog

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
