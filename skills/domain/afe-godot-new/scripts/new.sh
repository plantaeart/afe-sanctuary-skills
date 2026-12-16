#!/bin/sh
# Scaffold a Godot 4 game: project, main scene, optionally GUT, specs/, AGENTS.md, CHANGELOG.md and a git repository.
# Usage: new.sh <folder> [--renderer compat|forward|mobile] [--gut <gut-release.zip>]
#   folder:     the game's own folder (new or empty); its name is the slug (lowercase letters, digits, dashes)
#   --renderer: compat (default: 2D pixel art, web, low-end), forward (desktop 3D), mobile
#   --gut:      a GUT release archive you downloaded (github.com/bitwes/Gut, "Source code (zip)" of a v9 tag);
#               its addons/gut is copied into the game and enabled. Without it, install GUT yourself.
# Needs the afe-godot-spec skill (the template) and the afe-spec skill (the tool) next to this one, node and git. Never touches the network.
# GODOT overrides the godot binary used to read the engine version (GODOT_VERSION overrides that, e.g. 4.4).
set -eu

here=$(cd "$(dirname "$0")" && pwd -P)
skills=$(cd "$here/../.." && pwd -P)
spec=$skills/afe-spec/scripts/spec.ts
template=$skills/afe-godot-spec/templates/spec-template.json

die() {
	echo "FAIL: $*" >&2
	exit 2
}
# render <template> <destination>: fills {{TITLE}}, {{GODOT}}, {{RENDERER}} and {{RENDERER_FEATURE}}.
render() {
	sed -e "s|{{TITLE}}|$title|g" -e "s|{{GODOT}}|$godot_version|g" -e "s|{{RENDERER}}|$method|g" \
		-e "s|{{RENDERER_FEATURE}}|$feature|g" "$here/../templates/$1" >"$game/$2"
}

usage="usage: new.sh <folder> [--renderer compat|forward|mobile] [--gut <gut-release.zip>]"
game='' renderer=compat gut=''
while [ $# -gt 0 ]; do
	case "$1" in
	--renderer)
		[ $# -ge 2 ] || die "$usage"
		renderer=$2
		shift 2
		;;
	--gut)
		[ $# -ge 2 ] || die "$usage"
		gut=$2
		shift 2
		;;
	-*) die "$usage" ;;
	*)
		[ -z "$game" ] || die "$usage"
		game=$1
		shift
		;;
	esac
done
[ -n "$game" ] || die "$usage"
case "$renderer" in
compat) method=gl_compatibility feature="GL Compatibility" ;;
forward) method=forward_plus feature="Forward Plus" ;;
mobile) method=mobile feature="Mobile" ;;
*) die "$usage" ;;
esac

slug=$(basename "$game")
case "$slug" in
-* | *[!a-z0-9-]*) die "'$slug' is not a slug: the folder name must be lowercase letters, digits and dashes" ;;
esac
if [ -e "$game" ] && [ -n "$(ls -A "$game" 2>/dev/null)" ]; then die "$game already exists and is not empty"; fi
{ [ -f "$spec" ] && [ -f "$template" ]; } || die "the afe-spec and afe-godot-spec skills are missing: install them next to afe-godot-new"
[ -z "$gut" ] || [ -f "$gut" ] || die "no such file: $gut"
for tool in node git; do
	command -v "$tool" >/dev/null 2>&1 || die "$tool is missing"
done
[ -z "$gut" ] || command -v unzip >/dev/null 2>&1 || die "unzip is missing (needed for --gut)"

# The engine's major.minor, from the installed godot when there is one.
godot_version=${GODOT_VERSION:-$("${GODOT:-godot}" --version 2>/dev/null | sed -n 's/^\([0-9][0-9]*\.[0-9][0-9]*\).*/\1/p' | head -n 1 || true)}
[ -n "$godot_version" ] || die "godot not found to read its version: put it on the PATH, or set GODOT_VERSION (e.g. 4.4)"

title=$(echo "$slug" | awk -F- '{ for (i = 1; i <= NF; i++) $i = toupper(substr($i, 1, 1)) substr($i, 2); print }' OFS=' ')
mkdir -p "$game/scenes" "$game/src" "$game/specs" "$game/addons" "$game/docs/design"
render project.godot project.godot
render main.tscn scenes/main.tscn
render main.gd src/main.gd
render gitignore .gitignore
render AGENTS.md AGENTS.md
render CHANGELOG.md CHANGELOG.md
cp "$template" "$game/specs/spec-template.json"

if [ -n "$gut" ]; then
	unpack=$(mktemp -d)
	trap 'find "$unpack" -delete' EXIT INT TERM
	unzip -q "$gut" '*/addons/gut/*' -d "$unpack" || die "$gut has no addons/gut"
	mv "$unpack"/*/addons/gut "$game/addons/gut"
	printf '\n[editor_plugins]\n\nenabled=PackedStringArray("res://addons/gut/plugin.cfg")\n' >>"$game/project.godot"
fi

node "$spec" --root "$game" index >/dev/null || die "the spec tool failed on the new game"
git -C "$game" init -q
git -C "$game" symbolic-ref HEAD refs/heads/main

game=$(cd "$game" && pwd -P)
if [ -n "$gut" ]; then
	have="GUT enabled, "
	step1="GUT is installed in addons/gut."
else
	have=
	step1="Install GUT into $game/addons/gut and enable it (AssetLib in the editor, or a v9 release from github.com/bitwes/Gut)."
fi
cat <<EOF
Created $game
  "$title": Godot $godot_version, $feature renderer, 640x360 pixel art defaults, ${have}specs/ ready.
Next
  1. $step1
  2. Import it in Godot (the editor opens a project by its path):
     Project Manager > Import > pick  $game/project.godot  > Import & Edit
  3. Write docs/design/brief.md, then the first specs with the afe-godot-spec skill.
  4. Gate: the afe-godot-verify skill.
EOF
