#!/usr/bin/env bash
# The Spring lab (README.md): the shop on the provider of the Data Gateway and on Hibernate, against the same Postgres.
#  1. the schema of λORM generated from the entities (SchemaGeneration of the provider: JPA first) in workspace/
#  2. Postgres and the gateway (compose.yaml; the image from DATA_GATEWAY_IMAGE)
#  3. the shop on the gateway (the push of the schema first), its transactions auto (the default), scripts and
#     interactive; then on Hibernate (create-drop of its tables)
#  4. the report of the runs: results/RESULT_<time>.md
# Maven in Docker on the network of the host, with the repository of packages/client-java/scripts/mvn.sh (where npm test
# of client-java installs the provider). The environment is removed at the end (KEEP=1 keeps it).
#   lab/spring-jpa/run.sh [gateway|gateway-script|gateway-interactive|hibernate|report …]
#     (by default: gateway gateway-script gateway-interactive hibernate report)
#   DATA_GATEWAY_IMAGE=<image>   (by default flaviorita/data-gateway:latest)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/maven"
mkdir -p "$cache" "$here/results"
provider="$(sed -n 's#^  <version>\(.*\)</version>#\1#p' "$root/packages/client-java/jpa/pom.xml" | head -1)"
steps=("$@")
[ ${#steps[@]} -eq 0 ] && steps=(gateway gateway-script gateway-interactive hibernate report)
cd "$here"
set -a
. "$here/.env"
set +a
export DATA_GATEWAY_IMAGE="${DATA_GATEWAY_IMAGE:-flaviorita/data-gateway:latest}"

mvn() {
	docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 \
		-e SHOP_API_KEY -e LAB_TRANSACTIONS -e POSTGRES_USER -e POSTGRES_PASSWORD -e POSTGRES_PORT -e DATA_GATEWAY_IMAGE \
		-v "$cache:/cache" -v "$root:$root" -w "$here" "maven:3.9-eclipse-temurin-21" \
		mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository -Dprovider="$provider" "$@"
}

# 1. JPA first: the schema of λORM from the annotations, and its source and stage
mvn -Pgateway,schema clean compile exec:java -Dexec.mainClass=io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration \
	-Dexec.args="shop $here/workspace/lambdaORM.yaml"
cat >> "$here/workspace/lambdaORM.yaml" <<'YAML'
  sources:
    - name: default
      dialect: PostgreSQL
      mapping: default
      connection: ${CNN_POSTGRES}
  stages:
    - name: default
      sources:
        - name: default
YAML

# 2. Postgres and the gateway
[ "${KEEP:-}" = 1 ] || trap 'docker compose down -v > /dev/null 2>&1' EXIT
docker compose up -d --wait postgres > /dev/null
docker compose up -d --force-recreate data-gateway > /dev/null
for _ in $(seq 1 60); do
	curl -sf http://127.0.0.1:19591/health > /dev/null && break
	sleep 1
done
curl -sf http://127.0.0.1:19591/health > /dev/null || { docker compose logs data-gateway | tail -20; exit 1; }

# 3. and 4.
code=0
for step in "${steps[@]}"; do
	case "$step" in
	gateway) mvn -Pgateway clean compile exec:java -Dlab.provider=gateway || code=1 ;;
	# script: its failures are what it doesn't give (an IDENTITY id at the save), not of the exit code
	gateway-script) LAB_TRANSACTIONS=script mvn -Pgateway clean compile exec:java -Dlab.provider=gateway -Dlab.run="$step" || true ;;
	gateway-interactive)
		LAB_TRANSACTIONS=interactive mvn -Pgateway clean compile exec:java -Dlab.provider=gateway -Dlab.run="$step" || code=1 ;;
	hibernate) mvn -P!gateway,hibernate clean compile exec:java -Dlab.provider=hibernate || code=1 ;;
	report) mvn -P!gateway,hibernate compile exec:java -Dexec.mainClass=lab.shop.lab.Report ;;
	*) echo "unknown step: $step" >&2; exit 2 ;;
	esac
done
exit $code
