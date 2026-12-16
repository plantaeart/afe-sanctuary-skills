#!/usr/bin/env bash
# Checks the draft specs of a delegation plan (<plan>/specs/**/*.md) with the real spec checker (the afe-spec skill's
# tool), as if they were `approved`: every rule covered, every acceptance item naming a test. The drafts are copied into
# the project's specs/ for the check and always removed after; a spec file that already exists there is refused (its
# code is taken: renumber). Nothing else is touched.
# Usage: check-plan-specs.sh <plan folder> [--root <project>]      (default root: the git root of the current folder)
set -euo pipefail

plan=${1:-}
[ -n "$plan" ] || { echo "usage: check-plan-specs.sh <plan folder> [--root <project>]" >&2; exit 2; }
shift
root=""
while [ $# -gt 0 ]; do
	case "$1" in
	--root) root=${2:-}; shift 2 ;;
	*) echo "usage: check-plan-specs.sh <plan folder> [--root <project>]" >&2; exit 2 ;;
	esac
done
root=$(cd "${root:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}" && pwd -P)
case "$plan" in /*) ;; *) plan=$root/$plan ;; esac
src=$plan/specs
[ -d "$src" ] || { echo "no $src folder" >&2; exit 2; }
skills=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
spec=$skills/afe-spec/scripts/spec.ts
[ -f "$spec" ] || { echo "the afe-spec skill is missing: install it next to afe-delegation-plan" >&2; exit 2; }

copied=()
cleanup() {
	local f
	for f in "${copied[@]}"; do rm -f -- "$root/specs/$f"; done
	copied=()
}
# Also called explicitly before each exit: some shells skip EXIT traps.
trap cleanup EXIT INT TERM
while IFS= read -r f; do
	rel=${f#"$src"/}
	if [ -e "$root/specs/$rel" ]; then cleanup; echo "taken: specs/$rel exists, renumber the draft" >&2; exit 1; fi
	mkdir -p "$root/specs/$(dirname "$rel")"
	sed 's/^status: draft$/status: approved/' "$f" >"$root/specs/$rel"
	copied+=("$rel")
done < <(find "$src" -name '*.md' | sort)
echo "checking ${#copied[@]} draft specs as approved"
# stale-index is expected: the drafts are not in INDEX.md yet.
out=$(node "$spec" --root "$root" check 2>&1 || true)
cleanup
problems=$(printf '%s\n' "$out" | grep -E '^specs/' | grep -v 'stale-index' || true)
# The checker always ends with `spec check: ok ...` or `spec check: N problems`; anything else is a crash, never a PASS.
if ! printf '%s\n' "$out" | grep -qE '^spec check: (ok|[0-9]+ problems?)'; then
	printf '%s\n' "$out"
	echo "FAIL (checker did not finish)"
	exit 1
fi
if [ -n "$problems" ]; then
	printf '%s\n' "$problems"
	echo "FAIL"
	exit 1
fi
echo "PASS"
