# Contributing

Thanks for helping. A skill here is read by an agent and its scripts run on a stranger's machine, so the bar is: small, clear, safe, project-agnostic.

## Add or change a skill

1. Pick the class: `skills/core/`, `skills/domain/`, or a new `skills/lang/<language>/`, `skills/framework/<name>/`, `skills/tool/<name>/`.
2. Create `skills/<class>/afe-<short-name>/SKILL.md`. The folder and the frontmatter `name` are the same `afe-<short-name>`.
3. Frontmatter: `name`, `description` (what it does **and when to use it**, up to 1024 characters). Optional: `license`, `compatibility`, `metadata`, `allowed-tools`. No other keys.
4. Keep it short (aim for under 150 lines), concrete, no filler. Commands that depend on the project say "use the project's own command" instead of naming one tool.
5. Rebuild the README skill list: `just readme` (or `bash scripts/gen-readme.sh`).
6. Run `just ci` (or `bash scripts/ci.sh`). It must be green.

Skills we do not own do not go in `skills/`: add a line to `third-party.tsv` instead.

## Rules the checks enforce

| Rule | Check |
| --- | --- |
| Valid skill spec | `skills-ref validate` |
| No unsafe skill content | `scripts/check-content.sh` (offline skill-text scan) |
| `afe-` name equals folder, layout, size under 200 KB, no binaries, no symlinks | `scripts/validate-repo.sh` |
| README skill list up to date | `scripts/gen-readme.sh --check` |
| No local paths, emails, tokens or private project names | `scripts/scan-private.sh`, gitleaks |
| Scripts: shellcheck-clean; no network, no `curl \| sh`, no `eval`, no destructive `rm`, no `sudo` | `scripts/check-scripts.sh` |
| A skill's `scripts/` holds runnable scripts only, each with a shebang (`#!/usr/bin/env <interpreter>`) and the executable bit; templates and data go in `assets/` or `references/` | `scripts/check-scripts.sh` |
| Every file is a scanned script type (`sh`, `py`, `js`, `mjs`, `cjs`, `ts`, `gd`, `html`) or plain data (`md`, `txt`, `json`, `tscn`, `godot`, `yml`, `yaml`, `csv`, `tsv`, `svg`); anything else, or an executable or shebang file of another type, is an error | `scripts/check-scripts.sh` |
| Every test file runs: `*.test.sh` (bash), `*.test.py` (python3), `*.test.ts\|mjs\|js\|cjs` (node); a test in another language is an error | `scripts/run-tests.sh` |
| Workflows pinned and least-privilege | zizmor |

A script in a language that is not listed is refused on purpose, so nothing ships without being scanned. To allow a new language, add its scanner (and a test runner) to `scripts/check-scripts.sh` and `scripts/run-tests.sh` in the same PR.

A script is only worth shipping if it is deterministic and read-only or confined to the project. Prefer no script.

## Set up

```bash
direnv allow        # nix + direnv: uv, node, shellcheck, gitleaks, zizmor
just setup          # installs skills-ref (pinned)
just ci
```

Without Nix, install `uv`, Node, `shellcheck` and `gitleaks` yourself; a missing tool is skipped locally and fails in CI.

## Pull requests

Small and focused. The PR template has the checklist. A maintainer reviews every change (CODEOWNERS).
