#!/bin/sh
# Loads Neon's employees database into the Postgres of the lab, once (PLAN.md §3.5). The same script in Docker
# (compose.yaml) and in Kubernetes (the Job of the chart postgres), in two steps that run in two images:
#   seed.sh download   (curlimages/curl)  downloads the dump to $SEED_DIR and checks its SHA-256
#   seed.sh restore    (postgres:17)      restores it with pg_restore, unless public.lab_seed says it is already there
# employees.sql.gz is not SQL nor gzip despite its name: a pg_dump in the custom format, so pg_restore.
# Environment: SEED_DIR (/seed), SEED_URL, SEED_SHA256 (empty: not checked), and for restore the PG* variables of
# libpq (PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD).
set -eu

SEED_DIR=${SEED_DIR:-/seed}
SEED_URL=${SEED_URL:-https://raw.githubusercontent.com/neondatabase/postgres-sample-dbs/main/employees.sql.gz}
SEED_SHA256=${SEED_SHA256:-bf34eb4aa291bbb64fba291ee54979a40b497cdd749e7f69f9ed037c64af0613}
DUMP="$SEED_DIR/employees.dump"

download() {
	if [ -s "$DUMP" ]; then
		echo "seed: $DUMP already there"
	else
		echo "seed: downloading $SEED_URL"
		curl -fsSL --retry 3 -o "$DUMP.part" "$SEED_URL"
		mv "$DUMP.part" "$DUMP"
	fi
	if [ -n "$SEED_SHA256" ]; then
		echo "$SEED_SHA256  $DUMP" | sha256sum -c -
	fi
}

restore() {
	until pg_isready -q; do echo "seed: waiting for $PGHOST:${PGPORT:-5432}"; sleep 2; done
	if [ "$(psql -XAtc "select to_regclass('public.lab_seed') is not null")" = "t" ]; then
		echo "seed: already loaded ($(psql -XAtc 'select loaded_at from public.lab_seed'))"
		return 0
	fi
	echo "seed: restoring $DUMP"
	pg_restore --no-owner --no-privileges --exit-on-error --single-transaction -d "$PGDATABASE" "$DUMP"
	psql -X -v ON_ERROR_STOP=1 -v sha="$SEED_SHA256" <<-'SQL'
		create table public.lab_seed (loaded_at timestamptz not null default now(), sha256 text);
		insert into public.lab_seed (sha256) values (:'sha');
		analyze;
	SQL
	psql -XAtc "select 'seed: employees ' || count(*) from employees.employee"
}

case "${1:-}" in
	download) download ;;
	restore) restore ;;
	*) echo "usage: seed.sh download|restore" >&2; exit 2 ;;
esac
