#!/usr/bin/env bash
# mvn in this folder: the one installed, or else Maven in Docker (maven:3.9-eclipse-temurin-21), with its repository in
# ~/.cache/lambdaorm-data-gateway/maven and the network of the host (the conformance suite is on 127.0.0.1)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$here"
# MVN_IN_DOCKER=1: Maven in Docker though one is installed (its repository is the one of jpa/scripts/test-jdks.sh and
# jpa/e2e/e2e.sh, which run in Docker too)
if [ -z "${MVN_IN_DOCKER:-}" ] && command -v mvn > /dev/null 2>&1; then
	exec mvn -B -q "$@"
fi
root="$(cd "$here/../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/maven"
mkdir -p "$cache"
exec docker run --rm --network host --user "$(id -u):$(id -g)" \
	-e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 -e CONFORMANCE_HOST -e CONFORMANCE_SKIP \
	-v "$cache:/cache" -v "$root:$root" -w "$here" \
	"${MAVEN_IMAGE:-maven:3.9-eclipse-temurin-21}" \
	mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository "$@"
