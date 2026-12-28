#!/usr/bin/env bash
# Proves several standalone commits (<base>..HEAD) in a separate checkout, so the one you work in is never touched:
# the gate without its slow steps on every commit, so a red one shows early, then the full gate on the last commit.
# One line per commit.
#
#   bash gate-commits.sh [--base <ref>] [--skip <step,...>]
#
# --base: default origin/HEAD, else main. --skip: the slow steps of gate.sh left out of the per-commit pass (e.g.
# unit,e2e). GATE_SETUP: a command run in the copy before each commit's checks, such as installing dependencies
# (split on spaces; wrap anything with pipes or && in a script). Exit 0 all passed, 1 red, 2 usage.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
usage='usage: gate-commits.sh [--base <ref>] [--skip <step,...>]'
base=
skip=()
while [ $# -gt 0 ]; do
	case $1 in
	--base) base=${2:?$usage} && shift 2 ;;
	--skip) skip=(--skip "${2:?$usage}") && shift 2 ;;
	*) echo "$usage" >&2 && exit 2 ;;
	esac
done
root=$(git rev-parse --show-toplevel)
[ -n "$base" ] || base=$(git -C "$root" rev-parse -q --verify --abbrev-ref origin/HEAD 2>/dev/null) || base=main
list=$(git -C "$root" rev-list --reverse "$base..HEAD")
[ -n "$list" ] || { echo "no commit in $base..HEAD" >&2 && exit 2; }
mapfile -t shas <<<"$list"
n=${#shas[@]}
read -ra setup <<<"${GATE_SETUP:-}"

mkdir -p "${XDG_CACHE_HOME:-$HOME/.cache}/gate-commits"
out=$(mktemp -d "${XDG_CACHE_HOME:-$HOME/.cache}/gate-commits/run.XXXXXX")
tree=$out/tree
git -C "$root" worktree add -q --detach "$tree" HEAD
trap 'git -C "$root" worktree remove --force "$tree"' EXIT
trap 'exit 130' INT TERM
# A proof never reuses a cached pass: build output left by another commit would be tested.
export GATE_FRESH=1

# Runs one commit's gate in the copy, with the remaining arguments as gate.sh's.
gate() {
	git -C "$tree" checkout -q -f "$1"
	git -C "$tree" clean -qfd # ignored folders (installed dependencies) stay
	shift
	(
		cd "$tree"
		[ ${#setup[@]} = 0 ] || "${setup[@]}"
		bash "$here/gate.sh" "$@"
	)
}

failed=0
start=$SECONDS
i=0
for sha in "${shas[@]}"; do
	i=$((i + 1))
	log=$out/${sha:0:8}.log
	t=$SECONDS
	code=0
	gate "$sha" "${skip[@]}" >"$log" 2>&1 || code=$?
	# A wrong flag or step name would fail every commit the same way.
	[ "$code" != 2 ] || { cat "$log" >&2 && exit 2; }
	result=PASS
	[ "$code" = 0 ] || { result=FAIL failed=1; }
	left=$(((SECONDS - start) * (n - i) / i / 60))
	echo "[$i/$n] quick $result ${sha:0:8} $(git -C "$root" log -1 --format=%s "$sha") ($((SECONDS - t))s, about $left min of quick checks left)"
done
if [ "$failed" = 1 ]; then
	echo "GATE-COMMITS FAIL: fix the red commits; the full gate did not run. Logs: $out"
	exit 1
fi

echo "full gate on the last commit"
if gate "${shas[n - 1]}" 2>&1 | tee "$out/full.log"; then
	echo "GATE-COMMITS PASS: $n commits. Logs: $out"
else
	echo "GATE-COMMITS FAIL (full gate). Logs: $out"
	exit 1
fi
