#!/usr/bin/env bash
# The binaries of dgw for Linux, macOS and Windows (amd64 and arm64) in dist/, with their checksums: what the release
# packages/cli/v<version> of this repository attaches (DEPLOY.md). Static (CGO_ENABLED=0): nothing to install with
# them. The version is the one of package.json.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
version=$(node -p "require('./package.json').version")
rm -rf dist && mkdir dist
for target in linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64 windows/arm64; do
	os=${target%/*} arch=${target#*/}
	name="dgw_${version}_${os}_${arch}"
	exe=dgw; [ "$os" = windows ] && exe=dgw.exe
	mkdir -p "dist/$name"
	CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath \
		-ldflags "-s -w -X github.com/lambda-orm/data-gateway/packages/cli/internal/cli.Version=$version" \
		-o "dist/$name/$exe" ./cmd/dgw
	cp README.md LICENSE THIRD_PARTY_LICENSES.txt "dist/$name/"
	if [ "$os" = windows ]; then
		(cd dist && zip -qr "$name.zip" "$name")
	else
		tar -C dist -czf "dist/$name.tar.gz" "$name"
	fi
	rm -r "dist/$name"
done
(cd dist && sha256sum dgw_* > checksums.txt)
ls dist
