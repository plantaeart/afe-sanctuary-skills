#!/usr/bin/env bash
# Tests of art.sh tileset (atlas, .tres loaded by Godot, determinism, --check), of art.sh --outdated and its record, and of the verify gate's art step.
# Skips what needs Pillow, godot or the 3D tools when they are absent.
# shellcheck disable=SC2015 # `ok` never fails
set -uo pipefail
export PYTHONDONTWRITEBYTECODE=1
python3 -c "import PIL, numpy" 2>/dev/null || { echo "skip art tests: python3 with Pillow and NumPy not found"; exit 0; } # guard-ok: test fixture on a throwaway folder
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
arts() { bash "$here/art.sh" "$@"; }
verify=$here/../../afe-godot-verify/scripts/verify.sh
godot=${GODOT:-godot}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT # rm-ok: mktemp dir
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }
expect() { local label=$1; shift; if "$@" >"$tmp/out" 2>&1; then ok "$label"; else bad "$label"; cat "$tmp/out"; fi; }
refuse() { local label=$1 re=$2; shift 2; if "$@" >"$tmp/out" 2>&1; then bad "$label (passed)"; elif grep -q -E "$re" "$tmp/out"; then ok "$label"; else bad "$label (wrong message)"; cat "$tmp/out"; fi; }

game=$tmp/game
mkdir -p "$game"
printf 'config_version=5\n[application]\nconfig/name="t"\n' >"$game/project.godot"
cat >"$tmp/ground.tileset.json" <<'J'
{"tile_size": 4, "columns": 2, "palette": {"g": "#38b764", "d": "#566c86"},
 "tiles": {"grass": ["gggg", "gggg", "gggg", "gggg"], "dirt": ["dddd", "d..d", "d..d", "dddd"], "mix": ["gdgd", "dgdg", "gdgd", "dgdg"]}}
J

expect "tileset renders" arts tileset "$game" "$tmp/ground.tileset.json"
python3 - "$game" <<'P' && ok "atlas is 2 columns x 2 rows of 4px tiles" || bad "atlas size"
import sys
from PIL import Image
assert Image.open(sys.argv[1] + "/assets/tiles/ground.png").size == (8, 8)
P
[ -f "$game/assets/source/ground.tileset.json" ] && ok "source kept" || bad "source kept"
cp "$game/assets/tiles/ground.png" "$tmp/a.png"; cp "$game/assets/tiles/ground.tres" "$tmp/a.tres"
arts tileset "$game" "$tmp/ground.tileset.json" >/dev/null
cmp -s "$tmp/a.png" "$game/assets/tiles/ground.png" && cmp -s "$tmp/a.tres" "$game/assets/tiles/ground.tres" && ok "tileset is deterministic" || bad "tileset is deterministic"
expect "tileset --check passes" arts tileset "$game" "$game/assets/source/ground.tileset.json" --check

bad_spec() { sed "$1" "$tmp/ground.tileset.json" >"$tmp/bad.tileset.json"; }
bad_spec 's/"dddd", "d..d", "d..d", "dddd"/"dddd", "d..d", "d..d"/'
refuse "a short tile is refused" "tile 'dirt'.*is 4x3, tile_size is 4" arts tileset "$game" "$tmp/bad.tileset.json"
bad_spec 's/"gggg", "gggg", "gggg", "gggg"/"gggg", "gggg", "ggxg", "gggg"/'
refuse "an unknown character is refused" "tile 'grass' row 2 col 2: 'x'" arts tileset "$game" "$tmp/bad.tileset.json"

if command -v "$godot" >/dev/null 2>&1; then
	"$godot" --headless --path "$game" --import >"$tmp/import.log" 2>&1
	cat >"$tmp/load.gd" <<'G'
extends SceneTree
func _init() -> void:
	var ts: TileSet = load("res://assets/tiles/ground.tres")
	var src: TileSetAtlasSource = ts.get_source(0)
	print("TILESET %s %d %s %s %s" % [ts.tile_size, src.get_tiles_count(), src.texture.get_size(), src.has_tile(Vector2i(0, 1)), src.has_tile(Vector2i(1, 1))])
	quit()
G
	"$godot" --headless --path "$game" --script "$tmp/load.gd" 2>&1 | grep '^TILESET' >"$tmp/out"
	[ "$(cat "$tmp/out")" = "TILESET (4, 4) 3 (8.0, 8.0) true false" ] && ok "godot loads the .tres: 3 tiles, 4px, atlas 8x8" || { bad "godot loads the .tres"; cat "$tmp/out"; }
else
	echo "skip godot tests: godot not found"
fi

# --outdated: what is made again, what is left alone, by content and not by date
echo "--- outdated"
g="$tmp/my game" src="$tmp/my game/assets/source" spr="$tmp/my game/assets/sprites" lock="$tmp/my game/assets/source/art.lock"
# outdated <label> <exit code> <regex of the output, '' for any> [args]: a run of --outdated on the game with a space in its path
outdated() {
	local label=$1 want=$2 re=$3 code; shift 3
	arts --outdated "$g" "$@" >"$tmp/out" 2>&1; code=$?
	if [ "$code" = "$want" ] && grep -q -E "$re" "$tmp/out"; then ok "$label"; else bad "$label (exit $code)"; cat "$tmp/out"; fi
}
says() { if grep -q -E "$2" "$tmp/out"; then ok "$1"; else bad "$1"; cat "$tmp/out"; fi; }
shot() { (cd "$g" && find . -type f -exec md5sum {} + | sort -k2; find . -printf '%p %T@\n' | sort) >"$1"; }
same() { local label=$1; shift; if cmp -s "$@"; then ok "$label"; else bad "$label"; fi; }
differ() { local label=$1; shift; if cmp -s "$@"; then bad "$label"; else ok "$label"; fi; }
paint() { python3 -c 'import sys # guard-ok: test fixture on a throwaway folder
from PIL import Image
i=Image.open(sys.argv[1]).convert("RGBA"); i.putpixel((0,0),(1,2,3,255)); i.save(sys.argv[1])' "$1"; }
mkdir -p "$g"; cp "$game/project.godot" "$g/"
echo '{"palette": {"k": "#1a1c2c"}, "animations": {"idle": [["k."]], "run": [["kk"]]}}' >"$tmp/hero.json"
echo '{"tempo": 240, "beats_per_bar": 1, "bars": 1, "tracks": [{"wave": "square", "notes": [["C4", 1]]}]}' >"$tmp/theme.json"
arts sprite "$g" "$tmp/hero.json" >/dev/null
arts tileset "$g" "$tmp/ground.tileset.json" >/dev/null
arts music "$g" "$tmp/theme.json" theme.wav >/dev/null
expect "the record names every output" python3 - "$lock" <<'P'
import json, sys
r = json.load(open(sys.argv[1]))["specs"]
assert list(r) == ["ground.tileset.json", "hero.json", "theme.music.json"], list(r)
assert list(r["hero.json"]["outputs"]) == ["assets/sprites/hero_idle.png", "assets/sprites/hero_run.png"]
assert list(r["ground.tileset.json"]["outputs"]) == ["assets/tiles/ground.png", "assets/tiles/ground.tres"]
assert r["theme.music.json"]["kind"] == "music" and list(r["theme.music.json"]["outputs"]) == ["assets/audio/music/theme.wav"]
P
outdated "nothing to do after a fresh render" 0 '^art: 3 up to date$'
touch -d '2030-01-01' "$src"/*.json; touch -d '2001-01-01' "$spr"/*.png
shot "$tmp/before"; outdated "newer dates alone change nothing" 0 '^art: 3 up to date$'; shot "$tmp/after"; same "no byte and no date moved" "$tmp/before" "$tmp/after"

cp "$spr/hero_idle.png" "$tmp/idle.old"
sed -i 's/1a1c2c/38b764/' "$src/hero.json"; sed -i 's/C4/E4/' "$src/theme.music.json"; touch -d '2001-01-01' "$src"/*.json
shot "$tmp/before"; outdated "--dry-run says what would be made" 1 '^art: 2 to make again, 1 up to date$' --dry-run; shot "$tmp/after"; same "--dry-run writes nothing" "$tmp/before" "$tmp/after"
outdated "edited specs are made again, an old date or not" 0 '^art: 2 made again, 1 up to date$'
differ "the sheet follows its spec" "$tmp/idle.old" "$spr/hero_idle.png"
expect "the sheets are what the spec renders to" python3 "$here/sprite.py" "$src/hero.json" "$spr" --check
outdated "the second run has nothing to do" 0 '^art: 3 up to date$'

rm "$spr/hero_run.png" "$g/assets/tiles/ground.tres"
outdated "a missing output is made again" 0 '^art: 2 made again, 1 up to date$'
[ -f "$spr/hero_run.png" ] && [ -f "$g/assets/tiles/ground.tres" ] && ok "both files are back" || bad "both files are back"

paint "$spr/hero_idle.png"; cp "$spr/hero_idle.png" "$tmp/hand.png"
outdated "a retouched sheet with an unchanged spec is up to date" 0 '^art: 3 up to date$'
rm "$spr/hero_run.png"; outdated "a missing sheet next to a retouched one is made again" 0 '^art: 1 made again'
same "the retouched one is kept" "$tmp/hand.png" "$spr/hero_idle.png"
sed -i 's/38b764/ff0000/' "$src/hero.json"; sed -i 's/38b764/00ff00/' "$src/ground.tileset.json"
cp "$lock" "$tmp/lock.old"; cp "$spr/hero_run.png" "$tmp/run.old"
outdated "a retouched sheet with a changed spec is named, with the command to force it" 1 "^left .*hero_idle.png .*by hand.*just art sprite '.*my game' '.*my game/assets/source/hero.json'"
says "the others are still made" '^art: 1 made again, 1 left alone, 1 up to date$'
same "the retouched sheet is untouched, byte for byte" "$tmp/hand.png" "$spr/hero_idle.png"
same "its sister sheet waits with it" "$tmp/run.old" "$spr/hero_run.png"
outdated "it is named again until someone decides" 1 '^art: 1 left alone, 2 up to date$'
arts sprite "$g" "$src/hero.json" >/dev/null; outdated "the normal command forces it" 0 '^art: 3 up to date$'

echo '{"palette": {"k": "#ff0000"}, "animations": {"idle": [["kk"]]}}' >"$src/hero.json"; cp "$spr/hero_run.png" "$tmp/run.old"
outdated "an animation gone from the spec names its old sheet" 0 '^old .*assets/sprites/hero_run.png'
same "the old sheet is not deleted" "$tmp/run.old" "$spr/hero_run.png"
rm "$spr/hero_run.png"

echo '{"palette": {"k": "#ff0000"}, "animations": {"idle": [["k?"]]}}' >"$src/hero.json"; sed -i 's/00ff00/0000ff/' "$src/ground.tileset.json"
outdated "a broken spec is named" 1 "^failed .*hero.json: sprite: idle frame 0 row 0 col 1: '\?' is not in the palette"
says "and does not stop the others" '^art: 1 made again, 1 failed, 1 up to date$'
echo '{"palette' >"$src/hero.json"; outdated "a spec cut short is named too" 1 '^failed .*hero.json: sprite: '
echo '{"palette": {"k": "#ff0000"}, "animations": {"idle": [["kk"]]}}' >"$src/hero.json"

# a game made before there was a record
arts --outdated "$g" >/dev/null; rm "$lock"; touch -d '2030-01-01' "$src"/*.json
shot "$tmp/before"; outdated "no record, same content: nothing to make (dry run)" 0 '^art: 3 up to date$' --dry-run; shot "$tmp/after"; same "a dry run writes no record" "$tmp/before" "$tmp/after"
python3 -c 'import sys # guard-ok: test fixture on a throwaway folder
from PIL import Image
Image.open(sys.argv[1]).save(sys.argv[1], compress_level=0)' "$spr/hero_idle.png"; cp "$spr/hero_idle.png" "$tmp/packed.png"
outdated "no record, same content: only the record is written" 0 '^art: 3 up to date \(3 recorded for the first time\)$'
same "a sheet with the same pixels in other bytes is kept" "$tmp/packed.png" "$spr/hero_idle.png"
[ -f "$lock" ] && ok "the record is there" || bad "the record is there"
rm "$lock"; sed -i 's/ff0000/00ffff/' "$src/hero.json"
outdated "no record, other content: named with the command, not overwritten" 1 '^left .*hero_idle.png .*no record.*just art sprite'
same "the sheet without a record is untouched" "$tmp/packed.png" "$spr/hero_idle.png"
arts sprite "$g" "$src/hero.json" >/dev/null

# a damaged record
printf '<<<<<<< HEAD\n{' >"$lock"; cp "$lock" "$tmp/damaged"; touch -d '2030-01-01' "$src/hero.json"
outdated "a damaged record is named" 1 'art.lock cannot be read'
same "and never rewritten by --outdated" "$tmp/damaged" "$lock"
arts sprite "$g" "$src/hero.json" >"$tmp/out" 2>&1 && grep -q 'art.lock cannot be read' "$tmp/out" && ok "a normal render still works and says so" || { bad "a normal render with a damaged record"; cat "$tmp/out"; }
same "and never rewritten by a normal render" "$tmp/damaged" "$lock"
rm "$lock"

refuse "no game is a usage error" 'usage: art.sh --outdated' arts --outdated
arts --outdated "$tmp" >/dev/null 2>&1; [ $? = 2 ] && ok "a folder that is no game exits 2" || bad "a folder that is no game exits 2"
outdated "an unknown option exits 2" 2 'usage: art.sh --outdated' --nope

if [ ! -d "$here/../../../../.cache/jsfxr/node_modules/jsfxr" ] && [ -z "${JSFXR_MJS:-}" ]; then
	echo "skip sound effect tests: jsfxr is not installed"
else
	sfx=$g/assets/audio/sfx
	arts sfx "$g" pickupCoin coin.wav --seed 3 >/dev/null; arts sfx "$g" jump hop.ogg >/dev/null; cp "$sfx/coin.wav" "$tmp/coin.old"
	echo '{"preset": "pickupCoin", "seed": 4}' >"$src/coin.sfx.json"
	outdated "a sound follows the preset and seed of its spec" 0 '^made .*coin.sfx.json: assets/audio/sfx/coin.wav'
	node "$here/sfx.mjs" pickupCoin "$tmp/coin.want.wav" --seed 4 >/dev/null
	same "it is that seed, not a new one" "$tmp/coin.want.wav" "$sfx/coin.wav"
	rm "$lock"; outdated "an .ogg made before the record is recognised by its sound" 0 'recorded for the first time'
	printf x >>"$sfx/coin.wav"; echo '{"preset": "pickupCoin", "seed": 5}' >"$src/coin.sfx.json"
	outdated "a retouched sound is named with its own command" 1 "^left .*just art sfx '.*my game' pickupCoin coin.wav --seed 5"
fi

# the gate's art step
echo "--- gate"
if [ ! -d "$here/../../../../.cache/model/node_modules/three" ] && [ -z "${MODEL_NODE_MODULES:-}" ]; then
	echo "skip model gate tests: three.js is not installed"
elif ! command -v "$godot" >/dev/null 2>&1; then
	echo "skip model gate tests: godot not found"
else
	cat >"$tmp/crate.model.json" <<'J'
{"parts": [{"name": "Body", "shape": "box"}], "clips": {"spin": {"loop": true, "tracks": [{"part": "Body", "property": "rotation", "times": [0, 1], "values": [[0, 0, 0], [0, 360, 0]]}]}}}
J
	expect "model renders" arts model "$game" "$tmp/crate.model.json"
	sed -i 's/"box"/"sphere"/' "$game/assets/source/crate.model.json"
	expect "an edited model is made again" arts --outdated "$game"
	expect "the model is what its spec renders to" arts model "$game" "$game/assets/source/crate.model.json" --check
	arts model "$game" "$tmp/crate.model.json" >/dev/null
	expect "the kept spec is not newer than the model" test ! "$game/assets/source/crate.model.json" -nt "$game/assets/models/crate.glb"
	expect "model --check passes" arts model "$game" "$tmp/crate.model.json" --check
	"$godot" --headless --path "$game" --import >/dev/null 2>&1
	expect "gate art step passes" bash "$verify" "$game" --only art
	cp "$game/assets/tiles/ground.png" "$tmp/ground.keep"
	python3 -c " # guard-ok: test fixture on a throwaway folder
from PIL import Image
p='$game/assets/tiles/ground.png'
i=Image.open(p).convert('RGBA'); i.putpixel((0,0),(255,0,0,255)); i.save(p)"
	refuse "gate fails on an altered atlas" "ground.png is not what" bash "$verify" "$game" --only art
	cp "$tmp/ground.keep" "$game/assets/tiles/ground.png"
	cp "$game/assets/models/crate.glb" "$tmp/crate.keep"
	printf x >>"$game/assets/models/crate.glb"
	refuse "gate fails on an altered model" "crate.glb is not what" bash "$verify" "$game" --only art
	cp "$tmp/crate.keep" "$game/assets/models/crate.glb"
	expect "gate passes again" bash "$verify" "$game" --only art
	# a glb without a mesh: an empty node
	MODS=${MODEL_NODE_MODULES:-$here/../../../../.cache/model/node_modules}
	node --input-type=module -e "
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
const { Document, NodeIO } = await import(pathToFileURL('${MODS}/@gltf-transform/core/dist/index.js').href);
const d = new Document(); d.createScene('s').addChild(d.createNode('Empty'));
writeFileSync('$game/assets/models/empty.glb', await new NodeIO().writeBinary(d));" || bad "empty.glb could not be written"
	[ -f "$game/assets/models/empty.glb" ] || bad "empty.glb is missing"
	rm "$game/assets/source/crate.model.json"
	"$godot" --headless --path "$game" --import >/dev/null 2>&1
	refuse "gate fails on a model without a mesh" "empty.glb has no MeshInstance3D" bash "$verify" "$game" --only art
fi
[ "$fails" = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
