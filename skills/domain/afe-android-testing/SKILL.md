---
name: afe-android-testing
description: "Use when an Android app must be run or tested on an emulator or a phone: booting a named emulator, trying a build on a real phone without exposing its owner's data, refusing adb outside the phone's Guest user, writing device tests, or taking dark and light screenshots of the app's screens over adb. Every script acts on the one device named by ANDROID_SERIAL."
license: MIT
compatibility: Needs bash, adb, and for the emulator the Android SDK's emulator, avdmanager and a system image. The phone needs multiple users for the Guest script.
---

# Android testing

Scripts: `S` = this skill's `scripts/` folder, run from the project root.

## Rules

- **Name the device.** `export ANDROID_SERIAL=...` before anything; every script refuses without it and passes it to each adb call. Write `adb -s <serial>` yourself too. Never `adb kill-server`, and never touch an emulator or phone you did not start or were not given: others may be using it.
- **A virtual phone first.** A real phone only in its Guest user, so nothing of the owner's is on screen or in reach.
- **A test package id.** Give test builds their own application id (a `.test` suffix): installing must never replace or delete the app the owner really uses.
- **Fake data only**, in tests and pictures.

## Virtual phone

```bash
export ANDROID_SERIAL=emulator-5580          # the port is the emulator's, even, 5554 to 5682
AVD_NAME=myapp bash $S/emulator.sh           # creates the AVD once, boots, waits; --window to see it
adb -s $ANDROID_SERIAL emu kill              # stop it
```

Settings: `AVD_NAME` (`test-phone`), `AVD_DEVICE` (`pixel_7`), `AVD_IMAGE` (a `system-images;...` package), `AVD_GPU` (`swangle_indirect`), `EMULATOR_LOG`, `EMULATOR_BOOT_TRIES` (300, two seconds each); arguments after `--` go to the emulator. To keep AVDs inside the project, set `ANDROID_USER_HOME` and `ANDROID_AVD_HOME` to a git-ignored folder. A port held by another AVD is refused.

## Real phone

```bash
export ANDROID_SERIAL=<from adb devices>
PACKAGE=com.example.app.test APK=path/to/debug.apk ACTIVITY=.MainActivity bash $S/phone-guest.sh on
PACKAGE=com.example.app.test bash $S/phone-guest.sh off     # DELETES the Guest user and its data
```

`on` creates or reuses the Guest, installs for it alone with its runtime permissions, and rolls back (including the Guest) on any failure. What `-g` does not grant (accessibility service, app ops) goes in a grants file: `GUEST_GRANTS=scripts/grants.sh`; see `references/grants.md`. Ask the owner before `on` and `off`: both switch their phone, and `off` removes whatever the Guest holds.

**Guard every other adb use** on a real phone: `bash $S/guest-only.sh && <the test command>`, or in a script source it and call `guest_only` before each adb command. A virtual phone always passes.

## Device tests

- Ignored by default in the project's runner, run by their own command, one at a time (they share one phone and each reinstalls the app).
- The harness reads `ANDROID_SERIAL`, calls the guard first, and passes `-s` on each call.
- Wait for a state (the window in front, a line in `logcat`, a `dumpsys` value), never a fixed sleep.
- Prove what only a phone can: permissions, services, a restart, the app killed and reopened. Screen logic belongs in headless UI tests.
- Put every changed setting back, also after a failure.

## Screenshots

```bash
bash $S/phone-shots.sh --list
bash $S/phone-shots.sh [name...]             # -> /tmp/screenshots-android/<shot>/<picture>.<dark|light>.png
```

The project owns `.agents/screenshots/android.sh` (or `SHOTS_ANDROID_CONFIG`): format and an example in `references/scenes.md`. The screen must be awake and unlocked; only the app is pictured, and night mode and settings are restored. After a change a user can see, add the scene and **open the pictures**: tests do not look at pixels.

The project should expose these as its own recipes (for example `phone`, `phone-guest on|off`, `phone-shots`) that set `PACKAGE` and `APK`; add them if missing.
