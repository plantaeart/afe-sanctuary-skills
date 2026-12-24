---
name: afe-godot-verify
description: Use when about to declare any change to a Godot game done, and after every fix loop. Runs the deterministic gate (import, scripts, art, lint, unit, scene, e2e, look - no LLM, no MCP) with one script, reports PASS or FAIL per step with the first failure, and takes the pictures of the game you must open before a hand-over.
license: MIT
compatibility: Needs bash, godot on the PATH (or GODOT=/path/to/godot), uvx (gdtoolkit for lint, fetched on first run) and GUT in the game's addons/gut. The art step uses python3 with Pillow (and node with three.js for 3D models) when afe-godot-art is installed next to this skill; the look step uses afe-godot-testing, and a display or xvfb-run.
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
| `art`     | `--check` (skill `afe-godot-art`) on every sprite, tileset and 3D model spec in `assets/source/`, then every `.glb` imports with a mesh | a spec changed without its output (`art.sh --outdated` makes it again), an output is missing, or a model has no mesh |
| `lint`    | `gdlint` and `gdformat --check` (gdtoolkit, through `uvx`) on every script outside `addons/` | a rule is broken, or a file is not formatted            |
| `unit`    | GUT on `test/unit`                                                                           | a test fails, or the folder runs nothing                |
| `scene`   | GUT on `test/scene`                                                                          | same                                                    |
| `e2e`     | GUT on `test/e2e`, then a smoke run of the main scene (thirty frames, headless)              | a test fails, or the game prints an error at start      |
| `look`    | `shot.sh --overview` (skill `afe-godot-testing`): the player's view and the overview of the main scene; prints their paths (`test-results/shots/`). SKIP, with the reason, without a display | the game raises a script error while drawing, or no picture is written |

## Running it

- The gate stops at the first failure and prints its first lines and the path of the full log. Fix the cause, never the test (unless the test is wrong), run it again.
- **`look` passing means the pictures exist, not that they look right.** Open each one with your file tool, list what looks wrong against what was asked, fix it and run again (the checklist is in `afe-godot-testing`, "Looking at the game"). The hand-over names the pictures you opened.
- `--no-e2e` (no `e2e`, no `look`) is the loop between edits; the full gate is required before a hand-over.
- One test by its code is the TDD loop: `verify.sh . --only unit --grep T-GOD-UNIT-004` (use `--only unit,scene` when unsure which kind).
- A test folder that does not exist yet is "no tests yet". One that exists and runs nothing fails the gate: never create an empty `test/` folder.
- `--only import,art,lint` runs the given steps only; `--only look` takes the pictures alone. `GODOT=/path/to/godot` picks another binary.

## What it does not cover

- Whether the pictures look right: you open them and judge. Other scenes and states than the start of the main scene: `shot.sh` and sessions with `screenshot` steps, each with its subject (`--to level-1`, `afe-godot-testing`). Say the look was not checked only when `look` was a SKIP.
- How the game feels and performs: the user plays it.
- Third-party code: `addons/` is neither swept nor linted.
- Exports and builds: those need export templates and are a release step (`afe-godot-version`).

## Traps

- Godot exits 0 on script errors, and GUT exits 0 when it finds nothing to run: never trust a bare `godot` run; the gate reads the output.
- A step that hangs is killed after ten minutes and fails.
- gdformat and gdlint are fetched by `uvx` on the first run (about two seconds, then cached): a lint step that fails with a network error is not a code problem.
