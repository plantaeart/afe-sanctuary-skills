# afe-sanctuary-skills: agent guide

## Purpose

A library of **agent skills that help software development**: spec-first work, testing, verification, commits and releases, context gathering, and so on. Each skill is a folder with a `SKILL.md` (and optional `scripts/`, `references/`, `templates/`) that a coding agent reads and follows.

- **Every skill here is project-agnostic.** It must work on any repository. Nothing in a skill may name a project, a path on someone's machine, a person, a registry, a tool version or a private repo. Where a command depends on the project, the skill says "use the project's own command" or reads it from a project file (README, AGENTS.md, `package.json`, `justfile`, CI config).
- **Skills are installed into other repos**, never edited there: `npx skills add plantaeart/afe-sanctuary-skills --skill <name>`. A fix to an installed skill is made here, merged, then pulled with `npx skills update`.
- **Some skills work together** and must be installed together (see Bundles).

## Layout

```
skills/<class>/afe-<name>/SKILL.md   class: core (any language), domain (a field), lang/<l>, framework/<f>, tool/<t>
third-party.tsv                      skills used but not owned (listed, never copied)
scripts/                             the validators (same code locally and in CI)
README.md                            the skill list is generated: `just readme`
```

Rules for adding or changing a skill: `CONTRIBUTING.md`. What each check does and how CI is set up: `README.dev.md`. Run `just ci` (or `bash scripts/ci.sh`) before handing over; it must be green.

## Bundles

A skill that names another skill needs it. Install the whole bundle. When a skill starts to name another one, update this table in the same change.

| Bundle | Skills | Install |
| --- | --- | --- |
| Spec and test | `afe-spec` (holds the spec tool), `afe-testing`, `afe-verify`, `afe-test-ledger` (+ `afe-spec-retro`, `afe-delegation-plan` build on `afe-spec`) | `--skill afe-spec --skill afe-testing --skill afe-verify` |
| Ship | `afe-commit`, `afe-verify`, `afe-version`, `afe-release` (+ `afe-ci-check`) | `--skill afe-commit --skill afe-verify --skill afe-version --skill afe-release` |
| Maintain the sanctuary | `afe-sanctuary-skill-maintain`, `afe-sanctuary-skill-update` | `--skill afe-sanctuary-skill-maintain --skill afe-sanctuary-skill-update` |
| Godot | the `afe-godot-*` skills (new, spec, testing, verify, art, commit, version, delegation-plan) and `afe-spec` (the tool `afe-godot-spec` runs) | `--skill afe-spec --skill afe-godot-new` and what it names |
| Graft | `afe-graft-publish`, `afe-ci-check`, `afe-commit`, `afe-release`, `afe-logo-creator` | `--skill afe-graft-publish` and what it names |
| App testing | `afe-gpui-testing` (with `afe-testing`, its workflow), `afe-android-testing` for a phone app | `--skill afe-gpui-testing --skill afe-android-testing --skill afe-testing` |

`afe-get-context` points at the Ship bundle. The other skills stand alone.

## Project settings: `.agents/skills.config.yaml`

What differs from one project to the next is data in the project, validated by the skill that reads it; the skill never changes. Each skill has its own section and refuses an unknown key (a typo must not switch a setting off):

| Section | Read by | Holds |
| --- | --- | --- |
| `verify:` | `afe-verify` (`gate.ts`) | the gate's steps, parallelism, cleanup, retry parsers |
| `project:` | `afe-commit`, `afe-version`, `afe-release` | `versionFile`, `tagPrefix`, `tagVariants`, `base` |
| `version:` | `afe-version` | `changelog`, `tool` (the project's own bump command) |
| `release:` | `afe-release` | the container image to push |

`afe-spec` reads `specs/spec-template.yaml` (its own rules file) and `afe-get-context` prints `.agents/context-footer.md` as it is. The reader is `yaml-lite.ts` (a YAML subset, no dependency); bash scripts call `config-get.ts`. Skills install separately, so each one that reads the file carries a copy of those two files, and `scripts/check-scripts.sh` fails when a copy differs from its source of truth (`afe-spec` for `yaml-lite.ts`, `afe-commit` for `config-get.ts`). Change the source, then copy it over. A project with no config file works with each skill's defaults and needs no node for the bash scripts.

## Rules for working here

- **Generic first.** Project constants become flags, template values or reads of the project's own files. No project names, absolute paths, emails, tokens or internal URLs (`scripts/scan-private.sh` enforces part of it).
- **Scripts** are deterministic and offline: no network, no `eval`, no `sudo`, no recursive delete on a variable path, no dependency to install. Each file in a skill's `scripts/` has a shebang and the executable bit. Allowed languages: sh, py, js/mjs/cjs, ts (run by node type stripping), gd. Tests are `*.test.sh|py|ts|mjs|js|cjs` and run through `scripts/run-tests.sh`. Prefer no script when prose is enough.
- **Test first.** A script gets its failing test before its code, built on throwaway fixtures, never on another project's data.
- **Keep `SKILL.md` short** (aim under 150 lines); move bulk to `references/`.
- **Justfile recipes are a precondition, not a dependency.** If a skill needs a recipe in the target repo (for example one that runs its script), its text names the recipe. When the recipe is missing, the agent tells the user and adds it to the project's `justfile`; the skill never edits its own installed copy.
- Never commit, push or open a PR on your own initiative; do it when the user asks. Commit messages are one line, `type: summary`.

## Extracting a skill from another repo

The owner's other repos (for example `agent-for-everyone`, the app these skills grew out of) hold tools that deserve to be shared. The flow, in order:

1. Read the source (read-only) and say what is generic and what is project-specific.
2. Port the generic part here, on a branch. Constants, names and paths become flags, a template or reads of the project's own files. Dependencies are replaced (no package installs).
3. Write its tests first, on fixtures made for the test.
4. `just readme`, then `just ci` green, then a PR.
5. After the merge, in the source repo: `npx skills update`, delete its own copy, add the recipe the skill asks for. Its project specifics stay in its own docs.
