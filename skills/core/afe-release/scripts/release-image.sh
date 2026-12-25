#!/usr/bin/env bash
# Build and push the container image of the version in the project's manifest: <image>:<version>, plus :latest when it is
# the newest release tag. Run it after the release commit and its tag (skill afe-commit), from that commit, once
# `docker login <registry>` worked. It checks before it builds (a build that takes minutes must not fail at the push):
# a clean tree, the version's tag on HEAD, the newest tags known, docker logged in to the registry.
# Settings, in the `release:` section of .agents/skills.config.yaml (read with node); `project:` gives the manifest,
# the tag prefix and the tag variants (the same section `afe-commit` reads):
#   image      registry/name without a tag, required (RELEASE_IMAGE)
#   platforms  list, default [linux/amd64] (RELEASE_PLATFORMS, comma separated); arm64 on an amd64 machine needs QEMU binfmt
#   context    the build context, default .
#   file       the Dockerfile, default the one in the context
#   builder    the buildx builder to create and use, default release-<name of the image>
#   latest     false: never tag :latest (default true)
# DRY_RUN=1 prints the commands instead of running them. Exit 2 on a refusal.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "FAIL: not a git repository" >&2; exit 2; }

die() { echo "FAIL: $*" >&2; exit 2; }

config_file="${SKILLS_CONFIG:-.agents/skills.config.yaml}"
cfg() { [ -f "$config_file" ] || return 0; node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$here/config-get.ts" "$@"; }
cfg --check project versionFile,tagPrefix,tagVariants,base || exit 2
cfg --check release image,platforms,context,file,builder,latest || exit 2

image="${RELEASE_IMAGE:-$(cfg release.image)}"
[ -n "$image" ] || die "no image to push: set release.image in $config_file (or RELEASE_IMAGE)"
if [ -n "${RELEASE_PLATFORMS:-}" ]; then
  platforms=$RELEASE_PLATFORMS
else
  platforms=$(cfg release.platforms | paste -sd, -)
  platforms=${platforms:-linux/amd64}
fi
context=$(cfg release.context)
context=${context:-.}
dockerfile=$(cfg release.file)
builder=$(cfg release.builder)
builder=${builder:-release-${image##*/}}
latest=$(cfg release.latest)

# --- the version, from the manifest `ship.sh` and `bump.sh` read, and the tags that name it
version_file=$(cfg project.versionFile)
if [ -z "$version_file" ]; then
  for f in package.json Cargo.toml pyproject.toml VERSION project.godot; do
    if [ -f "$f" ]; then version_file=$f; break; fi
  done
fi
[ -n "$version_file" ] && [ -f "$version_file" ] || die "no manifest found: set project.versionFile"
case "${version_file##*/}" in
  *package.json) version=$(sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$version_file" | head -n 1) ;;
  project.godot) version=$(sed -n 's/^config\/version="\([^"]*\)".*/\1/p' "$version_file" | head -n 1) ;;
  VERSION) version=$(tr -d '[:space:]' <"$version_file") ;;
  *) version=$(sed -n 's/^version[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$version_file" | head -n 1) ;;
esac
[ -n "$version" ] || die "no version found in $version_file"
prefix=$(cfg project.tagPrefix)
prefix=${prefix:-v}
suffixes=()
while IFS= read -r line; do [ -z "$line" ] || suffixes+=("${line#*=}"); done < <(cfg project.tagVariants)

# The image is built from the working tree: it must be exactly the tagged release.
[ -z "$(git status --porcelain)" ] || die "the working tree is not clean: the image would not be the release"
tag=""
for candidate in "$prefix$version" ${suffixes[@]+"${suffixes[@]/#/$prefix$version}"}; do
  if git rev-parse -q --verify "refs/tags/$candidate" >/dev/null; then tag=$candidate; break; fi
done
[ -n "$tag" ] || die "tag $prefix$version does not exist: release first (skill afe-commit)"
[ "$(git rev-parse "$tag^{commit}")" = "$(git rev-parse HEAD)" ] || die "tag $tag is not the current commit: check out the release"

# `latest` goes to the newest release tag anywhere: another maintainer's newer tag must be known here first.
if [ -n "$(git remote)" ]; then git fetch --tags --quiet || die "could not fetch the tags from the remote"; fi

# Docker must be logged in to the registry (a credential helper is taken at its word; a registry on this machine needs none).
host=${image%%/*}
case "$host" in
  localhost | localhost:* | 127.0.0.1 | 127.0.0.1:*) ;;
  *)
    node -e ' // guard-ok: reads this projects release settings
      const { readFileSync } = require("fs"), { join } = require("path");
      let c = {};
      try { c = JSON.parse(readFileSync(join(process.env.DOCKER_CONFIG || join(process.env.HOME, ".docker"), "config.json"), "utf8")); } catch {}
      process.exit(c.auths?.[process.argv[1]] || c.credHelpers?.[process.argv[1]] || c.credsStore ? 0 : 1);
    ' "$host" || die "Docker is not logged in to $host: run docker login $host"
    ;;
esac

images=("$image:$version")
if [ "$latest" != false ]; then
  newest=""
  while IFS= read -r t; do
    for s in ${suffixes[@]+"${suffixes[@]}"}; do t=${t%"$s"}; done
    newest=$(printf '%s\n%s\n' "$newest" "$t" | sort -V | tail -n 1)
  done < <(git tag --list "$prefix*")
  [ "$newest" = "$prefix$version" ] && images+=("$image:latest")
fi
tags=()
for i in "${images[@]}"; do tags+=(-t "$i"); done

# A multi-platform push needs a builder that is not the daemon's own; host networking lets it reach a registry on localhost.
create=(docker buildx create --name "$builder" --driver docker-container --driver-opt network=host)
build=(docker buildx build --builder "$builder" --platform "$platforms" "${tags[@]}")
[ -z "$dockerfile" ] || build+=(-f "$dockerfile")
build+=(--push "$context")

if [ -n "${DRY_RUN:-}" ]; then
  echo "${create[*]}"
  echo "${build[*]}"
  exit 0
fi
docker buildx inspect "$builder" >/dev/null 2>&1 || "${create[@]}" >/dev/null
"${build[@]}"
echo "pushed ${images[*]}"
