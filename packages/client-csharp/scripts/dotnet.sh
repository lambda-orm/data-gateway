#!/usr/bin/env bash
# dotnet in this folder: the one installed, or else the SDK in Docker (mcr.microsoft.com/dotnet/sdk), with its NuGet
# cache in ~/.cache/lambdaorm-data-gateway/dotnet and the network of the host (the conformance suite is on 127.0.0.1).
# In Docker it runs as root (the SDK can't create its named mutexes as a user the image doesn't have) and gives what
# it wrote back to the user that runs it.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$here"
if command -v dotnet > /dev/null 2>&1; then
	exec dotnet "$@"
fi
root="$(cd "$here/../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/dotnet"
mkdir -p "$cache"
exec docker run --rm --network host \
	-e HOME=/cache -e DOTNET_CLI_HOME=/cache -e NUGET_PACKAGES=/cache/nuget \
	-e DOTNET_CLI_TELEMETRY_OPTOUT=1 -e DOTNET_NOLOGO=1 -e DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1 \
	-e CONFORMANCE_HOST -e CONFORMANCE_SKIP -e NUGET_API_KEY -e OWNER="$(id -u):$(id -g)" \
	-v "$cache:/cache" -v "$root:$root" -w "$here" \
	"${DOTNET_SDK_IMAGE:-mcr.microsoft.com/dotnet/sdk:8.0}" \
	sh -c 'dotnet "$@"; status=$?; chown -R "$OWNER" "$PWD" /cache; exit $status' dotnet "$@"
