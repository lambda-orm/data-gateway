# λORM Data Gateway

The λORM Data Gateway: λORM's queries over REST, WebSocket and MCP, the
workspaces of its schemas, and the tools to work with it.

| Package | Published as | What it is |
| --- | --- | --- |
| [`packages/data-gateway`](packages/data-gateway/README.md) | image [`flaviorita/data-gateway`](https://hub.docker.com/r/flaviorita/data-gateway) (from 9.0.0) | The gateway on λORM in Rust: the configuration, ports and transports of `data-gateway-node`, without all its features yet ([docs/pending/DATA_GATEWAY.md](docs/pending/DATA_GATEWAY.md)) |
| [`packages/data-gateway-node`](packages/data-gateway-node/README.md) | image [`flaviorita/data-gateway-node`](https://hub.docker.com/r/flaviorita/data-gateway-node) (up to 8.2.1, `flaviorita/data-gateway`; archived, last image 8.3.0) | The gateway on Node: the schemas of its workspace over REST, WebSocket, MCP (HTTP and WebSocket) and Kafka, and their administration on an optional `management` port (the API of the IDE) |
| [`packages/ide`](packages/ide/README.md) | image [`flaviorita/data-gateway-ide`](https://hub.docker.com/r/flaviorita/data-gateway-ide) | The IDE: connects to several gateways (each with the URL of its `management` and its credential), like a database IDE; its backend is its proxy to them |
| [`packages/ide-desktop`](packages/ide-desktop/README.md) | GitHub releases `ide-v<version>` | The IDE as a desktop app (Electron) for Linux, Windows and macOS |
| [`packages/ui`](packages/ui/README.md) | npm [`@lambdaorm/ui`](https://www.npmjs.com/package/@lambdaorm/ui) | React components: the workspace, the query editor with λORM's suggestions, the diagrams |
| [`packages/client-node`](packages/client-node/README.md) | npm [`@lambdaorm/data-gateway-client-node`](https://www.npmjs.com/package/@lambdaorm/data-gateway-client-node) | The Node client: the same queries over REST, WebSocket or MCP, chosen by the connection string |
| [`packages/client-go`](packages/client-go/README.md) | Go module `github.com/lambda-orm/data-gateway/packages/client-go` | The Go client: the same API |
| [`packages/client-rust`](packages/client-rust/README.md) | crates.io [`lambdaorm-data-gateway-client`](https://crates.io/crates/lambdaorm-data-gateway-client) | The Rust client (tokio): the same API |
| [`packages/client-csharp`](packages/client-csharp/README.md) | NuGet [`LambdaOrm.DataGateway.Client`](https://www.nuget.org/packages/LambdaOrm.DataGateway.Client) | The C# client (.NET 8, no dependencies): the same API |
| [`packages/client-java`](packages/client-java/README.md) | Maven Central [`io.github.lambda-orm:data-gateway-client`](https://central.sonatype.com/artifact/io.github.lambda-orm/data-gateway-client) | The Java client (Java 17, Jackson): the same API |
| [`packages/conformance`](packages/conformance/README.md) | — | The conformance suite every client passes, on the five transports |

**λORM is used through this gateway.** `packages/data-gateway` runs on λORM in Rust
([lambda-orm/lambdaorm-rust](https://github.com/lambda-orm/lambdaorm-rust)); its command line is
[`dgw`](packages/cli/README.md). The TypeScript λORM ([lambda-orm/core](https://github.com/lambda-orm/core):
`@lambdaorm/lib`, `@lambdaorm/cli`) is frozen and deprecated on npm since 2026-12-10; `@lambdaorm/base` (its types,
used by `client-node` and `ui`) stays at its last version. `data-gateway-node` is archived: no more images, its last one is 8.3.0. The design of the gateway: [`docs/DATA_GATEWAY.md`](docs/DATA_GATEWAY.md). The user documentation:
the [wiki](https://lambda-orm.github.io/wiki/data-gateway/).

## Development

```bash
pnpm install
pnpm build          # ui, then data-gateway and client-node (tsc -b), then the IDE
pnpm lint
pnpm test           # also Go, Rust, C# and Java: go, cargo, and dotnet / mvn (or Docker without them)
scripts/ci-local.sh check     # what the CI does, in a clean checkout of HEAD
scripts/ci-local.sh clients   # the conformance suite against the gateway from source, with every client (Docker)
```

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Releases: [DEPLOY.md](DEPLOY.md).

## License

[Elastic License 2.0](LICENSE) (ELv2), as λORM: source-available: you may use, modify and redistribute it for free, also in commercial products and in
production, but you may not provide it to third parties as a hosted or managed service. To offer it as a managed
service, contact the author (flaviolrita@proton.me). It is the license of
the gateway, the IDE, the UI and the command line.

The clients (`packages/client-*`, with the JPA providers) are under the [Apache License 2.0](packages/client-node/LICENSE). The versions of the clients
and of the command line published before under another license keep it.

What this repository and what it publishes have of others keeps its own license: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
