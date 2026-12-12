---
name: afe-regression-origin-tracer
description: Decides which failing tests are regressions introduced by the current uncommitted changes and which already fail on HEAD. Use when tests fail and someone calls them pre-existing, out of scope or unrelated, before extending scope to fix them or routing them to a later task. Bundles a script that runs a test command on clean HEAD and on the working tree and diffs the failing sets.
license: MIT
compatibility: Requires git and bash; the project's test runner must be runnable from the shell.
---

# Regression origin tracer

"Those failures were already there" is a claim; this checks it. Doing it by hand (stash, run, pop, run, compare by eye) goes wrong when the pop is forgotten or collides with untracked files. The script keeps the stash/pop safe and prints the diff.

## When

- A hand-off lists failing tests as out of scope, adjacent or pre-existing.
- You are about to ship, or to send work back, because of failures you did not verify.
- The branch carries several uncommitted changes and you need to know whether yours broke a test.

## Run

You supply a command that prints **one failing test id per line on stdout** (and nothing else). Build it from the project's own test runner (see AGENTS.md / README / task runner): use a machine-readable reporter (JUnit, TAP, JSON, verbose) and filter to the failing names with `grep`/`jq`/`awk`.

```bash
bash scripts/trace.sh -- sh -c 'run-the-tests --reporter=json | jq -r "...failing names..."'
```

(Path relative to this skill's folder; use where it is installed.) Both runs use the same command, so ids must be stable between runs (file + test name, no durations).

The script stashes tracked and untracked changes, runs the command on HEAD, restores the changes (also on error, via a trap), runs it again, and prints:

| Group | Meaning | Action |
| --- | --- | --- |
| MY REGRESSIONS | fail only with the working tree | in scope: fix before shipping |
| PRE-EXISTING | fail on HEAD too | not caused by you: report, route to a separate task |
| FIXED BY WORKING TREE | fail only on HEAD | your change healed them: note as a bonus |
| NO FAILURES | green on both | the claim was wrong or the environment differs: re-run |

Exit codes: `0` report printed · `1` usage · `2` not a git tree or clean tree (nothing to compare) · `3` stash/pop failed (the changes are in `git stash list`, restore them first).

## Caveats

- Run time is two full test runs; narrow the command to the failing files when you can.
- Flaky tests show up as "mine" or "healed": re-run the suspects alone before concluding.
- Stashing sweeps up everyone's uncommitted work: do not run it in a worktree another agent or the user is editing; use a separate checkout instead.
- It only classifies; why a test fails is a separate investigation.
- Commits already on the branch are part of HEAD. To test "since the base branch", check out the base in a separate worktree and run the command there.
