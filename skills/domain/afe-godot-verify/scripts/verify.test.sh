#!/usr/bin/env bash
# Self-test of the gate's last step, `look`: the pictures of the main scene on a throwaway game. Skipped without godot;
# what draws is skipped without xvfb-run, the whole gate without uvx. Usage: bash verify.test.sh
set -uo pipefail
command -v godot >/dev/null 2>&1 || { echo "skip gate tests: no godot"; exit 0; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT # rm-ok: mktemp dir
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got $2, wanted $3"; fail=1; fi; }

game=$tmp/game
mkdir -p "$game/src" "$game/scenes"
printf 'config_version=5\n\n[application]\n\nconfig/name="Gate"\nrun/main_scene="res://scenes/main.tscn"\n\n[rendering]\n\nrenderer/rendering_method="gl_compatibility"\n' >"$game/project.godot"
cat >"$game/scenes/main.tscn" <<'TSCN'
[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://src/main.gd" id="1"]

[node name="Main" type="Node2D"]
script = ExtResource("1")

[node name="Box" type="Polygon2D" parent="."]
polygon = PackedVector2Array(0, 0, 90, 0, 90, 90, 0, 90)
TSCN
echo 'extends Node2D' >"$game/src/main.gd"
godot --headless --path "$game" --import >/dev/null 2>&1

bin=$tmp/bin; mkdir -p "$bin"
for tool in bash dirname basename mktemp rm grep realpath uname cat env find sed tail; do ln -s "$(command -v "$tool")" "$bin/$tool"; done
if [ "$(uname)" = Linux ]; then
	out=$(env -u DISPLAY -u WAYLAND_DISPLAY PATH="$bin" bash "$here/verify.sh" "$game" --only look 2>&1); code=$?
	check "with no display the step is skipped with the reason, not failed" "$code $(grep -c '^SKIP look .*no display' <<<"$out") $(grep -c 'PASS look' <<<"$out")" "0 1 0"
fi
if ! command -v xvfb-run >/dev/null 2>&1; then
	echo "skip pictures: no xvfb-run"
	exit "$fail"
fi

out=$(bash "$here/verify.sh" "$game" --only look 2>&1); code=$?
check "--only look passes" "$code $(grep -c '^PASS look' <<<"$out")" "0 1"
check "it prints both pictures" "$(sed -n 's/^SHOT .*shots\///p' <<<"$out" | xargs)" "main.png main-overview.png"
check "and says to open them" "$(grep -c '^Open each picture' <<<"$out")" 1
if command -v uvx >/dev/null 2>&1; then
	check "it is the last step of the full gate" "$(bash "$here/verify.sh" "$game" 2>&1 | sed -n 's/^PASS \([a-z0-9]*\).*/\1/p' | xargs)" "import scripts art lint unit scene e2e look"
	check "--no-e2e leaves it out" "$(bash "$here/verify.sh" "$game" --no-e2e 2>&1 | grep -c look)" 0
else
	echo "skip the full gate: no uvx"
fi

printf 'extends Node2D\n\n\nfunc _draw() -> void:\n\tvar nothing: Node = null\n\tnothing.queue_free()\n' >"$game/src/main.gd"
out=$(bash "$here/verify.sh" "$game" --only look 2>&1); code=$?
check "a script error while drawing fails the step and is shown" "$code $(grep -c '^FAIL look' <<<"$out") $(grep -c '^SCRIPT ERROR' <<<"$out")" "1 1 1"
exit "$fail"
