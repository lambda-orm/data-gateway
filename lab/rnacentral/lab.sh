#!/usr/bin/env bash
# The RNAcentral lab (README.md): lab.sh start [--build] | stop | logs
set -euo pipefail
cd "$(dirname "$0")"
image="${DATA_GATEWAY_IMAGE:-lambdaorm-lab/data-gateway:rnacentral}"
export LAB_UID="${LAB_UID:-$(id -u)}" LAB_GID="${LAB_GID:-$(id -g)}"

wait_for() { # <name> <url>
	for _ in $(seq 120); do
		curl -sf -o /dev/null "$2" && { echo "$1: $2"; return; }
		sleep 1
	done
	echo "$1 doesn't answer on $2: lab.sh logs" >&2
	exit 1
}

case "${1:-}" in
start)
	# without DATA_GATEWAY_IMAGE, the image is the gateway of this repository
	if [ -z "${DATA_GATEWAY_IMAGE:-}" ] && { [ "${2:-}" = --build ] || ! docker image inspect "$image" >/dev/null 2>&1; }; then
		../../packages/data-gateway/scripts/docker-build.sh "$image"
	fi
	docker compose up -d
	wait_for gateway http://127.0.0.1:19890/health
	wait_for IDE http://127.0.0.1:19898/
	;;
stop) docker compose down ;;
logs) docker compose logs -f ;;
*) echo "lab.sh start [--build] | stop | logs" >&2; exit 2 ;;
esac
