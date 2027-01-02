#!/usr/bin/env bash
# A real phone is only tested in its Guest user. Run this, or source it and call `guest_only`
# before each adb command. The phone is the one named by ANDROID_SERIAL; a virtual phone passes.

guest_only() {
	local serial=${ANDROID_SERIAL:-} user flags
	if [ -z "$serial" ]; then
		echo "refused: set ANDROID_SERIAL to the phone to test" >&2
		return 1
	fi
	case "$serial" in emulator-*) return 0 ;; esac
	user=$(adb -s "$serial" shell am get-current-user </dev/null | tr -d '\r') || return 1
	# A Guest is told by flag 4, not by its name, which the phone translates.
	flags=$(adb -s "$serial" shell pm list users </dev/null | tr -d '\r' |
		sed -n "s/.*UserInfo{$user:.*:\([0-9a-fA-F]*\)}.*/\1/p")
	if [ -n "$user" ] && [ -n "$flags" ] && (((16#$flags & 4) != 0)); then return 0; fi
	echo "refused: the phone $serial is not on its Guest user (user ${user:-unknown}). Run: phone-guest.sh on" >&2
	return 1
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then guest_only; fi
