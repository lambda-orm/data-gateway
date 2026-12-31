#!/usr/bin/env bash
# The labs of the IDE in http://127.0.0.1:18398, all together: vault, tpch, neondatabase and northwind (README.md)
#   ./lab.sh up                       starts all; what isn't built or created yet, it makes
#   ./lab.sh down                     stops all; what they have stays
#   ./lab.sh status                   what is running
#   ./lab.sh save [--images] [dir]    a copy of everything they have, stopped while it is made; --images: also what is
#                                     needed to start them without building nor downloading
#   ./lab.sh restore <dir>            puts a copy where there is none of this; then, up
set -euo pipefail
cd "$(dirname "$0")"
labs="$PWD"
root="$(cd .. && pwd)"
private="${LAB_VAULT_DIR:-$HOME/.config/data-gateway-lab}"
# before the name of each volume: to try a copy next to the labs
prefix="${LAB_PREFIX:-}"
tools=postgres:17
gateway="${DATA_GATEWAY_IMAGE:-lambdaorm-lab/data-gateway:tpch}"
volumes=(
	lambdaorm-labs-vault_data
	lambdaorm-tpch_{postgres,config-repository-config,config-repository-workspace,config-repository-directory}
	neondatabase-lab_{postgres,seed,branch-config,branch-workspace}
	lambdaorm-northwind_{oracle,mariadb,insights,mongodb,config,workspace}
)
images=(
	"$gateway" lambdaorm-lab/data-gateway:oracle "${VAULT_IMAGE:-hashicorp/vault:latest}" postgres:17 mariadb:11.8 mongo:7.0
	gvenzl/oracle-free:23-slim-faststart node:24-bookworm-slim
)
projects=(lambdaorm-tpch neondatabase-lab lambdaorm-northwind lambdaorm-labs-vault)

fail() { echo "$*" >&2; exit 1; }
there() { docker volume inspect "$1" >/dev/null 2>&1; }
running() { docker ps -q --filter "label=com.docker.compose.project=$1"; }

up() {
	if ! docker image inspect "$gateway" >/dev/null 2>&1 || [ ! -e "$root/packages/ide/dist/index.html" ]; then
		tpch/vault.sh build
	fi
	tpch/vault.sh up
	if there neondatabase-lab_branch-workspace; then
		(cd neondatabase && docker compose -f compose.yaml -f compose.branch.yaml up -d --wait postgres &&
			docker compose -f compose.yaml -f compose.branch.yaml up -d --no-deps --wait data-gateway)
	else
		make -C neondatabase branch-up
	fi
	northwind/lab.sh up
	echo "http://127.0.0.1:18398"
}

# the vault, the last one: the gateways read it
down() {
	local project ids
	# node doesn't end when it is asked to
	ids="$(docker ps -q --filter label=com.docker.compose.project=lambdaorm-tpch --filter label=com.docker.compose.service=data-gateway-ide)"
	[ -z "$ids" ] || docker stop -t 1 "$ids" >/dev/null
	for project in "${projects[@]}"; do
		ids="$(running "$project")"
		# Oracle needs a while to close its files
		[ -z "$ids" ] || docker stop -t 90 $ids >/dev/null
		echo "$project: stopped"
	done
}

status() {
	local project
	for project in "${projects[@]}"; do
		docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.Names}}\t{{.Status}}'
	done
}

pack() { # <volume> <file>
	docker run --rm --network none -v "$1:/from:ro" "$tools" \
		bash -o pipefail -c 'tar -C /from --numeric-owner --xattrs -cf - . | zstd -q -T2 -3' >"$2"
}

unpack() { # <file> <volume>
	docker volume create --label "com.docker.compose.project=${2%%_*}" --label "com.docker.compose.volume=${2#*_}" "$prefix$2" >/dev/null
	docker run --rm -i --network none -v "$prefix$2:/to" "$tools" \
		bash -o pipefail -c 'zstd -q -d | tar -C /to --numeric-owner --xattrs -xpf -' <"$1"
}

# each volume, three at a time; it fails if one does
each() { # <command>
	export copy prefix tools
	export -f pack unpack save_one restore_one
	printf '%s\n' "${volumes[@]}" | xargs -P3 -I{} bash -euo pipefail -c "$1 {}"
}

save_one() { pack "$1" "$copy/volumes/$1.tar.zst" && echo "  $1"; }
restore_one() { unpack "$copy/volumes/$1.tar.zst" "$1" && echo "  $1"; }

save() {
	local with_images=no volume project was=no saved=no
	if [ "${1:-}" = --images ]; then with_images=yes; shift; fi
	final="$(realpath -m "${1:-$HOME/lambdaorm-labs/$(date +%Y%m%d-%H%M%S)}")"
	[ ! -e "$final" ] || fail "$final is already there"
	for volume in "${volumes[@]}"; do there "$volume" || fail "there is no volume $volume: ./lab.sh up makes it"; done
	[ -e "$private/vault.keys.json" ] || fail "$private/vault.keys.json isn't there: without it nobody opens the vault"
	# it has credentials: only its user reads it
	umask 077
	copy="$final.part"
	mkdir -p "$(dirname "$copy")"
	mkdir "$copy" "$copy/volumes"
	for project in "${projects[@]}"; do
		[ -z "$(running "$project")" ] || was=yes
	done
	# they go on if they were running, also when the copy fails
	again() {
		trap - EXIT
		[ "$saved" = yes ] || rm -rf "$copy"
		[ "$was" = no ] || up
	}
	trap again EXIT
	down
	echo "the volumes:"
	each save_one
	tar -C "$private" -cf "$copy/private.tar" .
	saved=yes
	again
	git -C "$root" log -1 --format='%H %s' >"$copy/commit.txt"
	if [ "$with_images" = yes ]; then
		echo "the images"
		docker save "${images[@]}" | zstd -q -T0 -3 >"$copy/images.tar.zst"
		tar -C "$root/packages/ide" -cf "$copy/ide.tar" dist
	fi
	(cd "$copy" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 -P4 -n1 sha256sum >"$final.sums" && mv "$final.sums" SHA256SUMS)
	mv "$copy" "$final"
	echo "$final: $(du -sh "$final" | cut -f1). It has the keys of the vault: keep it private"
}

restore() {
	local volume
	copy="$(realpath "${1:?the folder of the copy}")"
	[ -e "$copy/SHA256SUMS" ] || fail "$copy isn't a copy of ./lab.sh save"
	for volume in "${volumes[@]}"; do
		! there "$prefix$volume" || fail "the volume $prefix$volume is already there, and nothing is replaced: docker volume rm, if it is not needed"
	done
	[ ! -e "$private/vault.keys.json" ] || fail "$private has the keys of another vault: keep it elsewhere"
	(cd "$copy" && sha256sum --quiet -c SHA256SUMS)
	if [ -e "$copy/images.tar.zst" ]; then
		echo "the images"
		zstd -q -d -c "$copy/images.tar.zst" | docker load -q
		[ -e "$root/packages/ide/dist" ] || tar -C "$root/packages/ide" -xf "$copy/ide.tar"
	fi
	echo "the volumes:"
	each restore_one
	(umask 077 && mkdir -p "$private")
	tar -C "$private" -xpf "$copy/private.tar"
	echo "Ready: ./lab.sh up"
}

case "${1:-}" in
up) up ;;
down) down ;;
status) status ;;
save) shift; save "$@" ;;
restore) shift; restore "$@" ;;
*) sed -n '2,8s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
