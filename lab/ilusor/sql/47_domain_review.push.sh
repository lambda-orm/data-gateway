#!/usr/bin/env bash
# The second step of the review of the domain (README: "La revisión del dominio"), after 47_domain_review.sql:
# `lambdaorm push -s ddl` brings the databases of Ilusor Cloud to workspace/ilusor/lambdaORM.yaml (types and lengths,
# unique keys, indexes and foreign keys), with the connections of data-gateway.config.yaml and the passwords of Ilusor
# Cloud's .env (never printed). One push per source, each in its own transaction; iot_location one entity at a time: a
# change of type of a partitioned table locks each partition and its indexes, and all its tables at once are more locks
# than max_locks_per_transaction. It can be repeated: a push of what is already there does nothing.
#
#   LAMBDAORM=<the lambdaorm CLI, ≥ 0.1.9; default: lambdaorm> sql/47_domain_review.push.sh
set -euo pipefail
LAB=$(cd "$(dirname "$0")/.." && pwd)
ENV_FILE=${ILUSOR_CLOUD_ENV:-$LAB/../../../../../ilusor/dev/profiles/cloud/.env}
[ -f "$ENV_FILE" ] || { echo "no .env of Ilusor Cloud at $ENV_FILE (ILUSOR_CLOUD_ENV)" >&2; exit 1; }
LAMBDAORM=${LAMBDAORM:-lambdaorm}
eval "$(python3 - "$LAB/data-gateway.config.yaml" "$ENV_FILE" <<'PY'
import re, shlex, sys
env = {}
for line in open(sys.argv[2]):
    m = re.match(r"\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$", line.rstrip('\n'))
    if m:
        v = m.group(2).strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'':
            v = v[1:-1]
        env[m.group(1)] = v
for line in open(sys.argv[1]):
    m = re.match(r"\s*(ORM_[A-Z_]+_CNX):\s*'(.*)'\s*$", line)
    if m:
        v = re.sub(r"\$\{(\w+)\}", lambda x: env.get(x.group(1), ''), m.group(2))
        print(f"export {m.group(1)}={shlex.quote(v)}")
PY
)"
cd "$LAB/workspace/ilusor"
push() { "$LAMBDAORM" push -s ddl --allow-destructive "$@"; }
for source in commonOwner iotCatalogOwner crmOwner iamOwner salesOwner perceptionOwner salesDocuments iotLocationDocuments; do
  echo "== $source"
  push --sources "$source"
done
# iot_location: the entities its plan changes, one at a time
plan=$(mktemp -d)
trap 'rm -rf "$plan"' EXIT
"$LAMBDAORM" push -s ddl --sources iotLocationOwner -o "$plan" > /dev/null
# no file when there is nothing to change
tables=$(cat "$plan"/*.sql 2>/dev/null | sed -nE 's/^(ALTER TABLE|CREATE INDEX IF NOT EXISTS [a-z0-9_]+ ON) ([a-z0-9_]+).*/\2/p' | sort -u || true)
entities=$(python3 - "$tables" <<'PY'
import sys, yaml
tables = set(sys.argv[1].split())
schema = yaml.safe_load(open('lambdaORM.yaml'))
mapping = next(m for m in schema['infrastructure']['mappings'] if m['name'] == 'iotLocation')
print(' '.join(e['name'] for e in mapping['entities'] if e.get('mapping') in tables))
PY
)
for entity in $entities; do
  echo "== iotLocationOwner $entity"
  push --sources iotLocationOwner --entities "$entity"
done
echo "== fetch (only the tables of the migration tools differ: SchemaMigrations, AlembicVersions)"
"$LAMBDAORM" fetch -s ddl || true
