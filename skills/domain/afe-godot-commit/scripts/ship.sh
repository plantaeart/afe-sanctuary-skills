#!/usr/bin/env bash
# Print (never run) the git/gh commands that ship a change. One subcommand per step of the afe-godot-commit skill:
#   info "<msg>"                       message, version move and tag, branch, base
#   commit "<msg>"                     add + commit (+ tag vX.Y.Z when the version moved): commit on the current branch
#   push                               push the current branch and the tag at HEAD (after `commit`); warns about local tags origin lacks
#   suggest-branch "<msg>"             release/vX.Y.Z when the version moved, else <type>/<short-slug>
#   branch <name> "<msg>"              switch -c + add + commit (no tag: the tag comes after the merge)
#   pr <branch> "<title>" <body-file|-> [--draft]    push + gh pr create (body from a file, or stdin with -)
#   tag-after-merge                    switch to base, pull, tag the new version, push the tag
# Run it from the folder of the change: a game (its version is config/version in project.godot).
set -euo pipefail

die() { echo "FAIL: $*" >&2; exit 2; }
# Single quotes survive any text ($, backticks, double quotes); an inner ' becomes '\''.
quote() { printf "'%s'" "${1//\'/\'\\\'\'}"; }
one_line() { [ -n "${1:-}" ] || die "$2"; case "$1" in *$'\n'*) die "the message/title must be one line" ;; esac; }

# The version of a project.godot read on stdin, when it has one.
version_filter() {
	awk '
		/^\[/ { app = ($0 == "[application]") }
		app && /^config\/version=/ { sub(/^config\/version="/, ""); sub(/"$/, ""); print; exit }
	'
}
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die 'not a git repository: run this from the folder of the change'
now=$(version_filter <project.godot 2>/dev/null || true)
before=$(git show HEAD:project.godot 2>/dev/null | version_filter || true)
bumped=0
[ -n "$before" ] && [ -n "$now" ] && [ "$before" != "$now" ] && bumped=1
branch=$(git branch --show-current)
base=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | cut -d/ -f2- || true)
base=${base:-main}

tag_exists() { git rev-parse -q --verify "refs/tags/v$now" >/dev/null; }
warn_release() {
	[ "$bumped" = 1 ] || return 0
	case "$1" in "release: v$now"*) ;; *) echo "WARN: version $before -> $now: a release commit reads \"release: v$now (<highlights>)\"" >&2 ;; esac
}

suggest_branch() {
	if [ "$bumped" = 1 ]; then echo "release/v$now"; return; fi
	local type=${1%%:*} slug
	case "$type" in feat | fix | chore | docs | refactor | test | release) ;; *) type=change ;; esac
	slug=$(printf %s "${1#*: }" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | cut -c1-40)
	slug=${slug#-}; slug=${slug%-}
	echo "$type/${slug:-change}"
}

case "${1:-}" in
info)
	one_line "${2:-}" 'usage: ship.sh info "<message>"'
	echo "message: $2"
	if [ "$bumped" = 1 ]; then echo "version: $before -> $now (tag v$now)"; else echo "version: ${now:-none} (no bump, no tag)"; fi
	echo "branch:  ${branch:-detached}"
	echo "base:    $base"
	;;
commit)
	one_line "${2:-}" 'usage: ship.sh commit "<message>"'
	warn_release "$2"
	cmd="git add -A && git commit -m $(quote "$2")"
	if [ "$bumped" = 1 ]; then
		if tag_exists; then
			echo "NOTE: a tag of v$now already exists, not adding another" >&2
		else
			cmd="$cmd && git tag v$now"
		fi
	fi
	echo "$cmd"
	;;
suggest-branch)
	one_line "${2:-}" 'usage: ship.sh suggest-branch "<message>"'
	suggest_branch "$2"
	;;
branch)
	[ -n "${2:-}" ] || die 'usage: ship.sh branch <name> "<message>"'
	one_line "${3:-}" 'usage: ship.sh branch <name> "<message>"'
	git check-ref-format --branch "$2" >/dev/null 2>&1 || die "not a valid branch name: $2"
	! git rev-parse -q --verify "refs/heads/$2" >/dev/null || die "branch $2 already exists"
	warn_release "$3"
	echo "git switch -c $(quote "$2") && git add -A && git commit -m $(quote "$3")"
	;;
pr)
	[ -n "${2:-}" ] || die 'usage: ship.sh pr <branch> "<title>" <body-file|-> [--draft]'
	one_line "${3:-}" 'usage: ship.sh pr <branch> "<title>" <body-file|-> [--draft]'
	[ -n "${4:-}" ] || die 'a PR body file (or - for stdin) is required'
	if [ "$4" = - ]; then body=$(cat); else body=$(cat "$4"); fi
	[ -n "$body" ] || die 'the body is empty'
	! printf '%s\n' "$body" | grep -qx PR_BODY || die 'the body must not contain a line PR_BODY'
	draft=""
	[ "${5:-}" = --draft ] && draft=" --draft"
	printf '%s\n' "git push -u origin $(quote "$2") && gh pr create --base $(quote "$base") --head $(quote "$2") --title $(quote "$3")$draft --body \"\$(cat <<'PR_BODY'" "$body" "PR_BODY" ")\"" # guard-ok: prints the command for the user, does not run it
	;;
push)
	[ -n "$branch" ] || die 'detached HEAD: switch to a branch first'
	cmd="git push -u origin $(quote "$branch")" # guard-ok: prints the command for the user, does not run it
	tags=$(git tag --points-at HEAD --list 'v*')
	for t in $tags; do cmd="$cmd $(quote "$t")"; done
	if remote=$(git ls-remote --tags --refs origin 2>/dev/null); then
		missing=$(comm -23 <(git tag | sort) <(printf '%s\n' "$remote" | sed 's#.*refs/tags/##' | sort))
		for t in $tags; do missing=$(printf '%s\n' "$missing" | grep -vxF "$t" || true); done
		[ -z "$missing" ] || echo "WARN: local tags origin lacks (not pushed): $(echo "$missing" | tr '\n' ' ')" >&2
	else
		echo "WARN: could not read origin's tags, orphan-tag check skipped" >&2
	fi
	echo "$cmd"
	;;
tag-after-merge)
	# On the PR branch the bump is already committed (HEAD == project.godot): only the tag decides.
	tag_exists && die "a tag of v$now already exists: this change has no new version to tag"
	echo "git switch $(quote "$base") && git pull --ff-only && git tag v$now && git push origin v$now" # guard-ok: prints the command for the user, does not run it
	;;
*) die 'usage: ship.sh <info|commit|push|suggest-branch|branch|pr|tag-after-merge> ...' ;;
esac
