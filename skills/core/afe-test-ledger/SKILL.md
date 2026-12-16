---
name: afe-test-ledger
description: Use when testing a branch with several changes, after a failed test run, or before saying a change is done or ready to commit, in a project that uses spec test codes (afe-spec). A per-test report in a git-ignored session folder - which tests passed, which failed, and which passed results are stale because the test's own file or something it connects to changed (a method it uses, directly or through another file) - so you rerun only failed and stale tests and know when everything is green.
license: MIT
compatibility: Needs the afe-spec skill installed next to this one, git, and node 22.18+ (type stripping), no dependency. Method-level connections use the project's own TypeScript (its node_modules, or SPEC_TYPESCRIPT); without it, connections are whole files.
---

# Test ledger

A test that passed is still true until something it depends on changes. This skill records, per test code, whether it passed and what it depended on at that moment, then tells you which tests to run now. It never runs tests; the project's runner does.

Pairs with `afe-spec` (the test codes, `refs`, and the dependency fingerprints), `afe-verify` (the ladder this makes cheaper) and `afe-testing`.

## Before the first use

1. The project has specs with test codes (`afe-spec`): tests carry codes like `T-UNIT-014` in their title or name.
2. A `ledger` recipe in the project's `justfile` (or script) runs `node <skills folder>/afe-test-ledger/scripts/ledger.ts "$@"` (with `--disable-warning=MODULE_TYPELESS_PACKAGE_JSON` after `node` when the project's `package.json` has no `"type"`). If it is missing, tell the user and add it. Below, `ledger` means that recipe.
3. `.afe/` is in the project's `.gitignore`. Without it the ledger refuses to write.

## The loop

1. `ledger status`: every test in scope with its report (`PASS`, `FAIL`, `NOT-RUN`), its dirty state, and the action. Scope is the tests that reach what changed since the merge-base with `main` (`--base <ref>` to change it), plus every test already recorded. Nothing recorded yet: every selected test is `RUN`.
2. `ledger todo --runner vitest|jest|playwright|pytest|ids`: the filter for exactly the tests to run (`RERUN` and `RUN`). Run those and no others, with the runner's JSON or JUnit report.
3. `ledger ingest <report>` records every test code the report names (or `ledger record <T-code> pass|fail`). A pass records what the test depends on right now.
4. Back to 1. Everything `SKIP` means exit 0: all tests in scope passed and nothing they depend on changed.

| Action | Means |
| --- | --- |
| `SKIP` | `PASS` and clean: do not run it again |
| `RERUN` | `FAIL`, or `PASS` but dirty |
| `RUN` | never ran in this session |

| Dirty | Means |
| --- | --- |
| `clean` | nothing it depends on changed since it passed |
| `file` | its own file or spec, something it uses (a method, a file), or a file its spec refers to changed |
| `link` | only something reached through those changed: a method it uses calls another that changed, or a related spec did. `via` names the unit that moved |

## Rules

- Trust the ledger over your memory: a test marked `SKIP` is not rerun, a test marked `RERUN` is not skipped because "it cannot be affected". A false stale is cheap; a false clean is not, and the ledger errs toward stale.
- After a `FAIL`, fix the cause, then rerun only that test (rung 2 of `afe-verify`); it goes `SKIP` when it passes. Never edit a report by hand: `ledger reset <session>` and start over instead.
- Done means `ledger status` exits 0, then the project's full gate once (`afe-verify`, rung 3). The ledger covers tests that specs name; typecheck, lint, build and untagged tests are not in it (`status` lists changed files no test reaches).
- A session is one folder, `.afe/test-reports/<session>/`, named by `--session`, else the branch. `ledger sessions` lists them, `ledger reset <session>` or `ledger reset --all` deletes them.

## Limits

Connections are found by quoted import paths and, with TypeScript, by the symbols a file uses; dynamic imports, string lookups, class methods (a class is one unit) and package versions are not seen. A test that names no code is not in the ledger. Details, the report format and runner recipes: `references/ledger.md`.
