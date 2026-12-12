#!/usr/bin/env bash
# Bump the version of a Godot game (config/version in project.godot) and release CHANGELOG.md's Unreleased notes.
# Usage: bump.sh <major|minor|patch|fix> [game]   (fix = patch; default game: the current folder). Never commits or tags.
set -euo pipefail

level="${1:?usage: bump.sh <major|minor|patch|fix> [game]}"
game=${2:-.}
case "$level" in
major | minor | patch) ;;
fix) level="patch" ;;
*) echo "usage: bump.sh <major|minor|patch|fix> [game]" >&2; exit 2 ;;
esac

project=$game/project.godot
changelog=$game/CHANGELOG.md
unreleased='## [Unreleased]'
[ -f "$project" ] || { echo "FAIL: no project.godot in $game: run this on a game" >&2; exit 1; }
[ -f "$changelog" ] || { echo "FAIL: no CHANGELOG.md in $game" >&2; exit 1; }
grep -qxF "$unreleased" "$changelog" || { echo "FAIL: no '$unreleased' heading in $changelog" >&2; exit 1; }
# Entries between the Unreleased heading and the next release heading.
notes=$(awk -v h="$unreleased" '$0 == h { on = 1; next } on && /^## / { exit } on && /^- / { n++ } END { print n + 0 }' "$changelog")
[ "$notes" -gt 0 ] || { echo "FAIL: nothing under '$unreleased' in $changelog; add the changes first" >&2; exit 1; }

# The version of [application] in project.godot; a project that has none starts from 0.0.0.
before=$(awk '/^\[/ { app = ($0 == "[application]") } app && /^config\/version=/ { sub(/^config\/version="/, ""); sub(/"$/, ""); print; exit }' "$project")
before=${before:-0.0.0}
after=$(awk -v l="$level" -v v="$before" 'BEGIN { split(v, p, "."); if (l == "major") { p[1]++; p[2] = 0; p[3] = 0 } else if (l == "minor") { p[2]++; p[3] = 0 } else p[3]++; print p[1] "." p[2] "." p[3] }')
awk -v after="$after" '
	/^\[/ { app = ($0 == "[application]") }
	app && /^config\/version=/ { print "config/version=\"" after "\""; found = 1; next }
	{ print }
	app && !found && /^config\/name=/ { print "config/version=\"" after "\""; found = 1 }
' "$project" >"$project.tmp"
mv "$project.tmp" "$project"

# Unreleased notes become the new version's section; a fresh empty Unreleased goes on top.
release="## [$after] - $(date +%F)"
awk -v h="$unreleased" -v r="$release" '$0 == h { print h; print ""; print r; next } { print }' "$changelog" >"$changelog.tmp"
mv "$changelog.tmp" "$changelog"

echo "PASS $before -> $after ($level), $notes changelog entries released"
echo "Next (user): review, then the afe-godot-commit skill with the message \"release: v$after (<highlights>)\""
