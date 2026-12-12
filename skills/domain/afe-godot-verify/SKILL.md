---
name: afe-godot-verify
description: Use when about to declare any change to a Godot game done, and after every fix loop. Runs the deterministic gate (import, scripts, art, lint, unit, scene, e2e - no LLM, no MCP) with one script and reports PASS or FAIL per step with the first failure.
license: MIT
compatibility: Needs bash, godot on the PATH (or GODOT=/path/to/godot), uvx (gdtoolkit for lint, fetched on first run) and GUT in the game's addons/gut. The art step uses python3 with Pillow when afe-godot-art is installed next to this skill.
---

# Verify

```sh
bash <this skill>/scripts/verify.sh [game-folder] [--no-e2e] [--only step,step] [--grep CODE]
```

`game-folder` is the folder with `project.godot` (default: the current folder). If the project wraps this script in its own command (justfile, Makefile, package script), use that.

| Step      | What runs                                                                                    | Fails when                                              |
| --------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `import`  | `godot --headless --import`: imports every asset, rebuilds `.godot/` (the build)             | Godot prints a script or engine error                   |
| `scripts` | `check_scripts.gd` loads and reloads every script outside `addons/`                          | a script has a parse or type error                      |
| `art`     | `sprite.py --check` (skill `afe-godot-art`) on every sprite spec in `assets/source/`          | a spec changed without its sheet, or a sheet is missing |
| `lint`    | `gdlint` and `gdformat --check` (gdtoolkit, through `uvx`) on every script outside `addons/` | a rule is broken, or a file is not formatted            |
| `unit`    | GUT on `test/unit`                                                                           | a test fails, or the folder runs nothing                |
| `scene`   | GUT on `test/scene`                                                                          | same                                                    |
| `e2e`     | GUT on `test/e2e`, then a smoke run of the main scene (thirty frames, headless)              | a test fails, or the game prints an error at start      |

## Running it

- The gate stops at the first failure and prints its first lines and the path of the full log. Fix the cause, never the test (unless the test is wrong), run it again.
- `--no-e2e` is the loop between edits; the full gate is required before a hand-over.
- One test by its code is the TDD loop: `verify.sh . --only unit --grep T-GOD-UNIT-004` (use `--only unit,scene` when unsure which kind).
- A test folder that does not exist yet is "no tests yet". One that exists and runs nothing fails the gate: never create an empty `test/` folder.
- `--only import,art,lint` runs the given steps only. `GODOT=/path/to/godot` picks another binary.

## What it does not cover

- How the game looks and feels: headless mode renders nothing. The user plays the game; for a picture, run with a display (`godot --path . --write-movie frame.png --quit-after 3`) and read the PNG.
- Third-party code: `addons/` is neither swept nor linted.
- Exports and builds: those need export templates and are a release step (`afe-godot-version`).

## Traps

- Godot exits 0 on script errors, and GUT exits 0 when it finds nothing to run: never trust a bare `godot` run; the gate reads the output.
- A step that hangs is killed after ten minutes and fails.
- gdformat and gdlint are fetched by `uvx` on the first run (about two seconds, then cached): a lint step that fails with a network error is not a code problem.
