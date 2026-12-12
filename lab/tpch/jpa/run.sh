#!/usr/bin/env bash
# T4: the provider of JPA of the Data Gateway against Hibernate on the TPC-H lab (README.md). Needs the Postgres of the
# lab (npm run up: 55440) and the provider installed in the repository of packages/client-java/scripts/mvn.sh (npm test
# of client-java). Starts its own gateway (DATA_GATEWAY_IMAGE, the Rust one; data-gateway.config.yaml: scripts on,
# port 19994) on a copy of workspace/tpch, and removes it at the end. Maven in Docker on the network of the host. The
# table goes to stdout and to results/RESULT_<time>.md.
#   TPCH_SF=1 DATA_GATEWAY_IMAGE=flaviorita/data-gateway:latest lab/tpch/jpa/run.sh [--orders 500] [--writes 200]
#     [--runs 5] [--only find,query] [--transport http|ws]
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/maven"
provider="$(sed -n 's#^  <version>\(.*\)</version>#\1#p' "$root/packages/client-java/jpa/pom.xml" | head -1)"
export TPCH_SF="${TPCH_SF:-1}"
workspace="$(mktemp -d)"
cp -r "$here/../workspace/tpch" "$workspace/"
chmod -R a+rwX "$workspace"
name="tpch-jpa-lab-gateway"
docker rm -f "$name" > /dev/null 2>&1 || true
trap 'docker rm -f "$name" > /dev/null 2>&1; rm -rf "$workspace"' EXIT
docker run -d --name "$name" --network host -e TPCH_SF -v "$workspace:/workspace" \
	-v "$here/data-gateway.config.yaml:/config/data-gateway.config.yaml:ro" \
	"${DATA_GATEWAY_IMAGE:-flaviorita/data-gateway:latest}" > /dev/null
for _ in $(seq 1 60); do
	curl -sf http://127.0.0.1:19994/tpch/health > /dev/null && break
	sleep 1
done
curl -sf http://127.0.0.1:19994/tpch/health > /dev/null || { docker logs "$name" | tail -20; exit 1; }
mkdir -p "$here/results"
out="$here/results/RESULT_$(date +%Y-%m-%dT%H-%M-%S).md"
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 -e TPCH_SF \
	-v "$cache:/cache" -v "$root:$root" -w "$here" "maven:3.9-eclipse-temurin-21" \
	mvn -B -q -Duser.home=/cache -Dorg.slf4j.simpleLogger.defaultLogLevel=warn -Dmaven.repo.local=/cache/repository -Dprovider="$provider" clean compile exec:java \
	-Dexec.args="--sf $TPCH_SF $*" 2>&1 | grep -v -e '^INFO:' -e '^WARN:' -e 'org.hibernate' -e '^\s' | tee "$out"
echo "written: ${out#"$root"/}"
