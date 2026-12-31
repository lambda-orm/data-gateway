#!/usr/bin/env bash
# The lab with its variables and its configuration out of it: in the vault of the labs and in a repository (DEPLOY.md)
#   ./vault.sh build     the gateway and the IDE, from the source of this branch
#   ./vault.sh up        the vault, Postgres, the gateway and the IDE
#   ./vault.sh restart   the gateway: it reads the vault and the repository again
#   ./vault.sh logs      the ones of the gateway
#   ./vault.sh stop      the gateway and the IDE
set -euo pipefail
cd "$(dirname "$0")"
root="$(cd ../.. && pwd)"
compose() { docker compose -f compose.yaml -f compose.vault.yaml -p lambdaorm-tpch --profile ide "$@"; }
case "${1:-}" in
build)
	(cd "$root/packages/data-gateway" && CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}" CARGO_PROFILE_DEV_DEBUG=0 nice cargo build --locked --bin data-gateway)
	context="$(mktemp -d)"
	trap 'rm -rf "$context"' EXIT
	strip -o "$context/data-gateway" "$root/packages/data-gateway/target/debug/data-gateway"
	docker build -q -f gateway.Dockerfile -t "${DATA_GATEWAY_IMAGE:-lambdaorm-lab/data-gateway:tpch}" "$context"
	(cd "$root/packages/ui" && npm run build --silent)
	(cd "$root/packages/ide" && npm run build --silent)
	;;
up)
	../vault/vault.py up
	# as it is, whatever checkout started it
	compose up -d --no-recreate --wait postgres
	compose up -d --no-deps --wait data-gateway
	compose up -d --no-deps data-gateway-ide
	;;
restart) compose up -d --no-deps --force-recreate --wait data-gateway ;;
logs) compose logs -f data-gateway ;;
stop) compose stop data-gateway data-gateway-ide ;;
*) sed -n '2,7s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
