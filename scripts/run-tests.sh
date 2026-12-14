#!/usr/bin/env bash
# Runs every test file shipped in skills/ and scripts/, whatever its language:
#   *.test.sh            bash
#   *.test.py            python3
#   *.test.ts|mjs|js|cjs  node's test runner
# A *.test.* file in any other language is an ERROR: it would never run, so nothing would prove the script.
# Strict in CI (a missing runtime fails), lenient locally.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

status=0
sh_tests=(); py_tests=(); node_tests=()
while IFS= read -r -d '' f; do
	case "${f,,}" in
	*.test.sh) sh_tests+=("$f") ;;
	*.test.py) py_tests+=("$f") ;;
	*.test.ts | *.test.mjs | *.test.js | *.test.cjs) node_tests+=("$f") ;;
	*)
		echo "ERROR: $f: no runner for this test language (add one to scripts/run-tests.sh)" >&2
		status=1
		;;
	esac
done < <(find skills scripts -type f -iname '*.test.*' -print0 | sort -z)

need() { # runtime, count
	command -v "$1" >/dev/null 2>&1 && return 0
	if [ -n "${CI:-}" ]; then echo "ERROR: $1 is required in CI for $2 test file(s) but not on PATH." >&2; status=1; else echo "$1 not installed. Skipping $2 test file(s)."; fi
	return 1
}

for f in "${sh_tests[@]}"; do
	echo "--- $f"
	bash "$f" || status=1
done
if [ "${#py_tests[@]}" -gt 0 ] && need python3 "${#py_tests[@]}"; then
	for f in "${py_tests[@]}"; do
		echo "--- $f"
		python3 "$f" || status=1
	done
fi
if [ "${#node_tests[@]}" -gt 0 ] && need node "${#node_tests[@]}"; then
	node --test "${node_tests[@]}" || status=1
fi

echo "run-tests: ${#sh_tests[@]} shell, ${#py_tests[@]} python, ${#node_tests[@]} node test file(s)"
exit "$status"
