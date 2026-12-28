#!/usr/bin/env bash
# Self-check for gate-commits.sh on a throwaway git repository: a red commit in the middle stops before the full gate,
# the skipped step runs only on the last commit, and the copy is removed. Prints PASS or exits non-zero.
set -uo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
repo=$dir/repo
mkdir -p "$repo"
git -C "$repo" init -q -b main
commit() { git -C "$repo" add -A && git -C "$repo" -c user.name=t -c user.email=t@t commit -qm "$1"; }
printf 'one\n' >"$repo/a.txt"
cat >"$dir/slow.sh" <<'EOS'
echo run >>"$1"
EOS
commit base
printf 'x\n' >"$repo/bad"
commit breaks
rm "$repo/bad"
commit mends

fails=0
out=""
code=0
run() {
	code=0
	out=$(cd "$repo" && env -u GITHUB_STEP_SUMMARY XDG_CACHE_HOME="$dir/cache" GATE_SETUP='touch ready' \
		GATE_TYPECHECK='test ! -e bad' GATE_BUILD='test -e ready' GATE_E2E="bash $dir/slow.sh $dir/slow-runs" \
		bash "$here/gate-commits.sh" "$@" 2>&1) || code=$?
}
check() { # label, expected exit, text the output must hold
	if [ "$code" != "$2" ] || ! grep -q -- "$3" <<<"$out"; then
		echo "FAIL $1 (exit $code)"
		echo "$out"
		fails=$((fails + 1))
	fi
}

run --base HEAD~2 --skip e2e
check 'red commit named' 1 '\[1/2\] quick FAIL'
check 'later commit still checked' 1 '\[2/2\] quick PASS'
check 'full gate held back' 1 'the full gate did not run'

run --base HEAD~1 --skip e2e
check 'all green' 0 'GATE-COMMITS PASS: 1 commits'
[ "$(wc -l <"$dir/slow-runs")" = 1 ] || { echo "FAIL the skipped step ran in the quick pass" && fails=$((fails + 1)); }
[ "$(git -C "$repo" worktree list | wc -l)" = 1 ] || { echo "FAIL the copy was left behind" && fails=$((fails + 1)); }

run --base HEAD~1 --skip nothing
check 'unknown step refused' 2 'names no step'

[ "$fails" = 0 ] && echo PASS || exit 1
