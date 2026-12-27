#!/usr/bin/env bash
# Self-check of validate-skills.sh: it runs the validators already installed and never downloads one.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT # rm-ok: a mktemp folder of this test
mkdir -p "$tmp/skills/afe-x" "$tmp/bin"
printf -- '---\nname: afe-x\ndescription: Use when testing.\n---\n' >"$tmp/skills/afe-x/SKILL.md"
for tool in bash find sort dirname head grep; do ln -s "$(type -P "$tool")" "$tmp/bin/$tool"; done

stub() { # name, body
  printf '#!/bin/sh\n%s\n' "$2" >"$tmp/bin/$1"
  chmod 755 "$tmp/bin/$1"
}
# a package runner that must never be called
stub npx 'echo "DOWNLOADED"; exit 1'

fails=0
check() { # label, wanted exit, wanted text, CI value
  local out code=0
  out="$(PATH="$tmp/bin" CI="$4" "$tmp/bin/bash" "$here/validate-skills.sh" "$tmp/skills" 2>&1)" || code=$?
  if [ "$code" -ne "$2" ] || ! printf '%s' "$out" | grep -qF -- "$3" || printf '%s' "$out" | grep -q DOWNLOADED; then
    printf 'FAIL: %s (exit %s)\n%s\n' "$1" "$code" "$out" >&2
    fails=$((fails + 1))
  fi
}

check "a missing validator is skipped locally" 0 "skill-check not installed" ""
check "a missing validator fails in CI" 1 "skill-check is required in CI" "true"
stub skills-ref 'exit 0'
stub skill-check 'echo "ran: $*"'
check "an installed skill-check runs on the folder" 0 "ran: check --no-security-scan $tmp/skills" "true"
stub skill-check 'exit 1'
check "a failing skill-check fails the run" 1 "" "true"

[ "$fails" -eq 0 ] && echo "ok validate-skills" || exit 1
