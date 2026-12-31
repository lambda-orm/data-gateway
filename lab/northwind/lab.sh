#!/usr/bin/env bash
# Northwind with CQRS: written in Oracle, MariaDB and MongoDB, read from PostgreSQL (README.md)
#   ./lab.sh up      the engines and the gateway; the first time, its tables and its data
#   ./lab.sh check   what is written is in insights too
#   ./lab.sh logs    the ones of the gateway
#   ./lab.sh stop    all; what it has stays
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
up)
	dir="${LAB_VAULT_DIR:-$HOME/.config/data-gateway-lab}"
	../vault/vault.py up
	[ -e "$dir/northwind.vault.yaml" ] || install -m 600 northwind.vault.yaml "$dir/"
	../vault/vault.py load northwind
	# only when the image it starts from is newer: a restored lab (../lab.sh) doesn't build
	made() { docker image inspect -f '{{.Created}}' "lambdaorm-lab/data-gateway:$1" 2>/dev/null || true; }
	[[ "$(made oracle)" > "$(made tpch)" ]] || docker compose build data-gateway
	docker compose up -d --wait
	python3 load.py
	;;
check) python3 check.py ;;
logs) docker compose logs -f data-gateway ;;
stop) docker compose stop ;;
*) sed -n '2,6s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
