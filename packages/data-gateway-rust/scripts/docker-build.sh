#!/usr/bin/env bash
# Builds the image of data-gateway-rust: its context has the files of this package and of lambdaorm-rust (the crates of
# λORM in Rust, not on crates.io yet), the ones git tracks or would track, never target/ (hundreds of GB).
#   scripts/docker-build.sh [<image>]      (default flaviorita/data-gateway-rust:local)
#   LAMBDAORM_RUST=<path of the checkout>  (default ../../../lambdaorm-rust from this package)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
image="${1:-flaviorita/data-gateway-rust:local}"
orm="$(cd "${LAMBDAORM_RUST:-$here/../../../lambdaorm-rust}" && pwd)"
context="$(mktemp -d)"
trap 'rm -rf "$context"' EXIT
copy() { # the files of a git folder, tracked or not ignored
	mkdir -p "$2"
	(cd "$1" && git ls-files -co --exclude-standard -z . | xargs -0 tar -cf - --no-recursion) | tar -xf - -C "$2"
}
copy "$orm" "$context/lambdaorm-rust"
copy "$here" "$context/data-gateway-rust"
cp "$here/Dockerfile" "$context/Dockerfile"
echo "context: $(du -sh "$context" | cut -f1)"
docker build -t "$image" "$context"
