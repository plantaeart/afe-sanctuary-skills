#!/usr/bin/env bash
# Pictures and demo GIFs of a terminal app's real UI. The app runs in tmux inside a sandbox, a project file scripts
# the keys, each screen is captured with `tmux capture-pane -e` and drawn to a PNG by render-ansi.py (GIFs: one frame per
# step, joined by ffmpeg).
# Usage: tui.sh [--list] [--gif] [name...]      (default: every shot, or with --gif every gif)
# The project file (.agents/screenshots/tui.sh, or $SHOTS_TUI_CONFIG) is sourced and defines:
#   COLS ROWS GIF_COLS GIF_ROWS TITLE            pane sizes and window title (optional)
#   fresh()                                      reset the sandbox and seed fake data (reset_sandbox, then copy files)
#   shot_<name>()  gif_<name>()                  one function per picture or GIF, built from the helpers below
#   cursor_arg <ansi-file>                       optional: print "x,y" when the cursor should be drawn
# Helpers: tmux_start <dir> <command...>, await <regex>, key <tmux keys>, say <text>, snap <name> <wait> <from>;
#          GIFs: rec_start, frame <seconds>, press <keys>, typed <text>, rec_end <name>.
# Env: SHOTS_OUT (default <tmp>/screenshots-tui), SHOTS_SANDBOX (under /tmp), SHOTS_GIF_WIDTH (900),
#      SHOTS_AWAIT_TRIES (20, half a second each), SHOTS_RENDERER (default: python3 render-ansi.py).
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(pwd)"
CONFIG="${SHOTS_TUI_CONFIG:-$ROOT/.agents/screenshots/tui.sh}"
S="${SHOTS_SANDBOX:-/tmp/screenshots-sandbox}"
T="${SHOTS_SESSION:-screenshots-tui}"
TRIES="${SHOTS_AWAIT_TRIES:-20}"
WIDTH="${SHOTS_GIF_WIDTH:-900}"
read -ra render_cmd <<<"${SHOTS_RENDERER:-python3 $HERE/render-ansi.py}"
COLS=110 ROWS=40 GIF_COLS=100 GIF_ROWS=30 TITLE=terminal
FAILS=0 SCENE_FAILS=0 W="" N=0 PANE_COLS=110 PANE_ROWS=40

mode=shot
list=0
if [ "${1:-}" = "--gif" ]; then mode=gif; shift; fi
if [ "${1:-}" = "--list" ]; then list=1; shift; fi

# reset_sandbox removes $S: never accept a path outside /tmp.
case "$S" in /tmp/?*) ;; *) echo "SHOTS_SANDBOX must be a directory under /tmp (got: $S)" >&2; exit 2 ;; esac
reset_sandbox() { rm -rf "$S" && mkdir -p "$S"; } # rm-ok: $S is checked to be under /tmp above
cursor_arg() { :; }
fresh() { reset_sandbox; }

[ -f "$CONFIG" ] || { echo "no project file: $CONFIG (see the afe-screenshots skill)" >&2; exit 2; }
# shellcheck disable=SC1090 # the project's own scenes
. "$CONFIG"

unset NO_COLOR # agent shells set it, and the pictures would lose every colour

ALL="$(declare -F | sed -n "s/^declare -f ${mode}_//p")"
[ -n "$ALL" ] || { echo "$CONFIG defines no ${mode}_<name> function" >&2; exit 2; }
if [ "$list" -eq 1 ]; then echo "$ALL" | tr '_' '-'; exit 0; fi

missing=""
for tool in tmux "${render_cmd[0]}"; do command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"; done
if [ "$mode" = gif ]; then command -v ffmpeg >/dev/null 2>&1 || missing="$missing ffmpeg"; fi
if [ "${render_cmd[0]}" = python3 ] && ! python3 -c "import PIL" 2>/dev/null; then missing="$missing python3-Pillow"; fi # guard-ok: checks that a module is installed
[ -z "$missing" ] || { echo "missing:$missing" >&2; exit 2; }

if [ "$mode" = gif ]; then PANE_COLS=$GIF_COLS PANE_ROWS=$GIF_ROWS; else PANE_COLS=$COLS PANE_ROWS=$ROWS; fi
OUT="${SHOTS_OUT:-${TMPDIR:-/tmp}/screenshots-tui}"
mkdir -p "$OUT"
# Ctrl+C or a crash must not leave the tmux session or a half-written frame directory behind.
trap 'tmux kill-session -t "$T" 2>/dev/null; [ -n "$W" ] && rm -rf "$W"' EXIT # rm-ok: $W is a mktemp directory

tmux_start() { # tmux_start <dir> <command...>: the app in a fresh pane of the configured size
	local dir="$1"
	shift
	tmux kill-session -t "$T" 2>/dev/null
	tmux new-session -d -s "$T" -x "$PANE_COLS" -y "$PANE_ROWS" -c "$dir" "$*" || { echo "  FAIL: tmux could not start: $*"; FAILS=$((FAILS + 1)); return 1; }
}
screen() { tmux capture-pane -t "$T" -p; }
await() { # await <regex>: wait for the screen to match
	local _
	for _ in $(seq "$TRIES"); do screen | grep -qE "$1" && return 0; sleep 0.5; done
	echo "  FAIL waiting for: $1"
	screen | grep -v '^\s*$' | tail -15
	FAILS=$((FAILS + 1))
	return 1
}
say() { tmux send-keys -t "$T" -l "$1"; sleep 0.5; }
key() { tmux send-keys -t "$T" "$@"; sleep 0.4; }

# snap <name> <wait-regex> <from-regex>: wait for the screen, then draw it from the first line matching <from-regex>.
snap() {
	await "$2" || return 1
	sleep 0.5
	local f cur
	f="$(mktemp "${TMPDIR:-/tmp}/shots.XXXXXX")"
	tmux capture-pane -t "$T" -e -p >"$f"
	cur="$(cursor_arg "$f")"
	if "${render_cmd[@]}" "$f" "$OUT/$1.png" --from "$3" --title "$TITLE" ${cur:+--cursor "$cur"}; then
		echo "  wrote $OUT/$1.png"
	else
		echo "  FAIL render: $1"
		FAILS=$((FAILS + 1))
	fi
	rm -f "$f"
}

# GIFs: frame <seconds> grabs the pane now and shows it for <seconds>; rec_end draws all frames and joins them.
rec_start() { W="$(mktemp -d "${TMPDIR:-/tmp}/shots-gif.XXXXXX")"; N=0; }
frame() {
	N=$((N + 1))
	local id
	id="$(printf %04d "$N")"
	tmux capture-pane -t "$T" -e -p >"$W/$id.ansi"
	cursor_arg "$W/$id.ansi" >"$W/$id.cur"
	echo "$1" >"$W/$id.dur"
}
rec_end() { # rec_end <name>: ansi -> png (fixed grid, same size every frame) -> ffmpeg palette gif
	local a id cur last="" ok=1
	# A step that never reached its screen must not overwrite an existing GIF.
	if [ "$FAILS" != "$SCENE_FAILS" ]; then
		echo "  FAIL gif: $1 (a step did not reach its screen, file left as is)"
		rm -rf "$W" # rm-ok: $W is a mktemp directory
		return
	fi
	: >"$W/list.txt"
	for a in "$W"/*.ansi; do
		id="$(basename "$a" .ansi)"
		cur="$(cat "$W/$id.cur")"
		if ! "${render_cmd[@]}" "$a" "$W/$id.png" --fixed "${GIF_COLS}x${GIF_ROWS}" --title "$TITLE" ${cur:+--cursor "$cur"}; then ok=0; break; fi
		printf "file '%s'\nduration %s\n" "$W/$id.png" "$(cat "$W/$id.dur")" >>"$W/list.txt"
		last="$W/$id.png"
	done
	# The concat demuxer ignores the last duration unless the file is repeated.
	[ -n "$last" ] && echo "file '$last'" >>"$W/list.txt"
	if [ "$ok" = 1 ] && ffmpeg -v error -y -f concat -safe 0 -i "$W/list.txt" \
		-vf "fps=12,scale=$WIDTH:-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" -loop 0 "$OUT/$1.gif"; then
		echo "  wrote $OUT/$1.gif ($N frames)"
	else
		echo "  FAIL gif: $1"
		FAILS=$((FAILS + 1))
	fi
	rm -rf "$W" # rm-ok: $W is a mktemp directory
	W=""
}
typed() { # typed <text>: one character at a time, a frame after each
	local s="$1" i
	for ((i = 0; i < ${#s}; i++)); do tmux send-keys -t "$T" -l "${s:i:1}"; sleep 0.1; frame 0.08; done
}
press() { key "$@"; frame "${HOLD:-0.5}"; } # press <tmux keys>: send, then a frame

names=("$@")
[ "${#names[@]}" -gt 0 ] || mapfile -t names < <(echo "$ALL" | tr '_' '-')
for n in "${names[@]}"; do
	fn="${mode}_${n//-/_}"
	declare -F "$fn" >/dev/null || { echo "unknown $mode: $n (see --list)"; FAILS=$((FAILS + 1)); continue; }
	echo "[$n]"
	SCENE_FAILS=$FAILS
	"$fn"
done
tmux kill-session -t "$T" 2>/dev/null
rm -rf "$S" # rm-ok: $S is checked to be under /tmp above
if [ "$FAILS" -eq 0 ]; then echo "ALL OK"; else echo "$FAILS FAILED"; exit 1; fi
