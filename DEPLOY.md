# Deploy Guide

Everything is published by GitHub Actions from `main`, the only long-lived branch: it takes pull requests only, from
short branches (`feature/`, `bugfix/`, `hotfix/`, `release/`, `chore/`).

| What | Where | Workflow | When |
| --- | --- | --- | --- |
| `@lambdaorm/ui` (`packages/ui`) | npm | `release.yml` (Changesets) | pending changesets reach `main` |
| `@lambdaorm/data-gateway-client-node` (`packages/client-node`) | npm | `release.yml` (Changesets) | pending changesets reach `main` |
| `flaviorita/data-gateway` (`packages/data-gateway`, the gateway on λORM in Rust, from 9.0.0) | Docker Hub | `data-gateway-image.yml` | a version of `packages/data-gateway/Cargo.toml` not on Docker Hub reaches `main` |
| `flaviorita/data-gateway-node` (`packages/data-gateway-node`, the gateway on Node; up to 8.2.1 it was `flaviorita/data-gateway`) | Docker Hub | `data-gateway-node-image.yml` | a version of `packages/data-gateway-node/package.json` not on Docker Hub reaches `main` |
| `flaviorita/data-gateway-ide` (`packages/ide`) | Docker Hub | `ide-image.yml` | a version of `packages/ide/package.json` not on Docker Hub reaches `main` |
| The desktop IDE (`packages/ide-desktop`): Linux, Windows, macOS | GitHub release `ide-v<version>` of this repository | `ide-desktop.yml` | a version of `packages/ide/package.json` without its release reaches `main` |
| The clients of Go, Rust, C# and Java (`packages/client-go`, `client-rust`, `client-csharp`, `client-java`) | a tag of this repository (Go), crates.io, NuGet, Maven Central | by hand for now ([below](#the-clients-of-other-languages)) | their version bumped with their CHANGELOG |

`ci.yml` builds, lints and tests every push to `main` and every pull request, runs the integration tests of
the gateway and the conformance suite against the gateway from source, and checks the commit messages of a pull
request. `scripts/ci-local.sh check` and `clients` do the same locally.

## Third-party licenses

Everything published carries its license and those of what it has of others ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)):

- After changing the dependencies of `packages/data-gateway` or `packages/cli`: `scripts/licenses.py`, and commit the
  `THIRD_PARTY_LICENSES.txt` it writes. The CI runs `scripts/licenses.py check`.
- The builds of `@lambdaorm/ui` and the IDE write theirs (`scripts/viteLicenses.mjs`) and fail with a license that can't go in them.
- A logo, an icon, a data set or a text of others: only with a license that allows it, and with its origin in the notices.

## Secrets

Repository secrets (`Settings → Secrets and variables → Actions`):

- `NPM_TOKEN`: an npm token that publishes `@lambdaorm/ui` and `@lambdaorm/data-gateway-client-node` (Automation, or
  granular with Read and write on both; a granular token can't create a package, so the first publish of
  `@lambdaorm/data-gateway-client-node` needs an Automation token).
- `CHANGESET_TOKEN`: a GitHub token with write access to the repository (contents and pull requests). The default
  `GITHUB_TOKEN` can't trigger the CI of the pull request Changesets opens.
- `DOCKERHUB_TOKEN`: a Docker Hub access token (Read & Write) of `flaviorita`.

## npm packages (Changesets)

When a change touches `packages/ui/src` or `packages/client-node/src`, run `pnpm changeset`, pick the package and the
bump, and commit the generated `.changeset/*.md` with the code. On `main`, `release.yml` opens (or updates) the
**"chore: version packages"** pull request with the versions and the CHANGELOGs; merging it publishes the versions that
aren't on npm from each package's `dist/` (`scripts/publish.mjs`).

## Images

The gateways and the IDE are not in Changesets (`ignore` in `.changeset/config.json`). To release one, on a
`release/data-gateway-<version>`, `release/data-gateway-node-<version>` or `release/ide-<version>` branch from
`main`: bump the version in its `Cargo.toml` or `package.json`, move its CHANGELOG's *Unreleased* entries under the
version, and merge it to `main`. The workflow builds the image, tests it (both gateways with the conformance suite on their five transports,
the IDE with `/health` and its page), pushes `<version>` and `latest`
(not for a prerelease such as `3.3.0-rc.1`), and tags `data-gateway-v<version>`, `data-gateway-node-v<version>` or
`ide-v<version>`. A version already on Docker Hub is skipped; *Run workflow* with
`force` publishes it again.

The Rust gateway is built on λORM in Rust, its crates from crates.io ([lambda-orm/lambdaorm-rust](https://github.com/lambda-orm/lambdaorm-rust)):
a change of λORM it needs is released there first and its version bumped here. The Node gateway (archived) stays on the last versions of
`@lambdaorm/lib` and `@lambdaorm/cli` on npm: [lambda-orm/core](https://github.com/lambda-orm/core) is frozen since
2026-12-10, its packages deprecated.

## The desktop IDE

`ide-desktop.yml` builds the executables of `packages/ide-desktop` (Electron) on GitHub-hosted runners, one job per OS
for both architectures (x64, arm64), and smoke-tests each architecture on a native runner:

| OS | Files |
| --- | --- |
| Linux | `data-gateway-ide-<version>-linux-x86_64.AppImage`, `…-linux-arm64.AppImage`, `…-linux-amd64.deb`, `…-linux-arm64.deb` |
| Windows | `data-gateway-ide-<version>-win.exe` (both architectures), `…-win-x64.exe`, `…-win-arm64.exe` |
| macOS | `data-gateway-ide-<version>-mac-x64.dmg` / `.zip`, `…-mac-arm64.dmg` / `.zip` |

With the `latest*.yml` and `.blockmap` files of the updater, they are published as the GitHub release `ide-v<version>`
of this repository (its notes: the entry of that version in `packages/ide/CHANGELOG.md`), with the `GITHUB_TOKEN`. The
version is the IDE's: the same release bumps the image and the executables. When GitHub has no macOS runner free, the
release goes out without the files of macOS: *Re-run failed jobs* in that run builds them and adds them to it.

**The latest release of this repository is always the IDE's**: the updater of the app (Windows, AppImage) and the IDE
page of the wiki read it. So Changesets creates no GitHub releases (`createGithubReleases: false` in `release.yml`), the
gateway's workflow only tags, and a release made by hand is never marked latest. A prerelease (`1.2.0-rc.1`) is published
as such, not latest. The executables are not signed yet: Gatekeeper (macOS) and SmartScreen (Windows) warn the first
time.

## The clients of other languages

The Go, Rust, C# and Java clients are not in Changesets (they have no npm package; their `package.json` only lets
`pnpm -r` build, lint and test them). Each has its version in its own manifest (`client.go`'s `Version`, `Cargo.toml`,
the `.csproj`, `pom.xml`, and the `package.json`) and its CHANGELOG; bump them together, merge to `main`, and publish
from `main` until a workflow does it:

| Client | Registry | Publish | What it needs |
| --- | --- | --- | --- |
| Go | this repository: the module `github.com/lambda-orm/data-gateway/packages/client-go` (Go has no registry; `go get` reads the directory of the module path) | on `main`, tag `packages/client-go/v<version>` and push the tag | nothing |
| Rust | crates.io `lambdaorm-data-gateway-client` | `cd packages/client-rust && cargo publish` | a crates.io API token (`cargo login`) with the scopes publish-new and publish-update (a token limited to a crate that doesn't exist yet is refused with 403) |
| C# | NuGet `LambdaOrm.DataGateway.Client` | `scripts/dotnet.sh pack src/LambdaOrm.DataGateway.Client -c Release -o out` and `scripts/dotnet.sh nuget push out/*.nupkg -k "$NUGET_API_KEY" -s https://api.nuget.org/v3/index.json` | a NuGet API key (`NUGET_API_KEY`; nuget.org → API Keys, scope Push, glob `LambdaOrm.DataGateway.*`; a Trusted Publishing policy is another thing, for a workflow) |
| Java | Maven Central `io.github.lambda-orm:data-gateway-client` | with Maven and GPG on the machine: `cd packages/client-java && mvn -P release deploy` (sources, javadoc, GPG signature, the Central Portal). Without them (`scripts/mvn.sh` runs Maven in Docker, which sees neither GPG nor `~/.m2`), as 0.4.0 was: `scripts/mvn.sh -P release -Dgpg.skip=true -DskipTests package`; in `target/bundle/io/github/lambda-orm/data-gateway-client/<version>/` the three jars and `pom.xml` as `data-gateway-client-<version>.pom`, each signed (`gpg --local-user <fingerprint> --armor --detach-sign`) and with its `.md5` and `.sha1`; zipped from `target/bundle` and uploaded in the Central Portal (Deployments → Publish Component, then Publish once it is VALIDATED) | the namespace `io.github.lambda-orm` verified in the Central Portal (done), a GPG key published on `keyserver.ubuntu.com` (the user's, `21D68FD7…B468F209`), and for `deploy` a Portal token in `~/.m2/settings.xml` (server `central`) |
| CLI (`dgw`) | this repository: the module `github.com/lambda-orm/data-gateway/packages/cli` (`go install …/cmd/dgw@v<version>`) and the binaries of the release of its tag | after the tag of the Go client it uses (its `go.mod` requires that version; `go install` ignores `go.work`): `cd packages/cli && GOWORK=off go mod tidy` puts the client in `go.sum`, commit it; on `main`, tag `packages/cli/v<version>` and push the tag; `npm run dist` builds `dist/` (Linux, macOS, Windows × amd64, arm64, and `checksums.txt`), attached to its release (`gh release create packages/cli/v<version> dist/* --title "dgw <version>"`) | nothing; its version is `package.json` (the binary takes it with `-ldflags`) |

Before publishing, `scripts/ci-local.sh clients` runs the conformance suite with every client.

