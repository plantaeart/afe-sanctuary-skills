#!/usr/bin/env bash
# Splits failing tests into "mine" (fail only with the working tree) and "pre-existing" (fail on HEAD too).
# Usage: trace.sh [--] <command that prints one failing test id per line on stdout> [args...]
# The command is run twice: on a clean HEAD (changes stashed), then with the changes restored.
# Exit codes: 0 report printed, 1 bad usage, 2 not in a git work tree or nothing to compare, 3 stash/pop failed.
set -euo pipefail

[ "${1:-}" = "--" ] && shift
if [ "$#" -eq 0 ]; then
  echo "usage: trace.sh [--] <command printing failing test ids, one per line> [args...]" >&2
  exit 1
fi
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "trace.sh: not inside a git working tree." >&2
  exit 2
fi
if [ -z "$(git status --porcelain)" ]; then
  echo "trace.sh: working tree is clean, nothing to compare against HEAD." >&2
  exit 2
fi

tmp="$(mktemp -d)"
stashed=0
restore() {
  if [ "$stashed" -eq 1 ]; then
    stashed=0
    git stash pop --quiet || {
      echo "trace.sh: stash pop FAILED; your changes are in the newest stash entry: git stash list" >&2
      exit 3
    }
  fi
}
cleanup() { restore; rm -rf "$tmp"; } # rm-ok: mktemp dir
trap cleanup EXIT

run() { "$@" 2>/dev/null | sort -u || true; }

git stash push -u -m "regression-origin-tracer" --quiet || exit 3
stashed=1
echo "trace.sh: running on HEAD (changes stashed)" >&2
run "$@" >"$tmp/head"
restore
echo "trace.sh: running on working tree" >&2
run "$@" >"$tmp/work"

mine="$(comm -13 "$tmp/head" "$tmp/work")"
old="$(comm -12 "$tmp/head" "$tmp/work")"
healed="$(comm -23 "$tmp/head" "$tmp/work")"

show() { # title, list
  [ -n "$2" ] || return 0
  printf '%s\n' "$1"
  printf '%s\n' "$2" | sed 's/^/    /'
}
show "MY REGRESSIONS (fail only with the working tree):" "$mine"
show "PRE-EXISTING (fail on HEAD too):" "$old"
show "FIXED BY WORKING TREE (fail only on HEAD):" "$healed"
if [ -z "$mine$old$healed" ]; then echo "NO FAILURES reported on either side."; fi
