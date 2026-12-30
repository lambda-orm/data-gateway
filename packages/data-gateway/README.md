# data-gateway

The λORM Data Gateway on **λORM in Rust** ([lambdaorm-rust](https://github.com/lambda-orm/lambdaorm-rust): the crates
`lambdaorm`, `lambdaorm-base`, `expr3`, `h3lp`) instead of `@lambdaorm/lib` and `3xpr` on Node. Same configuration file,
same ports and the same transports as [`packages/data-gateway-node`](../data-gateway-node), so the
**data-gateway-ide** and the clients (`client-node`, `client-go`, `client-rust`, `client-csharp`, `client-java`, `dgw`)
connect to either image: `flaviorita/data-gateway` (this one, from 9.0.0; up to 8.2.1 that image was the Node gateway)
or `flaviorita/data-gateway-node`.

## What it serves

| Transport | Routes |
| --- | --- |
| `http` | `{basePath}/schemas`, `/transports`, `/openapi.json`, `/doc`; per schema (`{basePath}/{schema}`): `version`, `health`, `ping`, `whoami`, `typings`, `execute` (JSON with ETag, or NDJSON with `Accept: application/x-ndjson`, or [the rows in binary](../../docs/ROWS_FORMAT.md)), `plan`, `metadata`, `model`, `parameters`, `constraints`, `queries`, `queries/{name}`, `script`, `schema`, `schema/version`, `domain`, `entities`, `search`, `describe`, `sources`, `enums`, `mappings`, `stages`, `views`, `stages/{stage}/exists|export|import`, `files` (`files/{entity}/{property}/upload|url`: URLs signed for S3 or Azure Blob), `subscribe` (Server-Sent Events) |
| `webSocket` | JSON-RPC 2.0 at `{basePath}/{schema}` (the methods of the Node gateway, `query.stream` with `query.rows` and `query.cancel`, `subscribe.entity`, `subscribe.query` and `unsubscribe` with `data.changed` and `query.changed`); the root answers `general.*` and `gateway.schemas`; `schema.statusChanged` and `workspace.changed` notifications; the credential also in the subprotocols (`lambdaorm`, `lambdaorm.headers.<base64url>`) |
| `mcpHttp` | MCP Streamable HTTP, stateless, at `{basePath}/{schema}/mcp`: the tools, resources and prompts of the Node gateway; with `legacySse`, also the HTTP+SSE of MCP (`{schema}/sse`, `{schema}/messages`) |
| `mcpWebSocket` | the same JSON-RPC messages of MCP on a WebSocket at `{basePath}/{schema}/mcp` |
| `management` | the routes of `http` behind a session (`POST /sessions` with the credential, then `X-Data-Gateway-Session`), `/sessions/…`, `/admin` (what the IDE needs: `me`, `workspaces`, the `lambdaORM.yaml` read, validated and written with `If-Match`, files of `data/` and `src/`, variables, the connections of the sources tested, expressions, the state of the UI), `/observability` and the WebSocket `/events` |

In a browser, the root of each transport (`{basePath}/`) is a page to try it: Swagger UI in `http`; the methods in `webSocket`, and the tools, the resources and the
prompts of each schema in `mcpHttp` and `mcpWebSocket`, run with the credential written in the page. Only for who accepts `text/html`.

Authentication `none` and `local` (API key in a header, Bearer, Basic with plain passwords, `methods`); the authorization
of `authorization.roles`/`users` and `orm.schemas[].authorization.roles` with the views and roles of λORM, and the keys
of the context a client chooses (`orm.schemas[].authorization.context`), as the Node gateway does it. It passes the
conformance suite (`packages/conformance`) on its five transports. What it does not do yet is in [docs/pending/DATA_GATEWAY.md](../../docs/pending/DATA_GATEWAY.md):
the sections of the configuration it doesn't support are warned about when it starts.

## Differences with the Node gateway

- Every schema runs in the same process (one `Orm` each), not in workers: the variables of their `.env` and
  `orm.schemas[].env` share one environment (a variable with different values in two schemas is warned about).
- No `state` database: sessions, the state of the UI and the workbench live in memory.

## Develop

The crates of λORM in Rust (`lambdaorm`, `lambdaorm-base`, `expr3`, `h3lp`, `lambdaorm-cli`) come from crates.io. To try
a change of lambdaorm-rust before it is published, patch them to a checkout in `.cargo/config.toml`
(`[patch.crates-io]`, not committed).

```bash
cargo build
cargo fmt --check && cargo clippy --all-targets -- -D warnings
cargo test
DATA_GATEWAY_CONFIG_PATH=../data-gateway-node/dev/data-gateway.config.yaml cargo run
```

## Image

```bash
scripts/docker-build.sh                 # flaviorita/data-gateway:local
docker run -v $PWD/config:/config -v $PWD/workspace:/workspace -p 9291:9291 flaviorita/data-gateway:local
```

The configuration is mounted at `/config/data-gateway.config.yaml` (`DATA_GATEWAY_CONFIG_PATH`), as in the Node image.
Its variables resolve as in the Node gateway: `port: $DATA_GATEWAY_HTTP_PORT` takes the port from the environment, and a
transport whose variable isn't defined is not exposed. [lab/two-gateways](../../lab/two-gateways) runs both gateways
from one configuration on different ports, with one data-gateway-ide connected to both.
