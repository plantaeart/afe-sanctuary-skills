#!/usr/bin/env bash
# Deterministic gate of a Godot game: import, scripts, art, lint, unit, scene, e2e. Prints PASS or FAIL per step, stops at
# the first failure and shows its first lines. Exit 1 on a failure, 2 on a usage error.
# Usage: verify.sh [game] [--no-e2e] [--only step[,step...]] [--grep CODE]   (game: the folder of project.godot, default .)
#   --no-e2e   skip the e2e step (the loop between edits)
#   --only     run only these steps: import, scripts, art, lint, unit, scene, e2e
#   --grep     run only the tests whose name contains CODE (unit, scene and e2e), as --grep T-GOD-UNIT-004
# GODOT overrides the godot binary. Needs uvx for the lint step (gdtoolkit) and GUT in the game's addons/gut.
set -uo pipefail

game=.
case "${1:-}" in '' | -*) ;; *) game=$1; shift ;; esac
only=()
grep_name=
while [ $# -gt 0 ]; do
	case $1 in
	--no-e2e) no_e2e=1 ;;
	--only) IFS=, read -r -a only <<<"$2"; shift ;;
	--grep) grep_name=$2; shift ;;
	*) echo "FAIL: unknown option $1" >&2; exit 2 ;;
	esac
	shift
done
[ -f "$game/project.godot" ] || { echo "FAIL: $game has no project.godot" >&2; exit 2; }

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
godot=${GODOT:-godot}
limit=()
command -v timeout >/dev/null 2>&1 && limit=(timeout -k 10 600)
logs=$(mktemp -d)
trap 'find "$logs" -delete' EXIT INT TERM

# Godot exits 0 on a script error and on many engine errors: the gate reads its output.
godot_errors='SCRIPT ERROR|Parse Error|Failed to load script|^ERROR:'

step_import() {
	"${limit[@]}" "$godot" --headless --path "$game" --import
	! grep -q -E "$godot_errors" "$logs/import.log"
}

step_scripts() {
	"${limit[@]}" "$godot" --headless --path "$game" --script "$here/check_scripts.gd"
}

# Every sprite spec in assets/source/ still renders to the sheets in assets/sprites/ (sprite.py --check, from the
# afe-godot-art skill installed next to this one; without it the step has nothing to check).
step_art() {
	local spec failed=0 sprite=$here/../../afe-godot-art/scripts/sprite.py
	if [ ! -f "$sprite" ]; then echo ', afe-godot-art not installed' >"$logs/art.note"; return 0; fi
	for spec in "$game"/assets/source/*.json; do
		{ [ -f "$spec" ] && grep -q '"animations"' "$spec"; } || continue
		python3 "$sprite" "$spec" "$game/assets/sprites" --check || failed=1
	done
	return $failed
}

step_lint() {
	local files
	# Every script of the game, outside the plugins, as paths from the game (how gdlint reports them).
	files=$(cd "$game" && find . -name '*.gd' -not -path './addons/*' -not -path './.*' | sed 's|^\./||')
	if [ -z "$files" ]; then echo ', no scripts yet' >"$logs/lint.note"; return 0; fi
	printf '%s\n' "$files" | (cd "$game" && xargs uvx --from gdtoolkit gdlint) &&
		printf '%s\n' "$files" | (cd "$game" && xargs uvx --from gdtoolkit gdformat --check)
}

# step_tests <step> <folder>: the GUT tests of a kind. A folder that does not exist yet is fine; one that runs nothing is not.
step_tests() {
	local step=$1 folder=$2 tests
	if [ ! -d "$game/$folder" ]; then echo ', no tests yet' >"$logs/$step.note"; return 0; fi
	local args=(-gdir="res://$folder" -gexit)
	local needle=${grep_name//-/_}
	[ -n "$needle" ] && args+=("-gunit_test_name=${needle,,}")
	"${limit[@]}" "$godot" --headless --path "$game" -s addons/gut/gut_cmdln.gd "${args[@]}"
	local code=$?
	if grep -q -E 'Nothing was run|\[GUT ERROR\]' "$logs/$step.log"; then return 1; fi
	tests=$(sed -n 's/^Tests[[:space:]]*//p' "$logs/$step.log" | tail -n 1 | tr -d ' ')
	echo ", ${tests:-0} tests" >"$logs/$step.note"
	return "$code"
}

step_unit() { step_tests unit test/unit; }
step_scene() { step_tests scene test/scene; }
step_e2e() {
	step_tests e2e test/e2e || return 1
	# The smoke run: the main scene for thirty frames, no window.
	"${limit[@]}" "$godot" --headless --path "$game" --quit-after 30
	! grep -q -E "$godot_errors" "$logs/e2e.log"
}

steps=(import scripts art lint unit scene e2e)
if [ ${#only[@]} -gt 0 ]; then
	selected=()
	for step in "${only[@]}"; do
		type "step_$step" >/dev/null 2>&1 || { echo "FAIL: unknown step $step (import, scripts, art, lint, unit, scene, e2e)" >&2; exit 2; }
		selected+=("$step")
	done
	steps=("${selected[@]}")
elif [ "${no_e2e:-0}" = 1 ]; then
	steps=(import scripts art lint unit scene)
fi

began=$SECONDS
for step in "${steps[@]}"; do
	start=$SECONDS
	if "step_$step" >"$logs/$step.log" 2>&1; then
		echo "PASS $step ($((SECONDS - start))s$(cat "$logs/$step.note" 2>/dev/null))"
	else
		echo "FAIL $step ($((SECONDS - start))s)"
		sed 's/\x1b\[[0-9;]*m//g' "$logs/$step.log" |
			grep -E -m 25 'SCRIPT ERROR|Parse Error|ERROR|\[Failed\]|would be|error|Problem|CHECK|Nothing was run' ||
			tail -n 25 "$logs/$step.log"
		trap - EXIT INT TERM
		echo "(full log: $logs/$step.log)"
		exit 1
	fi
done
echo "ALL PASS ($((SECONDS - began))s)"
