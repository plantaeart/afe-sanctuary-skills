#!/usr/bin/env bash
# Pictures of a scene to open and check: runs it for a moment and writes <game>/test-results/<subject>/<scene>.png; prints `SHOT <file>`.
# Usage: shot.sh <game> [scene] [--overview] [--to subject] [--wait seconds]   (scene: a path in the game, default its main scene; wait:
#   default 0.5)
# --to: what the pictures are about, the folder they go to (default: shots), a plain name such as level-1.
# --overview: then a second picture, <scene>-overview.png: the whole scene from above at an angle (2D: zoomed out), fitted to
#   the frame, without the HUD. A scene that draws nothing has none: a NOTE says so.
# Exit codes and the display it draws in: play.sh. For a picture after some input, use a `screenshot` step of play.sh.
set -uo pipefail
usage() { echo "usage: shot.sh <game> [scene] [--overview] [--to subject] [--wait seconds]" >&2; exit 2; }
game=${1:-}
[ -f "$game/project.godot" ] || usage
shift
scene='' wait=0.5 overview='' to=shots
while [ $# -gt 0 ]; do
	case "$1" in
	--overview) overview=1; shift ;;
	--to) to=${2:-}; shift 2 || usage ;;
	--wait) wait=${2:-}; shift 2 || usage ;;
	-*) usage ;;
	*) [ -z "$scene" ] || usage; scene=${1#res://}; shift ;;
	esac
done
[[ $wait =~ ^[0-9]+([.][0-9]+)?$ ]] || usage
field='' name=main
if [ -n "$scene" ]; then
	[ -f "$game/$scene" ] || { echo "FAIL no scene $scene in $game" >&2; exit 2; }
	[[ $scene != *[\"\\]* ]] || usage
	field="\"scene\": \"res://$scene\", "
	name=$(basename "$scene" .tscn)
fi
script=$(mktemp)
trap 'rm -f "$script"' EXIT
[ -z "$overview" ] || overview=", {\"overview\": \"$name-overview\"}"
printf '{%s"steps": [{"wait": %s}, {"screenshot": "%s"}%s]}' "$field" "$wait" "$name" "$overview" >"$script"
out=$(bash "$(dirname "${BASH_SOURCE[0]}")/play.sh" "$game" "$script" --window --to "$to")
code=$?
grep -v '^PLAYTEST' <<<"$out"
[ "$code" -eq 0 ] || exit "$code"
grep -q '^SHOT' <<<"$out" || { echo "FAIL no picture was written"; exit 1; }
