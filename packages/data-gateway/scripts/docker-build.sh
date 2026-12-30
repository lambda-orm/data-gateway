#!/usr/bin/env bash
# Builds the image of data-gateway: its context has the files of this package, the ones git tracks or would track,
# never target/ (hundreds of GB). The crates of λORM in Rust come from crates.io.
#   scripts/docker-build.sh [<image>]      (default flaviorita/data-gateway:local)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
image="${1:-flaviorita/data-gateway:local}"
context="$(mktemp -d)"
trap 'rm -rf "$context"' EXIT
copy() { # the files of a git folder, tracked or not ignored
	mkdir -p "$2"
	(cd "$1" && git ls-files -co --exclude-standard -z . | xargs -0 tar -cf - --no-recursion) | tar -xf - -C "$2"
}
copy "$here" "$context"
cp "$here/../../LICENSE" "$context/"
echo "context: $(du -sh "$context" | cut -f1)"
docker build -t "$image" "$context"
