#!/usr/bin/env bash
# Pictures of a Linux desktop app's real window. The app runs on an invisible screen (sway, headless) inside a sandbox
# (bubblewrap): a home of its own, the rest of the computer read-only, the real home, network, running programs and desktop
# session out of sight. A project file clicks and types; grim takes the picture; Tesseract reads the screen, so scenes name
# what they click.
# Usage: desktop.sh [--list] [--variants dark-desktop,light-desktop] [name...]     (default: every shot, every variant)
# The project file (.agents/screenshots/desktop.sh, or $SHOTS_DESKTOP_CONFIG) is sourced and defines:
#   SIZES="desktop=1100x760 narrow=560x760"      window sizes (optional), THEMES="dark light" (optional)
#   EXPOSE="path..."  PASS_ENV="NAME..."         read-only paths of the real home, and variables, the app needs (optional)
#   fresh()                                      put fake data in $HOME, which is empty at each shot; $THEME and $SIZE are set
#   shot_<name>()                                one function per scene, built from the helpers below
# Helpers: app_start <command...>, await_text <regex>, snap <name>, click_text <text> [nth], click <x> <y> [button],
#          move <x> <y>, drag <x> <y> <to-x> <to-y>, scroll <x> <y> <steps>, key <ctrl+a|Escape|...>, say <text>.
#          $ROOT is the project, $HOME the app's home. Positions are in the window, whatever the scale.
# Env: SHOTS_OUT (default <tmp>/screenshots-desktop), SHOTS_SANDBOX (under /tmp), SHOTS_SCALE (2), SHOTS_NET=1 (network),
#      SHOTS_AWAIT_TRIES (20), SHOTS_LIBWAYLAND (path of libwayland-client.so.0, when it is not found).
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${SHOTS_ROOT:-$(pwd)}"
CONFIG="${SHOTS_DESKTOP_CONFIG:-$ROOT/.agents/screenshots/desktop.sh}"
S="${SHOTS_SANDBOX:-/tmp/screenshots-desktop-sandbox}"
OUT="${SHOTS_OUT:-${TMPDIR:-/tmp}/screenshots-desktop}"
TRIES="${SHOTS_AWAIT_TRIES:-20}"
SCALE="${SHOTS_SCALE:-2}"
SIZES="desktop=1100x760" THEMES="dark light" EXPOSE="" PASS_ENV=""
FAILS=0 SHOT_FAILS=0 APP="" SCREEN="" THEME="" SIZE="" WIDTH=0 HEIGHT=0 SHOT=""

refuse() { echo "$*" >&2; exit 2; }
# The sandbox folder is removed at the end: never accept a path outside /tmp.
case "$S" in *..*) refuse "SHOTS_SANDBOX must be a directory under /tmp (got: $S)" ;; /tmp/?*) ;; *) refuse "SHOTS_SANDBOX must be a directory under /tmp (got: $S)" ;; esac
fresh() { :; }
[ -f "$CONFIG" ] || refuse "no project file: $CONFIG (see the afe-screenshots skill)"
# shellcheck disable=SC1090 # the project's own scenes
. "$CONFIG"

ALL="$(declare -F | sed -n 's/^declare -f shot_//p' | tr '_' '-')"
[ -n "$ALL" ] || refuse "$CONFIG defines no shot_<name> function"
names=() wanted=""
while [ "$#" -gt 0 ]; do
	case "$1" in
	--list) echo "$ALL"; exit 0 ;;
	--variants) wanted="${2:-}"; shift ;;
	-*) refuse "unknown option: $1" ;;
	*) names+=("$1") ;;
	esac
	shift
done
[ "${#names[@]}" -gt 0 ] || mapfile -t names <<<"$ALL"
for name in "${names[@]}"; do case $'\n'"$ALL"$'\n' in *$'\n'"$name"$'\n'*) ;; *) refuse "unknown shot: $name (see --list)" ;; esac; done

# Each variant: <theme>-<size> <theme> <size> <width> <height>
variants=()
for theme in $THEMES; do
	for size in $SIZES; do
		[[ "$size" =~ ^([a-z0-9]+)=([0-9]+)x([0-9]+)$ ]] || refuse "a size must be <name>=<width>x<height> (got: $size)"
		variants+=("$theme-${BASH_REMATCH[1]} $theme ${BASH_REMATCH[1]} ${BASH_REMATCH[2]} ${BASH_REMATCH[3]}")
	done
done
if [ -n "$wanted" ]; then
	chosen=()
	for variant in ${wanted//,/ }; do
		found=""
		for known in "${variants[@]}"; do [ "${known%% *}" = "$variant" ] && found="$known"; done
		[ -n "$found" ] || refuse "unknown variant: $variant (themes: $THEMES, sizes: $SIZES)"
		chosen+=("$found")
	done
	variants=("${chosen[@]}")
fi

missing=""
for tool in bwrap sway swaymsg grim wtype tesseract python3; do command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"; done
if command -v python3 >/dev/null 2>&1 && ! python3 -c "import PIL" 2>/dev/null; then missing="$missing python3-Pillow"; fi # guard-ok: checks that a module is installed
[ -z "$missing" ] || refuse "missing:$missing (references/desktop.md says how to get them)"

if [ -z "${SHOTS_INSIDE:-}" ]; then
	rm -rf "$S" # rm-ok: $S is checked to be under /tmp above
	mkdir -p "$S/home" "$S/run" "$OUT" || exit 2
	chmod 700 "$S/run"
	OUT="$(realpath "$OUT")" ROOT="$(realpath "$ROOT")"
	box=(--ro-bind / / --dev /dev --dev-bind-try /dev/dri /dev/dri --proc /proc --tmpfs /tmp)
	for hidden in /run/user /run/dbus; do [ -d "$hidden" ] && box+=(--tmpfs "$hidden"); done
	real_home="$(realpath "${HOME:-/}")"
	[ "$real_home" = / ] || box+=(--tmpfs "$real_home")
	for path in "$ROOT" "$(realpath "$HERE")" "$(realpath "$CONFIG")" $EXPOSE; do box+=(--ro-bind-try "$path" "$path"); done
	box+=(--bind "$S" "$S" --bind "$OUT" "$OUT" --unshare-pid --unshare-ipc --die-with-parent --clearenv)
	[ "${SHOTS_NET:-}" = 1 ] || box+=(--unshare-net)
	for name in $PASS_ENV; do box+=(--setenv "$name" "${!name:-}"); done
	bwrap "${box[@]}" --setenv PATH "$PATH" --setenv LANG C.UTF-8 --setenv HOME "$S/home" --setenv XDG_RUNTIME_DIR "$S/run" \
		--setenv SHOTS_INSIDE 1 --setenv SHOTS_ROOT "$ROOT" --setenv SHOTS_DESKTOP_CONFIG "$(realpath "$CONFIG")" --setenv SHOTS_SANDBOX "$S" \
		--setenv SHOTS_OUT "$OUT" --setenv SHOTS_SCALE "$SCALE" --setenv SHOTS_AWAIT_TRIES "$TRIES" --setenv SHOTS_LIBWAYLAND "${SHOTS_LIBWAYLAND:-}" \
		bash "$HERE/desktop.sh" ${wanted:+--variants "$wanted"} "${names[@]}"
	code=$?
	rm -rf "$S" # rm-ok: $S is checked to be under /tmp above
	exit "$code"
fi

fail() { echo "  FAIL $*"; FAILS=$((FAILS + 1)); return 1; }
going() { [ "$FAILS" = "$SHOT_FAILS" ]; } # after a failed step the rest of the shot would show something else

screen_start() {
	rm -rf "${S:?}/home" "${S:?}/run" # rm-ok: $S is checked to be under /tmp above
	mkdir -p "$S/home" "$S/run"
	chmod 700 "$S/run"
	cat >"$S/sway.conf" <<-CONF
		output HEADLESS-1 resolution $((WIDTH * SCALE))x$((HEIGHT * SCALE)) scale $SCALE
		for_window [all] floating enable, border csd, resize set $WIDTH $HEIGHT, move position 0 0
	CONF
	WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman sway -c "$S/sway.conf" >"$S/sway.log" 2>&1 &
	SCREEN=$!
	local _ socket
	for _ in $(seq 50); do
		for socket in "$S"/run/sway-ipc.*.sock; do [ -S "$socket" ] && export SWAYSOCK="$socket"; done
		for socket in "$S"/run/wayland-?; do [ -S "$socket" ] && export WAYLAND_DISPLAY="${socket##*/}"; done
		[ -n "${SWAYSOCK:-}" ] && [ -n "${WAYLAND_DISPLAY:-}" ] && swaymsg -q -t get_version 2>/dev/null && break
		sleep 0.1
	done
	coproc MOUSE { python3 "$HERE/desktop-mouse.py" "$WIDTH" "$HEIGHT" 2>&1; }
	mouse_answer || { fail "the invisible screen did not start"; tail -5 "$S/sway.log"; return 1; }
	mouse move $((WIDTH - 2)) $((HEIGHT - 2)) # away from anything with a tooltip
}
screen_stop() {
	local pid
	for pid in "$APP" "${MOUSE_PID:-}" "$SCREEN"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null; done
	wait 2>/dev/null
	APP="" SCREEN=""
	unset SWAYSOCK WAYLAND_DISPLAY
}

app_start() { # app_start <command...>: the app, in the middle of nothing but its own window
	(cd "$HOME" && exec "$@") >"$S/app.log" 2>&1 &
	APP=$!
	local _
	for _ in $(seq $((TRIES * 5))); do
		swaymsg -t get_tree 2>/dev/null | grep -qE '"(app_id|class)": "[^"]' && { sleep 0.8; return 0; }
		kill -0 "$APP" 2>/dev/null || break
		sleep 0.1
	done
	fail "no window from: $*. It printed:"
	tail -15 "$S/app.log"
	return 1
}
read_screen() {
	grim "$S/see.png" && python3 "$HERE/desktop-find.py" --clean "$S/see.png" "$S/clean.png" --scale "$SCALE" &&
		tesseract "$S/clean.png" - --psm 11 tsv 2>/dev/null
}
await_text() { # await_text <regex>: wait until a line on screen matches
	going || return 1
	local _ text=""
	for _ in $(seq "$TRIES"); do
		text="$(read_screen | python3 "$HERE/desktop-find.py" --lines)"
		grep -qE -- "$1" <<<"$text" && return 0
		sleep 0.3
	done
	fail "waiting for: $1. On screen:"
	echo "    ${text//$'\n'/$'\n'    }"
	return 1
}
mouse_answer() { local answer=""; read -r -t 10 answer <&"${MOUSE[0]}" 2>/dev/null; [ "$answer" = ok ] || { echo "  mouse: ${answer:-no answer}"; return 1; }; }
mouse() { going || return 1; echo "$*" >&"${MOUSE[1]}"; mouse_answer || fail "mouse $*"; sleep 0.4; }
click() { mouse click "$@"; }
move() { mouse move "$@"; }
drag() { mouse drag "$@"; }
scroll() { mouse scroll "$@"; }
click_text() { # click_text <text> [nth]: the best match first, then from top to bottom
	going || return 1
	local at
	at="$(read_screen | python3 "$HERE/desktop-find.py" "$1" --nth "${2:-1}" --scale "$SCALE" 2>&1)" || { fail "click_text: $at"; return 1; }
	# shellcheck disable=SC2086 # two numbers
	click $at
}
# The pause lets the app see the new keyboard first; without it the first key is lost.
key() { # key <ctrl+shift+a|Escape|Return|Down...>
	going || return 1
	local combo args=() part
	for combo in "$@"; do
		args=(-s 200)
		local parts
		IFS=+ read -ra parts <<<"$combo"
		for part in "${parts[@]:0:${#parts[@]}-1}"; do args+=(-M "$part"); done
		args+=(-k "${parts[-1]}")
		for part in "${parts[@]:0:${#parts[@]}-1}"; do args+=(-m "$part"); done
		wtype "${args[@]}" || fail "key $combo"
		sleep 0.4
	done
}
say() { going || return 1; printf '%s' "$1" | wtype -s 200 -d 10 - || fail "say $1"; sleep 0.4; }
snap() { # snap <name>: the window as it is now
	going || return 1
	kill -0 "$APP" 2>/dev/null || { fail "snap $1: the app has ended. It printed:"; tail -15 "$S/app.log"; return 1; }
	sleep "${SETTLE:-0.4}"
	mkdir -p "$OUT/$SHOT"
	local file="$OUT/$SHOT/$1.$THEME-$SIZE.png"
	if grim "$file"; then echo "  wrote $file"; else fail "snap $1"; fi
}

trap screen_stop EXIT
for name in "${names[@]}"; do
	for variant in "${variants[@]}"; do
		# shellcheck disable=SC2034 # THEME and SIZE are for the project's fresh and shots
		read -r label THEME SIZE WIDTH HEIGHT <<<"$variant"
		SHOT="$name" SHOT_FAILS=$FAILS
		echo "[$name $label]"
		screen_start && { fresh; "shot_${name//-/_}"; }
		screen_stop
	done
done
if [ "$FAILS" -eq 0 ]; then echo "ALL OK"; else echo "$FAILS FAILED"; exit 1; fi
