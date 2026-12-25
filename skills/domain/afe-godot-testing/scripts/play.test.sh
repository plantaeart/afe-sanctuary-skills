#!/usr/bin/env bash
# Self-test of play.sh: a throwaway game with a player that jumps and moves on input goes through a passing session, a
# failing one, a broken script and a missing node; pictures of a 3D, a 2D and an empty scene with shot.sh.
# Skipped without godot, node, git or Pillow. Usage: bash play.test.sh
set -uo pipefail
for tool in godot node git; do command -v "$tool" >/dev/null 2>&1 || { echo "skip playtest tests: no $tool"; exit 0; }; done
python3 -c 'import PIL' 2>/dev/null || { echo "skip playtest tests: python3 with Pillow not found"; exit 0; } # guard-ok: checks that a module is installed
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT # rm-ok: mktemp dir
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got $2, wanted $3"; fail=1; fi; }

game=$tmp/game
mkdir -p "$game/src" "$game/scenes"
git -C "$tmp" init -q game
echo .godot/ >"$game/.gitignore"
printf '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n' >"$game/scenes/main.tscn"
cat >"$game/project.godot" <<'GODOT'
config_version=5

[application]

config/name="Playtest"
run/main_scene="res://scenes/main.tscn"

[display]

window/size/viewport_width=640
window/size/viewport_height=360
window/size/window_width_override=1280
window/size/window_height_override=720
window/stretch/mode="canvas_items"

[rendering]

renderer/rendering_method="gl_compatibility"
GODOT
cat >"$game/src/player.gd" <<'GD'
extends Node2D

var jumps := 0
var moved := 0.0
var look := Vector2.ZERO
var clicks := 0
var clicked_at := Vector2.ZERO


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		look += event.relative
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT:
		clicks += 1
		clicked_at = event.position
	if event.is_action_pressed("jump"):
		jumps += 1


func _process(delta: float) -> void:
	moved += Input.get_axis("left", "right") * 100.0 * delta
GD
cat >"$game/scenes/play.tscn" <<'TSCN'
[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://src/player.gd" id="1"]

[node name="Root" type="Node2D"]

[node name="Player" type="Node2D" parent="."]
script = ExtResource("1")
TSCN
printf '\n[input]\n\njump={\n"deadzone": 0.2,\n"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":0,"physical_keycode":32,"key_label":0,"unicode":32,"location":0,"echo":false,"script":null)]\n}\nleft={\n"deadzone": 0.2,\n"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":0,"physical_keycode":65,"key_label":0,"unicode":97,"location":0,"echo":false,"script":null)]\n}\nright={\n"deadzone": 0.2,\n"events": [Object(InputEventKey,"resource_local_to_scene":false,"resource_name":"","device":-1,"window_id":0,"alt_pressed":false,"shift_pressed":false,"ctrl_pressed":false,"meta_pressed":false,"pressed":false,"keycode":0,"physical_keycode":68,"key_label":0,"unicode":100,"location":0,"echo":false,"script":null)]\n}\n' >>"$game/project.godot"
godot --headless --path "$game" --import >/dev/null 2>&1

cat >"$tmp/pass.json" <<'JSON'
{"scene": "res://scenes/play.tscn", "steps": [
  {"expect": "Player:jumps", "eq": 0},
  {"key": "SPACE"}, {"frames": 2},
  {"expect": "Player:jumps", "ge": 1},
  {"hold": "right", "for": 0.3},
  {"expect": "Player:moved", "gt": 10},
  {"print": "Player:position"},
  {"screenshot": "after-move"}
]}
JSON
out=$(bash "$here/play.sh" "$game" "$tmp/pass.json" 2>&1); code=$?
check "a passing session exits 0" "$code" 0
check "it counts the checks" "$(grep -c '^PASS' <<<"$out")" 3
check "a screenshot without a window is skipped, not faked" "$(grep -c '^SKIP screenshot' <<<"$out")" 1

# The game draws 640x360 in a 1280x720 window: a real mouse move of 100 px arrives as 50.
cat >"$tmp/mouse.json" <<'JSON'
{"scene": "res://scenes/play.tscn", "steps": [
  {"mouse": [100, -40]}, {"frames": 2},
  {"expect": "Player:look:x", "eq": 50},
  {"expect": "Player:look:y", "eq": -20},
  {"click": "right", "at": [200, 100]}, {"frames": 2},
  {"expect": "Player:clicks", "eq": 1},
  {"expect": "Player:clicked_at:x", "eq": 100},
  {"expect": "Player:clicked_at:y", "eq": 50}
]}
JSON
out=$(bash "$here/play.sh" "$game" "$tmp/mouse.json" 2>&1); code=$?
check "the game receives the mouse motion and the click" "$code $(grep -c '^PASS' <<<"$out")" "0 5"
[ "$code" = 0 ] || echo "$out"

while IFS= read -r step; do
	echo "{\"scene\": \"res://scenes/play.tscn\", \"steps\": [$step, {\"wait\": 0.1}, {\"expect\": \"Player:jumps\", \"eq\": 0}]}" >"$tmp/bad.json"
	out=$(bash "$here/play.sh" "$game" "$tmp/bad.json" 2>&1); code=$?
	check "a step that is not right fails the session, whatever follows: $step" "$code $(grep -c '^FAIL' <<<"$out")" "1 1"
done <<'STEPS'
{"dance": 1}
"jump"
{"mouse": [100]}
{"click": "left", "at": 5}
{"click": "thumb"}
{"wait": "long"}
{"key": "SPACE", "wait": 1}
{"key": "NOPE"}
{"press": "fly"}
{"expect": "Player:jumps"}
{"expect": "Player:jumps", "gt": 5, "eq": 0}
{"overview": "too-early"}
{"screenshot": "../out"}
{"screenshot": "a", "to": "../out"}
{"screenshot": "a", "to": "a/b"}
{"screenshot": "a", "to": ""}
STEPS
for bad in ../out /tmp a/b .hidden 'a b' ''; do
	check "a subject that is no plain name is refused: '$bad'" "$(bash "$here/play.sh" "$game" "$tmp/pass.json" --to "$bad" >/dev/null 2>&1; echo $?) $(bash "$here/shot.sh" "$game" --to "$bad" >/dev/null 2>&1; echo $?)" "2 2"
done

cat >"$game/scenes/red.tscn" <<'TSCN'
[gd_scene format=3]

[node name="Root" type="ColorRect"]
offset_right = 4000.0
offset_bottom = 4000.0
color = Color(1, 0, 0, 1)
TSCN
check "a shot of a scene that is not there is a usage error" "$(bash "$here/shot.sh" "$game" scenes/none.tscn >/dev/null 2>&1; echo $?)" 2
if command -v xvfb-run >/dev/null 2>&1; then
	out=$(bash "$here/shot.sh" "$game" scenes/red.tscn 2>&1); code=$?
	check "a shot of a scene exits 0" "$code" 0
	png=$(sed -n 's/^SHOT //p' <<<"$out")
	check "it is a picture of the scene, not a blank one" "$(python3 -c 'import sys; from PIL import Image; i = Image.open(sys.argv[1]).convert("RGB"); print(i.getpixel((i.width // 2, i.height // 2)))' "$png" 2>&1)" "(255, 0, 0)" # guard-ok: test fixture on a throwaway folder
	check "without --overview there is one picture" "$(grep -c '^SHOT' <<<"$out")" 1

	# seen <picture>: which of the pure colours are in it, and whether what is drawn over the grey spans most of a side
	seen() { python3 - "$1" <<'PY'
import sys
from PIL import Image
image = Image.open(sys.argv[1]).convert("RGB")
near = lambda want: [(x, y) for x in range(0, image.width, 4) for y in range(0, image.height, 4)
                     if all(abs(a - b) < 40 for a, b in zip(image.getpixel((x, y)), want))]
found = {"red": near((255, 0, 0)), "green": near((0, 255, 0)), "blue": near((0, 0, 255))}
points = found["red"] + found["blue"]
span = max((max(p[i] for p in points) - min(p[i] for p in points)) / image.size[i] for i in (0, 1)) if points else 0
print(*[name for name, at in found.items() if at], "large" if span > 0.8 else "small")
PY
	}
	# Two things far apart, one in the player's view, under a green HUD.
	cat >"$game/scenes/world.tscn" <<'TSCN'
[gd_scene load_steps=5 format=3]

[sub_resource type="StandardMaterial3D" id="red"]
shading_mode = 0
albedo_color = Color(1, 0, 0, 1)

[sub_resource type="StandardMaterial3D" id="blue"]
shading_mode = 0
albedo_color = Color(0, 0, 1, 1)

[sub_resource type="BoxMesh" id="box"]
size = Vector3(4, 4, 4)

[node name="Root" type="Node3D"]

[node name="Red" type="MeshInstance3D" parent="."]
position = Vector3(-20, 0, 0)
mesh = SubResource("box")
material_override = SubResource("red")

[node name="Blue" type="MeshInstance3D" parent="."]
position = Vector3(20, 0, 0)
mesh = SubResource("box")
material_override = SubResource("blue")

[node name="Camera" type="Camera3D" parent="."]
position = Vector3(-20, 0, 8)
current = true

[node name="HUD" type="CanvasLayer" parent="."]

[node name="Bar" type="ColorRect" parent="HUD"]
offset_right = 200.0
offset_bottom = 40.0
color = Color(0, 1, 0, 1)
TSCN
	cat >"$game/scenes/flat.tscn" <<'TSCN'
[gd_scene format=3]

[node name="Root" type="Node2D"]

[node name="Red" type="Polygon2D" parent="."]
position = Vector2(100, 100)
color = Color(1, 0, 0, 1)
polygon = PackedVector2Array(0, 0, 200, 0, 200, 200, 0, 200)

[node name="Blue" type="Polygon2D" parent="."]
position = Vector2(3000, 100)
color = Color(0, 0, 1, 1)
polygon = PackedVector2Array(0, 0, 200, 0, 200, 200, 0, 200)

[node name="Camera" type="Camera2D" parent="."]
position = Vector2(200, 200)

[node name="HUD" type="CanvasLayer" parent="."]

[node name="Bar" type="ColorRect" parent="HUD"]
offset_right = 200.0
offset_bottom = 40.0
color = Color(0, 1, 0, 1)
TSCN
	# The same with a TileMapLayer, and with a GridMap in the small viewport of a pixel-art 3D game.
	cat >"$game/src/tiles.gd" <<'GD'
extends Node2D


func _ready() -> void:
	var image := Image.create_empty(32, 16, false, Image.FORMAT_RGBA8)
	image.fill_rect(Rect2i(0, 0, 16, 16), Color.RED)
	image.fill_rect(Rect2i(16, 0, 16, 16), Color.BLUE)
	var atlas := TileSetAtlasSource.new()
	atlas.texture = ImageTexture.create_from_image(image)
	atlas.create_tile(Vector2i(0, 0))
	atlas.create_tile(Vector2i(1, 0))
	var layer := TileMapLayer.new()
	layer.tile_set = TileSet.new()
	layer.tile_set.add_source(atlas, 0)
	for x in 6:
		for y in 6:
			layer.set_cell(Vector2i(x, y), 0, Vector2i(0, 0))
			layer.set_cell(Vector2i(100 + x, y), 0, Vector2i(1, 0))
	add_child(layer)
GD
	cat >"$game/src/grid.gd" <<'GD'
extends SubViewportContainer


func _ready() -> void:
	size = Vector2(640, 360)
	var view := SubViewport.new()
	view.size = Vector2i(320, 180)
	add_child(view)
	var library := MeshLibrary.new()
	for color in [Color.RED, Color.BLUE]:
		var material := StandardMaterial3D.new()
		material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		material.albedo_color = color
		var mesh := BoxMesh.new()
		mesh.size = Vector3(2, 2, 2)
		mesh.material = material
		var id := library.get_item_list().size()
		library.create_item(id)
		library.set_item_mesh(id, mesh)
	var grid := GridMap.new()
	grid.mesh_library = library
	grid.set_cell_item(Vector3i(-6, 0, 0), 0)
	grid.set_cell_item(Vector3i(6, 0, 0), 1)
	view.add_child(grid)
	var camera := Camera3D.new()
	camera.position = Vector3(-11, 1, 6)
	view.add_child(camera)
GD
	printf '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://src/tiles.gd" id="1"]\n\n[node name="Root" type="Node2D"]\nscript = ExtResource("1")\n' >"$game/scenes/tiles.tscn"
	printf '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://src/grid.gd" id="1"]\n\n[node name="Root" type="SubViewportContainer"]\nstretch = true\nscript = ExtResource("1")\n' >"$game/scenes/grid.tscn"
	sums() { (cd "$game" && find . -type f -not -path './.godot/*' -not -path './test-results/*' -exec cksum {} + | sort -k3); }
	before=$(sums)
	for scene in world flat; do
		out=$(bash "$here/shot.sh" "$game" "scenes/$scene.tscn" --overview 2>&1); code=$?
		check "$scene: a shot with --overview writes both pictures" "$code $(grep -c '^SHOT' <<<"$out")" "0 2"
		check "$scene: the player's view has the HUD and what is near" "$(seen "$game/test-results/shots/$scene.png")" "red green small"
		check "$scene: the overview has the whole scene, large, and no HUD" "$(seen "$game/test-results/shots/$scene-overview.png")" "red blue large"
	done
	for scene in tiles grid; do
		bash "$here/shot.sh" "$game" "scenes/$scene.tscn" --overview >/dev/null 2>&1
		check "$scene: only the overview has all of it" "$(seen "$game/test-results/shots/$scene.png"), $(seen "$game/test-results/shots/$scene-overview.png")" "red small, red blue large"
	done
	check "the game's files are as they were" "$(sums)" "$before"
	check "Godot and git leave the pictures alone" "$([ -f "$game/test-results/.gdignore" ] && git -C "$game" status --porcelain --untracked-files=all | grep -c test-results)" 0
	out=$(bash "$here/shot.sh" "$game" --overview 2>&1); code=$?
	check "a scene with nothing to frame says so and keeps the normal picture" "$code $(grep -c '^SHOT .*main.png' <<<"$out") $(grep -c '^NOTE no overview' <<<"$out")" "0 1 1"
	out=$(bash "$here/play.sh" "$game" "$tmp/pass.json" --window 2>&1)
	check "a session with --window writes its screenshot, also as the last step" "$(grep -c '^SHOT .*/test-results/playtest/after-move.png' <<<"$out")" 1
	bash "$here/shot.sh" "$game" scenes/red.tscn --to level-1 >/dev/null 2>&1
	echo '{"scene": "res://scenes/red.tscn", "steps": [{"screenshot": "start"}, {"screenshot": "door", "to": "menu"}]}' >"$tmp/to.json"
	bash "$here/play.sh" "$game" "$tmp/to.json" --to level-2 --window >/dev/null 2>&1
	check "a subject is the folder of the pictures, for a shot, a session and one step" "$(cd "$game/test-results" && echo level-1/*.png level-2/*.png menu/*.png)" "level-1/red.png level-2/start.png menu/door.png"
else
	echo "skip shots: no xvfb-run"
fi
bin=$tmp/bin; mkdir -p "$bin"
for tool in bash dirname basename mktemp rm grep realpath uname cat env; do ln -s "$(command -v "$tool")" "$bin/$tool"; done
check "with no display at all it says so" "$(env -u DISPLAY -u WAYLAND_DISPLAY PATH="$bin" bash "$here/shot.sh" "$game" scenes/red.tscn >/dev/null 2>&1; echo $?)" "$([ "$(uname)" = Linux ] && echo 3 || echo 1)"

echo '{"scene": "res://scenes/play.tscn", "steps": [{"expect": "Player:jumps", "gt": 5}]}' >"$tmp/fail.json"
out=$(bash "$here/play.sh" "$game" "$tmp/fail.json" 2>&1); code=$?
check "a failed check exits 1" "$code" 1
check "and says what it got" "$(grep -c 'FAIL Player:jumps: got 0, wanted gt 5' <<<"$out")" 1

echo '{"scene": "res://scenes/play.tscn", "steps": [{"expect": "Nobody:x", "eq": 1}]}' >"$tmp/missing.json"
check "a missing node is a failure" "$(bash "$here/play.sh" "$game" "$tmp/missing.json" >/dev/null 2>&1; echo $?)" 1

printf 'extends Node2D\nfunc _ready(:\n\tpass\n' >"$game/src/player.gd"
check "a script error in the game is a failure" "$(bash "$here/play.sh" "$game" "$tmp/pass.json" >/dev/null 2>&1; echo $?)" 1
check "a bad script file is a usage error" "$(bash "$here/play.sh" "$game" "$tmp/nope.json" >/dev/null 2>&1; echo $?)" 2
exit "$fail"
