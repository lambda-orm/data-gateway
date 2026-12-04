# Changelog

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
