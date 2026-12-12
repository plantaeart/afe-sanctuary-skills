---
name: afe-godot-commit-target
description: Use when, together with afe-godot-commit, the user asks for a commit, a release or to ship a change and several Godot game repositories sit side by side (a workspace folder of games) or the user names a game or gives its path. Lists the repositories with branch and changed files, asks which one the commit is for, then runs afe-godot-commit's script inside it so every printed command works from any folder. Never commits on its own.
license: MIT
compatibility: Needs git and bash, and the afe-godot-commit skill installed next to this one.
---

# Which repository does the commit go to

Each game is its own git repository. `afe-godot-commit` works in the folder you run it from; this skill picks that folder and makes the printed commands carry it. Read `afe-godot-commit` for the message, the version and the decision tree: nothing in it changes, only the script call. `T` below is this skill's `scripts/target.sh`; the folder that holds the games is `$GAMES_DIR` (default: the current folder).

## 1. List the repositories

```bash
bash T list [dir]
```

One line per git repository directly under the folder: `<name> | <path> | <branch> | <N> changed | <version>`. A game elsewhere is not listed: the user gives its full path.

## 2. Ask which one

Through the harness's question tool, with the list in the question text. Recommended first: the only repository with changes, or the one the user named. A repository with `0 changed` has nothing to commit: say so. Skip the question only when the user already named the repository.

## 3. Read that repository's change

`git -C <path> status --short`, `git -C <path> diff HEAD --stat`, `git -C <path> diff HEAD`, `git -C <path> log --oneline -10`, and the untracked files in full. Then write the message as `afe-godot-commit` says (its steps 2 and 3).

## 4. Ship it with `afe-godot-commit`'s tree, in every call

Replace `bash S <subcommand> …` by `bash T ship <slug|path> <subcommand> …`, with the same arguments:

```bash
bash T ship <slug> info "<message>"
bash T ship <slug> commit "<message>"   # cd '<repo>' && git add -A && git commit -m …
```

`commit`, `branch`, `pr`, `push` and `tag-after-merge` print the line with `cd '<repo>' &&` in front, so "Run it for me" and "I copy it" both work from any folder. Ask the same questions as `afe-godot-commit` (run it or copy it, push it), showing the printed line. Never run or push without an answer.

## Never

- Commit, tag or push on your own: this skill only runs when the user asks.
- Pick a repository when several have changes without asking.
- Type a git command by hand: every command comes from the script.
