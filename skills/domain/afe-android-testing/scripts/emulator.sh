#!/usr/bin/env bash
# Starts the virtual phone on the port named by ANDROID_SERIAL and waits until it has booted.
# Usage: emulator.sh [--window] [-- emulator arguments...]
# Env: ANDROID_SERIAL=emulator-<port> (required), AVD_NAME, AVD_DEVICE, AVD_IMAGE, AVD_GPU,
#      EMULATOR_LOG, EMULATOR_BOOT_TRIES. ANDROID_USER_HOME/ANDROID_AVD_HOME say where AVDs live.
set -euo pipefail

die() { echo "$*" >&2; exit 1; }

serial=${ANDROID_SERIAL:-}
[[ $serial =~ ^emulator-([0-9]{4})$ ]] || die "set ANDROID_SERIAL=emulator-<port> (even port, 5554 to 5682)"
port=${BASH_REMATCH[1]}
((port >= 5554 && port <= 5682 && port % 2 == 0)) || die "not an emulator port: $port (even, 5554 to 5682)"
name=${AVD_NAME:-test-phone}
device=${AVD_DEVICE:-pixel_7}
image=${AVD_IMAGE:-'system-images;android-36;google_apis;x86_64'}
# The default graphics can crash a windowless emulator, and without guest Vulkan a GPU app draws nothing.
gpu=${AVD_GPU:-swangle_indirect}
log=${EMULATOR_LOG:-${TMPDIR:-/tmp}/$serial.log}

window=-no-window
case "${1:-}" in
--window) window='' && shift ;;
'' | --) ;;
*) die "usage: emulator.sh [--window] [-- emulator arguments...]" ;;
esac
[ "${1:-}" != -- ] || shift

# Its daemon would otherwise keep our output open for ever.
adb start-server >/dev/null 2>&1

pid=''
if adb devices | awk -v s="$serial" '$1 == s { found = 1 } END { exit !found }'; then
	running=$(adb -s "$serial" emu avd name </dev/null | tr -d '\r' | sed -n 1p)
	[ "$running" = "$name" ] || die "$serial is taken by another emulator ($running): pick another port"
else
	avds=$(emulator -list-avds)
	if ! grep -qxF -- "$name" <<<"$avds"; then
		echo no | avdmanager create avd --name "$name" --device "$device" --package "$image"
	fi
	# shellcheck disable=SC2086 # an empty $window must vanish
	nohup emulator -avd "$name" -port "$port" $window -no-audio -no-boot-anim -no-snapshot \
		-gpu "$gpu" "$@" >"$log" 2>&1 &
	pid=$!
fi

for _ in $(seq "${EMULATOR_BOOT_TRIES:-300}"); do
	if [ "$(timeout 3 adb -s "$serial" shell getprop sys.boot_completed </dev/null 2>/dev/null | tr -d '\r')" = 1 ]; then
		echo "phone ready: $serial ($name); stop it with: adb -s $serial emu kill"
		exit 0
	fi
	if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
		tail "$log" >&2
		die "the emulator stopped (log: $log)"
	fi
	sleep 2
done
die "$serial did not finish booting (log: $log)"
