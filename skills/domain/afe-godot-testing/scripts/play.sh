#!/usr/bin/env bash
# Plays a scripted session of a game headless and reports PASS or FAIL per check (see playtest.gd for the script format).
# Usage: play.sh <game> <script.json> [--window] [--out dir]   (game: the folder of project.godot; GODOT overrides the binary)
# --window: draws, so `screenshot` steps write their PNG. In a virtual display (xvfb-run) when there is one, so nothing
#   opens on the desktop; else on the display of this machine; with neither it says so and exits 3.
# Exit 0 all checks pass, 1 a check or the game failed, 2 usage, 3 no display. Godot exits 0 on script errors: this reads its output.
set -uo pipefail
game=${1:-}
script=${2:-}
[ -f "$game/project.godot" ] && [ -f "$script" ] || { echo "usage: play.sh <game> <script.json> [--window] [--out dir]" >&2; exit 2; }
shift 2
run=() mode=(--headless)
if [ "${1:-}" = --window ]; then
	shift
	if command -v xvfb-run >/dev/null 2>&1; then
		# Software OpenGL: the one renderer a virtual display always has.
		run=(env -u WAYLAND_DISPLAY xvfb-run -a -s "-screen 0 1920x1080x24")
		mode=(--display-driver x11 --rendering-method gl_compatibility --rendering-driver opengl3 --audio-driver Dummy)
		if grep -Eq '^renderer/rendering_method="(forward_plus|mobile)"' "$game/project.godot"; then
			echo "NOTE drawn with the compatibility renderer, not the game's own: lights and effects can differ"
		fi
	elif [ "$(uname)" != Linux ] || [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
		mode=(--audio-driver Dummy)
	else
		echo "FAIL no display to draw in: install xvfb (xvfb-run), or run this on a machine with a display" >&2
		exit 3
	fi
fi
if [ "${mode[0]}" != --headless ]; then
	# The pictures are not assets of the game: Godot does not import them, git does not list them.
	mkdir -p "$game/test-results"
	touch "$game/test-results/.gdignore"
	[ -f "$game/test-results/.gitignore" ] || echo '*' >"$game/test-results/.gitignore"
fi
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
godot=${GODOT:-godot}
limit=()
command -v timeout >/dev/null 2>&1 && limit=(timeout -k 10 300)
log=$(mktemp)
trap 'rm -f "$log"' EXIT
"${limit[@]}" "${run[@]}" "$godot" "${mode[@]}" --path "$game" -s "$here/playtest.gd" -- "$(realpath "$script")" "$@" >"$log" 2>&1
code=$?
grep -E '^(PASS|FAIL|NOTE|SKIP|SHOT|VALUE|PLAYTEST)' "$log"
if grep -q -E 'SCRIPT ERROR|Parse Error|Failed to load script' "$log"; then
	echo "FAIL the game raised a script error:"
	grep -E -A2 'SCRIPT ERROR|Parse Error|Failed to load script' "$log" | head -12
	exit 1
fi
[ "$code" -eq 0 ] || exit 1
grep -q '^PLAYTEST' "$log" || { echo "FAIL the session did not finish"; exit 1; }
