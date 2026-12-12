---
name: afe-git-stash
description: Safe wrapper for temporarily setting the working tree aside with git stash (save, pop, list, drop) with explicit exit codes and recovery hints. Use when you need to test a baseline on a clean HEAD, switch branches mid-change, or hold a diff aside, instead of running raw git stash push and pop.
license: MIT
compatibility: Requires git and bash (Linux or macOS).
---

# Git stash, safely

Raw `git stash` has sharp edges:

- `push -u` without a matching `pop` leaves work hidden and the tree inconsistent.
- `push` with nothing to stash creates no entry, so a following `pop` restores an unrelated old stash.
- `pop` can conflict with files created since, and a failed pop keeps the stash (good) but leaves the tree half applied.
- Stashes accumulate and are identified only by index.

`scripts/stash.sh` removes those traps. Run it from inside the repository.

## Use

```bash
bash scripts/stash.sh save "why this is set aside"   # stashes tracked + untracked changes
bash scripts/stash.sh pop                            # restores the newest stash (or: pop 'stash@{1}')
bash scripts/stash.sh list
bash scripts/stash.sh drop 'stash@{0}'               # destroys the entry, no undo
```

(Path is relative to this skill folder; use the path where the skill is installed.)

Exit codes: `0` ok · `1` bad usage · `2` not inside a git working tree · `3` git failed (inspect `git status`, the stash entry is still there if `pop` failed).

## Behaviour

- `save` refuses when there is nothing to stash (exit 0, says so) so a later `pop` cannot take someone else's entry.
- Ignored files are not stashed (`-u` covers untracked only); build output stays in place.
- `pop` after a conflict: resolve or `git checkout -- .` the partial result, then `pop` again; never `drop` until the work is back.

## Rules

- Every `save` has a planned `pop` in the same task; say in the hand-over if one is left behind.
- Prefer a commit on a scratch branch over a stash when the change must survive more than one session.
- Never stash in a shared worktree where another agent or the user is editing: their uncommitted work would be swept up with yours.
