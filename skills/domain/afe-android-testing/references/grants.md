# Grants file

A bash file defining `guest_grants <user id>`. It is sourced before the phone is touched and run after the install. `ash <command...>` is `adb shell` on the named phone. Any failing command rolls the whole setup back, so do not add `|| true` to a grant the tests need.

```bash
# shellcheck shell=bash
guest_grants() {
	local service="$PACKAGE/com.example.app.MyService"
	ash appops set --user "$1" "$PACKAGE" SYSTEM_ALERT_WINDOW allow
	# Just after an install a phone may drop this write without a word: written until it is kept.
	for _ in 1 2 3 4 5; do
		ash settings --user "$1" put secure enabled_accessibility_services "$service"
		ash settings --user "$1" put secure accessibility_enabled 1
		sleep 3
		[ "$(ash settings --user "$1" get secure enabled_accessibility_services)" != "$service" ] || return 0
	done
	return 1
}
```

Pass `--user "$1"` on every per-user command: without it the command may change the owner.
