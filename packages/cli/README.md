# dgw: the command line of the λORM Data Gateway

`dgw` runs the queries of λORM and the operations of a [Data Gateway](https://lambda-orm.github.io/wiki/data-gateway/)
from a terminal, a script or a pipeline. It is one static binary, with nothing to install alongside it (no Node, no
runtime). It is built on the [Go client](../client-go/README.md), so it has the same five transports: the scheme of
the URL chooses REST, WebSocket or MCP.

```sh
export DATA_GATEWAY_URL=http://localhost:8080/northwind
export DATA_GATEWAY_API_KEY=…          # or DATA_GATEWAY_TOKEN

dgw execute 'Products.filter(p => p.price > min).map(p => [p.name, p.price]).sort(p => desc(p.price))' --var min=50 -o table
NAME                     PRICE
Côte de Blaye            263.5
Thüringer Rostbratwurst  123.79
…
```

## Install

| How | |
| --- | --- |
| A binary | Linux, macOS and Windows, amd64 and arm64: the releases `packages/cli/v<version>` of [`lambda-orm/data-gateway`](https://github.com/lambda-orm/data-gateway/releases) (`dgw_<version>_<os>_<arch>.tar.gz` / `.zip`, with `checksums.txt`) |
| Go ≥ 1.22 | `go install github.com/lambda-orm/data-gateway/packages/cli/cmd/dgw@latest` |
| From this repository | `cd packages/cli && go build -o dgw ./cmd/dgw` |

Shell completion: `dgw completion bash|zsh|fish|powershell --help`.

## The connection

| Flag | Environment | |
| --- | --- | --- |
| `--url`, `-u` | `DATA_GATEWAY_URL` | the URL of the schema: `http(s)://` REST, `ws(s)://` JSON-RPC over WebSocket, `mcp+http(s)://` MCP Streamable HTTP, `mcp+sse(s)://` MCP HTTP+SSE, `mcp+ws(s)://` MCP over WebSocket. Without the schema (`http://host:8080`), the root of the gateway (`schemas`) |
| `--api-key` | `DATA_GATEWAY_API_KEY` | sent as `X-Api-Key` (or `--api-key-header`) |
| `--token` | `DATA_GATEWAY_TOKEN` | sent as `Authorization: Bearer` |
| | `DATA_GATEWAY_USER` (or the `user` of the profile), `DATA_GATEWAY_PASSWORD` | a user of the gateway and its password, sent as `Authorization: Basic` (the password only from the environment); a token goes before them |
| `--profile`, `-p` | `DGW_PROFILE` | a gateway known by a name (below) |
| `--stage`, `--timeout`, `--header "Name: value"` | | the stage of the queries, how long an operation can take (default 30s), another header |
| `--output`, `-o` | `DGW_OUTPUT` | `json` (default), `yaml`, `table`, `ndjson` or `raw` |

A credential is never part of the URL (`?apiKey=` or `user:pass@` is an error). A flag stays in the history of the
shell, so prefer the environment: in a pipeline, the secrets of the CI as `DATA_GATEWAY_API_KEY` or
`DATA_GATEWAY_TOKEN`.

### Profiles

A profile names a gateway: its URL and the **names** of the variables that have its credentials, never the
credentials themselves. They are kept in `~/.config/dgw/config.yaml` (`DGW_CONFIG` or `--config` for another file),
which only its user can read.

```sh
dgw profile set local --url http://localhost:8080/northwind --api-key-env NORTHWIND_KEY
dgw profile set prod  --url https://api.example.com/data/northwind --token-env PROD_TOKEN --output table
dgw profile use local          # the current one
dgw profile list
dgw -p prod schema entities    # another one, for one command
```

Each setting comes from the first source that has it: the flags, then the profile chosen with `--profile` or
`DGW_PROFILE`, then the environment, then the current profile.

## Commands

| Command | |
| --- | --- |
| `execute <query>` (`exec`, `x`) | runs a query of λORM: its rows, or what a write answers |
| `stream <query>` (`st`) | reads a query in streaming (gateway ≥ 8.2, http(s) and ws(s)): its rows as the gateway reads them, one per line with `-o ndjson` (its default) or `raw`, without the whole result in memory; `--batch-size`, `--max-rows`, `--limit` (stops the read in the gateway) |
| `query <name>` (`q`), `queries` | a query of the projects of the schema by its name (`Northwind.customersOf`); the ones the credential can use |
| `script <script>` | a script of λORM in one transaction (`scripts.enabled`) |
| `queued <query> --topic <topic>` | queues a query: the gateway runs it in the background |
| `plan`, `metadata`, `model`, `parameters`, `constraints <query>` | what a query would run, read, return, need and check, without running it |
| `approval <id> [--wait]` | the state of a write that waits for a person to approve it |
| `subscribe --entity <e> \| --query <q> \| --name <n>` | the writes of an entity, or the result of a query each time it changes, as NDJSON (`ws://`) |
| `listen <event>…` | the notifications of the gateway (`schema.statusChanged`, `queue.completed`, `queue.failed`) as NDJSON (`ws://`) |
| `schema get\|version\|domain\|views` | the schema as the gateway loaded it |
| `schema entities\|enums\|sources\|stages [name]`, `schema mappings [mapping [entity]]` | all of them, or one |
| `schema search <text>`, `schema describe <entity>…` | names that contain a text; some entities, two lines each |
| `schema typings` | the TypeScript declarations of the domain (`> model.d.ts`) |
| `stage exists\|export\|import <stage>` | the data of a stage (`exists` exits with 1 when the stage doesn't exist) |
| `files list`, `files upload <entity> <property> <file>`, `files url <entity> <property> <key>` | the files of a property: upload one (dgw sends its bytes to the storage and prints its key), a URL to read one |
| `version [--client]`, `health`, `ping`, `schemas`, `whoami` | the gateway: its version, whether it is well, whether it answers, its schemas (on its root), the credential |
| `profile list\|show\|set\|use\|remove`, `completion` | the configuration |

`dgw <command> --help` has the flags and examples of each one.

### The query and its data

The query, or the script, is the text of the argument, the content of a file (`@query.txt`) or stdin (`-`). Its data
is `--data` (`-d`): JSON, `@data.json` or `-`. You can add `--var name=value` (`-v`), repeated as needed: the value is
read as JSON when it is valid JSON (`50`, `true`, `null`, `[1,2]`, `"50"`), and as a text otherwise. The options of
the query: `--view`, `--context name=value`, `--include-null`, `--include-empty`, `--stage`.

```sh
dgw x 'Categories.insert()' -d '{"name":"Snacks","description":"Chips and nuts"}'
dgw x @report.query -d @params.json -o yaml
jq -c . categories.json | dgw x 'Categories.bulkInsert()' -d -
dgw query Northwind.customersOf -v country=Germany -o ndjson | jq -r .name
```

A write that waits for approval (`approval.required` in the gateway) answers `{ approval, status: "pending" }`. With
`--wait`, dgw asks until a person decides, prints the result, and exits with 1 when the write is rejected or expires.

### Output for scripts

| `-o` | |
| --- | --- |
| `json` | indented (`--compact` for one line); the keys in the order the gateway gives them |
| `yaml` | |
| `table` | a list of objects in columns; an object as key and value |
| `ndjson` | one element of a list per line (for `jq`, `split`, a queue) |
| `raw` | for the shell: one element of a list per line, its values separated by tabs (`while IFS=$'\t' read -r name price`); an object alone, one value per line |

```sh
dgw x 'Products.filter(p => p.price > 100).map(p => [p.name, p.price])' -o raw |
while IFS=$'\t' read -r name price; do echo "$name costs $price"; done
```

Errors go to stderr, with their code first (`dgw: forbidden (ForbiddenError, 403): …`). The codes are the same as the
clients' errors (`invalid`, `unauthorized`, `forbidden`, `not_found`, `unique`, `foreign_key`, `conflict`, `timeout`, …).

| Exit code | |
| --- | --- |
| `0` | done |
| `1` | the gateway answered an error, or a check is false (`stage exists`, an approval rejected) |
| `2` | usage: a command, a flag, data that is not JSON, a profile that doesn't exist |
| `3` | no connection: the gateway can't be reached |

### In a pipeline

```yaml
# GitHub Actions
- name: Wait for the gateway
  run: timeout 60 bash -c 'until dgw ping > /dev/null 2>&1; do sleep 2; done'
- name: Seed the stage if empty
  run: dgw stage exists default > /dev/null || dgw stage import default -d @seed.json
- name: Check the data
  run: |
    count=$(dgw x 'Orders.filter(p => p.customerId == id).map(p => count(p.id))' -v id=ALFKI -o raw)
    test "$count" -gt 0
  env:
    DATA_GATEWAY_URL: ${{ vars.GATEWAY_URL }}
    DATA_GATEWAY_TOKEN: ${{ secrets.GATEWAY_TOKEN }}
```

## Development

The CLI uses the Go client of this repository (`../client-go`, through `../go.work`, which `go install` ignores), so a change to the client and to
the CLI is built and tested together. `npm run build|lint|test` (or `go build|vet|test ./...`); `npm run conformance`
runs the conformance suite (`packages/conformance`) with dgw, each operation as its command, on the five transports;
`npm run dist` builds the binaries of a release in `dist/` (DEPLOY.md).
