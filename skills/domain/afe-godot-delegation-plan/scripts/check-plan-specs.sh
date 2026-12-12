#!/usr/bin/env bash
# Checks the draft specs of a delegation plan (plans/<feature>/specs/<type dir>/S-GOD-*.md) with the real spec checker, as
# if they were `approved` (every rule covered, every acceptance item names a test). The drafts are copied into specs/ for
# the check and always removed after; a code that already exists in specs/ is refused (it is taken: renumber).
# Usage: check-plan-specs.sh <game> plans/<feature>
set -euo pipefail

game=${1:?usage: check-plan-specs.sh <game> plans/<feature>}
plan=${2:?usage: check-plan-specs.sh <game> plans/<feature>}
src="$game/$plan/specs"
[ -d "$src" ] || { echo "no $src folder" >&2; exit 2; }
skills=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
spec=$skills/afe-godot-spec/scripts/spec.ts
[ -f "$spec" ] || { echo "the afe-godot-spec skill is missing: install it next to afe-godot-delegation-plan" >&2; exit 2; }
copied=()
cleanup() {
	for f in "${copied[@]}"; do rm -f "$game/specs/$f"; done
	copied=()
}
# Also called explicitly before each exit: some shells skip EXIT traps.
trap cleanup EXIT INT TERM
while IFS= read -r f; do
	rel=${f#"$src"/}
	if [ -e "$game/specs/$rel" ]; then cleanup; echo "taken: specs/$rel exists, renumber the draft" >&2; exit 1; fi
	mkdir -p "$game/specs/$(dirname "$rel")"
	sed 's/^status: draft$/status: approved/' "$f" >"$game/specs/$rel"
	copied+=("$rel")
done < <(find "$src" -name 'S-GOD-*.md' | sort)
echo "checking ${#copied[@]} draft specs as approved"
# stale-index is expected: the drafts are not in INDEX.md yet.
out=$(node "$spec" --root "$game" check 2>&1 || true)
cleanup
problems=$(printf '%s\n' "$out" | grep -E '^specs/' | grep -v 'stale-index' || true)
# The checker always ends with `spec check: ok` or `spec check: N problems`; anything else is a crash, never a PASS.
if ! printf '%s\n' "$out" | grep -qE '^spec check: (ok|[0-9]+ problems?)'; then
	printf '%s\n' "$out"
	echo "FAIL (checker did not finish)"
	exit 1
fi
[ -z "$problems" ] || {
	printf '%s\n' "$problems"
	echo "FAIL"
	exit 1
}
echo "PASS"
