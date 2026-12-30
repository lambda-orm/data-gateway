#!/usr/bin/env bash
# Which clients have a version that isn't in its registry yet: a line <client>=true|false for each (the outputs of
# .github/workflows/clients-release.yml), and what it found on stderr. It only reads.
set -euo pipefail
cd "$(dirname "$0")/.."

# <client> <version> <url> [<text>]: published when the url answers 200 (and has the text); 404 is not published, and
# anything else stops here: a registry that doesn't answer is not a version to publish
check() {
	local client=$1 version=$2 url=$3 text=${4:-} body status unpublished=true
	[ -n "$version" ] || { echo "$client: no version found" >&2; exit 1; }
	body=$(mktemp)
	local auth=()
	# api.github.com allows few requests without a token
	case "$url" in https://api.github.com/*) [ -z "${GITHUB_TOKEN:-}" ] || auth=(-H "Authorization: Bearer $GITHUB_TOKEN") ;; esac
	status=$(curl -sSL "${auth[@]}" --retry 3 --max-time 30 -A lambdaorm-release -o "$body" -w '%{http_code}' "$url")
	case "$status" in
		200) if [ -z "$text" ] || grep -qF -- "$text" "$body"; then unpublished=false; fi ;;
		404) ;;
		*) echo "$client: $url answered $status" >&2; exit 1 ;;
	esac
	rm -f "$body"
	echo "$client $version: $([ $unpublished = true ] && echo 'to publish' || echo 'already published')" >&2
	echo "$client=$unpublished"
}
json_version() { sed -n 's/^	"version": "\(.*\)",$/\1/p' "$1" | head -1; }
toml_version() { sed -n 's/^version = "\(.*\)"$/\1/p' "$1" | head -1; }
# the first <version> of these poms is the project's (they have no parent)
pom_version() { sed -n 's/^  <version>\(.*\)<\/version>$/\1/p' "$1" | head -1; }

github=https://api.github.com/repos/lambda-orm/data-gateway
# Go has no registry: its tag is what publishes it. dgw is published when it has its release, not only its tag
v=$(sed -n 's/^const Version = "\(.*\)"$/\1/p' packages/client-go/client.go)
check go "$v" "$github/git/ref/tags/packages/client-go/v$v"
v=$(json_version packages/cli/package.json)
check cli "$v" "$github/releases/tags/packages/cli/v$v"

central=https://repo1.maven.org/maven2/io/github/lambda-orm

v=$(toml_version packages/client-rust/Cargo.toml)
check rust "$v" https://index.crates.io/la/mb/lambdaorm-data-gateway-client "\"vers\":\"$v\""
v=$(toml_version packages/client-python/pyproject.toml)
check python "$v" "https://pypi.org/pypi/lambdaorm-data-gateway-client/$v/json"
v=$(sed -n 's/.*<Version>\(.*\)<\/Version>.*/\1/p' packages/client-csharp/src/LambdaOrm.DataGateway.Client/LambdaOrm.DataGateway.Client.csproj)
check csharp "$v" https://api.nuget.org/v3-flatcontainer/lambdaorm.datagateway.client/index.json "\"$v\""
v=$(pom_version packages/client-java/pom.xml)
check java "$v" "$central/data-gateway-client/$v/data-gateway-client-$v.pom"
v=$(pom_version packages/client-java/jpa/pom.xml)
check jpa "$v" "$central/data-gateway-jpa-parent/$v/data-gateway-jpa-parent-$v.pom"
