#!/usr/bin/env bash
# Tries an app on a real phone in its Guest user, so nothing of the owner's is ever on screen.
# Usage: phone-guest.sh on|off      (the phone named by ANDROID_SERIAL)
#   on   creates or reuses the Guest, switches to it, keeps its screen on, installs the app for
#        the Guest alone with its runtime permissions, runs the grants hook and starts the app.
#        On any failure it goes back to the owner and says so: nothing must be tested then.
#   off  goes back to the owner and DELETES the Guest user, with all its data.
# Env: ANDROID_SERIAL and PACKAGE (required), APK (required for `on`), ACTIVITY (started after),
#      GUEST_GRANTS: a bash file defining `guest_grants <user id>`; it may call `ash <command...>`.
set -euo pipefail

die() { echo "$*" >&2; exit 1; }
adbs() { adb -s "$ANDROID_SERIAL" "$@" </dev/null; }
ash() { adbs shell "$@" | tr -d '\r'; }
current() { ash am get-current-user; }
users() { ash pm list users | sed -n 's/.*UserInfo{\([0-9]*\):.*:\([0-9a-fA-F]*\)}.*/\1 \2/p'; }
# A Guest is told by flag 4, not by its name, which the phone translates.
guest() {
	users | while read -r id flags; do
		if (((16#$flags & 4) != 0)); then echo "$id"; fi
	done
}
listed() { ash pm list packages "$@" | grep -x "package:$PACKAGE" >/dev/null; }
switch_to() {
	ash am switch-user "$1"
	for _ in $(seq 30); do
		if [ "$(current)" = "$1" ]; then return; fi
		sleep 1
	done
	die "the phone did not switch to user $1"
}

off() {
	local id other rest
	id=$(guest)
	if [ -z "$id" ]; then
		echo "no Guest user: nothing to delete"
		return
	fi
	# shortcut: back to the owner (user 0), not to another user who may have started this.
	if [ "$(current)" != 0 ]; then switch_to 0; fi
	ash pm remove-user "$id" >/dev/null
	[ -z "$(guest)" ] || die "the Guest user $id is still there: remove it in Settings, Users"
	# The app's code stays after its only user is gone. Another user's own copy is left alone.
	rest=$(users)
	while read -r other _; do
		if listed --user "$other"; then rest=kept && break; fi
	done <<<"$rest"
	if [ "$rest" != kept ]; then
		# Removing it may say it failed, and work: what is left is what counts.
		adbs uninstall "$PACKAGE" >/dev/null 2>&1 || true
		! listed -u || die "$PACKAGE is still on the phone: adb -s $ANDROID_SERIAL uninstall $PACKAGE"
	fi
	echo "Guest deleted; the phone is back on the owner (unlock it)"
}

on() {
	local max id
	[ -f "${APK:-}" ] || die "no app to install: set APK to a built APK (got: ${APK:-nothing})"
	max=$(ash pm get-max-users | grep -o '[0-9]*$')
	[ "${max:-1}" -gt 1 ] || die "this phone has no multiple users"
	# A half-made setup is taken down again.
	trap 'echo "phone-guest on FAILED: going back to the owner, test nothing" >&2; off' EXIT
	id=$(guest)
	if [ -z "$id" ]; then
		ash pm create-user --guest Guest >/dev/null
		id=$(guest)
		[ -n "$id" ] || die "the phone refused a Guest user: allow it in Settings, Users"
	fi
	switch_to "$id"
	ash input keyevent KEYCODE_WAKEUP
	ash wm dismiss-keyguard
	# The longest there is; it goes away with the Guest.
	ash settings --user "$id" put system screen_off_timeout 2147483647
	adbs install --user "$id" -r -g "$APK" >/dev/null
	if [ -n "${GUEST_GRANTS:-}" ]; then guest_grants "$id"; fi
	if [ -n "${ACTIVITY:-}" ]; then ash am start -n "$PACKAGE/$ACTIVITY" >/dev/null; fi
	trap - EXIT
	echo "the phone is on the Guest user ($id) with the app; when done: phone-guest.sh off"
}

case "${1:-}" in
on | off) ;;
*) die "usage: phone-guest.sh on|off" ;;
esac
[ -n "${ANDROID_SERIAL:-}" ] || die "set ANDROID_SERIAL to the phone to use (adb devices)"
[ -n "${PACKAGE:-}" ] || die "set PACKAGE to the app's package id"
# Read before anything is changed on the phone.
if [ -n "${GUEST_GRANTS:-}" ]; then
	[ -f "$GUEST_GRANTS" ] || die "no grants file: $GUEST_GRANTS"
	# shellcheck disable=SC1090 # the project's own grants
	. "$GUEST_GRANTS"
	declare -F guest_grants >/dev/null || die "$GUEST_GRANTS defines no guest_grants function"
fi
"$1"
