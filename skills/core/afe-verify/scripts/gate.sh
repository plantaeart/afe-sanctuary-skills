#!/usr/bin/env bash
# Deterministic quality gate: runs the project's own commands in a fixed order and reports PASS/FAIL per step
# plus the first lines of the first failure. It knows no toolchain: the project supplies each command.
#
# Usage: GATE_TYPECHECK='npm run check' GATE_LINT='npm run lint' GATE_BUILD='npm run build' \
#        GATE_UNIT='npm test' GATE_E2E='npm run test:e2e' gate.sh [--fail-fast] [--no-e2e] [--changed]
#
# Order: typecheck, lint, build, unit, e2e. A step whose variable is unset is reported SKIP.
# A command is split on spaces and run directly (no pipes, no &&, no quoting): wrap anything fancier in a
# script or a recipe of the project. Run from the repo root (or any folder: it moves to the git root).
# Every step runs to its end unless --fail-fast. GATE_STEP_TIMEOUT (seconds, default 1500) kills a hung
# step when `timeout` exists. Logs go to $GATE_LOGS or a temp folder. Exit 1 when any step failed.
#
# Optional, all per step (NAME is TYPECHECK, LINT, BUILD, UNIT or E2E):
#   GATE_JOBS=<n>          run up to n steps at once (default 1: one after the other, in the order above). With
#                          n > 1 the build runs first and alone: the other steps read its output.
#   GATE_INPUTS_<NAME>     the git pathspecs a step reads (default: the whole repo). A step that passed on the exact
#                          same files (and command) is not run again: CACHED. GATE_FRESH=1 runs everything.
#                          The cache lives in the git folder (never committed, per checkout); GATE_CACHE moves it.
#   GATE_RETRY_<NAME>      a command that reruns what failed alone (for the project to supply). If it passes, the
#                          step is a FLAKE (failed under load, passes alone): the gate passes, nothing is cached.
#   GATE_<NAME>_CHANGED    with --changed, run this instead (the tests and files the change touches). A step with none
#                          runs as usual, except e2e, which is left out. --changed is a loop between edits, never
#                          the gate before hand-over, and it neither reads nor writes the cache.
# When GITHUB_STEP_SUMMARY is set (CI), a table of the steps is appended to it.
# A full pass (no --changed, no --no-e2e) also records a fingerprint of the whole tree in the cache folder
# (`_gate-pass`), which the afe-commit ship script reads to warn before a push or a PR when the gate has not passed
# on the exact tree it is about to send.
set -euo pipefail

fail_fast=0
skip_e2e=0
changed=0
for arg in "$@"; do
  case "$arg" in
    --fail-fast) fail_fast=1 ;;
    --no-e2e) skip_e2e=1 ;;
    --changed) changed=1 ;;
    *) echo "usage: gate.sh [--fail-fast] [--no-e2e] [--changed]" >&2; exit 2 ;;
  esac
done

cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
logs="${GATE_LOGS:-$(mktemp -d)}"
mkdir -p "$logs"
limit="${GATE_STEP_TIMEOUT:-1500}"
jobs_max="${GATE_JOBS:-1}"
git_dir="$(git rev-parse --absolute-git-dir 2>/dev/null || true)"
cache_dir="${GATE_CACHE:-${git_dir:+$git_dir/afe-gate-cache}}"
# the files of a previous run are gone; a step's result file says how it ended
rm -f -- "$logs"/*.result "$logs"/*.secs

steps=(typecheck lint build unit e2e)
declare -A cmds=() retry=() inputs=() fp=()
for s in "${steps[@]}"; do
  up="${s^^}"
  name="GATE_$up"
  cmd_var="GATE_${up}_CHANGED"
  cmds[$s]="${!name:-}"
  if [ "$changed" -eq 1 ]; then
    if [ -n "${!cmd_var:-}" ]; then cmds[$s]="${!cmd_var}"; elif [ "$s" = e2e ]; then cmds[$s]=""; fi
  fi
  retry_var="GATE_RETRY_$up"
  retry[$s]="${!retry_var:-}"
  inputs_var="GATE_INPUTS_$up"
  inputs[$s]="${!inputs_var:-.}"
done
[ "$skip_e2e" -eq 1 ] && cmds[e2e]=""

configured=0
for s in "${steps[@]}"; do [ -n "${cmds[$s]}" ] && configured=$((configured + 1)); done
[ "$configured" -gt 0 ] || { echo "No step configured: set GATE_TYPECHECK, GATE_LINT, GATE_BUILD, GATE_UNIT and/or GATE_E2E to the project's commands." >&2; exit 2; }

# The whole tree as a hash: the content of every file git does not ignore, committed or not.
tree_hash() { git ls-files -coz --exclude-standard | xargs -0 sha256sum 2>/dev/null | sha256sum | cut -c1-24; }
tree_before=""
[ -n "$cache_dir" ] && tree_before="$(tree_hash)"

# What a step reads, as a hash: the content of the files that can change its result (committed or not, untracked
# included, ignored left out) and its command. Empty when there is no git: no cache then.
fingerprint() {
  local s=$1 paths
  [ -n "$cache_dir" ] || return 1
  read -r -a paths <<<"${inputs[$s]}"
  { printf '%s\n' "${cmds[$s]}"; git ls-files -coz --exclude-standard -- "${paths[@]}" | xargs -0 sha256sum 2>/dev/null; } | sha256sum | cut -c1-24
}

run_step() { # name: run it, retry it alone when it failed and a retry command exists, print its line
  local s=$1 started=$SECONDS argv rargv result=PASS run rrun
  read -r -a argv <<<"${cmds[$s]}"
  if command -v timeout >/dev/null 2>&1; then run=(timeout "$limit" "${argv[@]}"); else run=("${argv[@]}"); fi
  if ! "${run[@]}" >"$logs/$s.log" 2>&1; then
    result=FAIL
    if [ -n "${retry[$s]}" ]; then
      read -r -a rargv <<<"${retry[$s]}"
      if command -v timeout >/dev/null 2>&1; then rrun=(timeout "$limit" "${rargv[@]}"); else rrun=("${rargv[@]}"); fi
      if "${rrun[@]}" >"$logs/$s.retry.log" 2>&1; then result=FLAKE; fi
    fi
  fi
  echo "$((SECONDS - started))" >"$logs/$s.secs"
  echo "$result" >"$logs/$s.result"
  echo "$result $s ($((SECONDS - started))s)"
}

# Steps to run: those with a command that did not already pass on these exact files.
queue=()
for s in "${steps[@]}"; do
  [ -n "${cmds[$s]}" ] || continue
  if [ "$changed" -eq 0 ]; then
    fp[$s]="$(fingerprint "$s" || true)"
    if [ -z "${GATE_FRESH:-}" ] && [ -n "${fp[$s]}" ] && [ "$(cat "$cache_dir/$s" 2>/dev/null || true)" = "${fp[$s]}" ]; then
      echo "CACHED $s (passed on these exact files; GATE_FRESH=1 runs it again)"
      echo CACHED >"$logs/$s.result"
      echo 0 >"$logs/$s.secs"
      continue
    fi
  fi
  queue+=("$s")
done

failed_now() { grep -qx FAIL "$logs"/*.result 2>/dev/null; }

if [ "$jobs_max" -le 1 ]; then
  for s in "${queue[@]}"; do
    run_step "$s"
    if [ "$fail_fast" -eq 1 ] && failed_now; then break; fi
  done
else
  rest=()
  for s in "${queue[@]}"; do
    if [ "$s" = build ]; then run_step build; else rest+=("$s"); fi
  done
  if ! { [ "$fail_fast" -eq 1 ] && failed_now; }; then
    for s in "${rest[@]}"; do
      while [ "$(jobs -rp | wc -l)" -ge "$jobs_max" ]; do wait -n || true; done
      if [ "$fail_fast" -eq 1 ] && failed_now; then break; fi
      run_step "$s" &
    done
  fi
  wait || true
fi

# Remember the first-time passes, if the files did not change while the step ran (a pass seen on a half-edited tree
# says nothing about the tree it started from).
if [ "$changed" -eq 0 ] && [ -n "$cache_dir" ]; then
  for s in "${queue[@]}"; do
    [ "$(cat "$logs/$s.result" 2>/dev/null || true)" = PASS ] && [ -n "${fp[$s]:-}" ] || continue
    if [ "$(fingerprint "$s" || true)" = "${fp[$s]}" ]; then
      mkdir -p "$cache_dir"
      echo "${fp[$s]}" >"$cache_dir/$s"
    fi
  done
fi

summary=()
first_failed=""
for s in "${steps[@]}"; do
  if [ -z "${cmds[$s]}" ]; then summary+=("SKIP $s"); continue; fi
  result="$(cat "$logs/$s.result" 2>/dev/null || echo "NOT-RUN")"
  summary+=("$result $s ($(cat "$logs/$s.secs" 2>/dev/null || echo 0)s)")
  if [ "$result" = FAIL ] && [ -z "$first_failed" ]; then first_failed=$s; fi
done

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### gate"
    echo
    echo "| Step | Result | Ran (s) |"
    echo "| --- | --- | ---: |"
    for s in "${steps[@]}"; do
      if [ -z "${cmds[$s]}" ]; then echo "| $s | SKIP | - |"; continue; fi
      echo "| $s | $(cat "$logs/$s.result" 2>/dev/null || echo NOT-RUN) | $(cat "$logs/$s.secs" 2>/dev/null || echo 0) |"
    done
  } >>"$GITHUB_STEP_SUMMARY"
fi

echo
printf '%s\n' "${summary[@]}"
if [ -n "$first_failed" ]; then
  echo
  echo "First failure: $first_failed (full log: $logs/$first_failed.log)"
  grep -E -i -m 25 'error|fail|✘|panic|exception' "$logs/$first_failed.log" || tail -n 25 "$logs/$first_failed.log"
  exit 1
fi
if [ "$changed" -eq 1 ]; then echo "GATE PASS (--changed: a loop between edits, not the gate: run it without the flag before handing over)"; exit 0; fi
if [ "$skip_e2e" -eq 0 ] && [ -n "$cache_dir" ] && [ "$(tree_hash)" = "$tree_before" ]; then
  mkdir -p "$cache_dir"
  echo "$tree_before" >"$cache_dir/_gate-pass"
fi
echo "GATE PASS"
