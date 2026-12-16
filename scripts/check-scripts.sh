#!/usr/bin/env bash
# Safety checks on every script the repo ships (skills/**/scripts and scripts/).
#   - a skill's scripts/ holds runnable scripts only, each with a shebang and the executable bit
#   - bash -n and shellcheck on .sh, py_compile on .py
#   - deny-list of dangerous patterns (no network, no remote exec, no destructive rm)
# Strict in CI (a missing shellcheck fails), lenient locally.
# shellcheck disable=SC2034 # deny arrays are read through a nameref in scan()
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}" || exit 1
status=0
fail() { echo "ERROR: $*" >&2; status=1; }

mapfile -d '' shells < <(find skills scripts -type f -iname '*.sh' -print0)
mapfile -d '' pys < <(find skills scripts -type f -iname '*.py' -print0)
mapfile -d '' jss < <(find skills scripts -type f \( -iname '*.js' -o -iname '*.mjs' -o -iname '*.cjs' -o -iname '*.ts' \) -print0)
mapfile -d '' gds < <(find skills scripts -type f -iname '*.gd' -print0)
mapfile -d '' htmls < <(find skills scripts -type f -iname '*.html' -print0)

# Every file must be either scanned below (a known script type) or plain data. A file in a language this
# checker does not know would ship unscanned, so it is an error until a scanner or an allowlist entry exists.
scanned_ext=' sh py js mjs cjs ts gd html '
data_ext=' md txt json tscn godot yml yaml csv tsv svg '
while IFS= read -r -d '' f; do
	base="${f##*/}"
	if [[ "$base" == *.* ]]; then
		ext="${base##*.}"; ext="${ext,,}"
		case "$scanned_ext" in *" $ext "*) continue ;; esac
		case "$data_ext" in *" $ext "*) is_data=1 ;; *) is_data=0 ;; esac
		[ "$is_data" -eq 1 ] || fail "$f: '.$ext' is not a script type this checker scans or a known data type; add a scanner or an allowlist entry in scripts/check-scripts.sh"
	fi
	# Whatever the name: a shebang or an executable bit marks code. Only scanned types may carry them.
	if [ -x "$f" ] || [ "$(head -c 2 "$f" 2>/dev/null)" = "#!" ]; then
		fail "$f: executable or shebang file of a type this checker does not scan"
	fi
done < <(find skills scripts -type f -print0)

# A skill's scripts/ holds runnable scripts only: each one has a shebang and the executable bit. Projects that
# install the skill check the same rule (afe-ci-check validate-skills.sh); data goes in assets/ or references/.
for f in skills/*/*/scripts/*; do
	[ -f "$f" ] || continue
	[ -x "$f" ] || fail "$f: not executable (chmod +x); data files belong in the skill's assets/ or references/"
	[ "$(head -c 2 "$f" 2>/dev/null)" = "#!" ] || fail "$f: no shebang line (#!/usr/bin/env <interpreter>)"
done

for f in "${shells[@]}"; do
	bash -n "$f" || fail "$f: syntax error"
done
if [ "${#shells[@]}" -gt 0 ]; then
	if command -v shellcheck >/dev/null 2>&1; then
		shellcheck "${shells[@]}" || status=1
	elif [ -n "${CI:-}" ]; then
		fail "shellcheck is required in CI but not on PATH"
	else
		echo "shellcheck not installed. Skipping."
	fi
fi
for f in "${pys[@]}"; do
	python3 -m py_compile "$f" || fail "$f: syntax error"
	rm -rf "$(dirname "$f")/__pycache__"
done

for f in "${jss[@]}"; do
	case "$f" in *.ts) continue ;; esac
	node --check "$f" || fail "$f: syntax error"
done

# Deny-lists: pattern<TAB>reason. Applies to shipped scripts, not to SKILL.md prose.
deny_common=(
	$'(curl|wget)[^|\\n]*\\|[[:space:]]*(sudo[[:space:]]+)?(ba|z|da)?sh\tpipe to shell'
	$'\\b(curl|wget|nc|ncat|telnet|ssh|scp)\\b\tnetwork access'
	$'/dev/(tcp|udp)/\tnetwork access'
	$'base64[^|\\n]*(-d|--decode)[^|\\n]*\\|\tdecoded payload piped on'
	$'rm[[:space:]]+-[A-Za-z]*[rR][A-Za-z]*[[:space:]]+(--[[:space:]]+)?["\']?(/|~|\\$HOME|\\$\\{HOME)\trm -r on root or home'
	$'rm[[:space:]]+-[A-Za-z]*[rR][A-Za-z]*[[:space:]]+["\']?\\$[A-Za-z_{]\trm -r on a variable path'
	$'\\bsudo\\b\tsudo'
	$'chmod[[:space:]]+(-R[[:space:]]+)?[0-7]*7[0-7]*7\tworld-writable chmod'
)
deny_shell=( $'\\beval[[:space:]]\teval' )
deny_py=( $'(os\\.system|shell=True|\\bexec\\(|\\beval\\(|urllib|requests\\.|import socket|http\\.client)\tunsafe python call' )
deny_js=( $'(\\bfetch\\(|\\bXMLHttpRequest\\b|from [\'"](node:)?(https?|net|tls|dgram|dns|http2)[\'"]|require\\([\'"](node:)?(https?|net|tls|dgram|dns)[\'"]\\)|(^|[^.A-Za-z_])eval\\(|new Function\\(|(^|[^.A-Za-z_])(exec|execSync)\\()\tunsafe js call' )
deny_html=( $'<(iframe|embed|object|link|base|form)[[:space:]>]\telement that loads or submits'
	$'(src|href|action)[[:space:]]*=[[:space:]]*["\']?(https?:)?//\texternal URL'
	$'(@import|url\\([[:space:]]*["\']?(https?:)?//)\texternal stylesheet or asset' )
deny_gd=( $'(HTTPRequest|HTTPClient|StreamPeerTCP|PacketPeerUDP|TCPServer|UDPServer|OS\\.execute|OS\\.create_process|OS\\.shell_open|JavaScriptBridge)\tgodot network or process call' )

scan() { # file, deny-array name
	local f="$1" entry pat why hits
	local -n list="$2"
	for entry in "${list[@]}"; do
		pat="${entry%%$'\t'*}"
		why="${entry##*$'\t'}"
		hits="$(grep -nE -- "$pat" "$f" | grep -vE '^[0-9]+:[[:space:]]*(#|//)' || true)"
		# A line may opt out of the rm rule only with "# rm-ok: <why>" (mktemp dirs); reviewed by CODEOWNERS.
		case "$why" in "rm -r on a variable"*) hits="$(printf '%s\n' "$hits" | grep -v '# rm-ok: ' || true)" ;; esac
		if [ -n "$hits" ]; then
			fail "$f: $why"
			printf '%s\n' "$hits" | cut -c1-160 | sed 's/^/  /' >&2
		fi
	done
}

for f in "${shells[@]}" "${pys[@]}" "${jss[@]}" "${gds[@]}" "${htmls[@]}"; do
	# The checkers hold the deny patterns as data.
	case "$f" in scripts/check-*.sh) continue ;; esac
	scan "$f" deny_common
done
for f in "${shells[@]}"; do case "$f" in scripts/check-*.sh) ;; *) scan "$f" deny_shell ;; esac; done
for f in "${pys[@]}"; do scan "$f" deny_py; done
for f in "${jss[@]}"; do scan "$f" deny_js; done
for f in "${gds[@]}"; do scan "$f" deny_gd; done
for f in "${htmls[@]}"; do
	scan "$f" deny_html
	scan "$f" deny_js
	grep -q "Content-Security-Policy.*default-src 'none'" "$f" || fail "$f: needs a Content-Security-Policy meta with default-src 'none'"
done

# A file several skills read is shipped as a copy in each (skills install separately). The copies must stay identical.
# Each entry: the file name, then the copy that is the source of truth.
shared=(
	"yaml-lite.ts skills/core/afe-spec/scripts/yaml-lite.ts"
	"config-get.ts skills/core/afe-commit/scripts/config-get.ts"
)
for entry in "${shared[@]}"; do
	name=${entry%% *}
	canonical=${entry#* }
	[ -f "$canonical" ] || continue
	while IFS= read -r -d '' f; do
		[ "$f" = "$canonical" ] || cmp -s "$canonical" "$f" || fail "$f: differs from $canonical (copy it over, byte for byte)"
	done < <(find skills -type f -name "$name" -print0)
done

[ "$status" -eq 0 ] && echo "check-scripts: OK (${#shells[@]} shell, ${#pys[@]} python, ${#jss[@]} js/ts, ${#gds[@]} gdscript, ${#htmls[@]} html)"
exit "$status"
