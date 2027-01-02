#!/usr/bin/env bash
# Pictures of a phone app over adb, dark and light, on the phone named by ANDROID_SERIAL.
# Usage: phone-shots.sh [--list] [name...]     (default: every shot)
# The scene file (.agents/screenshots/android.sh, or $SHOTS_ANDROID_CONFIG) is sourced and defines:
#   PACKAGE, ACTIVITY      the app
#   setup(), teardown()    before the first shot and after the last (optional)
#   shot_<name>()          one function per scene, built from the helpers below
# Helpers: open [am extras...], await_front, pause <seconds>, snap <name>, ash <shell command...>,
#          adbd <adb args...>; $ROOT is the project.
# Env: ANDROID_SERIAL (required), SHOTS_ROOT, SHOTS_OUT (default /tmp/screenshots-android, never
#      inside the project), SHOTS_AWAIT_TRIES (20).
set -u

ROOT="${SHOTS_ROOT:-$(pwd)}"
CONFIG="${SHOTS_ANDROID_CONFIG:-$ROOT/.agents/screenshots/android.sh}"
OUT="${SHOTS_OUT:-/tmp/screenshots-android}"
TRIES="${SHOTS_AWAIT_TRIES:-20}"
FAILS=0 SHOT="" SET_UP="" NIGHT="" STAY_ON="" HEADS_UP="" PACKAGE="" ACTIVITY=""

refuse() { echo "$*" >&2; exit 2; }
setup() { :; }
teardown() { :; }
[ -f "$CONFIG" ] || refuse "no scene file: $CONFIG (see the afe-android-testing skill)"
# shellcheck disable=SC1090 # the project's own scenes
. "$CONFIG"

ALL="$(declare -F | sed -n 's/^declare -f shot_//p' | tr '_' '-')"
[ -n "$ALL" ] || refuse "$CONFIG defines no shot_<name> function"
names=()
for arg in "$@"; do
	case "$arg" in
	--list) echo "$ALL"; exit 0 ;;
	-*) refuse "unknown option: $arg" ;;
	*) names+=("$arg") ;;
	esac
done
[ "${#names[@]}" -gt 0 ] || mapfile -t names <<<"$ALL"
for name in "${names[@]}"; do case $'\n'"$ALL"$'\n' in *$'\n'"$name"$'\n'*) ;; *) refuse "unknown shot: $name (see --list)" ;; esac; done

[ -n "$PACKAGE" ] && [ -n "$ACTIVITY" ] || refuse "$CONFIG must set PACKAGE and ACTIVITY"
# A picture of a phone must not be able to land in the project and be committed.
case "$(realpath -m "$OUT")/" in "$(realpath "$ROOT")"/*) refuse "SHOTS_OUT must be outside the project (got: $OUT)" ;; esac

command -v adb >/dev/null 2>&1 || refuse "missing: adb"
[ -n "${ANDROID_SERIAL:-}" ] || refuse "set ANDROID_SERIAL to the phone to picture (adb devices)"
export ANDROID_SERIAL

# guest-only.sh, beside this script.
# shellcheck source=/dev/null
. "$(dirname "$0")/guest-only.sh"
guest_only || exit 2

adbd() { guest_only && adb -s "$ANDROID_SERIAL" "$@"; }
ash() { guest_only && adb -s "$ANDROID_SERIAL" shell "$@" </dev/null; }
locked() {
	ash dumpsys power | grep 'mWakefulness=Awake' >/dev/null || return 0
	ash dumpsys window | grep -E '(isKeyguardShowing|mDreamingLockscreen|mShowingLockscreen)=true' >/dev/null
}
front() { ash dumpsys window | grep -E "mCurrentFocus=.* ${PACKAGE//./\\.}/" >/dev/null; }

ash true || refuse "no answer from the phone $ANDROID_SERIAL"
! locked || refuse "the screen is off or locked: unlock the phone, then run again"

fail() { echo "  FAIL $*"; FAILS=$((FAILS + 1)); return 1; }
open() { # open [am extras...]
	local said
	# am warns that a running app only gets the intent, which is what we want; some errors still exit 0.
	if ! said="$(ash am start -n "$PACKAGE/$ACTIVITY" "$@" 2>&1)" || grep -q '^Error' <<<"$said"; then fail "open $*: $said"; fi
}
pause() { sleep "$1"; }
await_front() {
	local _
	for _ in $(seq "$TRIES"); do
		front && return 0
		sleep 0.3
	done
	fail "$SHOT: the app did not come to the front"
}
snap() { # snap <name>: the app as it is now, dark then light
	local theme night file
	mkdir -p "$OUT/$SHOT"
	for theme in dark light; do
		file="$OUT/$SHOT/$1.$theme.png"
		rm -f "$file" # rm-ok: the picture this is about to take
		night=no
		[ "$theme" = dark ] && night=yes
		ash cmd uimode night "$night" >/dev/null || { fail "snap $1: cannot switch to $theme"; return 1; }
		sleep 1
		# Only the app is ever pictured: checked before, and again after in case something covered it.
		{ ! locked && front; } || { fail "snap $1 $theme: the app is not in front"; return 1; }
		if ! { adbd exec-out screencap -p </dev/null >"$file" && front; }; then
			rm -f "$file" # rm-ok: the picture just taken
			fail "snap $1 $theme"
			return 1
		fi
		echo "  wrote $file"
	done
}

setting() { ash settings get global "$1" | tr -d '\r'; }
# Not guarded: putting the phone back is allowed wherever it is by then.
restore_setting() { # restore_setting <name> <value before>
	case "$2" in
	"") ;;
	null) adb -s "$ANDROID_SERIAL" shell settings delete global "$1" </dev/null >/dev/null ;;
	*) adb -s "$ANDROID_SERIAL" shell settings put global "$1" "$2" </dev/null ;;
	esac
}
# The phone is left as it was found, also after a failure or Ctrl-C.
cleanup() {
	trap '' INT TERM HUP
	[ -z "$NIGHT" ] || ash cmd uimode night "$NIGHT" >/dev/null || echo "night mode not restored, it was: $NIGHT" >&2
	restore_setting stay_on_while_plugged_in "$STAY_ON"
	restore_setting heads_up_notifications_enabled "$HEADS_UP"
	[ -z "$SET_UP" ] || teardown >/dev/null
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

night="$(ash cmd uimode night | tr -d '\r')"
case "$night" in "Night mode: "?*) NIGHT="${night#Night mode: }" ;; *) refuse "cannot read the night mode: $night" ;; esac
STAY_ON="$(setting stay_on_while_plugged_in)"
HEADS_UP="$(setting heads_up_notifications_enabled)"
# The screen must not turn off half way, and no notification may drop into a picture.
ash settings put global stay_on_while_plugged_in 15
ash settings put global heads_up_notifications_enabled 0

SET_UP=1
setup || { echo "setup failed" >&2; exit 1; }
for SHOT in "${names[@]}"; do
	echo "[$SHOT]"
	"shot_${SHOT//-/_}"
done
if [ "$FAILS" -eq 0 ]; then echo "ALL OK"; else echo "$FAILS FAILED"; exit 1; fi
