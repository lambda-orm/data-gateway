#!/usr/bin/env bash
# Creates and pushes an annotated tag on the current commit, from a workflow; a tag that exists is left as it is.
#   scripts/tag.sh packages/client-go/v0.15.0
set -euo pipefail
tag=${1:?usage: scripts/tag.sh <tag>}
case "$tag" in */v[0-9]*) ;; *) echo "not a tag of a version: $tag" >&2; exit 1 ;; esac
if git ls-remote --exit-code --tags origin "refs/tags/$tag" > /dev/null; then echo "$tag already exists"; exit 0; fi
git -c user.name="github-actions[bot]" -c user.email="github-actions[bot]@users.noreply.github.com" tag -a "$tag" -m "$tag"
git push origin "refs/tags/$tag"
