#!/usr/bin/env bash
# phone-shots.sh against a pretend phone: the scenes run on the named phone only, dark and light,
# the phone is put back, and a real phone outside its Guest is refused.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r "$tmp"' EXIT # rm-ok: our own temporary folder
export PHONE="$tmp" PATH="$tmp:$PATH" SHOTS_ROOT="$tmp/project" SHOTS_OUT="$tmp/out"
unset SHOTS_ANDROID_CONFIG
printf '#!/bin/sh\n' >"$tmp/sleep"

cat >"$tmp/adb" <<'FAKE'
#!/usr/bin/env bash
if [ "$1 $2" != "-s $ANDROID_SERIAL" ]; then echo "$*" >>"$PHONE/stray"; exit 1; fi
shift 2
echo "$*" >>"$PHONE/calls"
case "$*" in
"shell am get-current-user") echo 0 ;;
"shell pm list users") echo 'UserInfo{0:Owner:4c13} running' ;;
"shell dumpsys power") echo mWakefulness=Awake ;;
"shell dumpsys window") echo 'mCurrentFocus=Window{1 u0 com.example.app/com.example.app.Main}' ;;
"shell cmd uimode night") echo 'Night mode: auto' ;;
"shell settings get global "*) echo null ;;
"exec-out screencap -p") echo PNG ;;
esac
FAKE
chmod +x "$tmp/adb" "$tmp/sleep"
mkdir -p "$SHOTS_ROOT/.agents/screenshots"
cat >"$SHOTS_ROOT/.agents/screenshots/android.sh" <<'SCENES'
PACKAGE=com.example.app
ACTIVITY=.Main
shot_home_page() { open --es page home; await_front && snap home; }
SCENES

run() { bash "$here/phone-shots.sh" >"$tmp/said" 2>&1; }
check() {
	echo "FAIL: $1" >&2
	cat "$tmp/said" >&2
	exit 1
}

[ "$(env -u ANDROID_SERIAL bash "$here/phone-shots.sh" --list)" = home-page ] || check "--list"
! env -u ANDROID_SERIAL bash "$here/phone-shots.sh" >"$tmp/said" 2>&1 || check "ran without ANDROID_SERIAL"
[ ! -e "$tmp/calls" ] || check "adb was called without ANDROID_SERIAL"

export ANDROID_SERIAL=emulator-5580
run || check "the shots failed"
[ -s "$SHOTS_OUT/home-page/home.dark.png" ] && [ -s "$SHOTS_OUT/home-page/home.light.png" ] || check "pictures missing"
grep -qx 'shell cmd uimode night auto' "$tmp/calls" || check "the night mode was not put back"
grep -qx 'shell settings delete global stay_on_while_plugged_in' "$tmp/calls" || check "a setting was not put back"
[ ! -e "$tmp/stray" ] || check "adb was called without the named phone"
! SHOTS_OUT="$SHOTS_ROOT/shots" run || check "pictures were allowed inside the project"

: >"$tmp/calls"
! ANDROID_SERIAL=R5CT1234 run || check "a real phone on its owner was pictured"
! grep -qv -e get-current-user -e 'list users' "$tmp/calls" || check "a refused phone was touched"

echo "phone-shots: ALL OK"
