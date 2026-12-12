#!/usr/bin/env bash
# The end-to-end test of the provider of JPA: PostgreSQL and a gateway in Docker (docker-compose.yaml), and the program
# (app/) with each provider on its Java, Maven in Docker on the network of the host, with the repository of
# scripts/mvn.sh (where npm test installs the provider). The environment is removed at the end.
# Then the Spring program (spring/): Spring Data JPA on the starter of Spring Boot 3 and 4.
#   jpa/e2e/e2e.sh [jpa:jdk|bootN:jdk…]   (by default: 3.1:21 3.2:25 boot3:21 boot4:25)
#   DATA_GATEWAY_IMAGE=<image>     (by default flaviorita/data-gateway:latest; the views need a gateway ≥ 9.5)
#   KEEP=1                         (keeps the environment up, to run it again)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/maven"
mkdir -p "$cache"
provider="$(sed -n 's#^  <version>\(.*\)</version>#\1#p' "$here/../pom.xml" | head -1)"
runs=("$@")
[ ${#runs[@]} -eq 0 ] && runs=(3.1:21 3.2:25 boot3:21 boot4:25)
cd "$here"
# JPA first (P1b): the schema gen, generated from the annotations of app/src/main/java/e2e/gen by the provider
# (SchemaGeneration, unit gen), with the source and stage of this test
mkdir -p "$here/workspace-gen"
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 \
	-v "$cache:/cache" -v "$root:$root" -w "$here/app" "maven:3.9-eclipse-temurin-21" \
	mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository -Djpa=3.1 -Dprovider="$provider" clean compile exec:java \
	-Dexec.mainClass=io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration -Dexec.args="gen $here/workspace-gen/lambdaORM.yaml"
cat >> "$here/workspace-gen/lambdaORM.yaml" <<'YAML'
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
[ "${KEEP:-}" = 1 ] || trap 'docker compose down -v > /dev/null 2>&1' EXIT
docker compose up -d --wait postgres > /dev/null
docker compose up -d data-gateway > /dev/null
for _ in $(seq 1 60); do
	curl -sf http://127.0.0.1:19491/health > /dev/null && break
	sleep 1
done
curl -sf http://127.0.0.1:19491/health > /dev/null || { docker compose logs data-gateway | tail -20; exit 1; }
set -a
. "$here/.env"
set +a
for run in "${runs[@]}"; do
	jpa="${run%%:*}"
	jdk="${run##*:}"
	if [[ "$jpa" == boot* ]]; then
		echo "== Spring Boot ${jpa#boot} on Java $jdk (provider $provider)"
		dir="$here/spring"
		props=(-Dboot="${jpa#boot}")
	else
		echo "== JPA $jpa on Java $jdk (provider $provider)"
		dir="$here/app"
		props=(-Djpa="$jpa")
	fi
	docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 -e LAB_API_KEY \
		-v "$cache:/cache" -v "$root:$root" -w "$dir" "maven:3.9-eclipse-temurin-$jdk" \
		mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository "${props[@]}" -Dprovider="$provider" clean compile exec:java
done
