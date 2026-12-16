#!/usr/bin/env bash
# Self-check for release-image.sh on throwaway git repositories: the refusals that protect a release (dirty tree, no tag,
# tag not on HEAD, not logged in), the image tags it would push, and the settings it reads. It runs with DRY_RUN=1, so
# no docker is needed. Prints PASS or exits non-zero.
set -uo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
script=$here/release-image.sh
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT

fails=0
out=""
code=0
n=0
# A repository whose only commit holds package.json 1.0.0, tagged v1.0.0.
repo() {
	n=$((n + 1))
	r=$dir/r$n
	mkdir -p "$r"
	git -C "$r" init -q -b main
	git -C "$r" config user.name test
	git -C "$r" config user.email "$(printf '%s@%s' test example.invalid)"
	printf '{\n  "version": "1.0.0"\n}\n' >"$r/package.json"
	git -C "$r" add -A
	git -C "$r" commit -q -m "release: v1.0.0"
	git -C "$r" tag v1.0.0
}
conf() { mkdir -p "$r/.agents"; printf '%s\n' "$1" >"$r/.agents/skills.config.yaml"; git -C "$r" add -A; git -C "$r" commit -q -m "chore: config"; git -C "$r" tag -f v1.0.0 >/dev/null; }
run() {
	code=0
	out=$(cd "$r" && DRY_RUN=1 "$@" bash "$script" 2>&1) || code=$?
}
expect() { [ "$code" -eq "$2" ] || { echo "FAIL: $1 (exit $code, wanted $2)" >&2; printf '%s\n' "$out" | head -5 >&2; fails=$((fails + 1)); }; }
has() { case "$out" in *"$2"*) ;; *) echo "FAIL: $1 (output lacks: $2)" >&2; printf '%s\n' "$out" | head -4 >&2; fails=$((fails + 1)) ;; esac; }
lacks() { case "$out" in *"$2"*) echo "FAIL: $1 (output has: $2)" >&2; fails=$((fails + 1)) ;; esac; }

local_image='release:
  image: localhost:5000/team/app'

# --- the command it would run
repo
conf "$local_image"
run env
expect "a tagged clean tree is ready" 0
has "a builder that can push multi-platform" "docker buildx create --name release-app --driver docker-container --driver-opt network=host"
has "the build" "docker buildx build --builder release-app --platform linux/amd64 -t localhost:5000/team/app:1.0.0 -t localhost:5000/team/app:latest --push ."

conf $'release:\n  image: localhost:5000/team/app\n  platforms: [linux/amd64, linux/arm64]\n  context: docker\n  file: docker/Dockerfile\n  builder: mine'
run env
has "platforms, file and context" "--builder mine --platform linux/amd64,linux/arm64 -t localhost:5000/team/app:1.0.0 -t localhost:5000/team/app:latest -f docker/Dockerfile --push docker"

conf $'release:\n  image: localhost:5000/team/app\n  latest: false'
run env
lacks "latest: false" ":latest"

conf "$local_image"
run env RELEASE_IMAGE=localhost:5000/other/thing RELEASE_PLATFORMS=linux/arm64
has "the environment wins: image" "localhost:5000/other/thing:1.0.0"
has "the environment wins: platforms" "--platform linux/arm64"

# --- latest goes to the newest release tag only; a variant tag is the same version
repo
conf "$local_image"
git -C "$r" tag v2.0.0
run env
lacks "a newer tag exists: no latest" ":latest"
has "the version is still pushed" "app:1.0.0"
repo
conf $'project:\n  tagVariants: { release: "+release" }\nrelease:\n  image: localhost:5000/team/app'
git -C "$r" tag -d v1.0.0 >/dev/null
git -C "$r" tag "v1.0.0+release"
run env
expect "a variant tag counts" 0
has "and is still the newest" "app:latest"

# --- the refusals
repo
run env
expect "no release.image is refused" 2
has "named" "release.image"
conf "$local_image"
printf 'x\n' >"$r/untracked.txt"
run env
expect "a dirty tree is refused" 2
has "why" "not clean"
rm "$r/untracked.txt"
git -C "$r" tag -d v1.0.0 >/dev/null
run env
expect "no tag is refused" 2
has "which tag" "tag v1.0.0 does not exist"
git -C "$r" tag v1.0.0 HEAD~1
run env
expect "a tag that is not HEAD is refused" 2
has "why not" "is not the current commit"
git -C "$r" tag -f v1.0.0 >/dev/null
conf $'release:\n  image: localhost:5000/team/app\n  platform: x'
run env
expect "an unknown key is refused" 2
has "with the allowed keys" "release: unknown key platform (allowed: image, platforms, context, file, builder, latest)"

# --- docker must be logged in to a remote registry; one on this machine needs none
repo
conf $'release:\n  image: ghcr.io/team/app'
mkdir -p "$dir/docker-none" "$dir/docker-in"
printf '{"auths":{}}\n' >"$dir/docker-none/config.json"
printf '{"auths":{"ghcr.io":{"auth":"x"}}}\n' >"$dir/docker-in/config.json"
run env DOCKER_CONFIG="$dir/docker-none"
expect "not logged in is refused" 2
has "says how" "docker login ghcr.io"
run env DOCKER_CONFIG="$dir/docker-in"
expect "logged in passes" 0

[ "$fails" -eq 0 ] || { echo "release-image.test.sh: $fails failure(s)" >&2; exit 1; }
echo "PASS release-image.sh"
