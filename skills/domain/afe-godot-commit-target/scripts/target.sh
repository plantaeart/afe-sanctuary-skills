#!/usr/bin/env bash
# Which repository a commit is for, when several Godot game repositories sit side by side.
#   list [dir]                    one line per git repository directly under <dir>: <name> | <path> | <branch> | <N> changed | <version>
#   ship <slug|path> <args>       run the afe-godot-commit skill's ship.sh inside that repo; the lines that run a change get a
#                                 `cd '<repo>' &&` prefix, so a printed command works from any folder
# <dir> defaults to $GAMES_DIR, else the current folder. A <slug> is a folder name under it; a <path> (contains /) is taken as is.
# The ship.sh of the sibling afe-godot-commit skill is used; SHIP_SH names another one.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
ship=${SHIP_SH:-$here/../../afe-godot-commit/scripts/ship.sh}

die() {
	echo "FAIL: $*" >&2
	exit 2
}
is_repo() { [ -e "$1/.git" ]; }
version_of() {
	sed -n 's/^config\/version="\(.*\)"$/\1/p' "$1/project.godot" 2>/dev/null | head -n 1
}
describe() {
	local changed
	changed=$(git -C "$2" status --short | wc -l)
	echo "$1 | $2 | $(git -C "$2" branch --show-current) | $((changed)) changed | $(version_of "$2")"
}

case "${1:-}" in
list)
	dir=${2:-${GAMES_DIR:-.}}
	[ -d "$dir" ] || die "no such folder: $dir"
	found=0
	for g in "$dir"/*/; do
		g=${g%/}
		if is_repo "$g"; then
			describe "$(basename "$g")" "$g"
			found=1
		fi
	done
	[ "$found" = 1 ] || echo "no git repository under $dir" >&2
	;;
ship)
	[ -n "${2:-}" ] && [ -n "${3:-}" ] || die 'usage: target.sh ship <slug|path> <ship.sh args>'
	[ -f "$ship" ] || die "ship.sh not found at $ship: install the afe-godot-commit skill next to this one, or set SHIP_SH"
	case "$2" in
	*/*) repo=$2 ;;
	*) repo=${GAMES_DIR:-.}/$2 ;;
	esac
	[ -d "$repo" ] || die "no such repository: $2 (target.sh list shows the choices)"
	is_repo "$repo" || die "not a git repository: $repo"
	repo=$(cd "$repo" && pwd -P)
	out=$(cd "$repo" && bash "$ship" "${@:3}")
	case "$3" in
	commit | branch | pr | push | tag-after-merge)
		q=${repo//\'/\'\\\'\'}
		printf '%s\n' "$out" | awk -v p="cd '$q' && " 'NR == 1 { printf "%s", p } { print }'
		;;
	*) printf '%s\n' "$out" ;;
	esac
	;;
*) die 'usage: target.sh <list|ship> ...' ;;
esac
