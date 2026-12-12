#!/usr/bin/env bash
# The TCK of Jakarta Persistence 3.2 on the provider (T2 of the analysis, §11): the zip of the TCK (download.eclipse.org,
# its sha256 checked) and its jars in the repository of scripts/mvn.sh; PostgreSQL with its DDL; the schema of λORM of
# that database (catalog.py: one schema, each test associates its classes by @Table and @Column, P1a); a gateway; the
# runner (runner/, Maven in Docker on the network of the compose); TCK_STATUS.md from its reports.
#   jpa/tck/tck.sh                 (npm test installs the provider first: npm run test:tck)
#   DATA_GATEWAY_IMAGE=<image>     (by default flaviorita/data-gateway:latest; the mapping of the sources needs ≥ 9.5)
#   TESTS=<pattern>                (only those tests, as -Dtest of surefire: 'ee.jakarta.tck.persistence.core.query.**')
#   KEEP=1                         (keeps the environment up)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway"
version=3.2.1
zip="$cache/tck/jakarta-persistence-tck-$version.zip"
tck="$cache/tck/$version/persistence-tck"
provider="$(sed -n 's#^  <version>\(.*\)</version>#\1#p' "$here/../pom.xml" | head -1)"
mkdir -p "$cache/maven" "$cache/tck"
mvn() {
	docker run --rm "$@"
}
maven=(--user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 -v "$cache/maven:/cache" -v "$root:$root" -v "$cache/tck:$cache/tck")

# the TCK
if [ ! -d "$tck" ]; then
	url="https://download.eclipse.org/jakartaee/persistence/3.2/jakarta-persistence-tck-$version.zip"
	curl -sfL -o "$zip" "$url"
	expected="$(curl -sfL "$url.sha256" | awk '{print $1}')"
	actual="$(sha256sum "$zip" | awk '{print $1}')"
	[ "$expected" = "$actual" ] || { echo "the sha256 of the TCK is $actual, not $expected" >&2; exit 1; }
	mkdir -p "$cache/tck/$version"
	unzip -q -o "$zip" -d "$cache/tck/$version"
	for a in persistence-tck:pom dbprocedures:jar persistence-tck-common:jar persistence-tck-spec-tests:jar; do
		name="${a%%:*}"
		kind="${a##*:}"
		args=(-Dfile="$tck/artifacts/$name-$version.$kind" -DgroupId=jakarta.tck -DartifactId="$name" -Dversion="$version" -Dpackaging="$kind")
		[ "$kind" = jar ] && [ -f "$tck/artifacts/$name-$version.pom" ] && args+=(-DpomFile="$tck/artifacts/$name-$version.pom")
		mvn "${maven[@]}" maven:3.9-eclipse-temurin-21 mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository \
			org.apache.maven.plugins:maven-install-plugin:3.1.1:install-file "${args[@]}"
	done
fi

cd "$here"
[ "${KEEP:-}" = 1 ] || trap 'docker compose down -v > /dev/null 2>&1' EXIT
mkdir -p workspace
docker compose up -d --wait postgres > /dev/null
# the DDL of the TCK: it drops each object before creating it (those that are not there fail, as expected)
docker compose exec -T postgres psql -q -U cts1 -d tck < "$tck/sql/postgresql/postgresql.ddl.persistence.sql" > /dev/null 2>&1 || true
# its procedures (StoredProcedureQuery): the schema declares them (catalog.py, from the same file)
docker compose exec -T postgres psql -q -U cts1 -d tck < "$tck/sql/postgresql/postgresql.ddl.persistence.sprocs.sql" > /dev/null 2>&1 || true
# what the run changes in that DDL (deviations.sql: a byte[] as BYTEA, not as a large object)
docker compose exec -T postgres psql -q -U cts1 -d tck < deviations.sql > /dev/null
docker compose exec -T postgres psql -qtA -U cts1 -d tck < catalog.sql > workspace/catalog.json
# the relations of the classes of the TCK that the database doesn't declare (tck.Relations, with P1b)
mvn "${maven[@]}" -w "$here/runner" maven:3.9-eclipse-temurin-21 \
	mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository -Dprovider="$provider" test-compile exec:java \
	-Dexec.classpathScope=test -Dexec.mainClass=tck.Relations -Dexec.args="$here/workspace/relations.json"
python3 catalog.py workspace/catalog.json workspace/lambdaORM.yaml workspace/relations.json \
	"$tck/sql/postgresql/postgresql.ddl.persistence.sprocs.sql"
# the ids the classes generate and the DDL leaves to the provider (a table of generators): identities of the database
docker compose exec -T postgres psql -q -U cts1 -d tck < workspace/identity.sql > /dev/null
docker compose up -d data-gateway > /dev/null
for _ in $(seq 1 60); do
	curl -sf http://127.0.0.1:19591/health > /dev/null && break
	sleep 1
done
curl -sf http://127.0.0.1:19591/health > /dev/null || { docker compose logs data-gateway | tail -20; exit 1; }

echo "== the TCK $version on the provider $provider"
tests=()
[ -n "${TESTS:-}" ] && tests=(-Dtest="$TESTS" -Dsurefire.failIfNoSpecifiedTests=false)
mvn "${maven[@]}" --network data-gateway-jpa-tck_default -w "$here/runner" maven:3.9-eclipse-temurin-21 \
	mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository -Dprovider="$provider" "${tests[@]}" clean test || true
python3 status.py runner/target/surefire-reports "$tck/docs/TCK-Exclude-List.txt" TCK_STATUS.md \
	"The TCK of Jakarta Persistence 3.2 on the provider $provider"
