#!/usr/bin/env bash
# The concurrency lab (README.md).
#   ./lab.sh up [scale]     Postgres and the gateway of an image (LAB_IMAGE), fresh; the tables (lambdaorm push) and the
#                           data of seed.mjs (scale 1 by default)
#   ./lab.sh run [args]     load.mjs with these arguments (node load.mjs --help-less: see its header); the gateway's CPU
#                           and memory are printed at the end
#   ./lab.sh down           stop and remove everything
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

export LAB_IMAGE=${LAB_IMAGE:-flaviorita/data-gateway:latest}
export LAB_UID="${LAB_UID:-$(id -u)}" LAB_GID="${LAB_GID:-$(id -g)}"
URL=http://127.0.0.1:19490
compose () { docker compose "$@"; }

# the CLI of λORM in Rust: the same as the conformance suite (its .cli, the version of λORM of the gateway)
lambdaorm_cli () { (cd ../../packages/conformance && source <(sed -n '/^lambdaorm_cli ()/,/^}/p' conformance.sh) && lambdaorm_cli); }

wait_ready () {
	for _ in $(seq 1 90); do
		curl -sf "$URL/schemas" 2> /dev/null | grep -q '"status":"ready"' && return 0
		sleep 1
	done
	echo 'the schema shop is not ready on the gateway' >&2
	return 1
}

case "${1:-}" in
up)
	compose down -v > /dev/null 2>&1 || true
	rm -rf workspace/shop/orm_state
	compose up -d --wait postgres
	cli=$(lambdaorm_cli)
	cli=$(cd ../../packages/conformance && realpath "$cli")
	SHOP_DB='{"host":"127.0.0.1","port":19432,"user":"shop","password":"shop","database":"shop"}' \
		"$cli" push -w workspace/shop -s default > /dev/null
	compose up -d --wait data-gateway
	wait_ready
	node seed.mjs --scale "${2:-1}"
	echo "the lab is ready on $URL/shop ($LAB_IMAGE)"
	;;
run)
	shift
	container=$(compose ps -q data-gateway)
	[ -n "$container" ] || { echo 'the lab is not up: ./lab.sh up' >&2; exit 1; }
	stats=$(mktemp)
	# the gateway's CPU and memory while the load runs, once a second
	( while sleep 1; do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' "$container" 2> /dev/null; done > "$stats" ) &
	watcher=$!
	status=0
	node load.mjs "$@" || status=$?
	kill "$watcher" 2> /dev/null || true
	awk '{ cpu = $1 + 0; if (cpu > top) top = cpu; mem = $2 } END { if (NR) printf "gateway: CPU up to %.0f%% (100%% = one core), memory at the end %s\n", top, mem }' "$stats"
	rm -f "$stats"
	exit $status
	;;
down)
	compose down -v
	rm -rf workspace/shop/orm_state
	;;
*)
	echo 'usage: ./lab.sh up [scale] | run [args of load.mjs] | down' >&2
	exit 2
	;;
esac
