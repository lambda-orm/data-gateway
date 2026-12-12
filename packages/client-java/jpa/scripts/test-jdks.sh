#!/usr/bin/env bash
# The tests of the provider of JPA on each Java it supports (17, 21 and 25; the bytecode is of Java 17): Maven in Docker,
# one image per JDK, with the repository of scripts/mvn.sh (where the client is installed: npm test does it).
# Usage: scripts/test-jdks.sh [jdk…]   (by default: 17 21 25)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
root="$(cd "$here/../../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/maven"
mkdir -p "$cache"
jdks=("$@")
[ ${#jdks[@]} -eq 0 ] && jdks=(17 21 25)
for jdk in "${jdks[@]}"; do
	echo "== Java $jdk"
	docker run --rm --user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 \
		-v "$cache:/cache" -v "$root:$root" -w "$here" "maven:3.9-eclipse-temurin-$jdk" \
		mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository test
	echo "✓ Java $jdk"
done
