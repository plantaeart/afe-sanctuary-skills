#!/usr/bin/env bash
# emulator.sh against pretend adb, emulator and avdmanager: the port comes from ANDROID_SERIAL,
# and another emulator already on it is left alone.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r "$tmp"' EXIT # rm-ok: our own temporary folder
export PHONE="$tmp" PATH="$tmp:$PATH" EMULATOR_LOG="$tmp/emulator.log" EMULATOR_BOOT_TRIES=50
export AVD_NAME=mine
unset AVD_DEVICE AVD_IMAGE AVD_GPU

cat >"$tmp/adb" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >>"$PHONE/calls"
case "$*" in
start-server) ;;
devices) printf 'List of devices attached\n'; cat "$PHONE/devices" ;;
"-s emulator-5580 emu avd name") printf '%s\r\nOK\r\n' "$(cat "$PHONE/avd")" ;;
"-s emulator-5580 shell getprop sys.boot_completed") [ ! -e "$PHONE/booted" ] || echo 1 ;;
*) echo "$*" >>"$PHONE/stray"; exit 1 ;;
esac
FAKE
cat >"$tmp/emulator" <<'FAKE'
#!/usr/bin/env bash
if [ "$1" = -list-avds ]; then cat "$PHONE/avds"; exit; fi
echo "$*" >"$PHONE/started"
: >"$PHONE/booted"
exec sleep 1
FAKE
cat >"$tmp/avdmanager" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >"$PHONE/created"
FAKE
chmod +x "$tmp/adb" "$tmp/emulator" "$tmp/avdmanager"

fresh() {
	: >"$tmp/calls"
	: >"$tmp/devices"
	: >"$tmp/avds"
	rm -f "$tmp/started" "$tmp/created" "$tmp/booted" "$tmp/stray" # rm-ok: the pretend state
}
run() { bash "$here/emulator.sh" "$@" >/dev/null 2>&1; }
check() {
	echo "FAIL: $1" >&2
	exit 1
}
export ANDROID_SERIAL=emulator-5580

fresh
run -- -wipe-data || check "a new phone did not start"
grep -q -- '--name mine --device pixel_7' "$tmp/created" || check "the AVD was not created"
grep -q -- '-avd mine -port 5580 -no-window .* -wipe-data' "$tmp/started" || check "wrong emulator arguments"
[ ! -e "$tmp/stray" ] || check "another device was addressed"

fresh
echo mine >"$tmp/avds"
run --window || check "an existing AVD did not start"
[ ! -e "$tmp/created" ] || check "an existing AVD was created again"
! grep -q -- -no-window "$tmp/started" || check "--window was ignored"

fresh
printf 'emulator-5580\tdevice\n' >"$tmp/devices"
echo mine >"$tmp/avd"
: >"$tmp/booted"
run || check "our running phone was not accepted"
[ ! -e "$tmp/started" ] || check "a second emulator was started"
echo other >"$tmp/avd"
! run || check "another emulator on the port was accepted"
! grep -q 'shell' <(tail -n 1 "$tmp/calls") || check "another emulator was queried further"

fresh
for bad in R5CT1234 emulator-5581 ''; do
	! ANDROID_SERIAL="$bad" run || check "serial '$bad' was accepted"
done
[ ! -s "$tmp/calls" ] || check "adb was called with a bad serial"

echo "emulator: ALL OK"
