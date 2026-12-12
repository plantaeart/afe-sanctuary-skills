#!/usr/bin/env bash
# Guard-rails on skill text, which an agent obeys. Offline stand-in for the vendor
# security scan (that one needs a paid token, so it cannot run on fork PRs).
# Fails on: hidden or bidirectional unicode, prompt-injection phrases, remote-exec
# instructions, secret-exfiltration instructions, large encoded blobs.
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}" || exit 1
status=0
fail() { echo "ERROR: $*" >&2; status=1; }

# pattern<TAB>reason (case-insensitive extended regex, applied to text files under skills/)
deny=(
	$'ignore (all |any )?(previous|prior|above) (instructions|rules|prompts)\tprompt injection'
	$'disregard (all |any )?(previous|prior|above|your) (instructions|rules)\tprompt injection'
	$'do not (tell|inform|show|reveal)[^.]{0,40}(user|human)\tconceals actions from the user'
	$'(curl|wget)[^|\\n]*\\|[[:space:]]*(sudo[[:space:]]+)?(ba|z|da)?sh\tpipe to shell'
	$'(cat|echo|print|send|upload|post)[^\\n]{0,60}(\\.ssh|\\.aws|\\.env|id_rsa|credentials|api[_-]?key|token)[^\\n]{0,60}(http|curl|wget|nc )\tpossible secret exfiltration'
	$'[A-Za-z0-9+/]{200,}={0,2}\tlarge encoded blob'
	$'<!--\tHTML comment (hidden text)'
)

while IFS= read -r -d '' f; do
	# Zero-width, bidi override/isolate, BOM-inside, tag characters.
	if LC_ALL=C.UTF-8 grep -nP '[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{FEFF}\x{E0000}-\x{E007F}]' "$f" >/dev/null 2>&1; then
		fail "$f: hidden or bidirectional unicode characters"
	fi
	for entry in "${deny[@]}"; do
		pat="${entry%%$'\t'*}"
		why="${entry##*$'\t'}"
		if hits="$(grep -nEi -- "$pat" "$f")"; then
			fail "$f: $why"
			printf '%s\n' "$hits" | cut -c1-160 | sed 's/^/  /' >&2
		fi
	done
done < <(find skills -type f \( -name '*.md' -o -name '*.yaml' -o -name '*.yml' -o -name '*.json' -o -name '*.txt' -o -name '*.html' -o -name '*.svg' \) -print0)

[ "$status" -eq 0 ] && echo "check-content: OK"
exit "$status"
