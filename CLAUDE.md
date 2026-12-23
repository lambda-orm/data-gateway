# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

`lambdaorm-data-gateway` is a public **pnpm monorepo** (`packages/*`, `lab/*`) for the λORM Data Gateway, split from
[lambda-orm/core](https://github.com/lambda-orm/core) with its history. **λORM is used through this gateway**: the Rust
gateway (`packages/data-gateway`) runs on λORM in Rust (lambdaorm-rust), its clients are `packages/client-*` and its
command line is `dgw`; a change the gateway needs in λORM is released from lambdaorm-rust (crates.io) first, then its version is bumped here. **lambda-orm/core is frozen**
(2026-12-10): `@lambdaorm/lib`, `@lambdaorm/cli` (and `lambdaorm`, `lambdaorm-cli`, `@lambdaorm/client`) are deprecated
on npm, never suggested; `@lambdaorm/base` stays at its last version (its types, for `client-node` and `ui`).
`data-gateway-node` is archived: no new features.

## Packages

| Package | npm name | Published? | Purpose |
| --- | --- | --- | --- |
| `data-gateway` | crate `lambdaorm-data-gateway` | **no** (image `flaviorita/data-gateway`, from 9.0.0) | The gateway on λORM in Rust (`lambdaorm`, `lambdaorm-base`, `expr3`, `lambdaorm-cli` from crates.io): the configuration, ports and transports of `data-gateway-node`; what it doesn't do yet is in `docs/pending/DATA_GATEWAY.md`. axum, tokio. `cargo fmt`, `clippy -D warnings`, `cargo test`; the image with `scripts/docker-build.sh`, published by `data-gateway-image.yml`. No `package.json` (not in the pnpm workspace): `ci.yml` runs cargo in a job of its own; the image passes the conformance suite before it is pushed. |
| `data-gateway-node` | `@lambdaorm/data-gateway-node` | **no** (image `flaviorita/data-gateway-node`; up to 8.2.1 it was `flaviorita/data-gateway`) | **Archived** (2026-12-10): no new features. The gateway on Node. Builds with Grunt (`Gruntfile.js`); serves no UI: its `management` port (optional) is the API of the IDE and the administration. No CORS. Depends on `@lambdaorm/base`, `lib` (npm). |
| `ide` | `@lambdaorm/data-gateway-ide` | **no** (image `flaviorita/data-gateway-ide`) | Vite app (connections in the browser, no login) and its backend `server/server.mjs` (Node, no dependencies), which serves it and proxies to the gateways' `management` (`/gw/{base64url}/…`, `DATA_GATEWAY_IDE_TARGETS`). Depends on `ui`. |
| `ide-desktop` | `@lambdaorm/data-gateway-ide-desktop` | **no** (GitHub releases `ide-v<version>`) | The IDE as a desktop app (Electron): `packages/ide/dist` and its `server.mjs` inside, served at `app://ide`, the proxy on 127.0.0.1 with a token per run. electron-builder (`electron-builder.config.cjs`), built by `ide-desktop.yml`. |
| `ui` | `@lambdaorm/ui` | yes | React components (Vite library mode, Vitest). Reads `@lambdaorm/base`'s `queryable.d.ts` from node_modules at build time. |
| `client-node` | `@lambdaorm/data-gateway-client-node` | yes | λORM's Node client (in the place of `@lambdaorm/client`): queries, repositories and the types of a model, over REST, WebSocket, MCP. Depends on `@lambdaorm/base` (npm). |
| `client-go` | Go module `github.com/lambda-orm/data-gateway/packages/client-go` (package `gateway`) | yes, by its tag `packages/client-go/v<version>` (Go has no registry: the module is this directory of the repo) | Go client over REST, WebSocket, MCP, the same API as `client-node`. Go ≥ 1.22, only `github.com/coder/websocket`. Its `package.json` is only so that `pnpm -r` builds, lints (`gofmt`, `go vet`) and tests it. |
| `client-rust` | crates.io `lambdaorm-data-gateway-client` (crate `lambdaorm_gateway`) | yes | Rust client (tokio, `reqwest`, `tokio-tungstenite`), the same API. `cargo fmt`, `clippy -D warnings`, `cargo test`; the suite is `cargo run --example conformance`. Its `package.json` is only for `pnpm -r`. |
| `client-csharp` | NuGet `LambdaOrm.DataGateway.Client` (namespace `LambdaOrm.DataGateway`) | yes | C# client (.NET 8, no dependencies), the same API. `DataGateway.Client.sln`: the library, its xUnit tests, the `conformance` runner. `scripts/dotnet.sh` runs `dotnet`, or the SDK in Docker when it is not installed. |
| `client-java` | Maven Central `io.github.lambda-orm:data-gateway-client` (package `io.github.lambdaorm.gateway`) | yes | Java client (Java 17, `java.net.http`, Jackson), the same API. Maven; the suite is `exec:java@conformance` (`src/test/java/…/Conformance.java`). `scripts/mvn.sh` runs `mvn`, or Maven in Docker when it is not installed. |
| `client-python` | PyPI `lambdaorm-data-gateway-client` (package `lambdaorm_gateway`) | yes | Python client (≥ 3.10, synchronous, `urllib` and `websockets`), the same API; typed queries (`lambdaorm_gateway.typed`, like SQLAlchemy, on the metamodels of `build -l python`). `scripts/python.sh` runs Python in a venv in `.venv`; the suite is `conformance/run.py`. Its `package.json` is only for `pnpm -r`. |
| `cli` | `dgw`, Go module `github.com/lambda-orm/data-gateway/packages/cli` | yes, by its tag `packages/cli/v<version>` (`go install …/cmd/dgw`, binaries in the release of that tag) | The command line of the gateway for terminals, scripts and pipelines, on `client-go` (`packages/go.work` uses `./client-go` and replaces the version `cli/go.mod` requires): `execute`, `query`, `script`, `schema …`, `stage …`, `files …`, `subscribe`, profiles (`~/.config/dgw/config.yaml`, names of variables, never credentials), `-o json\|yaml\|table\|ndjson\|raw`, exit codes 0/1/2/3. cobra and yaml.v3. Its `package.json` is only for `pnpm -r`; `npm run dist` builds the binaries. |
| `conformance` | — | no | The conformance suite (cases, compose, reference runner) the clients pass. |
| `lab/ilusor` (not under `packages/`; `lab/*` is in the pnpm workspace) | `@lambdaorm/lab-ilusor` | no | The ilusor lab: the gateway and the IDE from the source (`docker-compose.yaml`, `npm start` / `npm stop`) on the databases of Ilusor's Cloud, with its schema and its users (README.md). Its observability (`observability/`: Prometheus, an OTLP collector, Tempo, Loki, Grafana on 19300 with the dashboard `ilusor lab`) and its performance tests (`perf/`: `npm run perf`, results in `perf/RESULT_*.md`). In `tests-lab/`, the ilusor-cloud lab (from core's `packages/lib/src/dev/labs/ilusor-cloud`): λORM from npm on Postgres and FerretDB as Ilusor's Cloud uses it; specs named after the items `L<n>` of core's `docs/LAMBDAORM_PENDING.md`. No `test` script: `npm run up && npm run setup && npm run lab`. |
| `lab/concurrency` | — (no package.json) | no | The concurrency lab: different queries at once against the gateway of an image, more at each step until it no longer answers well (`./lab.sh up`, `./lab.sh run --steps … --mix … [--queries file.json]`, `./lab.sh down`), its own Postgres and data (README.md). |
| `lab/rnacentral` | — (no package.json) | no | The RNAcentral lab: the gateway (its image from this repository) and the IDE from the source on RNAcentral's public Postgres (read only), to try the wizard that takes entities from a database (`./lab.sh start`, `stop`), a user for each role (README.md). |

## Commands

From the repo root with `pnpm`:

```bash
pnpm install
pnpm build    # ui → tsc -b (data-gateway, client-node) → ide
pnpm lint
pnpm test
pnpm --filter @lambdaorm/data-gateway-node run test:integration
scripts/ci-local.sh check             # the CI in a clean checkout of HEAD
scripts/ci-local.sh clients [<image>] # the conformance suite (Docker)
scripts/ci-local.sh lab               # the ilusor-cloud lab (Docker)
```

Per package (`packages/<pkg>`): `npm run lint|build|test|dist` (`client-go`, `cli`: `go test ./...`, `go run ./conformance`; `client-rust`, `client-csharp`, `client-java`, `client-python`: `npm run conformance` for their runner of the suite). `client-node` and `ui` use the shared
`scripts/dist.mjs` for `dist`; `data-gateway` uses Grunt.

## Releasing

See [DEPLOY.md](./DEPLOY.md). `ui` and `client-node` go to npm through **Changesets** (`pnpm changeset` when you touch
their `src/`). The gateway and the IDE are Docker images published by their workflows when their `package.json` version
reaches `main` (bump it with its CHANGELOG entry on a `release/data-gateway-node-<version>` or `release/ide-<version>` branch); the
Rust gateway when its `Cargo.toml` version reaches `main` (`release/data-gateway-<version>`).

## Architecture

Each TypeScript package under `src/lib/` follows the same layering: `domain/` (pure interfaces and value objects),
`application/` (use cases), `infrastructure/` (I/O, transports, serialization). The UI library follows the same split
under `src/` (`components/`, `domain/`, `infrastructure/`).

## Commit and branch conventions

Commits follow **Conventional Commits** plus a ticket number (e.g. `#235`) required in the body (`commitlint.config.js`,
checked on pull requests). Allowed types: `ci`, `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `revert`,
`chore`. Header max 72 chars. One long-lived branch, `main`, which takes pull requests only, from short branches
(`feature/`, `bugfix/`, `hotfix/`, `release/`, `chore/`) made from it; there is no `develop`.
