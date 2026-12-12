#!/usr/bin/env bash
# Runs every *.test.ts / *.test.mjs shipped in skills/ with node's test runner.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

mapfile -d '' tests < <(find skills -type f \( -name '*.test.ts' -o -name '*.test.mjs' \) -print0)
if [ "${#tests[@]}" -eq 0 ]; then
	echo "run-tests: no tests"
	exit 0
fi
if ! command -v node >/dev/null 2>&1; then
	if [ -n "${CI:-}" ]; then echo "ERROR: node is required in CI but not on PATH." >&2; exit 1; fi
	echo "node not installed. Skipping."
	exit 0
fi
node --test "${tests[@]}"
