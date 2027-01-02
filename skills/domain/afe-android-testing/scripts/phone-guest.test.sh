#!/usr/bin/env bash
# phone-guest.sh and guest-only.sh against a pretend phone: what is created, installed and
# deleted, when a test is refused, and that no other device is ever touched.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -r "$tmp"' EXIT # rm-ok: our own temporary folder
export PHONE="$tmp" APK="$tmp/app.apk" PACKAGE=com.example.app.test PATH="$tmp:$PATH"
unset ACTIVITY GUEST_GRANTS
: >"$APK"
# No waiting on a pretend phone.
printf '#!/bin/sh\n' >"$tmp/sleep"
chmod +x "$tmp/sleep"

cat >"$tmp/adb" <<'FAKE'
#!/usr/bin/env bash
if [ "$1 $2" != "-s $(cat "$PHONE/serial")" ]; then echo "$*" >>"$PHONE/stray"; exit 1; fi
shift 2
echo "$*" >>"$PHONE/calls"
case "$*" in
"shell am get-current-user") cat "$PHONE/current" ;;
"shell am switch-user "*) echo "${!#}" >"$PHONE/current" ;;
"shell pm get-max-users") echo "Maximum supported users: $(cat "$PHONE/max")" ;;
"shell pm list users")
	printf 'Users:\r\n\tUserInfo{0:Owner:4c13} running\r\n'
	[ ! -e "$PHONE/guest" ] || printf '\tUserInfo{11:Invitado:404}\r\n' ;;
"shell pm create-user --guest Guest") : >"$PHONE/guest" ;;
"shell pm remove-user 11") rm "$PHONE/guest" ;; # rm-ok: the pretend user
"shell pm list packages --user 0") [ ! -e "$PHONE/owners" ] || echo package:com.example.app.test ;;
"install "*) [ ! -e "$PHONE/broken" ] ;;
esac
FAKE
chmod +x "$tmp/adb"

phone() { # phone <most users>: a fresh phone on its owner
	echo "$1" >"$tmp/max"
	echo 0 >"$tmp/current"
	: >"$tmp/calls"
	echo R5CT1234 >"$tmp/serial"
	export ANDROID_SERIAL=R5CT1234
	rm -f "$tmp/guest" "$tmp/broken" "$tmp/owners" "$tmp/stray" # rm-ok: the pretend phone's state
}
guarded() { bash "$here/guest-only.sh" 2>/dev/null; }
run() { bash "$here/phone-guest.sh" "$@" >/dev/null 2>&1; }
called() { grep -qF -- "$1" "$tmp/calls"; }
check() {
	echo "FAIL: $1" >&2
	exit 1
}

phone 4
run on || check "on failed"
[ "$(cat "$tmp/current")" = 11 ] || check "on did not switch to the Guest"
called "install --user 11 -r -g" || check "the app was not installed for the Guest alone"
called "settings --user 11 put system screen_off_timeout" || check "the screen timeout was not raised"
! called "settings put global" || check "a setting of the whole phone was changed"
! called "am start" || check "an app was started without ACTIVITY"
run off || check "off failed"
[ "$(cat "$tmp/current")" = 0 ] && [ ! -e "$tmp/guest" ] || check "off did not go back and delete the Guest"
[ "$(grep -n 'switch-user 0' "$tmp/calls" | cut -d: -f1)" -lt "$(grep -n 'remove-user' "$tmp/calls" | cut -d: -f1)" ] ||
	check "the Guest was removed before leaving it"
called "uninstall com.example.app.test" || check "the app's code was left on the phone"
[ ! -e "$tmp/stray" ] || check "adb was called without the named phone"

phone 4
run on || check "on failed"
: >"$tmp/owners"
run off || check "off failed"
! called uninstall || check "the owner's own copy was removed"

phone 4
run off || check "off without a Guest failed"
! called remove-user || check "off removed a user that is not a Guest"

phone 4
: >"$tmp/broken"
! run on || check "a failed install was not reported"
[ "$(cat "$tmp/current")" = 0 ] && [ ! -e "$tmp/guest" ] || check "a failed setup was left behind"

phone 1
! run on || check "a phone with one user was accepted"
! called create-user || check "a user was created on a phone with one user"

# shellcheck disable=SC2016 # expanded when the grants file is sourced
printf 'guest_grants() { ash appops set "$PACKAGE" X allow "$1"; }\n' >"$tmp/grants.sh"
phone 4
ACTIVITY=.Main GUEST_GRANTS="$tmp/grants.sh" run on || check "on with grants failed"
called "appops set com.example.app.test X allow 11" || check "the grants hook did not run"
called "am start -n com.example.app.test/.Main" || check "the app was not started"

printf 'guest_grants() { false; ash true; }\n' >"$tmp/grants.sh"
phone 4
! GUEST_GRANTS="$tmp/grants.sh" run on || check "a failed grant was not reported"
[ "$(cat "$tmp/current")" = 0 ] && [ ! -e "$tmp/guest" ] || check "a setup without its grants was left behind"

phone 4
! GUEST_GRANTS="$tmp/none.sh" run on || check "a missing grants file was accepted"
[ ! -s "$tmp/calls" ] || check "the phone was touched before the grants file was read"

phone 4
! env -u ANDROID_SERIAL bash "$here/phone-guest.sh" off >/dev/null 2>&1 || check "off ran without ANDROID_SERIAL"
! env -u ANDROID_SERIAL bash "$here/guest-only.sh" 2>/dev/null || check "the guard passed without ANDROID_SERIAL"
[ ! -s "$tmp/calls" ] && [ ! -e "$tmp/stray" ] || check "adb was called without ANDROID_SERIAL"

phone 4
! guarded || check "a real phone on its owner was let through"
run on || check "on failed"
guarded || check "the Guest was refused"
echo 0 >"$tmp/current"
! guarded || check "the owner was let through while a Guest exists"
ANDROID_SERIAL=emulator-5580 guarded || check "the virtual phone was refused"

echo "phone-guest: ALL OK"
