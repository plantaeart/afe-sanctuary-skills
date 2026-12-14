#!/usr/bin/env bash
# Is a Graft repo ready to be public? Offline and read-only.
# Usage: check-ready.sh [dir]
# Output: OK / MISS (needed) / WARN (advised) per item. Exit 1 when anything is MISS.
set -uo pipefail

cd "${1:-.}" || { echo "ERROR: cannot enter ${1:-.}" >&2; exit 2; }
miss=0
ok() { printf 'OK    %s\n' "$1"; }
need() { printf 'MISS  %s\n' "$1"; miss=$((miss + 1)); }
advise() { printf 'WARN  %s\n' "$1"; }
any() { local f; for f in "$@"; do [ -e "$f" ] && return 0; done; return 1; }

# Licence and README
if any LICENSE*; then ok "licence file"; else need "no LICENSE (ci-init.sh writes an MIT one)"; fi
if [ -f README.md ]; then ok "README.md"; else need "no README.md"; fi

# The logo the AFE catalog shows: assets/logo.svg, SVG, at most 64 KB, no script
logo=assets/logo.svg
if [ ! -f "$logo" ]; then
	advise "no $logo; the AFE Browse list shows a placeholder (the afe-logo-creator skill can draw one)"
elif [ "$(wc -c <"$logo")" -gt 65536 ]; then
	need "$logo is over 64 KB; the catalog refuses it"
elif ! grep -q '<svg' "$logo" || grep -qi '<script' "$logo"; then
	need "$logo is not a plain SVG (needs <svg>, no <script>)"
else
	ok "$logo"
fi

# afe.yaml, when the Graft has one
if [ -f afe.yaml ]; then
	if command -v afe >/dev/null 2>&1; then
		if afe check >/dev/null 2>&1; then ok "afe check"; else need "afe check fails (run it for the details)"; fi
	else
		advise "afe.yaml present but afe is not on PATH; run afe check yourself"
	fi
fi

# CI and community files
if any .github/workflows/*.y*ml; then
	ok "CI workflow"
	unpinned=$(grep -hE '^[[:space:]]*(-[[:space:]]*)?uses:' .github/workflows/*.y*ml | grep -vE 'uses:[[:space:]]*\./' | grep -vE '@[0-9a-f]{40}([[:space:]]|$)' || true)
	if [ -z "$unpinned" ]; then ok "every action pinned to a commit"; else need "action not pinned to a commit SHA: $(echo "$unpinned" | head -1 | tr -s ' ')"; fi
else
	need "no workflow in .github/workflows (ci-init.sh writes one)"
fi
for f in CONTRIBUTING.md CODE_OF_CONDUCT.md SECURITY.md .github/pull_request_template.md; do
	if [ -f "$f" ]; then ok "$f"; else advise "no $f"; fi
done

# Skill scripts must carry a shebang and the executable bit
if [ -d .agents/skills ]; then
	bad=0
	for f in .agents/skills/*/scripts/*; do
		[ -f "$f" ] || continue
		if [ ! -x "$f" ] || ! head -n 1 "$f" | grep -q '^#!'; then
			bad=$((bad + 1))
			[ "$bad" -le 3 ] && echo "      $f lacks a shebang or the executable bit"
		fi
	done
	if [ "$bad" -eq 0 ]; then ok "skill scripts: shebang and executable bit"; else need "$bad skill script(s) lack a shebang or the executable bit"; fi
fi

# Things only GitHub knows
advise "topics afe and afe-graft and the description are set on GitHub: publish-plan.sh prints the commands"

echo "ready: ${miss} missing"
[ "$miss" -eq 0 ]
