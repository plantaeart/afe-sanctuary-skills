#!/usr/bin/env bash
# Safe wrapper around `git stash`: save | pop [ref] | list | drop [ref] | help
# Exit codes: 0 ok, 1 bad usage, 2 not in a git work tree, 3 git failed.
set -euo pipefail

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "stash.sh: not inside a git working tree." >&2
  exit 2
fi

cmd="${1:-help}"
shift || true

case "$cmd" in
  save)
    msg="${1:?usage: stash.sh save \"<message>\"}"
    if [ -z "$(git status --porcelain)" ]; then
      echo "stash.sh: nothing to stash, no entry created."
      exit 0
    fi
    if ! out="$(git stash push -u -m "$msg" 2>&1)"; then
      printf 'stash.sh: stash failed: %s\n' "$out" >&2
      exit 3
    fi
    printf 'stash.sh: stashed as stash@{0} "%s"; tree is clean. Restore with: stash.sh pop\n' "$msg"
    ;;
  pop)
    target="${1:-stash@{0}}"
    if ! out="$(git stash pop "$target" 2>&1)"; then
      printf 'stash.sh: pop failed: %s\n' "$out" >&2
      echo "stash.sh: the entry is kept; the tree may be half applied. Inspect with git status." >&2
      exit 3
    fi
    printf 'stash.sh: popped %s; working tree restored.\n' "$target"
    ;;
  list)
    git stash list
    ;;
  drop)
    target="${1:-stash@{0}}"
    printf 'stash.sh: dropping %s (no undo).\n' "$target"
    git stash drop "$target" || exit 3
    ;;
  help | --help | -h)
    cat <<'USAGE'
Usage:
  stash.sh save "message"   stash tracked + untracked changes (no-op on a clean tree)
  stash.sh pop [ref]        restore a stash (default stash@{0})
  stash.sh list             list stashes
  stash.sh drop [ref]       delete a stash (default stash@{0}), no undo
USAGE
    ;;
  *)
    printf 'stash.sh: unknown command: %s (try: stash.sh help)\n' "$cmd" >&2
    exit 1
    ;;
esac
