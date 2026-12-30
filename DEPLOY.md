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
| The clients of Rust, Python and C# (`packages/client-rust`, `client-python`, `client-csharp`) | crates.io, PyPI, NuGet | `clients-release.yml` | a version of theirs that isn't in its registry reaches `main` |
| The Java client and its JPA providers (`packages/client-java`) | Maven Central | `clients-release.yml` | by hand: *Run workflow* with `java` |
| The Go client (`packages/client-go`) | the tag `packages/client-go/v<version>` | `clients-release.yml` | a version without its tag reaches `main` |
| `dgw` (`packages/cli`) | the release `packages/cli/v<version>` of this repository | `clients-release.yml` | a version without its release reaches `main` |

`ci.yml` builds, lints and tests every push to `main` and every pull request, runs the integration tests of
the gateway and the conformance suite against the gateway from source, and checks the commit messages of a pull
request. `scripts/ci-local.sh check` and `clients` do the same locally.

## Third-party licenses

Everything published carries its license and those of what it has of others ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)):

- After changing the dependencies of `packages/data-gateway` or `packages/cli`: `scripts/licenses.py`, and commit the
  `THIRD_PARTY_LICENSES.txt` it writes. The CI runs `scripts/licenses.py check`.
- The builds of `@lambdaorm/ui` and the IDE write theirs (`scripts/viteLicenses.mjs`) and fail with a license that can't go in them.
- A logo, an icon, a data set or a text of others: only with a license that allows it, and with its origin in the notices.

## Environments

The credentials are in environments (`Settings → Environments`), each limited to the branch `main`; there are no repository
secrets. npm and crates.io have one token for all the packages. PyPI and NuGet have none: they trust, in the registry, a workflow of
this repository and its environment (trusted publishing, OIDC), so renaming one of them needs the same change there.

| Environment | Workflow | Secrets | Variables |
| --- | --- | --- | --- |
| `dockerhub` | the three images | `DOCKERHUB_TOKEN`: a Docker Hub access token (Read & Write) | `DOCKERHUB_USERNAME` |
| `changesets` | `release.yml` | `CHANGESET_TOKEN`: a fine-grained GitHub token of this repository (contents and pull requests, read and write). The default `GITHUB_TOKEN` can't trigger the CI of the pull request Changesets opens | |
| `npm` | `release.yml` | `NPM_TOKEN`: a granular token with read and write on the scope `@lambdaorm` | |
| `crates-io` | `clients-release.yml` | `CARGO_REGISTRY_TOKEN`: a token of crates.io with `publish-new` and `publish-update` | |
| `pypi` | `clients-release.yml` | | |
| `nuget` | `clients-release.yml` | | `NUGET_USER`: the profile name on nuget.org |
| `maven-central` | `clients-release.yml` | `MAVEN_USERNAME`, `MAVEN_PASSWORD`: a token of the Central Portal; `GPG_PRIVATE_KEY` (armored), `GPG_PASSPHRASE` | |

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

They are not in Changesets (they have no npm package; their `package.json` only lets `pnpm -r` build, lint and test them). Each
has its version in its own manifest and in its `package.json`, and its CHANGELOG: bump them together and merge to `main`.
Before that, `scripts/ci-local.sh clients` runs the conformance suite with every client.

`clients-release.yml` tests and publishes the versions that aren't published yet (`scripts/unpublished-clients.sh` says
which):

| Client | Manifest | Published as |
| --- | --- | --- |
| Rust | `Cargo.toml` | crates.io `lambdaorm-data-gateway-client` |
| Python | `pyproject.toml` | PyPI `lambdaorm-data-gateway-client` |
| C# | the `.csproj` | NuGet `LambdaOrm.DataGateway.Client` |
| Java | `pom.xml` | Maven Central `io.github.lambda-orm:data-gateway-client`, signed with the GPG key `21D68FD7…B468F209` (published on `keyserver.ubuntu.com`) |
| JPA | `jpa/pom.xml` and its modules | Maven Central `io.github.lambda-orm:data-gateway-jpa-*`, signed with the same key |
| Go | `client.go`'s `Version` | the tag `packages/client-go/v<version>` (Go has no registry: `go get` reads the directory of the module path) |
| `dgw` | `packages/cli/package.json` | the tag and the release `packages/cli/v<version>`, with the binaries (Linux, macOS, Windows × amd64, arm64) and `checksums.txt`; never marked latest |

Java and JPA are published only by hand (*Actions → Clients release → Run workflow*, with `java`): Maven Central has a
[limit of releases by month](https://central.sonatype.org/publish/maven-central-publishing-limits/) for an organization, about 7, and the client and the JPA
providers are one each.

To use a version that isn't on Maven Central, install it in the local repository (`~/.m2`) with a JDK 17 or later and Maven, and depend on it as on any
other: `cd packages/client-java && mvn -DskipTests install && mvn -f jpa/pom.xml -DskipTests install`.

`dgw` is built with the Go client that its `go.mod` requires (`go install` ignores `go.work`). To move it to a new version of that
client, merge the client first; when its tag exists, `cd packages/cli && GOWORK=off go get
github.com/lambda-orm/data-gateway/packages/client-go@v<version> && GOWORK=off go mod tidy`, and merge that with the new version of `dgw`.
