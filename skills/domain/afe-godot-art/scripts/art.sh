#!/usr/bin/env bash
# Makes the art and the sound of a Godot game from code, into the game's assets/ folder.
# Usage: art.sh <sprite|sfx|music|model|tileset> <game> ... | art.sh --outdated <game> [--dry-run]
#   sprite <game> <spec.json> [--preview file.png --scale N]   one sheet per animation in assets/sprites/
#   sfx    <game> <preset> <name.wav|name.ogg> [--seed N]      assets/audio/sfx/<name>
#   music  <game> <score.json> <name.wav|name.ogg>             assets/audio/music/<name>
#   model   <game> <spec.json> [--check]                       assets/models/<name>.glb (3D model from primitives)
#   tileset <game> <spec.json> [--check]                       assets/tiles/<name>.png atlas + <name>.tres TileSet
#   --outdated <game> [--dry-run]                              makes again every asset whose kept spec was edited (outdated.ts)
# Each run keeps its source in assets/source/ (the spec, the score, the preset and seed) and records there, in art.lock,
# the contents of the spec and of what it made: --outdated compares with it, not with dates.
# The formats are in the header of sprite.py, sfx.mjs and music.py, and in the afe-godot-art skill.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
kind=${1:-}
game=${2:-}
shift 2 2>/dev/null || true
if [ "$kind" = --outdated ]; then
	exec node "$here/outdated.ts" "$game" "$@"
fi
[ -f "$game/project.godot" ] || { echo "art: '$game' is not a Godot game (no project.godot): give the game's folder after the kind" >&2; exit 1; }

# The spec as this run renders it. Its date is the run's start: a kept source carries it, and where there is no record yet
# one newer than its output means "edited since, make it again".
started=$(mktemp)
trap 'rm -f "$started"' EXIT

# keep <file> as assets/source/<name>, the source the verify gate reads
keep() {
	mkdir -p "$game/assets/source"
	[ "$(realpath "$1")" = "$(realpath -m "$game/assets/source/$2")" ] && return
	cp "$1" "$game/assets/source/$2"
	touch -r "$started" "$game/assets/source/$2"
}

# record <kind> <kept spec name> <spec as rendered> [sound name]: the asset is made, so a record that cannot be written only warns
record() {
	node "$here/outdated.ts" --record "$game" "$@" || echo "art: the asset is made, but it could not be recorded" >&2
}

case "$kind" in
sprite)
	[ $# -ge 1 ] || { echo "usage: art.sh sprite <game> <spec.json> [--preview file.png --scale N]" >&2; exit 1; }
	spec=$1
	shift
	cp "$spec" "$started"
	python3 "$here/sprite.py" "$spec" "$game/assets/sprites" "$@"
	case " $* " in *" --check "*) exit ;; esac
	keep "$spec" "$(basename "$spec")"
	record sprite "$(basename "$spec")" "$started"
	;;
sfx)
	[ $# -ge 2 ] || { echo "usage: art.sh sfx <game> <preset> <name.wav|name.ogg> [--seed N]" >&2; exit 1; }
	preset=$1 name=$2
	shift 2
	node "$here/sfx.mjs" "$preset" "$game/assets/audio/sfx/$name" "$@"
	seed=1
	[ "${1:-}" = --seed ] && seed=$2
	mkdir -p "$game/assets/source"
	printf '{"preset": "%s", "seed": %s}\n' "$preset" "$seed" >"$game/assets/source/${name%.*}.sfx.json"
	touch -r "$started" "$game/assets/source/${name%.*}.sfx.json"
	record sfx "${name%.*}.sfx.json" "$game/assets/source/${name%.*}.sfx.json" "$name"
	;;
music)
	[ $# -eq 2 ] || { echo "usage: art.sh music <game> <score.json> <name.wav|name.ogg>" >&2; exit 1; }
	cp "$1" "$started"
	python3 "$here/music.py" "$1" "$game/assets/audio/music/$2"
	keep "$1" "${2%.*}.music.json"
	record music "${2%.*}.music.json" "$started" "$2"
	;;
model)
	[ $# -ge 1 ] || { echo "usage: art.sh model <game> <spec.json> [--check]" >&2; exit 1; }
	spec=$1 name=$(basename "$1" .json)
	name=${name%.model}
	if [ "${2:-}" = --check ]; then node "$here/model.mjs" "$spec" "$game/assets/models/$name.glb" --check; exit; fi
	cp "$spec" "$started"
	node "$here/model.mjs" "$spec" "$game/assets/models/$name.glb"
	keep "$spec" "$name.model.json"
	record model "$name.model.json" "$started"
	;;
tileset)
	[ $# -ge 1 ] || { echo "usage: art.sh tileset <game> <spec.json> [--check]" >&2; exit 1; }
	spec=$1 name=$(basename "$1" .json)
	name=${name%.tileset}
	if [ "${2:-}" = --check ]; then python3 "$here/tileset.py" "$spec" "$game" --check; exit; fi
	cp "$spec" "$started"
	python3 "$here/tileset.py" "$spec" "$game"
	keep "$spec" "$name.tileset.json"
	record tileset "$name.tileset.json" "$started"
	;;
*)
	echo "usage: art.sh <sprite|sfx|music|model|tileset> <game> ... | art.sh --outdated <game> [--dry-run]" >&2
	exit 1
	;;
esac
