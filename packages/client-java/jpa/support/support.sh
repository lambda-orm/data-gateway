#!/usr/bin/env bash
# What the provider of JPA supports, by running it: PostgreSQL and a gateway in Docker, and the program (app/) with the
# provider of each version of JPA, Maven in Docker with the repository of scripts/mvn.sh. Each run writes
# support-<jpa>.json: the features, with their status and their cases. It fails when a case doesn't do what it says.
# These tests are ours, written from the specification: nothing of them comes from the TCK (tck/README.md).
#   jpa/support/support.sh [3.1|3.2…]   (by default both)
#   DATA_GATEWAY_IMAGE=<image>          (by default flaviorita/data-gateway:latest)
#   PROVIDER=<version>                  (by default the one of jpa/pom.xml, installed by npm test)
#   ONLY=<the start of an id>           (only those features; support-<jpa>.json is not written again)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../../.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/lambdaorm-data-gateway/maven"
mkdir -p "$cache" "$here/workspace"
provider="${PROVIDER:-$(sed -n 's#^  <version>\(.*\)</version>#\1#p' "$here/../pom.xml" | head -1)}"
runs=("$@")
[ ${#runs[@]} -eq 0 ] && runs=(3.1 3.2)
cd "$here"
set -a
. "$here/.env"
set +a
maven() {
	docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/cache -e MAVEN_CONFIG=/cache/.m2 -e SUPPORT_API_KEY -e ONLY \
		-v "$cache:/cache" -v "$root:$root" -w "$here/app" "maven:3.9-eclipse-temurin-21" \
		mvn -B -q -Duser.home=/cache -Dmaven.repo.local=/cache/repository -Dprovider="$provider" "$@"
}
yaml="$here/workspace/lambdaORM.yaml"
[ "${KEEP:-}" = 1 ] || trap 'docker compose down -v > /dev/null 2>&1' EXIT
status=0
for jpa in "${runs[@]}"; do
	echo "== JPA $jpa (provider $provider)"
	[ "$jpa" = 3.1 ] && left="**/Version32.java" || left=none
	maven -Djpa="$jpa" -Dleft.out="$left" clean compile exec:java \
		-Dexec.mainClass=io.github.lambdaorm.gateway.jpa.adapter.SchemaGeneration -Dexec.args="support $yaml"
	# what the generation doesn't write (the feature schema-generation says it): the weak side of a @OneToOne, the columns
	# of @OrderColumn and of @MapKeyColumn, the length of a @Lob, and the key of @MapsId
	sed -i -E \
		-e '/- name: Passport$/,/- name: Owner$/{ s/primaryKey: \[id\]/primaryKey: [ownerId]/; s/(name: ownerId, type: integer) \}/\1, required: true }/; /\{ name: id, /d }' \
		-e 's/(name: team, type: oneToOne, from: id, entity: Team, to: badgeId) \}/\1, weak: true }/' \
		-e 's/(name: longText, type: string, length:) 255/\1 100000/' \
		-e 's/^( +)- \{ name: listId, type: integer \}/&\n\1- { name: PLACE, type: integer }/' \
		-e 's/^( +)- \{ name: listId, mapping: .*/&\n\1- { name: PLACE, mapping: PLACE }/' \
		-e 's/^( +)- \{ name: artist, type: .*/&\n\1- { name: SIDE, type: string, length: 20 }/' \
		-e 's/^( +)- \{ name: artist, mapping: .*/&\n\1- { name: SIDE, mapping: SIDE }/' "$yaml"
	# its procedures, its source and its stage
	awk '
		/^domain:/ { print; print "  procedures:"
			print "    - { name: countCustomers, parameters: [{ name: city }, { name: total, type: integer, mode: out }] }"
			print "    - { name: customersOf, parameters: [{ name: city }], result: Customer }"
			print "    - { name: twice, kind: function, parameters: [{ name: n, type: integer }], returns: integer }"; next }
		/^    - name: default/ && !done { print; done = 1; print "      procedures:"
			print "        - { name: countCustomers, mapping: count_customers, parameters: [{ name: city, mapping: p_city }, { name: total, mapping: p_total }] }"
			print "        - { name: customersOf, mapping: customers_of, parameters: [{ name: city, mapping: p_city }] }"
			print "        - { name: twice, mapping: twice }"; next }
		{ print }' "$yaml" > "$yaml.tmp"
	cat >> "$yaml.tmp" <<'YAML'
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
	mv "$yaml.tmp" "$yaml"
	docker compose down -v > /dev/null 2>&1
	docker compose up -d --wait postgres > /dev/null 2>&1
	docker compose up -d data-gateway > /dev/null 2>&1
	for _ in $(seq 1 60); do
		curl -sf http://127.0.0.1:19493/health > /dev/null && break
		sleep 1
	done
	curl -sf http://127.0.0.1:19493/health > /dev/null || { docker compose logs data-gateway | tail -20; exit 1; }
	[ -n "${ONLY:-}" ] && out=/tmp/support.json || out="$here/support-$jpa.json"
	maven -Djpa="$jpa" -Dleft.out="$left" exec:java -Dexec.args="$jpa $out" || status=1
done
exit $status
