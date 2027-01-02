# Scene file

`.agents/screenshots/android.sh`, sourced by `phone-shots.sh`.

| Name | Holds |
| --- | --- |
| `PACKAGE`, `ACTIVITY` | required: the app and the activity to start |
| `setup`, `teardown` | optional: before the first shot (install the build), after the last |
| `shot_<name>` | one per scene; run as `<name>` with `_` written `-` |

Helpers: `open [am start extras...]`, `await_front`, `pause <seconds>`, `snap <picture>` (dark and light), `ash <shell command...>`, `adbd <adb args...>` (both guarded and on the named phone), `$ROOT` (the project).

Reach each state without tapping: a debug build that shows any screen by name from an intent extra, on made-up data, gives the same pictures on every phone. Never let a release build accept it.

```bash
# shellcheck shell=bash disable=SC2034
PACKAGE=com.example.app.test
ACTIVITY=com.example.app.MainActivity

setup() { adbd install --user current -r "$ROOT/path/to/debug.apk" >/dev/null; }
teardown() { ash input keyevent KEYCODE_HOME; }

shot_home() {
	local page
	for page in home-empty home-full; do
		open --es screen "$page"
		await_front && pause 1 && snap "$page"
	done
}
```
