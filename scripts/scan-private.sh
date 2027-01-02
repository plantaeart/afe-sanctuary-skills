#!/usr/bin/env bash
# Fails when a private string (local path, email, token, private project name) is in the repo.
# Patterns live in scripts/private-patterns.txt. Gitleaks runs separately in CI.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}" || exit 1
status=0

patterns="$(grep -vE '^[[:space:]]*(#|$)' scripts/private-patterns.txt)"
[ -n "$patterns" ] || { echo "ERROR: scripts/private-patterns.txt has no patterns" >&2; exit 1; }

while IFS= read -r -d '' f; do
	if hits="$(LC_ALL=C grep -InEi -f <(printf '%s\n' "$patterns") "$f")"; then
		echo "ERROR: private string in $f:" >&2
		printf '%s\n' "$hits" | sed 's/^/  /' >&2
		status=1
	fi
done < <(find . -type f -not -path './.git' -not -path './.git/*' -not -path './.direnv/*' -not -path './node_modules/*' \
	-not -path './scripts/private-patterns.txt' -print0)

[ "$status" -eq 0 ] && echo "scan-private: OK"
exit "$status"
